const MinefieldSession = require('../models/MinefieldSession');
const User = require('../models/User');
const rewardMultiplier = require('../utils/rewardMultiplier');
const { getUserBuffs, consumeOneShot } = require('../utils/applyEffects');
const { positiveInt, positiveMoney } = require('../utils/inputValidation');
const recordActivity = require('../utils/recordActivity');
const mongoose = require('mongoose');

function validateParameters(rows, cols, mines) {
  if (rows < 3 || cols < 3) return 'Grid must be at least 3×3';
  const total = rows * cols;
  if (mines < 2) return 'Need at least 2 mines';
  if (mines >= total) return 'Too many mines for this grid';
  return null;
}

function oddsMultiplier(safeCount, mines, totalCells) {
  let mult = 1;
  let remainingCells = totalCells;
  const remainingMines = mines;
  const dampening = 0.6;

  for (let i = 0; i < safeCount; i++) {
    const safeCells = remainingCells - remainingMines;
    if (safeCells <= 0) break;
    const trueOdds = remainingCells / safeCells;
    const effOdds = 1 + dampening * (trueOdds - 1);
    mult *= effOdds;
    remainingCells -= 1;
  }
  return mult;
}

exports.oddsMultiplier = oddsMultiplier;

function boardProgress(session) {
  let unknownCells = session.rows * session.cols;
  let unknownMines = session.mines.length;
  let multiplier = 1;
  let safeCount = 0;
  const shieldedMines = [];
  const mines = new Set(session.mines);

  // Replay reveal order to preserve multipliers earned before a shield was used.
  // Older sessions stored shielded cells only in revealedCells.
  for (const cell of session.revealedCells || []) {
    if (mines.has(cell)) {
      unknownMines -= 1;
      shieldedMines.push(cell);
    } else {
      multiplier *= oddsMultiplier(1, unknownMines, unknownCells);
      safeCount += 1;
    }
    unknownCells -= 1;
  }
  const cleared = unknownCells === unknownMines;
  return {
    safeCount, shieldedMines, multiplier, cleared,
    next: cleared ? null : multiplier * oddsMultiplier(1, unknownMines, unknownCells),
  };
}

function rewardFor(bet, multiplier, boost) {
  const baseReward = Math.floor(bet * multiplier);
  return baseReward + Math.round((baseReward - bet) * (boost - 1));
}

function roundError(status, message) {
  return Object.assign(new Error(message), { status });
}

function roundRewards(session, board, user) {
  const boost = rewardMultiplier(user);
  return {
    safeCount: board.safeCount,
    shieldedMines: board.shieldedMines,
    cleared: board.cleared,
    currentMultiplier: Number(board.multiplier.toFixed(2)),
    nextMultiplier: board.next === null ? null : Number(board.next.toFixed(2)),
    potentialReward: rewardFor(session.betAmount, board.multiplier, boost),
    nextPotentialReward: board.next === null ? 0 : rewardFor(session.betAmount, board.next, boost),
    extraSafeClicks: session.extraSafeClicks,
  };
}

exports.getActiveRound = async (req, res) => {
  try {
    const session = await MinefieldSession.findOne({ user: req.user.id, ended: false });
    if (!session) return res.json({ active: false });
    return res.json({
      active: true,
      sessionId: session._id,
      rows: session.rows,
      cols: session.cols,
      minesCount: session.mines.length,
      revealedCells: session.revealedCells,
      betAmount: session.betAmount,
      ...roundRewards(session, boardProgress(session), req.user),
    });
  } catch (err) {
    console.error('Minefield active round error:', err);
    return res.status(500).json({ message: 'Could not load minefield round' });
  }
};

exports.startRound = async (req, res) => {
  const transaction = await mongoose.startSession();
  try {
    const userId = req.user.id;
    let { betAmount, rows, cols, mines } = req.body || {};
    betAmount = positiveMoney(betAmount, { min: 1, max: 100000 });
    rows = positiveInt(rows, { min: 3, max: 12 });
    cols = positiveInt(cols, { min: 3, max: 12 });
    mines = positiveInt(mines, { min: 2, max: 120 });

    if (rows == null || cols == null || mines == null) {
      return res.status(400).json({ message: 'Must supply rows, cols, and mines' });
    }
    if (!betAmount) {
      return res.status(400).json({ message: 'Invalid bet amount' });
    }
    const paramError = validateParameters(rows, cols, mines);
    if (paramError) return res.status(400).json({ message: paramError });

    let user;
    let session;
    let mineReduction;
    let extraSafeClicks;
    await transaction.withTransaction(async () => {
      const prev = await MinefieldSession.findOne({ user: userId, ended: false }).session(
        transaction
      );
      user = await User.findById(userId).populate('inventory.item').session(transaction);
      const untouched = prev?.safeCount === 0 && !prev.revealedCells?.length;
      const refundableBet = untouched ? prev.betAmount : 0;
      if (!user || user.balance + refundableBet < betAmount) {
        throw roundError(400, 'Insufficient funds');
      }

      if (prev) {
        prev.ended = true;
        prev.endedAt = new Date();
        prev.cashedOut = untouched;
        user.balance += refundableBet;
        if (!prev.cashedOut) {
          user.gamblingLost += prev.betAmount;
          user.recordGameOutcome(false);
        }
        await prev.save({ session: transaction });
      }

      const buffs = getUserBuffs(user, ['extra-safe-click', 'mine-reduction']);
      mineReduction = buffs
        .filter((b) => b.effectType === 'mine-reduction')
        .reduce((sum, b) => sum + b.effectValue, 0);
      extraSafeClicks = buffs
        .filter((b) => b.effectType === 'extra-safe-click')
        .reduce((sum, b) => sum + b.effectValue, 0);

      const minExplodable = 2;
      const maxMines = rows * cols - 1;
      extraSafeClicks = Math.max(0, Math.min(Math.floor(extraSafeClicks), maxMines - minExplodable));
      const finalMines = Math.min(maxMines, Math.max(extraSafeClicks + minExplodable, mines - Math.floor(mineReduction)));

      await consumeOneShot(user, ['extra-safe-click', 'mine-reduction'], transaction);
      user.balance -= betAmount;
      user.minefieldPlays = (user.minefieldPlays || 0) + 1;
      await user.save({ session: transaction });

      session = await MinefieldSession.createNew(
        {
          user: userId,
          rows,
          cols,
          mines: finalMines,
          betAmount,
          extraSafeClicks,
          originalMines: mines,
        },
        { session: transaction }
      );
    });

    const rewards = roundRewards(session, boardProgress(session), user);
    return res.json({
      currentMultiplier: rewards.currentMultiplier,
      nextMultiplier: rewards.nextMultiplier,
      nextPotentialReward: rewards.nextPotentialReward,
      sessionId: session._id,
      rows: session.rows,
      cols: session.cols,
      minesCount: session.mines.length,
      extraSafeClicks,
      mineReduction,
      balance: user.balance,
      winStreak: user.winStreak,
    });
  } catch (err) {
    console.error('Minefield start error:', err);
    if (err?.code === 11000) {
      return res
        .status(409)
        .json({ message: 'Another round started at the same time. Try again.' });
    }
    return res
      .status(err.status || 500)
      .json({ message: err.status ? err.message : 'Could not start minefield round' });
  } finally {
    await transaction.endSession();
  }
};

exports.revealCell = async (req, res) => {
  const { sessionId, cellIndex: rawCell } = req.body || {};
  const cellIndex = positiveInt(rawCell, { min: 0, max: 10000 });
  if (!mongoose.isObjectIdOrHexString(sessionId)) {
    return res.status(404).json({ message: 'Session not found' });
  }

  try {
    const result = await mongoose.connection.transaction(async (transaction) => {
      const session = await MinefieldSession.findOne({ _id: sessionId, user: req.user.id })
        .session(transaction);
      if (!session) throw roundError(404, 'Session not found');
      if (session.ended) throw roundError(400, 'Round already ended');
      if (cellIndex == null || cellIndex >= session.rows * session.cols) {
        throw roundError(400, 'Cell is outside the board');
      }
      if (session.revealedCells.includes(cellIndex)) {
        throw roundError(400, 'Cell already revealed');
      }

      const user = await User.findById(req.user.id).session(transaction);
      if (!user) throw roundError(404, 'User not found');
      if (session.mines.includes(cellIndex)) {
        if (session.extraSafeClicks <= 0) {
          const { multiplier } = boardProgress(session);
          session.revealedCells.push(cellIndex);
          session.ended = true;
          session.endedAt = new Date();
          session.exploded = true;
          user.gamblingLost += session.betAmount;
          user.recordGameOutcome(false);
          await user.save({ session: transaction });
          await session.save({ session: transaction });
          return {
            exploded: true,
            mines: session.mines,
            currentMultiplier: Number(multiplier.toFixed(2)),
            nextMultiplier: null,
            nextPotentialReward: 0,
            balance: user.balance,
            winStreak: user.winStreak,
          };
        }
        session.extraSafeClicks -= 1;
      }

      session.revealedCells.push(cellIndex);
      const board = boardProgress(session);
      session.safeCount = board.safeCount;
      session.shieldedMines = board.shieldedMines;
      await session.save({ session: transaction });

      return {
        exploded: false,
        ...roundRewards(session, board, user),
        balance: user.balance,
      };
    });

    return res.json(result);
  } catch (err) {
    if (!err.status) console.error('Reveal cell error:', err);
    return res
      .status(err.status || 500)
      .json({ message: err.status ? err.message : 'Could not reveal cell' });
  }
};

exports.cashOut = async (req, res) => {
  const { sessionId } = req.body || {};
  if (!mongoose.isObjectIdOrHexString(sessionId)) {
    return res.status(409).json({ message: 'Session not found' });
  }
  const transaction = await mongoose.startSession();

  try {
    let user;
    let totalPayout;
    let session;
    await transaction.withTransaction(async () => {
      session = await MinefieldSession.findOneAndUpdate(
        {
          _id: sessionId,
          user: req.user.id,
          ended: false,
          safeCount: { $gt: 0 },
        },
        { $set: { ended: true, endedAt: new Date(), cashedOut: true } },
        { returnDocument: 'after', session: transaction }
      );
      if (!session) {
        const error = new Error('Session not found, already ended, or has no safe reveals');
        error.status = 409;
        throw error;
      }

      const board = boardProgress(session);
      if (board.safeCount === 0) throw roundError(409, 'Round has no safe reveals');
      user = await User.findById(req.user.id).session(transaction);
      if (!user) throw roundError(404, 'User not found');
      totalPayout = rewardFor(session.betAmount, board.multiplier, rewardMultiplier(user));

      user.minefieldWins += 1;
      user.recordGameOutcome(true);
      const net = totalPayout - session.betAmount;
      if (net >= 0) {
        user.gamblingWon = (user.gamblingWon || 0) + net;
      } else {
        user.gamblingLost = (user.gamblingLost || 0) + -net;
      }

      await consumeOneShot(user, ['reward-multiplier'], transaction);
      user.balance += totalPayout;
      await user.save({ session: transaction });
    });

    if (totalPayout >= session.betAmount * 2.5 || totalPayout >= 1500) {
      await recordActivity({
        type: 'big_win',
        actor: user.username,
        isBot: user.isBot,
        title: 'Minefield win',
        amount: totalPayout,
        multiplier: totalPayout / session.betAmount,
      });
    }
    return res.json({ reward: totalPayout, mines: session.mines, balance: user.balance, winStreak: user.winStreak });
  } catch (err) {
    console.error('Cash out error:', err);
    return res
      .status(err.status || 500)
      .json({ message: err.status ? err.message : 'Could not cash out' });
  } finally {
    await transaction.endSession();
  }
};
