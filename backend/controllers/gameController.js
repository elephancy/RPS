const GameProgress = require('../models/GameProgress');
const User = require('../models/User');
const CrashSession = require('../models/CrashSession');
const TowerSession = require('../models/TowerSession');
const VisualPuzzleSession = require('../models/VisualPuzzleSession');
const { puzzles } = require('../utils/visualPuzzles');
const { positiveMoney } = require('../utils/inputValidation');
const crypto = require('node:crypto');
const recordActivity = require('../utils/recordActivity');
const { getCairoDateKey, getPreviousCairoDateKey } = require('../utils/cairoTime');
const RPSChallenge = require('../models/RPSChallenge');
const RPS_BOTS = require('../config/rpsBots');
const { recordRpsMarketOutcome } = require('./marketController');
const {
  generateMatch3,
  generateSliding,
  generateMemory,
  generateNQueens,
} = require('../utils/puzzleGenerator');

const rewardMultiplier = require('../utils/rewardMultiplier');
const { getUserBuffs, consumeOneShot } = require('../utils/applyEffects');
const mongoose = require('mongoose');

const RPS_BEATS = {
  rock: 'scissors',
  paper: 'rock',
  scissors: 'paper',
};

const HOUSE_TAX_RATE = 0.02;
const MAX_GAME_BET = 100000;
const CRASH_CURVE_RATE = 0.065;
const CRASH_GRACE = 1.04;
const MATCH3_SIZE = 5;
const MATCH3_TILE_COUNT = 7;
const MATCH3_TARGET = 20;
const MATCH3_MAX_MOVES = 80;
const DAY_MS = 24 * 60 * 60 * 1000;
const SPINNERS = {
  spinner: {
    cooldownMs: DAY_MS / 24,
    rewardOptions: [0, 10, 20, 30, 50, 75, 100, 150, 200],
    weights: [10, 20, 25, 20, 10, 8, 5, 1, 1],
  },
  spinner12: {
    cooldownMs: DAY_MS / 2,
    rewardOptions: [0, 50, 100, 150, 250, 400, 600, 900, 1200],
    weights: [15, 25, 30, 15, 10, 4, 1, 0.5, 0.5],
  },
  spinnerDaily: {
    cooldownMs: DAY_MS,
    rewardOptions: [0, 200, 400, 600, 1000, 1500, 2000, 3000, 4000],
    weights: [10, 20, 25, 20, 10, 8, 5, 1, 1],
  },
  spinnerWeekly: {
    cooldownMs: 7 * DAY_MS,
    rewardOptions: [0, 500, 1000, 1500, 2500, 4000, 6000, 8000, 10000],
    weights: [10, 20, 25, 20, 10, 8, 5, 1, 1],
  },
};

// Each row lists edge to center. Binomial bucket probabilities give ~99% before tax.
const PLINKO_MULTIPLIERS = {
  8: {
    low: [5.6, 2.2, 1.37, 0.85, 0.5],
    medium: [11, 2.9, 1.51, 0.65, 0.4],
    high: [25, 3.96, 1.25, 0.5, 0.2],
  },
  12: {
    low: [9, 3, 1.7, 1.25, 1.06, 0.99, 0.62],
    medium: [18, 5, 2.7, 1.62, 1.13, 0.82, 0.45],
    high: [45, 10, 4, 2.33, 1.19, 0.51, 0.2],
  },
  16: {
    low: [15, 4, 2.4, 1.65, 1.26, 1.19, 1.11, 0.93, 0.65],
    medium: [35, 12, 5, 2.55, 1.85, 1.4, 1.15, 0.78, 0.4],
    high: [110, 50, 15, 6.5, 3, 1.6, 0.9, 0.45, 0.2],
  },
};
const TOWER_COLS = { easy: 4, medium: 3, hard: 2 };
const TOWER_ROWS = 8;
const PUZZLE_REWARD = { standard: 250, hard: 400 };

function parseBet(value) {
  if (typeof value !== 'number' && !(typeof value === 'string' && /^\d+$/.test(value))) return null;
  if (!Number.isInteger(Number(value))) return null;
  return positiveMoney(value, { min: 1, max: MAX_GAME_BET });
}

function taxedPayout(gross) {
  const tax = Math.max(0, Math.floor(gross * HOUSE_TAX_RATE));
  return { payout: gross - tax, tax };
}

function countReadySpinners(cooldowns, now = Date.now()) {
  return Object.keys(SPINNERS).filter((field) => !cooldowns?.[field] || cooldowns[field] <= now).length;
}

function recordBigWin(user, title, payout, multiplier, threshold = 3) {
  if (payout >= 1500 || multiplier >= threshold) {
    return recordActivity({
      type: 'big_win',
      actor: user.username,
      isBot: user.isBot,
      title,
      amount: payout,
      multiplier,
    });
  }
}

function gameError(status, message) {
  return Object.assign(new Error(message), { status });
}

function nextPuzzleStreak(streak = {}, dateKey = getCairoDateKey()) {
  const last = streak.lastSolvedDate || null;
  const current =
    last === dateKey
      ? Number(streak.current || 0)
      : last === getPreviousCairoDateKey(dateKey)
        ? Number(streak.current || 0) + 1
        : 1;
  const best = Math.max(Number(streak.best || 0), current);
  const bonus = Math.min(1000, current * 75);
  return {
    current,
    best,
    lastSolvedDate: dateKey,
    lastReward: bonus,
    bonus,
  };
}

function hashSeed(input) {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function validateMemoryPairs(board, pairs) {
  const flat = board.flat();
  if (!Array.isArray(pairs) || pairs.length !== flat.length / 2) return false;
  const used = new Set();
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2) return false;
    const [a, b] = pair.map(Number);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a === b) return false;
    if (a < 0 || b < 0 || a >= flat.length || b >= flat.length) return false;
    if (used.has(a) || used.has(b)) return false;
    if (flat[a] !== flat[b]) return false;
    used.add(a);
    used.add(b);
  }
  return used.size === flat.length;
}

function cloneMatchGrid(grid) {
  return grid.map((row) => row.slice());
}

function isValidMatch3Board(board) {
  return (
    Array.isArray(board) &&
    board.length === MATCH3_SIZE &&
    board.every(
      (row) =>
        Array.isArray(row) &&
        row.length === MATCH3_SIZE &&
        row.every((value) => Number.isInteger(value) && value >= 0 && value < MATCH3_TILE_COUNT)
    )
  );
}

function deterministicMatchTile(seed, refillIndex, col, slot) {
  return hashSeed(`${seed}:tile:${refillIndex}:${col}:${slot}`) % MATCH3_TILE_COUNT;
}

function findMatch3Cells(grid) {
  const matched = Array.from({ length: MATCH3_SIZE }, () => Array(MATCH3_SIZE).fill(false));
  for (let r = 0; r < MATCH3_SIZE; r += 1) {
    for (let c = 0; c <= MATCH3_SIZE - 3; c += 1) {
      const v = grid[r][c];
      if (v != null && v === grid[r][c + 1] && v === grid[r][c + 2]) {
        matched[r][c] = true;
        matched[r][c + 1] = true;
        matched[r][c + 2] = true;
      }
    }
  }
  for (let c = 0; c < MATCH3_SIZE; c += 1) {
    for (let r = 0; r <= MATCH3_SIZE - 3; r += 1) {
      const v = grid[r][c];
      if (v != null && v === grid[r + 1][c] && v === grid[r + 2][c]) {
        matched[r][c] = true;
        matched[r + 1][c] = true;
        matched[r + 2][c] = true;
      }
    }
  }
  const found = matched.flat().filter(Boolean).length;
  return { matched, found };
}

function applyMatch3Gravity(grid, seed, refillIndex) {
  const next = Array.from({ length: MATCH3_SIZE }, () => Array(MATCH3_SIZE).fill(null));
  let refill = refillIndex;
  for (let c = 0; c < MATCH3_SIZE; c += 1) {
    const existing = [];
    for (let r = 0; r < MATCH3_SIZE; r += 1) {
      if (grid[r][c] != null) existing.push(grid[r][c]);
    }
    const missing = MATCH3_SIZE - existing.length;
    const column = [];
    for (let slot = 0; slot < missing; slot += 1) {
      column.push(deterministicMatchTile(seed, refill, c, slot));
      refill += 1;
    }
    column.push(...existing);
    for (let r = 0; r < MATCH3_SIZE; r += 1) {
      next[r][c] = column[r];
    }
  }
  return { grid: next, refillIndex: refill };
}

function resolveMatch3(grid, seed, refillIndex) {
  let current = cloneMatchGrid(grid);
  let refill = refillIndex;
  let score = 0;
  for (let pass = 0; pass < MATCH3_SIZE * MATCH3_SIZE; pass += 1) {
    const { matched, found } = findMatch3Cells(current);
    if (found === 0) break;
    score += Math.floor(found / 3);
    const cleared = current.map((row, r) => row.map((cell, c) => (matched[r][c] ? null : cell)));
    const gravity = applyMatch3Gravity(cleared, seed, refill);
    current = gravity.grid;
    refill = gravity.refillIndex;
  }
  return { grid: current, refillIndex: refill, score };
}

function swapMatch3(grid, from, to) {
  const next = cloneMatchGrid(grid);
  [next[from.r][from.c], next[to.r][to.c]] = [next[to.r][to.c], next[from.r][from.c]];
  return next;
}

function normalizeMatch3Coord(coord) {
  if (!coord) return null;
  const rawR = coord.r ?? coord.row ?? coord[0];
  const rawC = coord.c ?? coord.col ?? coord[1];
  const r = Number(rawR);
  const c = Number(rawC);
  if (
    !Number.isInteger(r) ||
    !Number.isInteger(c) ||
    r < 0 ||
    c < 0 ||
    r >= MATCH3_SIZE ||
    c >= MATCH3_SIZE
  ) {
    return null;
  }
  return { r, c };
}

function hasMatch3Move(grid) {
  for (let r = 0; r < MATCH3_SIZE; r += 1) {
    for (let c = 0; c < MATCH3_SIZE; c += 1) {
      const from = { r, c };
      const candidates = [
        { r: r + 1, c },
        { r, c: c + 1 },
      ];
      for (const to of candidates) {
        if (to.r >= MATCH3_SIZE || to.c >= MATCH3_SIZE) continue;
        if (findMatch3Cells(swapMatch3(grid, from, to)).found > 0) return true;
      }
    }
  }
  return false;
}

function generateDeterministicMatch3Board(seed, round) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const board = Array.from({ length: MATCH3_SIZE }, (_, r) =>
      Array.from(
        { length: MATCH3_SIZE },
        (_, c) => hashSeed(`${seed}:board:${round}:${attempt}:${r}:${c}`) % MATCH3_TILE_COUNT
      )
    );
    if (hasMatch3Move(board)) return board;
  }
  return Array.from({ length: MATCH3_SIZE }, (_, r) =>
    Array.from({ length: MATCH3_SIZE }, (_, c) => (r + c) % MATCH3_TILE_COUNT)
  );
}

function validateMatch3Moves(puzzle, moves) {
  if (!isValidMatch3Board(puzzle.question?.grid)) {
    return { correct: false, message: 'Invalid Match-3 board' };
  }
  if (!Array.isArray(moves) || moves.length > MATCH3_MAX_MOVES) {
    return { correct: false, message: `Submit between 1 and ${MATCH3_MAX_MOVES} moves` };
  }

  const seed = puzzle.id;
  let refillIndex = 0;
  let current = cloneMatchGrid(puzzle.question.grid);
  let score = 0;
  const initial = resolveMatch3(current, seed, refillIndex);
  current = initial.grid;
  refillIndex = initial.refillIndex;
  score += initial.score;

  for (let i = 0; i < moves.length && score < MATCH3_TARGET; i += 1) {
    const from = normalizeMatch3Coord(moves[i]?.from);
    const to = normalizeMatch3Coord(moves[i]?.to);
    if (!from || !to || Math.abs(from.r - to.r) + Math.abs(from.c - to.c) !== 1) {
      return { correct: false, message: 'Invalid Match-3 move' };
    }
    const swapped = swapMatch3(current, from, to);
    const settled = resolveMatch3(swapped, seed, refillIndex);
    if (settled.score === 0) {
      return { correct: false, message: 'Move does not create a match' };
    }
    current = settled.grid;
    refillIndex = settled.refillIndex;
    score += settled.score;
    if (!hasMatch3Move(current) && score < MATCH3_TARGET) {
      current = generateDeterministicMatch3Board(seed, i);
      const refreshed = resolveMatch3(current, seed, refillIndex);
      current = refreshed.grid;
      refillIndex = refreshed.refillIndex;
      score += refreshed.score;
    }
  }

  return { correct: score >= MATCH3_TARGET, score };
}

async function debitUserForBet(userId, bet, session) {
  return User.findOneAndUpdate(
    { _id: userId, balance: { $gte: bet } },
    { $inc: { balance: -bet } },
    { returnDocument: 'after', session }
  );
}

async function playWager(userId, bet, title, resolve) {
  const { user, result, payout } = await mongoose.connection.transaction(async (session) => {
    const user = await debitUserForBet(userId, bet, session);
    if (!user) throw gameError(400, 'Insufficient funds');

    const { credited, ...result } = await resolve(user, session);
    const won = result.won ?? result.win;
    user.recordGameOutcome(won);
    const payout = credited ?? result.payout;
    const net = payout - bet;
    if (net > 0) user.gamblingWon += net;
    if (net < 0) user.gamblingLost -= net;
    await user.save({ session });
    return { user, result, payout };
  });

  if (result.won ?? result.win) {
    await recordBigWin(user, title, payout, payout / bet);
  }
  return { ...result, balance: user.balance, winStreak: user.winStreak };
}

async function resolveTaxedWager(user, won, basePayout, session) {
  user.casinoPlays += 1;
  if (!won) return { payout: 0, tax: 0 };

  const gross = Math.floor(basePayout * rewardMultiplier(user));
  const result = taxedPayout(gross);
  user.balance += result.payout;
  user.casinoWins += 1;
  await consumeOneShot(user, ['reward-multiplier'], session);
  return result;
}

function sendWagerError(res, error, message) {
  if (!error.status) console.error(message, error);
  return res.status(error.status || 500).json({ message: error.status ? error.message : message });
}

function publicPuzzle(puzzle) {
  const output = {
    id: puzzle.id,
    type: puzzle.type,
    question: { ...(puzzle.question || {}) },
  };
  if (puzzle.type === 'memory' && !output.question.board && puzzle.solution?.board) {
    output.question.board = puzzle.solution.board;
  }
  return output;
}

function applySlidingMoves(board, moves = []) {
  const current = board.map((row) => row.slice());
  const dirs = {
    up: [-1, 0],
    down: [1, 0],
    left: [0, -1],
    right: [0, 1],
  };
  for (const move of moves.slice(0, 80)) {
    const dir = dirs[move];
    if (!dir) return null;
    let blank;
    current.forEach((row, r) =>
      row.forEach((value, c) => {
        if (value === 0) blank = [r, c];
      })
    );
    if (!blank) return null;
    const nr = blank[0] + dir[0];
    const nc = blank[1] + dir[1];
    if (nr < 0 || nr >= current.length || nc < 0 || nc >= current[0].length) return null;
    [current[blank[0]][blank[1]], current[nr][nc]] = [current[nr][nc], current[blank[0]][blank[1]]];
  }
  return current;
}

function findRpsBot(opponentUsername = '') {
  const normalized = opponentUsername.trim().toLowerCase();
  return RPS_BOTS.find((bot) => bot.name.toLowerCase() === normalized) || null;
}

function escapeRegex(input = '') {
  return String(input).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function findRpsOpponent(username = '') {
  const normalized = String(username || '').trim();
  if (!normalized) return null;
  return User.findOne({
    username: { $regex: `^${escapeRegex(normalized)}$`, $options: 'i' },
    status: 'active',
  });
}

function pickWeightedMove(weights) {
  const entries = Object.entries(weights);
  const total = entries.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = Math.random() * total;
  for (const [move, weight] of entries) {
    roll -= weight;
    if (roll <= 0) return move;
  }
  return entries[0]?.[0] || 'rock';
}

function getBotChoice(bot, userChoice) {
  const weights = { ...bot.bias };
  if (userChoice && RPS_BEATS[userChoice]) {
    const counter = Object.entries(RPS_BEATS).find(([, losesTo]) => losesTo === userChoice)?.[0];
    if (counter) {
      weights[counter] = (weights[counter] || 0) + 0.12;
    }
  }
  return pickWeightedMove(weights);
}

const BLACKJACK_RANKS = {
  A: 11,
  K: 10,
  Q: 10,
  J: 10,
  T: 10,
  9: 9,
  8: 8,
  7: 7,
  6: 6,
  5: 5,
  4: 4,
  3: 3,
  2: 2,
};
const BLACKJACK_SUITS = ['♠', '♥', '♦', '♣'];

function createBlackjackDeck() {
  const deck = [];
  for (const rank of Object.keys(BLACKJACK_RANKS)) {
    for (const suit of BLACKJACK_SUITS) {
      deck.push({ rank, suit });
    }
  }
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function cardLabel(card) {
  return `${card.rank}${card.suit}`;
}

function scoreBlackjackHand(hand = []) {
  let total = 0;
  let aces = 0;

  for (const card of hand) {
    total += BLACKJACK_RANKS[card.rank] || 0;
    if (card.rank === 'A') aces += 1;
  }

  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }

  return total;
}

function formatBlackjackState(progress, hideDealerHole = true) {
  const game = progress?.blackjack || {};
  const playerHand = game.playerHand || [];
  const dealerHand = game.dealerHand || [];
  const playerTotal = scoreBlackjackHand(playerHand);
  const dealerVisible = game.finished || !hideDealerHole ? dealerHand : dealerHand.slice(0, 1);
  const dealerTotal =
    game.finished || !hideDealerHole
      ? scoreBlackjackHand(dealerHand)
      : scoreBlackjackHand(dealerVisible);

  return {
    active: !!game.active,
    bet: game.bet || 0,
    deckSize: (game.deck || []).length,
    finished: !!game.finished,
    result: game.result || null,
    playerHand: playerHand.map(cardLabel),
    dealerHand: dealerVisible.map(cardLabel),
    playerTotal,
    dealerTotal,
    canHit: !!game.active && !game.finished && playerTotal < 21,
    canStand: !!game.active && !game.finished,
  };
}

function loadOrCreateProgress(userId, session) {
  const now = new Date();
  return GameProgress.findOneAndUpdate(
    { user: userId },
    { $setOnInsert: { user: userId, createdAt: now, updatedAt: now } },
    { upsert: true, returnDocument: 'after', session, timestamps: false }
  );
}

function settleBlackjack(user, game, outcome, naturalBlackjack = false) {
  let payout = 0;
  if (outcome === 'player') {
    payout = Math.round(game.bet * (naturalBlackjack ? 2.5 : 2));
    user.recordGameOutcome(true);
  } else if (outcome === 'dealer') {
    user.recordGameOutcome(false);
  } else {
    payout = game.bet;
  }

  user.balance += payout;
  game.active = false;
  game.finished = true;
  game.result = outcome;
  return payout;
}

function resolveBlackjackIfNeeded(user, game) {
  const playerNatural = scoreBlackjackHand(game.playerHand) === 21;
  const dealerNatural = scoreBlackjackHand(game.dealerHand) === 21;
  if (playerNatural && dealerNatural) return settleBlackjack(user, game, 'push');
  if (playerNatural) return settleBlackjack(user, game, 'player', true);
  if (dealerNatural) return settleBlackjack(user, game, 'dealer');
  return 0;
}

async function actOnBlackjack(userId, action) {
  const { user, blackjack, payout } = await mongoose.connection.transaction(async (session) => {
    const prog = await loadOrCreateProgress(userId, session);
    const user = await User.findById(userId).session(session);
    if (!user) throw gameError(404, 'User not found');
    const payout = action(user, prog);
    await prog.save({ session });
    if (user.isModified()) await user.save({ session });
    return { user, blackjack: formatBlackjackState(prog), payout };
  });

  if (blackjack.result === 'player') {
    await recordBigWin(user, 'Blackjack win', payout, payout / blackjack.bet);
  }
  return { balance: user.balance, blackjack, payout, winStreak: user.winStreak };
}

function activeBlackjack(prog) {
  if (!prog.blackjack?.active || prog.blackjack.finished) {
    throw gameError(400, 'No active blackjack hand');
  }
  return prog.blackjack;
}

exports.getProgress = async (req, res) => {
  try {
    const prog = await loadOrCreateProgress(req.user.id).lean();

    const spinnerConfigs = Object.fromEntries(Object.entries(SPINNERS).map(
      ([tier, { rewardOptions, weights }]) => [tier, { rewardOptions, weights }]
    ));
    const unlockedGames = (prog.unlockedGames || [])
      .filter((game) => game !== 'click-frenzy' && game !== 'daily-arcade');

    return res.json({
      unlockedGames: [...new Set([...unlockedGames, 'plinko', 'tower', 'puzzles'])],
      blackjack: formatBlackjackState(prog),
      cooldowns: {
        spinner: prog.cooldowns?.spinner?.toISOString() || null,
        spinner12: prog.cooldowns?.spinner12?.toISOString() || null,
        spinnerDaily: prog.cooldowns?.spinnerDaily?.toISOString() || null,
        spinnerWeekly: prog.cooldowns?.spinnerWeekly?.toISOString() || null,
      },
      spinners: spinnerConfigs,
      readySpinners: countReadySpinners(prog.cooldowns),
      rpsStats: {
        wins: prog.rpsWins || 0,
        games: prog.rpsGames || 0,
      },
      puzzleStats: {
        wins: prog.puzzleRushTotal || 0,
        resetAt: prog.puzzleRushResetAt?.toISOString() || null,
      },
      gambling: {
        won: req.user.gamblingWon || 0,
        lost: req.user.gamblingLost || 0,
      },
      plays: {
        minefield: req.user.minefieldPlays || 0,
        spinner: req.user.spinnerPlays || 0,
        casino: req.user.casinoPlays || 0,
        roulette: req.user.roulettePlays || 0,
        coinFlip: req.user.coinFlipPlays || 0,
        slots: req.user.slotsPlays || 0,
        rps: req.user.rpsPlays || 0,
        puzzleRush: prog.puzzleRushTotal || 0,
      },
    });
  } catch (err) {
    console.error('Error fetching game progress:', err);
    return res.status(500).json({ message: 'Failed to load progress' });
  }
};

async function spinTiered(req, res, tier) {
  const { cooldownMs, rewardOptions, weights } = SPINNERS[tier];
  try {
    const userId = req.user.id;
    try {
      await loadOrCreateProgress(userId);
    } catch (error) {
      // A concurrent first spin may have just created the unique progress row.
      if (error.code !== 11000) throw error;
    }
    const result = await mongoose.connection.transaction(async (session) => {
      const now = new Date();
      const nextSpin = new Date(now.getTime() + cooldownMs);
      const field = 'cooldowns.' + tier;
      const claimed = await GameProgress.findOneAndUpdate(
        { user: userId, $or: [{ [field]: null }, { [field]: { $lte: now } }] },
        { $set: { [field]: nextSpin } },
        { session }
      );
      if (!claimed) throw gameError(429, 'Come back later!');

      let roll = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
      const wedgeIndex = weights.findIndex((weight) => (roll -= weight) < 0);
      const baseReward = rewardOptions[wedgeIndex];
      const user = await User.findById(userId).session(session);
      if (!user) throw gameError(404, 'User not found');
      const reward = Math.round(baseReward * rewardMultiplier(user));
      await consumeOneShot(user, ['reward-multiplier'], session);
      user.balance += reward;
      await user.save({ session });
      return {
        reward, baseReward, boostedProfit: reward - baseReward, wedgeIndex,
        options: rewardOptions, tier, nextSpin: nextSpin.toISOString(), balance: user.balance,
      };
    });
    return res.json(result);
  } catch (error) {
    return sendWagerError(res, error, 'Spinner failed');
  }
}

exports.spinSpinner = (req, res) => spinTiered(req, res, 'spinner');
exports.spinSpinner12 = (req, res) => spinTiered(req, res, 'spinner12');
exports.spinSpinnerDaily = (req, res) => spinTiered(req, res, 'spinnerDaily');
exports.spinSpinnerWeekly = (req, res) => spinTiered(req, res, 'spinnerWeekly');

exports.playCasino = async (req, res) => {
  const bet = parseBet(req.body?.betAmount);
  if (!bet) return res.status(400).json({ message: 'Invalid bet amount' });
  try {
    return res.json(await playWager(req.user.id, bet, 'Casino win', async (user, session) => {
      const win = Math.random() < 0.5;
      user.casinoPlays += 1;
      if (win) user.casinoWins += 1;
      return { win, wager: bet, ...await settleBoostedPayout(user, bet, win, 2, session) };
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Casino failed');
  }
};

async function settleBoostedPayout(user, bet, win, multiplier, session) {
  if (!win) return { payout: 0, boostedProfit: 0 };
  const payout = bet * multiplier;
  const boostedProfit = Math.round((payout - bet) * (rewardMultiplier(user) - 1));
  user.balance += payout + boostedProfit;
  await consumeOneShot(user, ['reward-multiplier'], session);
  return { payout: payout + boostedProfit, boostedProfit };
}

exports.playRoulette = async (req, res) => {
  try {
    const { betAmount, color } = req.body || {};
    const bet = parseBet(betAmount);
    if (!bet || !['red', 'black', 'green'].includes(color)) {
      return res.status(400).json({ message: 'Invalid bet or color' });
    }

    return res.json(await playWager(req.user.id, bet, 'Roulette win', async (user, session) => {
      const slot = Math.floor(Math.random() * 37);
      const resultColor = slot === 0 ? 'green' : slot <= 18 ? 'red' : 'black';
      const win = resultColor === color;
      const payout = await settleBoostedPayout(user, bet, win, color === 'green' ? 14 : 2, session);
      return { win, wager: bet, choice: color, result: resultColor, ...payout };
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Roulette failed');
  }
};

exports.playCoinFlip = async (req, res) => {
  try {
    const { betAmount, guess } = req.body || {};
    const bet = parseBet(betAmount);
    if (!bet || !['heads', 'tails'].includes(guess)) {
      return res.status(400).json({ message: 'Invalid bet or guess' });
    }

    return res.json(await playWager(req.user.id, bet, 'Coin Flip win', async (user, session) => {
      const result = Math.random() < 0.5 ? 'heads' : 'tails';
      const win = result === guess;
      const payout = await settleBoostedPayout(user, bet, win, 2, session);
      return { win, wager: bet, guess, result, ...payout };
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Coin Flip failed');
  }
};

const SYMBOLS = [
  '🍒',
  '🍋',
  '🍉',
  '⭐',
  '7️⃣',
  '💎',
  '🔔',
  '🍇',
  '🥝',
  '🎰',
  '💰',
  '🍓',
  '🍊',
  '👑',
  '🃏',
  '🍀',
  '🪙',
  '🛎️',
  '🌈',
  '🔥',
  '💣',
];

const MULTIPLIERS = {
  '7️⃣': 15,
  '💎': 12,
  '👑': 10,
  '⭐': 8,
  '💰': 7,
  '🔔': 6,
  '🎰': 6,
  '🍒': 5,
  '🍉': 4,
  '🍇': 4,
  '🍋': 3,
  '🍊': 3,
  '🍓': 3,
  '🥝': 2,
  '🃏': 2,
  '🍀': 2,
  '🛎️': 1.5,
  '🪙': 1.5,
  '🌈': 1,
  '🔥': 1,
  '💣': 0, // bomb = no payout even on match
};

const SPECIAL_COMBOS = [
  {
    name: 'Jackpot Trio',
    symbols: ['💎', '7️⃣', '⭐'],
    multiplier: 20,
  },
  {
    name: 'Fruit Medley',
    symbols: ['🍒', '🍋', '🍉'],
    multiplier: 5,
  },
  {
    name: 'Berry Bonus',
    symbols: ['🍇', '🍇', '🍒'],
    exact: true,
    multiplier: 4,
  },
  {
    name: 'Double Lucky',
    symbols: ['7️⃣', '7️⃣'],
    matchTwoOnly: true,
    multiplier: 3,
  },
  {
    name: 'Juicy Row',
    symbols: ['🥝', '🍉', '🍇'],
    multiplier: 2.5,
  },
  {
    name: 'Firebomb',
    symbols: ['🔥', '💣', '🔥'],
    exact: true,
    multiplier: 7,
  },
  {
    name: 'Triple Crown',
    symbols: ['👑', '👑', '👑'],
    exact: true,
    multiplier: 25,
  },
  {
    name: 'Triple Jokers',
    symbols: ['🃏', '🃏', '🃏'],
    exact: true,
    multiplier: 10,
  },
];

function matchesCombo(combo, reel) {
  if (combo.exact) {
    return JSON.stringify(reel) === JSON.stringify(combo.symbols);
  }
  const reelCopy = [...reel];
  return combo.symbols.every((sym) => {
    const idx = reelCopy.indexOf(sym);
    if (idx !== -1) {
      reelCopy.splice(idx, 1);
      return true;
    }
    return false;
  });
}

exports.playSlots = async (req, res) => {
  try {
    const userId = req.user.id;
    const { betAmount } = req.body || {};
    const amt = parseBet(betAmount);
    if (!amt) {
      return res.status(400).json({ message: 'Invalid bet amount' });
    }

    const result = await playWager(userId, amt, 'Slots win', async (user, session) => {
      const luckBuffs = getUserBuffs(user, ['slots-luck']);
      let guaranteedWin = false;
      if (luckBuffs.length) {
        const boost = luckBuffs.reduce((sum, buff) => sum + buff.effectValue, 0);
        guaranteedWin = Math.random() < boost / 100;
        await consumeOneShot(user, ['slots-luck'], session);
      }
      user.slotsPlays += 1;

      let reel;
      if (guaranteedWin) {
        const winners = Object.entries(MULTIPLIERS)
          .filter(([, m]) => m > 0)
          .map(([s]) => s);
        const pick = winners[Math.floor(Math.random() * winners.length)];
        reel = [pick, pick, pick];
      } else {
        reel = Array.from({ length: 3 }, () => SYMBOLS[Math.floor(Math.random() * SYMBOLS.length)]);
      }

      const counts = reel.reduce((a, s) => {
        a[s] = (a[s] || 0) + 1;
        return a;
      }, {});
      let win = false,
        payout = 0,
        comboName = null;
      for (let combo of SPECIAL_COMBOS) {
        if (matchesCombo(combo, reel) && (!combo.matchTwoOnly || Object.values(counts).includes(2))) {
          win = true;
          payout = Math.floor(amt * combo.multiplier);
          comboName = combo.name;
          break;
        }
      }
      if (!win) {
        for (let sym in counts) {
          if (counts[sym] === 3) {
            win = true;
            payout = Math.floor(amt * (MULTIPLIERS[sym] || 1));
            break;
          }
        }
      }
      if (!win) {
        for (let sym in counts) {
          if (counts[sym] === 2 && MULTIPLIERS[sym]) {
            win = true;
            payout = Math.floor(amt * ((MULTIPLIERS[sym] || 1) / 2));
            break;
          }
        }
      }

      let boostedProfit = 0;
      if (win) user.slotsWins += 1;
      if (win && payout > 0) {
        const baseProfit = payout - amt;
        boostedProfit = Math.round(baseProfit * (rewardMultiplier(user) - 1));
        user.balance += payout + boostedProfit;
        await consumeOneShot(user, ['reward-multiplier'], session);
      }

      return { reel, win, payout, boostedProfit, combo: comboName, credited: payout + boostedProfit };
    });
    return res.json(result);
  } catch (error) {
    return sendWagerError(res, error, 'Slots failed');
  }
};

exports.getRPSInvites = async (req, res) => {
  try {
    const invites = await RPSChallenge.find(activeRpsInvites(req.user.id))
      .sort({ createdAt: -1, _id: -1 })
      .populate('from', 'username')
      .lean();

    const output = invites.filter((inv) => inv.from).map((inv) => ({
      _id: inv._id,
      inviteId: inv._id,
      fromUsername: inv.from.username,
      buyIn: inv.buyIn,
      expiresAt: new Date(inv.createdAt.getTime() + DAY_MS),
    }));

    return res.json(output);
  } catch (err) {
    console.error('RPS invites error:', err);
    return res.status(500).json({ message: 'Failed to load invites' });
  }
};

function activeRpsInvites(userId) {
  return { to: userId, createdAt: { $gt: new Date(Date.now() - DAY_MS) } };
}

exports.getRPSStats = async (req, res) => {
  try {
    const prog = await GameProgress.findOne({ user: req.user.id }).lean();
    res.json({
      wins: prog?.rpsWins || 0,
      games: prog?.rpsGames || 0,
    });
  } catch (err) {
    console.error('RPS stats error:', err);
    res.status(500).json({ message: 'Something went wrong' });
  }
};

exports.getRPSHistory = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).lean();
    res.json(user.rpsHistory?.slice(-10).reverse() || []);
  } catch (err) {
    console.error('RPS history error:', err);
    res.status(500).json({ message: 'Failed to load history' });
  }
};

exports.getRPSBots = async (req, res) => {
  try {
    return res.json(
      RPS_BOTS.map((bot) => ({
        name: bot.name,
        title: bot.title,
        mood: bot.mood,
        quip: bot.quip,
      }))
    );
  } catch (err) {
    console.error('RPS bots error:', err);
    return res.status(500).json({ message: 'Failed to load bot roster' });
  }
};

function rpsOutcome(pick, otherPick) {
  if (pick === otherPick) return 'draw';
  return RPS_BEATS[pick] === otherPick ? 'win' : 'lose';
}

async function settleRpsPlayer(user, opponent, pick, otherPick, bet, session) {
  const outcome = rpsOutcome(pick, otherPick);
  let payout = 0;
  if (outcome === 'win') {
    payout = Math.round(bet * 2 * rewardMultiplier(user));
    user.balance += payout;
    user.gamblingWon += payout - bet;
    user.rpsWins += 1;
    user.recordGameOutcome(true);
    await consumeOneShot(user, ['reward-multiplier'], session);
  } else if (outcome === 'lose') {
    user.gamblingLost += bet;
    user.recordGameOutcome(false);
  } else {
    user.balance += bet;
  }
  user.rpsPlays += 1;
  user.rpsHistory.push({
    opponent: opponent.name,
    opponentType: opponent.type,
    opponentMood: opponent.mood,
    buyIn: bet,
    yourPick: pick,
    theirPick: otherPick,
    outcome,
  });

  await user.save({ session });
  await GameProgress.updateOne(
    { user: user._id },
    { $inc: { rpsGames: 1, ...(outcome === 'win' ? { rpsWins: 1 } : {}) } },
    { upsert: true, session }
  );
  return payout;
}

async function playRpsBot(userId, bot, bet, userPick) {
  const { user, oppPick, winner, outcome, payout } = await mongoose.connection.transaction(async (session) => {
    const user = await debitUserForBet(userId, bet, session);
    if (!user) throw gameError(400, 'You have insufficient funds');

    const oppPick = getBotChoice(bot, userPick);
    const outcome = rpsOutcome(userPick, oppPick);
    const winner = outcome === 'win' ? userId : outcome === 'lose' ? bot.name : null;
    const payout = await settleRpsPlayer(
      user, { name: bot.name, type: 'bot', mood: bot.mood }, userPick, oppPick, bet, session
    );
    return { user, oppPick, winner, outcome, payout };
  });

  if (payout) await recordBigWin(user, 'RPS win', payout, payout / bet);
  await recordRpsMarketOutcome(
    bot.name,
    outcome === 'draw' ? 'draw' : outcome === 'lose' ? 'win' : 'lose'
  );
  return {
    userPick,
    oppPick,
    winner,
    opponent: bot.name,
    opponentType: 'bot',
    opponentMood: bot.mood,
    quip: bot.quip,
    buyIn: bet,
    payout,
    balance: user.balance,
    winStreak: user.winStreak,
    opponentBalance: null,
  };
}

exports.playRPS = async (req, res) => {
  try {
    const { opponentUsername, opponentType, buyIn, userChoice, inviteId } = req.body || {};
    if (!['rock', 'paper', 'scissors'].includes(userChoice) ||
        (opponentType !== undefined && !['user', 'bot'].includes(opponentType)) ||
        (inviteId != null && !mongoose.isObjectIdOrHexString(inviteId))) {
      return res.status(400).json({ message: 'Invalid parameters' });
    }

    const challengerId = req.user.id;
    let matchId = inviteId;
    if (!matchId) {
      const requestedOpponent = typeof opponentUsername === 'string' ? opponentUsername.trim() : '';
      const buyInAmount = parseBet(buyIn);
      if (!requestedOpponent || !buyInAmount) {
        return res.status(400).json({ message: 'Invalid parameters' });
      }
      const bot = opponentType !== 'user' && findRpsBot(requestedOpponent);
      if (bot) return res.json(await playRpsBot(challengerId, bot, buyInAmount, userChoice));
      if (opponentType === 'bot') return res.status(404).json({ message: 'Bot opponent not found' });

      const opponent = await findRpsOpponent(requestedOpponent);
      if (!opponent) return res.status(400).json({ message: 'Opponent not found' });
      if (opponent.id === challengerId) {
        return res.status(400).json({ message: 'You cannot challenge yourself' });
      }
      const incoming = await RPSChallenge.findOne({ ...activeRpsInvites(challengerId), from: opponent._id })
        .sort({ createdAt: -1, _id: -1 })
        .select('_id');
      if (!incoming) {
        const invite = await RPSChallenge.create({
          from: challengerId, to: opponent._id, buyIn: buyInAmount, choice: userChoice,
        });
        return res.json({
          message: `Challenge sent to ${opponent.username}.`,
          inviteId: invite._id,
          buyIn: invite.buyIn,
          expiresAt: new Date(invite.createdAt.getTime() + DAY_MS),
          balance: req.user.balance,
        });
      }
      if (opponentType === 'user') {
        return res.status(409).json({ message: 'This player already sent you a challenge. Select it to accept the recorded buy-in.' });
      }
      matchId = incoming._id;
    }

    const { user, opp, oppPick, winner, bet, payout } = await mongoose.connection.transaction(async (session) => {
      const match = await RPSChallenge.findOneAndDelete(
        { _id: matchId, ...activeRpsInvites(challengerId) }, { session }
      );
      if (!match) throw gameError(409, 'Challenge already settled or expired');
      const bet = parseBet(match.buyIn);
      if (!bet) throw gameError(400, 'Invalid challenge buy-in');

      const user = await debitUserForBet(challengerId, bet, session);
      if (!user) throw gameError(400, 'You have insufficient funds');
      const opp = await debitUserForBet(match.from, bet, session);
      if (!opp) throw gameError(400, 'Opponent unavailable or has insufficient funds');

      const oppPick = match.choice;
      const outcome = rpsOutcome(userChoice, oppPick);
      const winner = outcome === 'win' ? challengerId : outcome === 'lose' ? opp.id : null;
      const userPayout = await settleRpsPlayer(
        user, { name: opp.username, type: 'user' }, userChoice, oppPick, bet, session
      );
      const opponentPayout = await settleRpsPlayer(
        opp, { name: user.username, type: 'user' }, oppPick, userChoice, bet, session
      );
      return { user, opp, oppPick, winner, bet, payout: userPayout || opponentPayout };
    });

    if (payout) {
      await recordBigWin(winner === challengerId ? user : opp, 'RPS win', payout, payout / bet);
    }
    return res.json({
      userPick: userChoice,
      oppPick,
      winner,
      opponent: opp.username,
      opponentType: 'user',
      buyIn: bet,
      payout: winner === challengerId ? payout : 0,
      balance: user.balance,
      winStreak: user.winStreak,
      opponentBalance: opp.balance,
    });
  } catch (error) {
    return sendWagerError(res, error, 'RPS failed');
  }
};

exports.getBlackjackState = async (req, res) => {
  try {
    const prog = await loadOrCreateProgress(req.user.id);
    res.json({ blackjack: formatBlackjackState(prog) });
  } catch (err) {
    console.error('Blackjack state error:', err);
    res.status(500).json({ message: 'Failed to load blackjack state' });
  }
};

exports.startBlackjack = async (req, res) => {
  try {
    const betAmount = parseBet(req.body?.betAmount);
    if (!betAmount) {
      return res.status(400).json({ message: 'Invalid bet amount' });
    }

    return res.json(await actOnBlackjack(req.user.id, (user, prog) => {
      if (prog.blackjack?.active && !prog.blackjack.finished) {
        throw gameError(400, 'Finish your current hand first');
      }
      if (user.balance < betAmount) throw gameError(400, 'Insufficient funds');

      const deck = createBlackjackDeck();
      prog.blackjack = {
        active: true,
        bet: betAmount,
        playerHand: [deck.pop(), deck.pop()],
        dealerHand: [deck.pop(), deck.pop()],
        deck,
        finished: false,
        result: null,
      };
      user.balance -= betAmount;
      return resolveBlackjackIfNeeded(user, prog.blackjack);
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Failed to start blackjack');
  }
};

exports.hitBlackjack = async (req, res) => {
  try {
    return res.json(await actOnBlackjack(req.user.id, (user, prog) => {
      const game = activeBlackjack(prog);
      game.playerHand.push(game.deck.pop());
      if (scoreBlackjackHand(game.playerHand) > 21) return settleBlackjack(user, game, 'dealer');
      return 0;
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Failed to hit');
  }
};

exports.standBlackjack = async (req, res) => {
  try {
    return res.json(await actOnBlackjack(req.user.id, (user, prog) => {
      const game = activeBlackjack(prog);
      while (scoreBlackjackHand(game.dealerHand) < 17 && game.deck.length > 0) {
        game.dealerHand.push(game.deck.pop());
      }

      const playerTotal = scoreBlackjackHand(game.playerHand);
      const dealerTotal = scoreBlackjackHand(game.dealerHand);
      if (dealerTotal > 21 || playerTotal > dealerTotal) return settleBlackjack(user, game, 'player');
      return settleBlackjack(user, game, playerTotal === dealerTotal ? 'push' : 'dealer');
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Failed to stand');
  }
};

function crashMultiplierAt(elapsedMs) {
  return Math.max(1, Math.floor(Math.exp(CRASH_CURVE_RATE * (elapsedMs / 1000)) * 100) / 100);
}

function generateCrashPoint() {
  const roll = Math.max(0.000001, Math.random());
  return Math.max(1, Math.min(50, Math.floor((0.97 / roll) * 100) / 100));
}

async function settleCrash(round, user, cashedOutAt, settledAt, session) {
  const won = cashedOutAt !== null;
  round.status = won ? 'cashed_out' : 'busted';
  round.cashedOutAt = cashedOutAt;
  round.settledAt = settledAt;
  user.recordGameOutcome(won);

  if (won) {
    const gross = Math.floor(round.betAmount * cashedOutAt * rewardMultiplier(user));
    const { payout, tax } = taxedPayout(gross);
    round.payout = payout;
    round.tax = tax;
    user.balance += payout;
    user.casinoWins += 1;
    user.gamblingWon += Math.max(0, payout - round.betAmount);
    await consumeOneShot(user, ['reward-multiplier'], session);
  } else {
    user.gamblingLost += round.betAmount;
  }

  await user.save({ session });
  await round.save({ session });
}

async function reconcileLiveCrash(round, user, requestedAt, session, { manual = false, target = null } = {}) {
  const serverMult = crashMultiplierAt(requestedAt - round.startedAt);
  const stillRunning = serverMult <= round.crashPoint * CRASH_GRACE;
  const auto = round.autoCashout;
  let cashedOutAt = null;
  if (auto != null && auto <= round.crashPoint && serverMult >= auto) {
    cashedOutAt = auto;
  } else if (stillRunning) {
    if (!manual) throw gameError(409, 'Finish your current crash round first');
    const effectiveTarget = Math.min(Math.max(1.01, target ?? serverMult), serverMult * CRASH_GRACE);
    if (effectiveTarget <= round.crashPoint) cashedOutAt = effectiveTarget;
  }
  await settleCrash(round, user, cashedOutAt, new Date(), session);
}

function crashResult(round, user) {
  return {
    game: 'crash',
    sessionId: round.id,
    won: round.status === 'cashed_out',
    bet: round.betAmount,
    crashPoint: round.crashPoint,
    cashedOutAt: round.cashedOutAt,
    payout: round.payout,
    tax: round.tax,
    balance: user.balance,
    winStreak: user.winStreak,
  };
}

function sendCrashError(res, error) {
  if (!error.status) console.error('Crash error:', error);
  return res.status(error.status || 500).json({ message: error.status ? error.message : 'Crash failed' });
}

exports.startCrash = async (req, res) => {
  const bet = parseBet(req.body?.betAmount);
  const rawTarget = req.body?.autoCashout;
  const autoCashout = rawTarget == null ? null : Number(rawTarget);
  if (!bet || (autoCashout !== null && (!Number.isFinite(autoCashout) || autoCashout < 1.05 || autoCashout > 50))) {
    return res.status(400).json({ message: 'Invalid crash bet or auto-cashout target' });
  }

  try {
    const { result, previousWin } = await mongoose.connection.transaction(async (session) => {
      const now = new Date();
      const previous = await CrashSession.findOne({ user: req.user.id, status: 'active' }).session(session);
      let previousWin = null;
      if (previous) {
        const user = await User.findById(req.user.id).session(session);
        if (!user) throw gameError(404, 'User not found');
        await reconcileLiveCrash(previous, user, now, session);
        if (previous.status === 'cashed_out') previousWin = { round: previous, user };
      }

      // Every successful start writes the user in this transaction. A concurrent start
      // retries with a fresh snapshot and sees the newly created active round.
      const user = await debitUserForBet(req.user.id, bet, session);
      if (!user) return { result: null, previousWin };
      user.casinoPlays += 1;
      await user.save({ session });

      const round = new CrashSession({
        user: user._id,
        betAmount: bet,
        crashPoint: generateCrashPoint(),
        autoCashout,
      });
      await round.save({ session });
      return {
        previousWin,
        result: {
          sessionId: round.id,
          bet,
          autoCashout,
          startedAt: round.startedAt,
          curveRate: CRASH_CURVE_RATE,
          balance: user.balance,
          winStreak: user.winStreak,
        },
      };
    });

    if (previousWin) {
      const { round, user } = previousWin;
      await recordBigWin(user, 'Crash win', round.payout, round.cashedOutAt, 2.5);
    }
    if (!result) return res.status(400).json({ message: 'Insufficient funds' });
    return res.json(result);
  } catch (error) {
    return sendCrashError(res, error);
  }
};

exports.cashOutCrash = async (req, res) => {
  const requestedAt = new Date();
  const { sessionId, clientMultiplier, multiplier } = req.body || {};
  const rawTarget = clientMultiplier ?? multiplier;
  const target = rawTarget == null ? null : Number(rawTarget);
  if (!mongoose.isObjectIdOrHexString(sessionId) || (target !== null && !Number.isFinite(target))) {
    return res.status(400).json({ message: 'Invalid crash session or cashout multiplier' });
  }

  try {
    const { result, user, settled } = await mongoose.connection.transaction(async (session) => {
      const round = await CrashSession.findOne({ _id: sessionId, user: req.user.id }).session(session);
      if (!round) throw gameError(404, 'Crash session not found');
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw gameError(404, 'User not found');

      if (round.status !== 'active') return { result: crashResult(round, user), user, settled: false };

      await reconcileLiveCrash(round, user, requestedAt, session, { manual: true, target });
      return { result: crashResult(round, user), user, settled: true };
    });

    if (settled && result.won) {
      await recordBigWin(user, 'Crash win', result.payout, result.cashedOutAt, 2.5);
    }
    return res.json(result);
  } catch (error) {
    return sendCrashError(res, error);
  }
};

exports.getCrashHistory = async (_req, res) => {
  try {
    const rounds = await CrashSession.find({ status: { $in: ['cashed_out', 'busted'] } })
      .sort({ settledAt: -1 })
      .limit(16)
      .select('crashPoint status cashedOutAt settledAt -_id')
      .lean();
    return res.json(rounds.map(({ status, ...round }) => ({ ...round, won: status === 'cashed_out' })));
  } catch (error) {
    return sendCrashError(res, error);
  }
};

exports.playCrash = async (req, res) => {
  try {
    const bet = parseBet(req.body.betAmount);
    const cashout = Number(req.body.cashoutMultiplier);
    if (!bet || !Number.isFinite(cashout) || cashout < 1.05 || cashout > 25) {
      return res.status(400).json({ message: 'Invalid crash bet or cashout target' });
    }

    const { result, user } = await mongoose.connection.transaction(async (session) => {
      const user = await debitUserForBet(req.user.id, bet, session);
      if (!user) throw gameError(400, 'Insufficient funds');
      user.casinoPlays += 1;
      const crashPoint = generateCrashPoint();
      const round = new CrashSession({ user: user._id, betAmount: bet, crashPoint, autoCashout: cashout });
      await settleCrash(round, user, cashout <= crashPoint ? cashout : null, new Date(), session);
      return { result: crashResult(round, user), user };
    });

    if (result.won) await recordBigWin(user, 'Crash win', result.payout, cashout, 2.5);
    return res.json({ ...result, cashoutMultiplier: cashout });
  } catch (error) {
    return sendCrashError(res, error);
  }
};

exports.crashMultiplierAt = crashMultiplierAt;
exports.countReadySpinners = countReadySpinners;

function roundToCents(amount) {
  return Math.round(amount * 100) / 100;
}

exports.playPlinko = async (req, res) => {
  const { betAmount, risk, rows } = req.body || {};
  const bet = parseBet(betAmount);
  const table = [8, 12, 16].includes(rows) && ['low', 'medium', 'high'].includes(risk)
    ? PLINKO_MULTIPLIERS[rows][risk]
    : null;
  if (!bet || !table) return res.status(400).json({ message: 'Invalid Plinko bet, risk, or rows' });

  const path = Array.from({ length: rows }, () => crypto.randomInt(2));
  const bucket = path.reduce((sum, direction) => sum + direction, 0);
  const multiplier = table[Math.min(bucket, rows - bucket)];
  const gross = roundToCents(bet * multiplier);
  const tax = roundToCents(gross * HOUSE_TAX_RATE);
  const payout = roundToCents(gross - tax);
  const won = payout > bet;

  try {
    const user = await mongoose.connection.transaction(async (session) => {
      const player = await debitUserForBet(req.user.id, bet, session);
      if (!player) throw gameError(400, 'Insufficient funds');
      player.balance += payout;
      player.casinoPlays += 1;
      player.recordGameOutcome(won);
      if (won) {
        player.casinoWins += 1;
        player.gamblingWon += payout - bet;
      } else {
        player.gamblingLost += bet - payout;
      }
      await player.save({ session });
      return player;
    });

    if (won && multiplier >= 5) await recordBigWin(user, 'Plinko win', payout, multiplier, 5);
    return res.json({
      game: 'plinko', risk, rows, path, bucket, multiplier, bet, payout, tax, won,
      balance: user.balance, winStreak: user.winStreak,
    });
  } catch (error) {
    return sendWagerError(res, error, 'Plinko failed');
  }
};

function towerMultiplier(cols, row) {
  return row === 0 ? 1 : roundToCents(0.97 * (cols / (cols - 1)) ** row);
}

function towerState(round) {
  const { currentRow, difficulty, bet } = round;
  const cols = TOWER_COLS[difficulty];
  const currentMultiplier = towerMultiplier(cols, currentRow);
  const nextMultiplier = round.ended || currentRow === TOWER_ROWS
    ? null
    : towerMultiplier(cols, currentRow + 1);
  return {
    sessionId: round.id, difficulty, cols, totalRows: TOWER_ROWS, currentRow, bet,
    currentMultiplier, nextMultiplier,
    potentialReward: roundToCents(bet * currentMultiplier),
    nextPotentialReward: nextMultiplier === null ? 0 : roundToCents(bet * nextMultiplier),
  };
}

function endTower(round) {
  round.ended = true;
  round.endedAt = new Date();
}

async function creditTower(user, round, session) {
  const multiplier = towerMultiplier(TOWER_COLS[round.difficulty], round.currentRow);
  const reward = roundToCents(round.bet * multiplier);
  user.balance += reward;
  user.casinoWins += 1;
  user.gamblingWon += reward - round.bet;
  user.recordGameOutcome(true);
  await user.save({ session });
  return { reward, multiplier };
}

exports.getActiveTower = async (req, res) => {
  try {
    const round = await TowerSession.findOne({ user: req.user.id, ended: false });
    if (!round) return res.json({ active: false });
    return res.json({
      active: true,
      ...towerState(round),
      revealedRows: round.picks.map((col, row) => ({ row, col, traps: round.traps[row] })),
    });
  } catch (error) {
    return sendWagerError(res, error, 'Could not load Tower round');
  }
};

exports.startTower = async (req, res) => {
  const { betAmount, difficulty } = req.body || {};
  const bet = parseBet(betAmount);
  if (!bet || !['easy', 'medium', 'hard'].includes(difficulty)) {
    return res.status(400).json({ message: 'Invalid Tower bet or difficulty' });
  }

  try {
    const result = await mongoose.connection.transaction(async (session) => {
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw gameError(404, 'User not found');
      const previous = await TowerSession.findOne({ user: user._id, ended: false }).session(session);
      const refund = previous?.currentRow === 0 ? previous.bet : 0;
      if (user.balance + refund < bet) throw gameError(400, 'Insufficient funds');
      if (previous) {
        endTower(previous);
        if (previous.currentRow > 0) {
          user.gamblingLost += previous.bet;
          user.recordGameOutcome(false);
        }
        await previous.save({ session });
      }
      const round = new TowerSession({
        user: user._id, difficulty, bet,
        traps: Array.from({ length: TOWER_ROWS }, () => [crypto.randomInt(TOWER_COLS[difficulty])]),
      });
      // Every successful start writes the same user's balance and play count.
      user.balance += refund - bet;
      user.casinoPlays += 1;
      await user.save({ session });
      await round.save({ session });
      return { ...towerState(round), balance: user.balance, winStreak: user.winStreak };
    });
    return res.json(result);
  } catch (error) {
    return sendWagerError(res, error, 'Could not start Tower round');
  }
};

exports.stepTower = async (req, res) => {
  const { sessionId, col, row: expectedRow } = req.body || {};
  if (!mongoose.isObjectIdOrHexString(sessionId) || !Number.isInteger(col) ||
      (expectedRow !== undefined && (!Number.isInteger(expectedRow) || expectedRow < 0 || expectedRow >= TOWER_ROWS))) {
    return res.status(400).json({ message: 'Invalid Tower session, row, or column' });
  }

  try {
    let requestedRow = expectedRow;
    const { result, user, bet } = await mongoose.connection.transaction(async (session) => {
      const round = await TowerSession.findOne({ _id: sessionId, user: req.user.id }).session(session);
      if (!round) throw gameError(404, 'Tower session not found');
      if (round.ended || round.currentRow >= TOWER_ROWS) throw gameError(409, 'Tower round already ended');
      const row = round.currentRow;
      requestedRow ??= row;
      if (requestedRow !== row) throw gameError(409, 'The Tower row has already changed');
      if (col < 0 || col >= TOWER_COLS[round.difficulty]) throw gameError(400, 'Column is outside the board');
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw gameError(404, 'User not found');

      const traps = round.traps[row];
      const exploded = traps.includes(col);
      let payout = 0;
      if (exploded) {
        endTower(round);
        user.recordGameOutcome(false);
        user.gamblingLost += round.bet;
        await user.save({ session });
      } else {
        round.picks.push(col);
        round.currentRow += 1;
        if (round.currentRow === TOWER_ROWS) {
          endTower(round);
          payout = (await creditTower(user, round, session)).reward;
        }
      }
      await round.save({ session });
      const result = {
        ...towerState(round),
        exploded, row, col, traps, autoCashedOut: payout > 0, payout, balance: user.balance,
        winStreak: user.winStreak,
        ...(round.ended ? { allTraps: round.traps } : {}),
      };
      if (exploded) result.potentialReward = 0;
      return { result, user, bet: round.bet };
    });
    if (result.autoCashedOut) await recordBigWin(user, 'Dragon Tower win', result.payout, result.payout / bet);
    return res.json(result);
  } catch (error) {
    return sendWagerError(res, error, 'Could not step on Tower');
  }
};

exports.cashOutTower = async (req, res) => {
  const { sessionId } = req.body || {};
  if (!mongoose.isObjectIdOrHexString(sessionId)) {
    return res.status(400).json({ message: 'Invalid Tower session' });
  }

  try {
    const { result, user } = await mongoose.connection.transaction(async (session) => {
      const round = await TowerSession.findOneAndUpdate(
        { _id: sessionId, user: req.user.id, ended: false, currentRow: { $gt: 0 } },
        { $set: { ended: true, endedAt: new Date() } },
        { returnDocument: 'after', session }
      );
      if (!round) throw gameError(409, 'Tower round already ended or has no safe steps');
      const user = await User.findById(req.user.id).session(session);
      if (!user) throw gameError(404, 'User not found');
      const payout = await creditTower(user, round, session);
      return { result: { ...payout, allTraps: round.traps, balance: user.balance, winStreak: user.winStreak }, user };
    });
    await recordBigWin(user, 'Dragon Tower win', result.reward, result.multiplier);
    return res.json(result);
  } catch (error) {
    return sendWagerError(res, error, 'Could not cash out Tower round');
  }
};

exports.playHigherLower = async (req, res) => {
  try {
    const bet = parseBet(req.body?.betAmount);
    const guess = String(req.body?.guess || '').toLowerCase();
    if (!bet || !['higher', 'lower'].includes(guess)) {
      return res.status(400).json({ message: 'Invalid higher/lower bet' });
    }

    return res.json(await playWager(req.user.id, bet, 'Higher/Lower win', async (user, session) => {
      const current = Math.floor(Math.random() * 13) + 1;
      let next = Math.floor(Math.random() * 13) + 1;
      while (next === current) next = Math.floor(Math.random() * 13) + 1;

      const won = guess === 'higher' ? next > current : next < current;
      const multiplier = 1.75 + Math.abs(next - current) * 0.04;
      const payout = await resolveTaxedWager(user, won, bet * multiplier, session);
      return { game: 'higher-lower', current, next, guess, won, ...payout };
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Higher/lower failed');
  }
};

exports.playDiceDuel = async (req, res) => {
  try {
    const bet = parseBet(req.body?.betAmount);
    const target = Number(req.body?.target);
    if (!bet || !Number.isInteger(target) || target < 2 || target > 12) {
      return res.status(400).json({ message: 'Pick a dice target from 2 to 12' });
    }

    return res.json(await playWager(req.user.id, bet, 'Dice Duel win', async (user, session) => {
      const dice = [Math.floor(Math.random() * 6) + 1, Math.floor(Math.random() * 6) + 1];
      const sum = dice[0] + dice[1];
      const ways = 6 - Math.abs(7 - target);
      const won = sum === target;
      const payout = await resolveTaxedWager(user, won, bet * (36 / ways) * 0.86, session);
      return { game: 'dice-duel', dice, sum, target, won, ...payout };
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Dice duel failed');
  }
};

exports.playBotRace = async (req, res) => {
  try {
    const bet = parseBet(req.body?.betAmount);
    const racer = String(req.body?.racer || '').trim();
    const racers = ['ByteJackal', 'TurboCrane', 'GlassRook', 'EchoLynx', 'VantaDice', 'NeonLatch'];
    if (!bet || !racers.includes(racer)) {
      return res.status(400).json({ message: 'Invalid race pick' });
    }

    return res.json(await playWager(req.user.id, bet, 'Bot Race win', async (user, session) => {
      const results = racers
        .map((name, index) => ({
          name,
          speed: Math.round(60 + Math.random() * 30 + (index % 3) * 3),
          clutch: Math.round(Math.random() * 20),
        }))
        .map((entry) => ({ ...entry, score: entry.speed + entry.clutch + Math.random() * 15 }))
        .sort((a, b) => b.score - a.score);

      const winner = results[0].name;
      const won = winner === racer;
      const payout = await resolveTaxedWager(user, won, bet * 4.8, session);
      return { game: 'bot-race', racer, winner, results, won, ...payout };
    }));
  } catch (error) {
    return sendWagerError(res, error, 'Bot race failed');
  }
};

function puzzleStats(user, progress, dateKey) {
  const byType = Object.fromEntries(Object.keys(puzzles).map((type) => [type, progress?.byType?.[type] || 0]));
  return {
    currentStreak: user.puzzleStreak || 0,
    bestStreak: user.bestPuzzleStreak || 0,
    solvedToday: progress?.dateKey === dateKey ? progress.solvedToday : 0,
    totalSolved: Object.values(byType).reduce((sum, count) => sum + count, 0),
    byType,
  };
}

exports.retiredDailyArcade = (_req, res) =>
  res.status(410).json({ message: 'Daily Arcade has moved to visual puzzles', next: '/api/games/puzzles/next' });

exports.getNextPuzzle = async (req, res) => {
  const { type, difficulty = 'standard' } = req.query || {};
  if (typeof type !== 'string' || !Object.hasOwn(puzzles, type) || !['standard', 'hard'].includes(difficulty)) {
    return res.status(400).json({ message: 'Invalid puzzle type or difficulty' });
  }
  try {
    const { prompt } = puzzles[type].generate(difficulty);
    const reward = PUZZLE_REWARD[difficulty];
    const progress = await VisualPuzzleSession.Stats.findById(req.user.id);
    const { currentStreak, bestStreak, solvedToday } = puzzleStats(req.user, progress, getCairoDateKey());
    const puzzle = await VisualPuzzleSession.create({
      user: req.user.id, type, difficulty, prompt, baseReward: reward,
    });
    res.set('Cache-Control', 'private, no-store');
    return res.json({
      puzzleId: puzzle.id, type, difficulty, prompt, reward,
      streak: { current: currentStreak, best: bestStreak, solvedToday },
    });
  } catch (error) {
    return sendWagerError(res, error, 'Could not generate puzzle');
  }
};

exports.solvePuzzle = async (req, res) => {
  const { puzzleId, solution } = req.body || {};
  if (!mongoose.isObjectIdOrHexString(puzzleId)) {
    return res.status(400).json({ message: 'Invalid puzzle ID' });
  }
  try {
    const result = await mongoose.connection.transaction(async (session) => {
      const now = new Date();
      const filter = { _id: puzzleId, user: req.user.id, expiresAt: { $gt: now } };
      const puzzle = await VisualPuzzleSession.findOne(filter).session(session);
      if (!puzzle) throw gameError(404, 'Puzzle not found or expired');
      if (puzzle.solved) throw gameError(409, 'Puzzle already solved');

      const { valid, conflicts } = puzzles[puzzle.type].validate(puzzle.prompt, solution);
      if (!valid) return { valid, message: 'The board does not satisfy the puzzle rules yet', conflicts };

      const claim = await VisualPuzzleSession.updateOne(
        { ...filter, solved: false }, { $set: { solved: true } }, { session }
      );
      if (!claim.modifiedCount) throw gameError(409, 'Puzzle already solved');

      const user = await User.findById(req.user.id).session(session);
      if (!user) throw gameError(404, 'User not found');
      const Stats = VisualPuzzleSession.Stats;
      const progress = await Stats.findById(req.user.id).session(session) || new Stats({ _id: req.user.id });
      const dateKey = getCairoDateKey(now);
      if (progress.dateKey !== dateKey) {
        progress.dateKey = dateKey;
        progress.solvedToday = 0;
      }
      progress.solvedToday += 1;
      progress.byType[puzzle.type] += 1;
      const streak = (user.puzzleStreak || 0) + 1;
      const streakBonus = 1 + Math.min(streak - 1, 10) * 0.03;
      const dailyScale = 0.2 + 0.8 / (1 + Math.max(progress.solvedToday - 15, 0) / 15);
      const reward = Math.round(puzzle.baseReward * streakBonus * dailyScale);

      user.puzzleStreak = streak;
      user.bestPuzzleStreak = Math.max(user.bestPuzzleStreak || 0, streak);
      user.puzzleSolves += 1;
      user.balance += reward;
      // This write serializes solves for different puzzle IDs owned by the same user.
      await user.save({ session });
      await progress.save({ session });
      return { valid: true, reward, streak, balance: user.balance };
    });
    return res.json(result);
  } catch (error) {
    return sendWagerError(res, error, 'Could not solve puzzle');
  }
};

exports.getPuzzleStats = async (req, res) => {
  try {
    const progress = await VisualPuzzleSession.Stats.findById(req.user.id);
    return res.json(puzzleStats(req.user, progress, getCairoDateKey()));
  } catch (error) {
    return sendWagerError(res, error, 'Could not load puzzle stats');
  }
};

function resetPuzzleRushForDay(progress, now, dateKey) {
  if (progress.puzzleRushResetAt && getCairoDateKey(progress.puzzleRushResetAt) >= dateKey) {
    return false;
  }
  progress.puzzleRushResetAt = now;
  progress.puzzleRushTotal = 0;
  progress.puzzleRushSolved = [];
  return true;
}

exports.getPuzzleRush = async (req, res) => {
  try {
    const now = new Date();
    const today = getCairoDateKey(now);
    const RushBoard = VisualPuzzleSession.RushBoard;
    let daily = await RushBoard.findById(today).lean();

    if (!daily) {
      const puzzles = [generateMatch3(), generateSliding(), generateMemory(), generateNQueens()];
      try {
        daily = await RushBoard.findOneAndUpdate(
          { _id: today }, { $setOnInsert: { puzzles } }, { upsert: true, returnDocument: 'after' }
        ).lean();
      } catch (error) {
        if (error.code !== 11000) throw error;
        daily = await RushBoard.findById(today).lean();
      }
    }

    const prog = await mongoose.connection.transaction(async (session) => {
      const progress = await loadOrCreateProgress(req.user.id, session);
      if (resetPuzzleRushForDay(progress, now, today)) await progress.save({ session });
      return progress;
    });

    return res.json({
      puzzles: daily.puzzles.map(publicPuzzle),
      wins: prog.puzzleRushTotal,
      solved: prog.puzzleRushSolved,
      resetAt: prog.puzzleRushResetAt.toISOString(),
      streak: prog.puzzleRushStreak || { current: 0, best: 0, lastReward: 0 },
    });
  } catch (err) {
    console.error('PuzzleRush GET error:', err);
    return res.status(500).json({ message: 'Something went wrong' });
  }
};

exports.playPuzzleRush = async (req, res) => {
  try {
    const { puzzleId, answer } = req.body;
    const now = new Date();
    const today = getCairoDateKey(now);

    const daily = await VisualPuzzleSession.RushBoard.findById(today).lean();
    if (!daily) {
      return res.status(404).json({ message: 'Daily puzzles are not available for this Cairo day' });
    }
    const puzzle = daily.puzzles.find((p) => p.id === puzzleId);
    if (!puzzle) {
      return res.status(404).json({ message: 'Puzzle not found' });
    }

    let correct = false;

    if (puzzle.type === 'match-3') {
      const result = validateMatch3Moves(puzzle, answer?.moves);
      if (!result.correct && result.message) {
        return res.status(400).json({ message: result.message });
      }
      correct = result.correct;
    } else if (puzzle.type === 'sliding') {
      const finalBoard = applySlidingMoves(puzzle.question.board, answer?.moves);
      correct =
        JSON.stringify(finalBoard) ===
        JSON.stringify([
          [1, 2, 3],
          [4, 5, 6],
          [7, 8, 0],
        ]);
    } else if (puzzle.type === 'memory') {
      correct = validateMemoryPairs(puzzle.question.board, answer?.pairs);
    } else if (puzzle.type === 'n-queens') {
      const queens = answer.positions;
      const regions = puzzle.question.regions;
      const N = 8;
      if (!Array.isArray(queens) || queens.length !== N) {
        return res.status(400).json({ message: 'Must place exactly 8 queens.' });
      }
      const rowSet = new Set(),
        colSet = new Set(),
        regionSet = new Set();
      for (const [r, c] of queens) {
        if (r < 0 || r >= N || c < 0 || c >= N) {
          return res.status(400).json({ message: `Invalid queen position: (${r}, ${c})` });
        }
        if (rowSet.has(r))
          return res.status(400).json({ message: `More than one queen in row ${r + 1}` });
        if (colSet.has(c))
          return res.status(400).json({ message: `More than one queen in column ${c + 1}` });
        for (const [r2, c2] of queens) {
          if ((r !== r2 || c !== c2) && Math.abs(r - r2) === 1 && Math.abs(c - c2) === 1) {
            return res.status(400).json({
              message: `Diagonal conflict between (${r + 1},${c + 1}) and (${r2 + 1},${c2 + 1})`,
            });
          }
        }
        const reg = regions[r]?.[c];
        if (reg != null && regionSet.has(reg)) {
          return res.status(400).json({ message: `More than one queen in region ${reg + 1}` });
        }
        rowSet.add(r);
        colSet.add(c);
        if (reg != null) regionSet.add(reg);
      }
      if (rowSet.size === N && colSet.size === N && regionSet.size === N) {
        correct = true;
      }
    } else {
      return res.status(400).json({ message: 'Unsupported puzzle type' });
    }

    if (!correct) {
      return res.status(400).json({ message: 'Incorrect solution' });
    }

    const baseReward = puzzle.type === 'logic-grid' ? 2000 : 250;
    const session = await mongoose.startSession();
    let reward;
    let streakUpdate;
    let updatedProg;
    let userDoc;
    try {
      await session.withTransaction(async () => {
        const currentProg = await loadOrCreateProgress(req.user.id, session);
        if (currentProg.puzzleRushResetAt && getCairoDateKey(currentProg.puzzleRushResetAt) > today) {
          throw gameError(409, 'The Cairo day has changed. Load today?s puzzles.');
        }
        resetPuzzleRushForDay(currentProg, now, today);
        if (currentProg.puzzleRushSolved.includes(puzzleId)) {
          throw gameError(409, 'You already solved that puzzle today');
        }

        const firstSolveToday = currentProg.puzzleRushSolved.length === 0;
        streakUpdate = firstSolveToday
          ? nextPuzzleStreak(currentProg.puzzleRushStreak, today)
          : { ...(currentProg.puzzleRushStreak || {}), bonus: 0 };
        reward = baseReward + (streakUpdate.bonus || 0);

        currentProg.puzzleRushTotal += 1;
        currentProg.puzzleRushSolved.push(puzzleId);
        if (firstSolveToday) {
          currentProg.puzzleRushStreak = {
            current: streakUpdate.current,
            best: streakUpdate.best,
            lastSolvedDate: streakUpdate.lastSolvedDate,
            lastReward: streakUpdate.lastReward,
          };
        }
        await currentProg.save({ session });
        userDoc = await User.findByIdAndUpdate(
          req.user.id,
          { $inc: { balance: reward, puzzleSolves: 1 } },
          { returnDocument: 'after', session }
        );
        updatedProg = currentProg.toObject();
      });
    } finally {
      await session.endSession();
    }
    return res.json({
      reward,
      baseReward,
      streakBonus: streakUpdate.bonus || 0,
      streak: updatedProg.puzzleRushStreak || { current: 0, best: 0, lastReward: 0 },
      wins: updatedProg.puzzleRushTotal,
      solved: updatedProg.puzzleRushSolved,
      resetAt: updatedProg.puzzleRushResetAt.toISOString(),
      balance: userDoc.balance,
    });
  } catch (err) {
    console.error('PuzzleRush POST error:', err);
    return res
      .status(err.status || 500)
      .json({ message: err.status ? err.message : 'Something went wrong' });
  }
};

exports.getLeaderboard = async (req, res) => {
  try {
    const [topRps, topPuzzle] = await Promise.all([
      GameProgress.find().sort({ rpsWins: -1 }).limit(10).populate('user', 'username').lean(),
      GameProgress.find()
        .sort({ puzzleRushTotal: -1 })
        .limit(10)
        .populate('user', 'username')
        .lean(),
    ]);

    return res.json({
      rps: topRps
        .filter((p) => p.user && p.user.username)
        .map((p) => ({
          username: p.user.username,
          wins: p.rpsWins,
          games: p.rpsGames,
        })),
      puzzleRush: topPuzzle
        .filter((p) => p.user && p.user.username)
        .map((p) => ({
          username: p.user.username,
          wins: p.puzzleRushTotal,
        })),
    });
  } catch (err) {
    console.error('Leaderboard error:', err);
    return res.status(500).json({ message: 'Something went wrong' });
  }
};

exports.__test = {
  MATCH3_TARGET,
  findMatch3Cells,
  generateDeterministicMatch3Board,
  hasMatch3Move,
  nextPuzzleStreak,
  resolveMatch3,
  swapMatch3,
  validateMatch3Moves,
};
