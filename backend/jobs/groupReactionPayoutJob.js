const crypto = require('node:crypto');
const mongoose = require('mongoose');
const cron = require('node-cron');
const Bet = require('../models/Bet');
const User = require('../models/User');
const GroupReactionParticipant = require('../models/GroupReactionParticipant');
const GroupReactionConfig = require('../models/GroupReactionConfig');
const GroupReactionPayout = require('../models/GroupReactionPayout');
const recordActivity = require('../utils/recordActivity');
const resolveParlays = require('../utils/resolveParlays');
const rewardMultiplier = require('../utils/rewardMultiplier');
const { consumeOneShot } = require('../utils/applyEffects');
const { invalidateLeaderboard } = require('../utils/groupReactionLeaderboardCache');
const {
  CAIRO_TIMEZONE,
  getCairoDateKey,
  getPreviousCairoDateKey,
  getNextCairoDateKey,
  getNextCairoMidnightISO,
} = require('../utils/cairoTime');

const SOMEONE_ELSE = 'Someone else';
const VOID_RESULT = 'Void — no reactions';
const ACTIVE_STAFF = {
  role: { $in: ['admin', 'global-admin', 'game-master'] },
  status: 'active',
  isBot: { $ne: true },
};

function isDateKey(dateKey) {
  if (typeof dateKey !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(dateKey)) return false;
  const date = new Date(`${dateKey}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === dateKey;
}

function rankParticipants(participants, field) {
  const sorted = [...participants].sort((a, b) => (
    b[field] - a[field] || a.participantKey.localeCompare(b.participantKey, 'en')
  ));
  let rank = 0;
  return sorted.map((participant, index) => {
    if (index === 0 || sorted[index - 1][field] !== participant[field]) rank = index + 1;
    return { participant, rank };
  });
}

function computeDailyPayouts({ participants, dailyPrizes, tiePolicy }) {
  const ranked = rankParticipants(participants.filter(p => p.todayReacts > 0), 'todayReacts');
  const winners = [];
  let start = 0;
  while (start < ranked.length && start < dailyPrizes.length) {
    const { rank } = ranked[start];
    let end = start + 1;
    while (ranked[end]?.rank === rank) end++;
    let coinsAwarded = dailyPrizes[start];
    if (tiePolicy === 'split') {
      const pool = dailyPrizes.slice(start, end).reduce((sum, prize) => sum + prize, 0);
      coinsAwarded = Math.floor(pool / (end - start));
    }
    for (const { participant } of ranked.slice(start, end)) {
      winners.push({
        rank,
        participantKey: participant.participantKey,
        displayName: participant.displayName || participant.linkedUsername || participant.pushNameHint || '',
        linkedUserId: participant.linkedUserId || null,
        linkedUsername: participant.linkedUsername || '',
        reacts: participant.todayReacts,
        coinsAwarded,
        paid: false,
      });
    }
    start = end;
  }
  return winners;
}

async function getVisibleParticipants(dateKey, session = null) {
  const participants = await GroupReactionParticipant.find({ visible: true })
    .sort({ participantKey: 1 })
    .session(session)
    .populate('linkedUserId', 'username profileImage');
  return participants.map((participant, index) => {
    const user = participant.linkedUserId;
    return {
      participantKey: participant.participantKey,
      displayName: participant.displayName || user?.username || participant.pushNameHint || `Member #${index + 1}`,
      linkedUserId: user?._id || null,
      linkedUsername: user?.username || '',
      profileImage: user?.profileImage || null,
      linkedMemberSlug: participant.linkedMemberSlug,
      todayReacts: participant.todayDateKey === dateKey
        ? participant.todayReacts
        : Number(participant.dailyTotals?.get?.(dateKey) || 0),
      allTimeReacts: participant.allTimeReacts,
    };
  });
}

function reactionBetId(kind, key) {
  const hash = crypto.createHash('sha256').update(`group-reaction:${kind}:${key}`).digest('hex');
  return new mongoose.Types.ObjectId(hash.slice(0, 24));
}

function taggedBet(dateKey) {
  const tag = new RegExp(`\\[Auto-Daily ${dateKey}\\]`);
  return { $or: [{ title: tag }, { description: tag }] };
}

function getDailyBetEndTime(dateKey) {
  const boundary = new Date(getNextCairoMidnightISO(`${dateKey}T12:00:00Z`));
  const previousSecond = new Date(boundary.getTime() - 1000);
  // The shared helper can return up to one second beyond the first second of the new day.
  return getCairoDateKey(previousSecond) === dateKey ? boundary : previousSecond;
}

function dailyBetOptions(participants) {
  const labels = new Set([SOMEONE_ELSE]);
  return rankParticipants(participants, 'todayReacts').slice(0, 5).map(({ participant }, index) => {
    const label = participant.displayName;
    let text = label;
    let suffix = 2;
    while (labels.has(text)) text = `${label} (${suffix++})`;
    labels.add(text);
    return { _id: reactionBetId('option', participant.participantKey), text, odds: [2, 3, 4, 5, 6][index] };
  }).concat({ text: SOMEONE_ELSE, odds: 3 });
}

async function openDailyReactionBet(dateKey, participants, session) {
  const existing = await Bet.findOne(taggedBet(dateKey)).session(session);
  if (existing) return { bet: existing, created: false };

  const endTime = getDailyBetEndTime(dateKey);
  if (endTime <= new Date() || participants.length === 0) return { bet: null, created: false };
  const creator = await User.findOne(ACTIVE_STAFF).select('_id').sort({ _id: 1 }).session(session);
  if (!creator) return { bet: null, created: false };

  const [bet] = await Bet.create([{
    _id: reactionBetId('day', dateKey),
    title: `Top Group Reactions — ${dateKey}`,
    description: `[Auto-Daily ${dateKey}] Pick who will receive the most group reactions in Cairo today. Tied leaders all win. A day without reactions refunds direct stakes.`,
    createdBy: creator._id,
    options: dailyBetOptions(participants),
    endTime,
  }], { session });
  return { bet, created: true };
}

async function withSettlementTransaction(work) {
  await Promise.all([GroupReactionPayout.init(), Bet.init()]);
  try {
    return await mongoose.connection.transaction(work);
  } catch (error) {
    // A competing worker may commit the first insert for this date during our transaction.
    if (error.code !== 11000) throw error;
    return mongoose.connection.transaction(work);
  }
}

async function ensureDailyReactionBet(dateKey = getCairoDateKey()) {
  if (!isDateKey(dateKey)) throw new TypeError('Invalid Cairo date key');
  const { bet, created } = await withSettlementTransaction(async session => {
    const config = await GroupReactionConfig.getDefault(session);
    if (!config.autoDailyBetsEnabled) return { bet: null, created: false };
    const contenders = await getVisibleParticipants(getPreviousCairoDateKey(dateKey), session);
    return openDailyReactionBet(dateKey, contenders, session);
  });
  if (created) await recordActivity({ type: 'bet_opened', title: bet.title });
  return bet;
}

function winningChoices(bet, dateKey, leaders) {
  const generated = bet._id.equals(reactionBetId('day', dateKey));
  const options = new Map(bet.options.map(option => [generated ? String(option._id) : option.text, option.text]));
  return new Set(leaders.map(({ participant }) => (
    options.get(generated ? String(reactionBetId('option', participant.participantKey)) : participant.displayName)
    || SOMEONE_ELSE
  )));
}

async function settleDailyReactionBet(dateKey, leaders, session) {
  const filter = { ...taggedBet(dateKey), result: null };
  const bet = await Bet.findOne(filter).sort({ _id: 1 }).session(session);
  if (!bet) return null;

  const choices = winningChoices(bet, dateKey, leaders);
  bet.result = leaders.length ? [...choices].join(' / ') : VOID_RESULT;
  if (bet.endTime >= new Date()) bet.endTime = new Date(Date.now() - 1);
  await bet.save({ session });

  const odds = new Map(bet.options.map(option => [option.text, option.odds]));
  const bettors = new Map();
  for (const prediction of bet.predictions) {
    const userId = String(prediction.user);
    const totals = bettors.get(userId) || { stake: 0, profit: 0 };
    if (!leaders.length || choices.has(prediction.choice)) {
      totals.stake += prediction.amount;
      if (leaders.length) totals.profit += prediction.amount * ((prediction.odds ?? odds.get(prediction.choice) ?? 1) - 1);
    }
    bettors.set(userId, totals);
  }
  for (const [userId, { stake, profit }] of bettors) {
    const update = { $pull: { currentBets: bet._id } };
    if (stake > 0 && !leaders.length) update.$inc = { balance: stake, gamblingLost: -stake };
    if (stake > 0 && leaders.length) {
      const user = await User.findById(userId).select('activeEffects prestigeLevel').session(session);
      if (!user) continue;
      const boostedProfit = Math.round(profit * rewardMultiplier(user));
      await consumeOneShot(user, ['reward-multiplier'], session);
      update.$inc = { balance: stake + boostedProfit, gamblingWon: boostedProfit, betsWon: 1 };
    }
    await User.updateOne({ _id: userId }, update, { session });
  }
  const parlayUsers = await User.find({
    parlays: { $elemMatch: { won: null, 'bets.betId': bet._id } },
  }).session(session);
  for (const parlayUser of parlayUsers) {
    const hasPendingLeg = Array.isArray(parlayUser.parlays) && parlayUser.parlays.some(
      (parlay) => parlay.won == null && parlay.bets?.some((leg) => leg.betId?.equals?.(bet._id))
    );
    if (!hasPendingLeg) continue;
    await resolveParlays(parlayUser, bet, session);
    await parlayUser.save({ session });
  }
  return bet;
}

async function creditWinners(winners, payout, session) {
  const credits = new Map(payout.credits.map(credit => [credit.participantKey, credit]));
  const awards = [];
  for (const winner of winners) {
    if (!winner.linkedUserId || winner.coinsAwarded <= 0) continue;
    const previous = credits.get(winner.participantKey);
    if (previous && !previous.linkedUserId.equals(winner.linkedUserId)) continue;
    const amount = winner.coinsAwarded - (previous?.amount || 0);
    if (amount > 0) {
      const result = await User.updateOne({ _id: winner.linkedUserId }, { $inc: { balance: amount } }, { session });
      if (result.matchedCount !== 1) continue;
      credits.set(winner.participantKey, {
        participantKey: winner.participantKey,
        linkedUserId: winner.linkedUserId,
        amount: winner.coinsAwarded,
      });
      awards.push({ actor: winner.linkedUsername || winner.displayName, amount });
    }
    winner.paid = true;
  }
  payout.credits = [...credits.values()];
  payout.totalAwarded = payout.credits.reduce((sum, credit) => sum + credit.amount, 0);
  return awards;
}

async function applyStockMomentum(participants) {
  const { applyReactionMomentum } = require('../controllers/marketController');
  if (typeof applyReactionMomentum !== 'function') return;
  const scores = new Map();
  let topReacts = 0;
  for (const { linkedMemberSlug, todayReacts } of participants) {
    topReacts = Math.max(topReacts, todayReacts);
    if (linkedMemberSlug && todayReacts > (scores.get(linkedMemberSlug) || 0)) {
      scores.set(linkedMemberSlug, todayReacts);
    }
  }
  for (const [slug, reacts] of scores) {
    try {
      await applyReactionMomentum(slug, reacts / topReacts);
    } catch (error) {
      console.warn('Group reaction stock momentum failed:', slug, error.message);
    }
  }
}

async function settleCairoDay(dateKey = getPreviousCairoDateKey(), { force = false } = {}) {
  if (!isDateKey(dateKey)) throw new TypeError('Invalid Cairo date key');
  const result = await withSettlementTransaction(async session => {
    const existing = await GroupReactionPayout.findOne({ dateKey }).select('+credits').session(session);
    if (existing && !force) return { payout: existing, settledBet: null, openedBet: null };

    const config = await GroupReactionConfig.getDefault(session);
    const participants = await getVisibleParticipants(dateKey, session);
    const winners = computeDailyPayouts({ participants, dailyPrizes: config.dailyPrizes, tiePolicy: config.tiePolicy });
    const leaders = rankParticipants(participants, 'todayReacts')
      .filter(({ participant, rank }) => rank === 1 && participant.todayReacts > 0);
    const payout = existing || new GroupReactionPayout({ dateKey });
    const awards = await creditWinners(winners, payout, session);
    payout.set({ winners, tiePolicy: config.tiePolicy, settledAt: new Date() });
    await payout.save({ session });

    let settledBet = null;
    let opened = { bet: null, created: false };
    if (config.autoDailyBetsEnabled) {
      settledBet = await settleDailyReactionBet(dateKey, leaders, session);
      opened = await openDailyReactionBet(getNextCairoDateKey(dateKey), participants, session);
    }
    return {
      payout,
      settledBet,
      openedBet: opened.bet,
      betCreated: opened.created,
      awards,
      momentum: !existing && config.stockMomentumEnabled ? participants : [],
    };
  });

  invalidateLeaderboard();
  const { payout, settledBet, openedBet, betCreated, awards = [], momentum = [] } = result;
  for (const award of awards) {
    await recordActivity({ ...award, type: 'reaction_crown', title: 'Group reaction prize', detail: dateKey });
  }
  if (settledBet) await recordActivity({ type: 'bet_settled', title: settledBet.title, detail: settledBet.result });
  if (betCreated) await recordActivity({ type: 'bet_opened', title: openedBet.title });
  if (momentum.length) await applyStockMomentum(momentum);
  const publicPayout = payout.toObject();
  delete publicPayout.credits;
  return { payout: publicPayout, settledBet, openedBet };
}

async function runDailyPayout() {
  try {
    await settleCairoDay();
  } catch (error) {
    console.error('Group reaction payout failed:', error);
  }
}

function schedulePayouts() {
  const options = { timezone: CAIRO_TIMEZONE, noOverlap: true };
  cron.schedule('1 0 * * *', runDailyPayout, options);
  // Cairo skips midnight when daylight saving time begins.
  cron.schedule('1 1 * * *', ({ date }) => {
    if (getCairoDateKey(date) !== getCairoDateKey(new Date(date.getTime() - 3600000))) {
      return runDailyPayout();
    }
  }, options);
}

if (mongoose.connection.readyState === 1) schedulePayouts();
else mongoose.connection.once('connected', schedulePayouts);

module.exports = {
  computeDailyPayouts,
  ensureDailyReactionBet,
  getDailyBetEndTime,
  getVisibleParticipants,
  isDateKey,
  rankParticipants,
  settleCairoDay,
};
