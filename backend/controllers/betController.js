const Bet = require('../models/Bet');
const User = require('../models/User');
const UserHistory = require('../models/UserHistory');
const mongoose = require('mongoose');
const checkAndAwardBadges = require('../utils/checkAndAwardBadges');
const checkAndAwardAchievements = require('../utils/checkAndAwardAchievements');
const rewardMultiplier = require('../utils/rewardMultiplier');
const { takeOneShot } = require('../utils/applyEffects');
const resolveParlays = require('../utils/resolveParlays');
const { betOutcome } = resolveParlays;

const wagerError = (status, message) => Object.assign(new Error(message), { status });

function parseWager(value) {
  const amount = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(amount) || amount < 1 || amount > 1_000_000) {
    throw wagerError(400, 'Amount must be between 1 and 1,000,000 coins');
  }
  return amount;
}

async function withPlacementTransaction(work) {
  try {
    return await mongoose.connection.transaction(session => work(session, () => {}));
  } catch (error) {
    if (error.code !== 20 || !/transaction numbers are only allowed/i.test(error.message)) throw error;
  }

  // Standalone MongoDB has no transactions. Publish the debit last and undo
  // only this attempt's prediction/history writes if any step fails.
  const rollback = [];
  try {
    return await work(null, undo => rollback.push(undo));
  } catch (error) {
    const failures = [];
    for (const undo of rollback.reverse()) {
      try {
        await undo();
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length) throw new AggregateError([error, ...failures], 'Wager rollback failed');
    throw error;
  }
}

async function awardAfterSettlement(userIds) {
  for (const userId of userIds) {
    const awards = await Promise.allSettled([checkAndAwardBadges(userId), checkAndAwardAchievements(userId)]);
    for (const award of awards) {
      if (award.status === 'rejected') console.error('Post-wager award error:', award.reason);
    }
  }
}

async function balanceAfterAwards(userId, balance) {
  await awardAfterSettlement([userId]);
  try {
    const user = await User.findById(userId).select('balance').lean();
    return user?.balance ?? balance;
  } catch (error) {
    console.error('Post-wager balance read failed:', error);
    return balance;
  }
}

function wagerFailure(res, error, message) {
  if (!error.status) console.error(message, error);
  return res.status(error.status || 500).json({ message: error.status ? error.message : message });
}

async function findLeg({ betId, choice }, userId, session, isParlay) {
  if (!mongoose.isObjectIdOrHexString(betId)) throw wagerError(400, 'Invalid bet ID');
  const bet = await Bet.findById(betId).session(session);
  if (!bet) throw wagerError(isParlay ? 400 : 404, 'Bet not found');
  if (bet.result || bet.endTime <= new Date()) throw wagerError(400, 'Betting period has ended');
  if (isParlay && bet.predictions.some(prediction => prediction.user.equals(userId))) {
    throw wagerError(400, `Already predicted on ${bet.title}`);
  }
  const option = bet.options.find(entry => entry.text === choice);
  if (!option || !Number.isFinite(option.odds) || option.odds < 1) throw wagerError(400, 'Invalid choice or odds');
  return { bet, option };
}

async function writePrediction({ bet, option }, userId, amount, session, onRollback, isParlay) {
  const predictionId = new mongoose.Types.ObjectId();
  onRollback(async () => {
    await Bet.updateOne({ _id: bet._id }, { $pull: { predictions: { _id: predictionId } } });
    await Bet.updateOne(
      { _id: bet._id, predictions: { $not: { $elemMatch: { user: userId, choice: option.text } } } },
      { $pull: { 'options.$[selected].votes': userId } },
      { arrayFilters: [{ 'selected._id': option._id }] }
    );
  });
  const updated = await Bet.findOneAndUpdate(
    {
      _id: bet._id,
      result: { $in: [null, ''] },
      endTime: { $gt: new Date() },
      options: { $elemMatch: { _id: option._id, text: option.text, odds: option.odds } },
      ...(isParlay ? { 'predictions.user': { $ne: userId } } : {}),
    },
    {
      $push: { predictions: { _id: predictionId, user: userId, choice: option.text, amount, odds: option.odds } },
      $addToSet: { 'options.$[selected].votes': userId },
    },
    { session, returnDocument: 'after', arrayFilters: [{ 'selected._id': option._id }] }
  );
  if (!updated) throw wagerError(409, 'Bet changed or is no longer open');
  return updated;
}

async function debitWager(userId, amount, betIds, session, parlay) {
  const user = await User.findOneAndUpdate(
    { _id: userId, balance: { $gte: amount } },
    {
      $inc: { balance: -amount, gamblingLost: amount, betsPlaced: betIds.length },
      $addToSet: { currentBets: { $each: betIds } },
      ...(parlay ? { $push: { parlays: parlay } } : {}),
    },
    { session, returnDocument: 'after', projection: 'balance' }
  );
  if (!user) throw wagerError(400, 'Insufficient balance');
  return user.balance;
}

exports.placeBet = async (req, res) => {
  try {
    const body = req.body || {};
    const amount = parseWager(body.amount);
    const userId = req.user.id;
    const result = await withPlacementTransaction(async (session, onRollback) => {
      const leg = await findLeg(body, userId, session, false);
      if (!Number.isSafeInteger(Math.ceil(amount * leg.option.odds))) throw wagerError(400, 'Potential payout is too large');
      const bet = await writePrediction(leg, userId, amount, session, onRollback, false);
      const balance = await debitWager(userId, amount, [bet._id], session);
      return { message: 'Prediction placed', bet, balance };
    });
    result.balance = await balanceAfterAwards(userId, result.balance);
    return res.json(result);
  } catch (error) {
    return wagerFailure(res, error, 'Error placing prediction');
  }
};

exports.placeParlayBet = async (req, res) => {
  try {
    const { bets, amount: rawAmount } = req.body || {};
    if (!Array.isArray(bets) || bets.length < 2) throw wagerError(400, 'Parlay must include at least 2 bets');
    if (bets.some(leg => !mongoose.isObjectIdOrHexString(leg?.betId))) throw wagerError(400, 'Invalid bet ID');
    if (new Set(bets.map(leg => String(leg.betId).toLowerCase())).size !== bets.length) {
      throw wagerError(400, 'A parlay cannot contain the same bet twice');
    }
    const amount = parseWager(rawAmount);
    const userId = req.user.id;
    const result = await withPlacementTransaction(async (session, onRollback) => {
      const legs = [];
      for (const leg of bets) legs.push(await findLeg(leg, userId, session, true));
      const totalOdds = legs.reduce((odds, leg) => odds * leg.option.odds, 1);
      if (!Number.isSafeInteger(Math.ceil(amount * totalOdds))) throw wagerError(400, 'Potential payout is too large');

      const historyId = new mongoose.Types.ObjectId();
      const parlay = {
        bets: legs.map(({ bet, option }) => ({ betId: bet._id, choice: option.text, odds: option.odds })),
        amount,
        totalOdds,
        placedAt: new Date(),
        won: null,
      };
      for (const leg of legs) await writePrediction(leg, userId, 0, session, onRollback, true);
      onRollback(() => UserHistory.deleteOne({ _id: historyId }));
      await UserHistory.create([{
        _id: historyId, user: userId, kind: 'parlay', payload: parlay, createdAt: parlay.placedAt,
      }], { session });
      const balance = await debitWager(userId, amount, parlay.bets.map(leg => leg.betId), session, { ...parlay, historyId });
      return { message: 'Parlay placed', bet: { _id: historyId, title: 'Parlay', ...parlay }, totalOdds, balance };
    });
    result.balance = await balanceAfterAwards(userId, result.balance);
    return res.json(result);
  } catch (error) {
    return wagerFailure(res, error, 'Error placing parlay bet');
  }
};

async function settleBetPredictions(bet, session, winningChoices, voided = false) {
  const bettors = new Map();
  const odds = new Map(bet.options.map(option => [option.text, option.odds]));
  for (const prediction of bet.predictions) {
    const userId = String(prediction.user);
    const totals = bettors.get(userId) || { stake: 0, profit: 0 };
    if (voided || winningChoices.has(prediction.choice)) {
      totals.stake += prediction.amount;
      if (!voided) totals.profit += prediction.amount * ((prediction.odds ?? odds.get(prediction.choice) ?? 1) - 1);
    }
    bettors.set(userId, totals);
  }

  for (const [userId, { stake, profit }] of bettors) {
    const user = await User.findById(userId).session(session);
    if (!user) continue;
    user.currentBets.pull(bet._id);
    if (stake > 0 && voided) {
      user.$inc('balance', stake);
      user.$inc('gamblingLost', -stake);
    } else if (stake > 0) {
      const boosted = Math.round(profit * rewardMultiplier(user));
      takeOneShot(user, ['reward-multiplier']);
      user.$inc('balance', stake + boosted);
      user.$inc('gamblingWon', boosted);
      user.$inc('betsWon', 1);
    }
    await resolveParlays(user, bet, session);
    await user.save({ session });
  }
  return [...bettors.keys()];
}

exports.settleBetPredictions = settleBetPredictions;

exports.finalizeBet = async (req, res) => {
  try {
    const { betId, optionId } = req.body || {};
    if (!mongoose.isObjectIdOrHexString(betId) || !mongoose.isObjectIdOrHexString(optionId)) {
      throw wagerError(400, 'Invalid bet or option ID');
    }
    const { bet, userIds } = await mongoose.connection.transaction(async session => {
      const bet = await Bet.findById(betId).session(session);
      if (!bet) throw wagerError(404, 'Bet not found');
      if (bet.result) throw wagerError(400, 'Bet already finalized');
      const option = bet.options.id(optionId);
      if (!option) throw wagerError(400, 'Option not found');
      if (!['admin', 'global-admin'].includes(req.user.role)) {
        if (!bet.createdBy.equals(req.user.id)) throw wagerError(403, 'Unauthorized');
        if (bet.endTime > new Date()) throw wagerError(400, 'Cannot finalize before end time');
      }

      bet.result = option.text;
      await bet.save({ session });
      const userIds = await settleBetPredictions(bet, session, new Set([option.text]));
      return { bet, userIds };
    });
    await awardAfterSettlement(userIds);
    return res.json({ message: 'Bet finalized', bet });
  } catch (error) {
    return wagerFailure(res, error, 'Error finalizing bet');
  }
};

exports.getBetHistory = async (req, res) => {
  try {
    const bets = await Bet.find({ 'predictions.user': req.user.id })
      .select('title description result predictions')
      .sort({ createdAt: -1, _id: -1 })
      .lean();
    const history = bets.flatMap(bet => {
      const choices = new Set(bet.predictions.filter(prediction => String(prediction.user) === String(req.user.id))
        .map(prediction => prediction.choice));
      return [...choices].map(choice => {
        const outcome = betOutcome(bet, choice);
        return {
          betId: bet._id,
          title: bet.title,
          description: bet.description,
          prediction: choice,
          result: bet.result || null,
          isCorrect: outcome === null || outcome === 'void' ? null : outcome === 'win',
        };
      });
    });
    return res.json({ history });
  } catch (error) {
    return wagerFailure(res, error, 'Error retrieving history');
  }
};

exports.createBet = async (req, res) => {
  try {
    const { title, description, options, endTime } = req.body;
    const bet = new Bet({
      title,
      description,
      options,
      endTime,
      createdBy: req.user.id,
    });
    await bet.save();
    res.status(201).json({ message: "Bet created", bet });
  } catch (err) {
    console.error("Create Bet Error:", err);
    res.status(500).json({ message: "Error creating bet" });
  }
};

exports.getSingleBet = async (req, res) => {
  try {
    const bet = await Bet.findById(req.params.id)
      .populate('createdBy', 'username')
      .populate('predictions.user', 'username');
    if (!bet) return res.status(404).json({ message: "Bet not found" });
    res.json(bet);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error fetching bet" });
  }
};

exports.getByTitle = async (req, res) => {
  try {
    const bet = await Bet.findOne({ title: req.params.title }).lean();
    if (!bet) return res.status(404).json({ message: "Bet not found" });
    res.json(bet);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Error fetching bet" });
  }
};

exports.getActiveBets = async (req, res) => {
  try {
    const now = new Date();
    const bets = await Bet.find({
      endTime: { $gt: now },
      result: null
    }).sort({ endTime: 1 });
    res.json(bets);
  } catch (err) {
    console.error("GetActiveBets Error:", err);
    res.status(500).json({ message: "Error retrieving active bets" });
  }
};
