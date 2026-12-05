const Bet = require('../models/Bet');
const UserHistory = require('../models/UserHistory');
const rewardMultiplier = require('./rewardMultiplier');
const { takeOneShot } = require('./applyEffects');

const VOID_RESULT = 'Void \u2014 no reactions';

function betOutcome(bet, choice) {
  if (!bet?.result) return null;
  if (bet.description?.startsWith('[Auto-Daily ') || bet.title?.includes('[Auto-Daily ')) {
    if (bet.result === VOID_RESULT) return 'void';
    return bet.result.split(' / ').includes(choice) ? 'win' : 'lose';
  }
  return bet.result === choice ? 'win' : 'lose';
}

async function resolveParlays(user, settledBet, session) {
  const tickets = user.parlays.filter(parlay =>
    parlay.won == null && parlay.bets.some(leg => leg.betId.equals(settledBet._id)));
  if (!tickets.length) return;

  const otherIds = [...new Set(tickets.flatMap(parlay => parlay.bets.map(leg => String(leg.betId))))]
    .filter(id => id !== String(settledBet._id));
  const otherBets = otherIds.length ? await Bet.find({ _id: { $in: otherIds } }).session(session) : [];
  const byId = new Map([settledBet, ...otherBets].map(bet => [String(bet._id), bet]));

  for (const parlay of tickets) {
    const legs = parlay.bets.map(leg => {
      const bet = byId.get(String(leg.betId));
      return { result: betOutcome(bet, leg.choice), odds: leg.odds ?? bet?.options.find(opt => opt.text === leg.choice)?.odds };
    });
    if (legs.some(leg => leg.result === null)) continue;

    const lost = legs.some(leg => leg.result === 'lose');
    const winningLegs = legs.filter(leg => leg.result === 'win').length;
    const voidOdds = legs.filter(leg => leg.result === 'void').reduce((odds, leg) => odds * (leg.odds ?? 1), 1);
    const settledOdds = winningLegs ? parlay.totalOdds / voidOdds : 1;
    let payout = 0;
    if (!lost && winningLegs && parlay.amount > 0) {
      payout = Math.floor(parlay.amount * settledOdds * rewardMultiplier(user));
      takeOneShot(user, ['reward-multiplier']);
      user.$inc('betsWon', winningLegs);
      user.$inc('gamblingWon', Math.max(0, payout - parlay.amount));
    } else if (!lost && !winningLegs && parlay.amount > 0) {
      payout = parlay.amount;
      user.$inc('gamblingLost', -payout);
    }
    if (payout) user.$inc('balance', payout);

    parlay.won = !lost && winningLegs > 0;
    const { historyId, ...payload } = parlay.toObject();
    const settlement = { ...payload, settledOdds, payout, settledAt: new Date(), voided: !lost && !winningLegs };
    if (historyId) {
      await UserHistory.updateOne(
        { _id: historyId },
        { $set: { payload: settlement }, $setOnInsert: { user: user._id, kind: 'parlay', createdAt: parlay.placedAt } },
        { upsert: true, session }
      );
    } else {
      await UserHistory.create([{
        user: user._id, kind: 'parlay', payload: settlement, createdAt: parlay.placedAt,
      }], { session });
    }
  }

  const recent = new Set(user.parlays.filter(parlay => parlay.won != null).slice(-25));
  user.parlays = user.parlays.filter(parlay => parlay.won == null || recent.has(parlay));
}

module.exports = Object.assign(resolveParlays, { betOutcome, VOID_RESULT });
