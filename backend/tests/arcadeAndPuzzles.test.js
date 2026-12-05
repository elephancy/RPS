const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const mongoose = require('mongoose');
const User = require('../models/User');
const GameProgress = require('../models/GameProgress');
const ActivityFeed = require('../models/ActivityFeed');
const CrashSession = require('../models/CrashSession');
const MinefieldSession = require('../models/MinefieldSession');
const TowerSession = require('../models/TowerSession');
const VisualPuzzleSession = require('../models/VisualPuzzleSession');
const RPSChallenge = require('../models/RPSChallenge');
const { authenticate } = require('../middleware/auth');
const game = require('../controllers/gameController');
const minefield = require('../controllers/minefieldController');
const gameRoutes = require('../routes/games');
const minefieldRoutes = require('../routes/minefield');
const { puzzles } = require('../utils/visualPuzzles');
const { getCairoDateKey, getPreviousCairoDateKey } = require('../utils/cairoTime');

function player(fields = {}) {
  return new User({ username: 'arcade-player', balance: 1000, ...fields });
}

async function call(handler, user, body = {}, query = {}) {
  const res = {
    statusCode: 200,
    headers: {},
    status(code) { this.statusCode = code; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.body = value; return this; },
  };
  await handler({ user, body, query }, res);
  return res;
}

function useTransaction(t) {
  const token = { withTransaction: (work) => work(), endSession: async () => {} };
  t.mock.method(mongoose.connection, 'transaction', (work) => work(token));
  t.mock.method(mongoose, 'startSession', async () => token);
  return token;
}

function usePlayer(t, user, token) {
  t.mock.method(User, 'findById', (id) => ({
    session: async (session) => {
      assert.equal(String(id), user.id);
      assert.equal(session, token);
      return user;
    },
  }));
  return t.mock.method(user, 'save', async ({ session }) => {
    assert.equal(session, token);
    return user;
  });
}

function useDebit(t, users, token) {
  return t.mock.method(User, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(options.session, token);
    assert.equal(options.returnDocument, 'after');
    const user = users.find((entry) => entry.id === String(filter._id));
    const wager = filter.balance.$gte;
    assert.deepEqual(update, { $inc: { balance: -wager } });
    if (!user || user.balance < wager) return null;
    user.balance -= wager;
    return user;
  });
}

function routeHandler(router, method, path) {
  const route = router.stack.find((layer) => layer.route?.path === path && layer.route.methods[method]);
  assert.ok(route, method + ' ' + path);
  assert.equal(route.route.stack[0].handle, authenticate);
  return route.route.stack.at(-1).handle;
}

test('Plinko pays the binomial bucket inside the wager transaction and records a 5x win once', async (t) => {
  const user = player();
  const token = useTransaction(t);
  const save = usePlayer(t, user, token);
  const debit = useDebit(t, [user], token);
  const feed = t.mock.method(ActivityFeed, 'create', async () => {
    assert.equal(save.mock.callCount(), 1);
  });
  const bits = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0];
  const random = t.mock.method(crypto, 'randomInt', (bound) => {
    assert.equal(bound, 2);
    return bits[random.mock.callCount()];
  });
  const play = routeHandler(gameRoutes, 'post', '/plinko');
  const result = await call(play, user, { betAmount: 100, risk: 'medium', rows: 12 });
  assert.deepEqual(result.body, {
    game: 'plinko', risk: 'medium', rows: 12, path: bits, bucket: 1, multiplier: 5,
    bet: 100, payout: 490, tax: 10, won: true, balance: 1390, winStreak: 1,
  });
  assert.equal(user.gamblingWon, 390);
  assert.equal(user.casinoWins, 1);
  assert.equal(feed.mock.callCount(), 1);
  assert.equal(feed.mock.calls[0].arguments[0].multiplier, 5);
  assert.equal(debit.mock.callCount(), 1);

  const denied = await call(play, user, { betAmount: 2000, risk: 'medium', rows: 12 });
  assert.equal(denied.statusCode, 400);
  assert.equal(save.mock.callCount(), 1);
  assert.equal(feed.mock.callCount(), 1);
});

test('all nine Plinko tables are symmetric and return about 97% after tax', async (t) => {
  const user = player({ balance: 1e9 });
  const token = useTransaction(t);
  usePlayer(t, user, token);
  useDebit(t, [user], token);
  t.mock.method(ActivityFeed, 'create', async () => {});
  let path = [];
  t.mock.method(crypto, 'randomInt', () => path.shift());
  const tables = {};
  for (const rows of [8, 12, 16]) {
    for (const risk of ['low', 'medium', 'high']) {
      const multipliers = [];
      let rtp = 0;
      let combinations = 1;
      for (let bucket = 0; bucket <= rows; bucket++) {
        path = Array.from({ length: rows }, (_, i) => Number(i < bucket));
        const res = await call(game.playPlinko, user, { betAmount: 10000, risk, rows });
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.bucket, bucket);
        assert.equal(res.body.path.reduce((sum, bit) => sum + bit, 0), bucket);
        rtp += (combinations / 2 ** rows) * (res.body.payout / res.body.bet);
        combinations *= (rows - bucket) / (bucket + 1);
        multipliers.push(res.body.multiplier);
      }
      assert.deepEqual(multipliers, multipliers.slice().reverse());
      assert.ok(Math.abs(rtp - 0.97) < 0.003, risk + ' ' + rows + ' RTP ' + rtp);
      tables[risk + rows] = multipliers;
    }
  }
  assert.equal(tables.low8[0], 5.6);
  assert.equal(Math.min(...tables.low8), 0.5);
  assert.equal(tables.medium12[0], 18);
  assert.deepEqual(tables.high16.slice(0, 2), [110, 50]);
  assert.equal(tables.high16[8], 0.2);
});

test('wager handlers reject non-integral, non-finite, and coerced input before settlement', async (t) => {
  const user = player();
  const attempt = t.mock.method(mongoose.connection, 'transaction', async () => assert.fail('Started an invalid wager'));
  const body = { color: 'red', guess: 'heads', risk: 'low', rows: 8, difficulty: 'easy' };
  for (const handler of [
    game.playCasino, game.playSlots, game.playRoulette, game.playCoinFlip, game.startBlackjack,
    game.playHigherLower, game.playDiceDuel, game.playBotRace, game.playPlinko, game.startTower,
  ]) {
    for (const betAmount of [0, -1, null, 1.5, NaN, Infinity, 100001, true, [10], '12coins', '1.2']) {
      assert.equal((await call(handler, user, { ...body, betAmount })).statusCode, 400);
    }
  }
  assert.equal(attempt.mock.callCount(), 0);
});

test('a winning slots result increments slotsWins', async (t) => {
  const user = player();
  const token = useTransaction(t);
  usePlayer(t, user, token);
  useDebit(t, [user], token);
  t.mock.method(Math, 'random', () => 0);
  t.mock.method(ActivityFeed, 'create', async () => {});
  const res = await call(game.playSlots, user, { betAmount: 50 });
  assert.equal(res.body.win, true);
  assert.equal(user.slotsWins, 1);
  assert.equal(user.slotsPlays, 1);
});

test('Tower refunds an untouched round, resumes safe picks, forfeits, busts, and pays only once', async (t) => {
  const user = player({ balance: 100, winStreak: 2, bestWinStreak: 2 });
  const token = useTransaction(t);
  usePlayer(t, user, token);
  t.mock.method(crypto, 'randomInt', () => 0);
  t.mock.method(ActivityFeed, 'create', async () => {});
  const rounds = [];
  t.mock.method(TowerSession.prototype, 'save', async function ({ session }) {
    assert.equal(session, token);
    if (!rounds.includes(this)) rounds.push(this);
    return this;
  });
  function find(filter) {
    assert.equal(String(filter.user), user.id);
    return rounds.find((round) => (!filter._id || round.id === String(filter._id)) &&
      (filter.ended === undefined || round.ended === filter.ended));
  }
  t.mock.method(TowerSession, 'findOne', (filter) => ({
    then: (resolve) => resolve(find(filter)),
    session: async (session) => {
      assert.equal(session, token);
      return find(filter);
    },
  }));
  t.mock.method(TowerSession, 'findOneAndUpdate', async (filter, { $set }, options) => {
    assert.equal(options.session, token);
    assert.equal(filter.ended, false);
    assert.deepEqual(filter.currentRow, { $gt: 0 });
    const round = find(filter);
    if (!round || round.currentRow === 0) return null;
    Object.assign(round, $set);
    return round;
  });

  const active = routeHandler(gameRoutes, 'get', '/tower/active');
  assert.deepEqual((await call(active, user)).body, { active: false });
  const start = (betAmount, difficulty = 'hard') => call(game.startTower, user, { betAmount, difficulty });
  const first = (await start(100)).body;
  assert.equal(first.balance, 0);
  assert.equal(first.nextMultiplier, 1.94);
  assert.equal(first.nextPotentialReward, 194);
  assert.equal(first.traps, undefined);
  const second = (await start(60)).body;
  assert.equal(second.balance, 40);
  assert.ok(rounds[0].endedAt instanceof Date);
  assert.equal(user.winStreak, 2);
  assert.equal((await call(game.cashOutTower, user, second)).statusCode, 409);
  assert.equal((await call(game.stepTower, user, { sessionId: second.sessionId, col: 2 })).statusCode, 400);

  const step = (round, col) => call(game.stepTower, user, { sessionId: round.sessionId, col });
  const safe = (await step(second, 1)).body;
  assert.deepEqual(safe.traps, [0]);
  assert.equal(safe.currentRow, 1);
  assert.equal(safe.currentMultiplier, 1.94);
  assert.equal(safe.nextMultiplier, 3.88);
  assert.equal(safe.allTraps, undefined);
  const stale = await call(game.stepTower, user, { sessionId: second.sessionId, row: 0, col: 0 });
  assert.equal(stale.statusCode, 409);
  assert.equal(rounds[1].ended, false);
  const resumed = (await call(active, user)).body;
  assert.deepEqual(resumed.revealedRows, [{ row: 0, col: 1, traps: [0] }]);
  assert.equal(resumed.currentRow, 1);
  assert.equal((await start(41)).statusCode, 400);
  assert.equal(rounds[1].ended, false);

  const third = (await start(10, 'medium')).body;
  assert.equal(third.balance, 30);
  assert.equal(user.gamblingLost, 60);
  assert.equal(user.winStreak, 0);
  const bust = (await step(third, 0)).body;
  assert.equal(bust.exploded, true);
  assert.equal(bust.allTraps.length, 8);
  assert.equal(bust.potentialReward, 0);
  assert.ok(rounds[2].endedAt);

  const fourth = (await start(10)).body;
  await step(fourth, 1);
  const attempts = await Promise.all(Array.from({ length: 3 }, () => call(game.cashOutTower, user, fourth)));
  assert.deepEqual(attempts.map((res) => res.statusCode).sort(), [200, 409, 409]);
  assert.equal(attempts.find((res) => res.statusCode === 200).body.reward, 19.4);
  assert.equal(user.balance, 39.4);

  const top = (await start(10)).body;
  for (let row = 0; row < 8; row++) {
    const { body } = await step(top, 1);
    assert.equal(body.currentRow, row + 1);
    assert.equal(body.autoCashedOut, row === 7);
    if (row === 7) {
      assert.equal(body.currentMultiplier, 248.32);
      assert.equal(body.payout, 2483.2);
      assert.equal(body.allTraps.length, 8);
      assert.equal(body.nextMultiplier, null);
    }
  }
  assert.equal((await call(game.cashOutTower, user, top)).statusCode, 409);
  assert.deepEqual((await call(active, user)).body, { active: false });
});

test('all spinner tiers claim cooldown before credit and return the exact boosted wedge', async (t) => {
  const user = player({ activeEffects: [{ effectType: 'reward-multiplier', effectValue: 1.5, consumable: false }] });
  const token = useTransaction(t);
  usePlayer(t, user, token);
  const cooldowns = {};
  const claims = [];
  t.mock.method(GameProgress, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(filter.user, user.id);
    if (options.upsert) return { cooldowns };
    assert.equal(options.session, token);
    const [field, nextSpin] = Object.entries(update.$set)[0];
    const now = filter.$or[1][field].$lte;
    assert.equal(filter.$or[0][field], null);
    if (cooldowns[field] > now) return null;
    cooldowns[field] = nextSpin;
    claims.push(field);
    return {};
  });
  t.mock.method(User, 'findById', () => ({
    session: async (session) => {
      assert.equal(session, token);
      assert.ok(claims.length);
      return user;
    },
  }));
  t.mock.method(Math, 'random', () => 0.999);
  for (const [tier, baseReward, hours] of [
    ['spinner', 200, 1], ['spinner12', 1200, 12],
    ['spinnerDaily', 4000, 24], ['spinnerWeekly', 10000, 168],
  ]) {
    const spin = routeHandler(gameRoutes, 'post', '/' + tier);
    const balanceBefore = user.balance;
    const now = Date.now();
    const attempts = await Promise.all([call(spin, user), call(spin, user), call(spin, user)]);
    assert.deepEqual(attempts.map((res) => res.statusCode).sort(), [200, 429, 429]);
    const { body } = attempts.find((res) => res.statusCode === 200);
    assert.equal(claims.at(-1), 'cooldowns.' + tier);
    assert.equal(body.options[body.wedgeIndex], baseReward);
    assert.equal(body.baseReward, baseReward);
    assert.equal(body.tier, tier);
    assert.equal(body.reward, baseReward * 1.5);
    assert.equal(body.boostedProfit, baseReward / 2);
    assert.equal(body.balance, balanceBefore + body.reward);
    assert.ok(Math.abs(Date.parse(body.nextSpin) - now - hours * 3600000) < 1000);
  }
  assert.equal(claims.length, 4);
});

test('starting Crash settles an earned abandoned auto-cashout and cashout retry cannot pay it again', async (t) => {
  const user = player();
  const token = useTransaction(t);
  usePlayer(t, user, token);
  useDebit(t, [user], token);
  const feed = t.mock.method(ActivityFeed, 'create', async () => {});
  t.mock.method(Math, 'random', () => 0.1);
  const rounds = [];
  t.mock.method(CrashSession.prototype, 'save', async function ({ session }) {
    assert.equal(session, token);
    if (!rounds.includes(this)) rounds.push(this);
    return this;
  });
  t.mock.method(CrashSession, 'findOne', (filter) => ({
    session: async () => rounds.find((round) =>
      filter.status ? round.status === filter.status : round.id === filter._id),
  }));

  const original = await call(game.startCrash, user, { betAmount: 100, autoCashout: 2.5 });
  rounds[0].startedAt = new Date(Date.now() - 60000);
  const next = await call(game.startCrash, user, { betAmount: 50 });
  assert.equal(next.body.balance, 1095);
  assert.equal(rounds[0].status, 'cashed_out');
  assert.equal(rounds[0].cashedOutAt, 2.5);
  assert.equal(user.winStreak, 1);
  const retry = await call(game.cashOutCrash, user, { sessionId: original.body.sessionId });
  assert.equal(retry.body.payout, 245);
  assert.equal(retry.body.balance, 1095);
  assert.equal(feed.mock.callCount(), 1);
});

test('Minefield resumes shielded mines without counting them as safe or exposing the remaining mines', async (t) => {
  const user = player();
  const token = useTransaction(t);
  usePlayer(t, user, token);
  const board = new MinefieldSession({
    user: user.id, rows: 3, cols: 3, mines: [0, 1], originalMines: 2, extraSafeClicks: 1, betAmount: 100,
  });
  t.mock.method(board, 'save', async ({ session }) => {
    assert.equal(session, token);
    return board;
  });
  t.mock.method(MinefieldSession, 'findOne', (filter) => ({
    then: (resolve) => resolve(board.ended === filter.ended ? board : null),
    session: async () => board,
  }));
  t.mock.method(MinefieldSession, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(options.session, token);
    assert.equal(filter.ended, false);
    Object.assign(board, update.$set);
    return board;
  });
  t.mock.method(ActivityFeed, 'create', async () => {});

  const active = routeHandler(minefieldRoutes, 'get', '/active');
  const reveal = (cellIndex) => call(minefield.revealCell, user, { sessionId: board.id, cellIndex });
  const initial = (await call(active, user)).body;
  assert.equal(initial.nextMultiplier, 1.17);
  const shield = (await reveal(0)).body;
  assert.equal(shield.exploded, false);
  assert.equal(shield.safeCount, 0);
  assert.equal(shield.currentMultiplier, 1);
  assert.equal(shield.nextMultiplier, 1.09);
  assert.deepEqual(board.shieldedMines, [0]);
  assert.equal(board.safeCount, 0);
  assert.equal(board.extraSafeClicks, 0);
  board.shieldedMines = []; // A saved round from before the new field.
  board.safeCount = 1;
  const resumed = (await call(active, user)).body;
  assert.equal(resumed.active, true);
  assert.equal(String(resumed.sessionId), board.id);
  assert.equal(resumed.betAmount, 100);
  assert.equal(resumed.minesCount, 2);
  assert.equal(resumed.mines, undefined);
  assert.equal(resumed.safeCount, 0);
  assert.deepEqual(resumed.shieldedMines, [0]);
  assert.deepEqual(resumed.revealedCells, [0]);
  assert.equal(resumed.nextPotentialReward, 108);

  for (let cell = 2; cell <= 8; cell++) {
    const res = (await reveal(cell)).body;
    assert.equal(res.safeCount, cell - 1);
    assert.equal(res.cleared, cell === 8);
    assert.equal(res.nextMultiplier === null, cell === 8);
  }
  const finalBoard = (await call(active, user)).body;
  const payout = await call(minefield.cashOut, user, { sessionId: board.id });
  assert.equal(payout.body.reward, finalBoard.potentialReward);
  assert.ok(board.endedAt);
  assert.deepEqual((await call(active, user)).body, { active: false });
});

test('Minefield caps stacked shields so at least two mines can still explode', async t => {
  const user = player({ activeEffects: [
    { effectType: 'extra-safe-click', effectValue: 50 },
    { effectType: 'extra-safe-click', effectValue: 50 },
    { effectType: 'mine-reduction', effectValue: 1 },
    { effectType: 'reward-multiplier', effectValue: 2, consumable: false },
  ] });
  const token = useTransaction(t);
  t.mock.method(User, 'findById', () => ({ populate() { return this; }, session: async () => user }));
  t.mock.method(user, 'save', async () => user);
  t.mock.method(MinefieldSession, 'findOne', () => ({ session: async () => null }));
  t.mock.method(MinefieldSession, 'createNew', ({ mines, ...board }, { session }) => {
    assert.equal(session, token);
    return new MinefieldSession({ ...board, mines: Array.from({ length: mines }, (_, i) => i) });
  });
  const result = await call(minefield.startRound, user, { rows: 3, cols: 3, mines: 3, betAmount: 10 });
  assert.equal(result.statusCode, 200);
  assert.equal(result.body.minesCount, 8);
  assert.equal(result.body.extraSafeClicks, 6);
  assert.equal(result.body.balance, 990);
  assert.deepEqual(user.activeEffects.map(effect => effect.effectType), ['reward-multiplier']);
});

test('RPS lists only active invites, skips deleted players, and settles an explicit invite at its recorded buy-in', async (t) => {
  const user = player();
  const challenger = player({ username: 'challenger' });
  const token = useTransaction(t);
  usePlayer(t, user, token);
  t.mock.method(challenger, 'save', async () => challenger);
  const debit = useDebit(t, [user, challenger], token);
  t.mock.method(GameProgress, 'updateOne', async () => {});
  const invite = {
    _id: new mongoose.Types.ObjectId(), from: challenger, buyIn: 45, choice: 'rock',
    createdAt: new Date(Date.now() - 23 * 3600000),
  };
  t.mock.method(RPSChallenge, 'find', (filter) => {
    assert.equal(filter.to, user.id);
    assert.ok(invite.createdAt > filter.createdAt.$gt);
    assert.ok(Date.now() - filter.createdAt.$gt - 24 * 3600000 < 1000);
    return { sort() { return this; }, populate() { return this; }, lean: async () => [invite, { from: null }] };
  });
  const list = (await call(game.getRPSInvites, user)).body;
  assert.equal(list.length, 1);
  assert.equal(list[0].inviteId, invite._id);
  assert.equal(list[0].expiresAt - invite.createdAt, 24 * 3600000);

  t.mock.method(User, 'findOne', async () => challenger);
  t.mock.method(RPSChallenge, 'findOne', () => ({ sort() { return this; }, select: async () => invite }));
  const implicit = await call(game.playRPS, user, { opponentUsername: 'ByteJackal', opponentType: 'user', buyIn: 1, userChoice: 'paper' });
  assert.equal(implicit.statusCode, 409);
  assert.equal(debit.mock.callCount(), 0);

  let consumed = false;
  t.mock.method(RPSChallenge, 'findOneAndDelete', async (filter, options) => {
    assert.equal(options.session, token);
    assert.equal(filter.to, user.id);
    assert.equal(filter._id, invite._id);
    assert.ok(invite.createdAt > filter.createdAt.$gt);
    if (consumed) return null;
    consumed = true;
    return { ...invite, from: challenger._id };
  });
  const accept = { inviteId: invite._id, buyIn: 1, userChoice: 'paper' };
  const settled = await call(game.playRPS, user, accept);
  assert.equal(settled.body.buyIn, 45);
  assert.equal(settled.body.balance, 1045);
  assert.equal(settled.body.opponentBalance, 955);
  assert.equal(settled.body.payout, 90);
  assert.equal(settled.body.winStreak, 1);
  assert.equal(debit.mock.callCount(), 2);
  assert.equal((await call(game.playRPS, user, accept)).statusCode, 409);
});

const queensFrom = (cols) => ({ queens: cols.map((col, row) => [row, col]) });
const tangoGrid = (row) => Array.from({ length: 6 }, (_, r) =>
  Array.from({ length: 6 }, (_, c) => row[(r + c) % 6]));
const snake = Array.from({ length: 25 }, (_, i) => {
  const row = Math.floor(i / 5);
  return [row, row % 2 ? 4 - i % 5 : i % 5];
});
const blankLine = [0, 0, 0, 0, 0];
const nonogramA = [1, 0, 0, 0, 0];
const nonogramB = [0, 1, 0, 0, 0];

// Hand-built ambiguous prompts prove acceptance of distinct placements, even
// when the current generator deliberately gives one solution (such as Tango).
const alternatives = {
  queens: {
    prompt: {
      size: 5, lockedQueens: [{ row: 0, col: 0 }],
      regions: Array.from({ length: 5 }, (_, row) => Array(5).fill(row)),
    },
    canonical: queensFrom([0, 2, 4, 1, 3]),
    alternate: queensFrom([0, 3, 1, 4, 2]),
    invalid: queensFrom([0, 1, 4, 2, 3]),
  },
  nonogram: {
    prompt: { size: 5, rowClues: [[1], [1], [], [], []], colClues: [[1], [1], [], [], []] },
    canonical: { grid: [nonogramA, nonogramB, blankLine, blankLine, blankLine] },
    alternate: { grid: [nonogramB, nonogramA, blankLine, blankLine, blankLine] },
    invalid: { grid: [nonogramA, nonogramA, blankLine, blankLine, blankLine] },
  },
  tango: {
    prompt: {
      size: 6,
      givens: [{ r: 0, c: 0, v: 1 }],
      constraints: [{ r1: 0, c1: 1, r2: 0, c2: 2, kind: 'x' }],
    },
    canonical: { grid: tangoGrid([1, 2, 1, 2, 1, 2]) },
    alternate: { grid: tangoGrid([1, 1, 2, 1, 2, 2]) },
    invalid: { grid: tangoGrid([1, 1, 1, 2, 2, 2]) },
  },
  zip: {
    prompt: {
      size: 5, walls: [],
      checkpoints: [{ r: 0, c: 0, number: 1 }, { r: 2, c: 2, number: 2 }, { r: 4, c: 4, number: 3 }],
    },
    canonical: { path: snake },
    alternate: { path: snake.map(([r, c]) => [c, r]) },
    invalid: { path: snake.slice().reverse() },
  },
};

function assertConnected(grid, value) {
  const size = grid.length;
  const matching = grid.flatMap((line, r) => line.flatMap((cell, c) => cell === value ? [r * size + c] : []));
  assert.ok(matching.length >= 2);
  const connected = new Set(matching.slice(0, 1));
  for (const cell of connected) {
    for (const other of matching) {
      const distance = Math.abs(Math.floor(cell / size) - Math.floor(other / size)) + Math.abs(cell % size - other % size);
      if (distance === 1) connected.add(other);
    }
  }
  assert.equal(connected.size, matching.length);
}

for (const [type, { generate, validate }] of Object.entries(puzzles)) {
  test(type + ' generates varied solvable prompts and accepts distinct valid boards', t => {
    const { prompt, canonical, alternate, invalid } = alternatives[type];
    assert.notDeepEqual(canonical, alternate);
    assert.deepEqual(validate(prompt, canonical), { valid: true, conflicts: [] });
    assert.deepEqual(validate(prompt, alternate), { valid: true, conflicts: [] });
    const result = validate(prompt, invalid);
    assert.equal(result.valid, false);
    assert.ok(result.conflicts.length > 0);
    assert.equal(validate(prompt, 'an answer').valid, false);

    let state;
    t.mock.method(crypto, 'randomInt', (min, max) => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      if (max === undefined) [min, max] = [0, min];
      assert.ok(max > min, 'generator must have a nonempty choice');
      return min + Math.floor((state / 2 ** 32) * (max - min));
    });
    const expectedSizes = { queens: [5, 6], nonogram: [5, 7], tango: [6, 6], zip: [5, 6] };
    for (const [index, difficulty] of ['standard', 'hard'].entries()) {
      const fingerprints = new Set();
      for (let i = 0; i < 200; i++) {
        state = i;
        const generated = generate(difficulty);
        const { prompt, solution } = generated;
        assert.equal(prompt.size, expectedSizes[type][index]);
        assert.deepEqual(validate(prompt, solution), { valid: true, conflicts: [] }, `${type} ${difficulty} seed ${i}`);
        fingerprints.add(JSON.stringify(prompt));
        if (type === 'queens') {
          assert.equal(prompt.lockedQueens.length, 1);
          assert.equal(new Set(prompt.regions.flat()).size, prompt.size);
          for (let region = 0; region < prompt.size; region++) assertConnected(prompt.regions, region);
          assert.equal(validate(prompt, { queens: solution.queens.slice().reverse() }).valid, true);
        } else if (type === 'nonogram') {
          const density = solution.grid.flat().filter(Boolean).length / prompt.size ** 2;
          assert.ok(density >= 0.45 && density <= 0.65);
          assertConnected(solution.grid, 1);
        } else if (type === 'tango') {
          assert.ok(prompt.givens.length > 0);
          assert.ok(prompt.constraints.length > 0);
          const { r, c, v } = prompt.givens[0];
          const grid = solution.grid.map((line) => [...line]);
          grid[r][c] = 3 - v;
          assert.ok(validate(prompt, { grid }).conflicts.some(([row, col]) => row === r && col === c));
        } else {
          assert.equal(prompt.checkpoints.length, difficulty === 'hard' ? 8 : 6);
          const [[r1, c1], [r2, c2]] = solution.path;
          const blocked = { ...prompt, walls: [...prompt.walls, { r1: r2, c1: c2, r2: r1, c2: c1 }] };
          assert.equal(validate(blocked, solution).valid, false);
        }
      }
      assert.ok(fingerprints.size >= 9);
    }
  });
}

function usePuzzleStore(t, user, token, stats) {
  const docs = new Map();
  let claims = 0;
  t.mock.method(VisualPuzzleSession, 'create', async (fields) => {
    const doc = new VisualPuzzleSession(fields);
    assert.equal(String(doc.user), user.id);
    assert.equal(Object.hasOwn(fields, 'solution'), false);
    assert.ok(Math.abs(doc.expiresAt - Date.now() - 86400000) < 1000);
    docs.set(doc.id, doc);
    return doc;
  });
  const lookup = (filter) => {
    assert.equal(filter.user, user.id);
    const doc = docs.get(String(filter._id));
    return doc?.expiresAt > filter.expiresAt.$gt ? doc : null;
  };
  t.mock.method(VisualPuzzleSession, 'findOne', (filter) => ({
    session: async (session) => {
      assert.equal(session, token);
      return lookup(filter);
    },
  }));
  t.mock.method(VisualPuzzleSession, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, token);
    assert.equal(filter.solved, false);
    assert.deepEqual(update, { $set: { solved: true } });
    const doc = lookup(filter);
    if (!doc || doc.solved) return { modifiedCount: 0 };
    doc.solved = true;
    claims += 1;
    return { modifiedCount: 1 };
  });
  t.mock.method(VisualPuzzleSession.Stats, 'findById', (id) => {
    assert.equal(String(id), user.id);
    return {
      then: (resolve) => resolve(stats),
      session: async (session) => {
        assert.equal(session, token);
        return stats;
      },
    };
  });
  t.mock.method(stats, 'save', async ({ session }) => {
    assert.equal(session, token);
    return stats;
  });
  return { docs, claims: () => claims };
}

test('the visual puzzle endpoints award an alternate solution once for every type and keep invalid boards playable', async (t) => {
  const user = player();
  const token = useTransaction(t);
  usePlayer(t, user, token);
  const stats = new VisualPuzzleSession.Stats({ _id: user._id });
  const { docs, claims } = usePuzzleStore(t, user, token, stats);
  const next = routeHandler(gameRoutes, 'get', '/puzzles/next');
  const solve = routeHandler(gameRoutes, 'post', '/puzzles/solve');
  const showStats = routeHandler(gameRoutes, 'get', '/puzzles/stats');
  const requested = new Set();

  for (const [type, { prompt, alternate, invalid }] of Object.entries(alternatives)) {
    const fresh = await call(next, user, {}, { type, difficulty: 'standard' });
    assert.equal(fresh.statusCode, 200);
    assert.equal(fresh.body.type, type);
    assert.ok(fresh.body.prompt);
    assert.equal(fresh.body.solution, undefined);
    assert.equal(fresh.headers['Cache-Control'], 'private, no-store');
    assert.deepEqual(fresh.body.streak, {
      current: requested.size, best: requested.size, solvedToday: requested.size,
    });
    const { puzzleId } = fresh.body;
    requested.add(puzzleId);
    docs.get(puzzleId).prompt = prompt;

    const balanceBefore = user.balance;
    const rejected = await call(solve, user, { puzzleId, solution: invalid });
    assert.equal(rejected.statusCode, 200);
    assert.equal(rejected.body.valid, false);
    assert.ok(rejected.body.conflicts.length > 0);
    assert.equal(user.balance, balanceBefore);
    assert.equal(docs.get(puzzleId).solved, false);

    const submit = () => call(solve, user, { puzzleId, solution: alternate });
    const solved = await Promise.all([submit(), submit()]);
    assert.deepEqual(solved.map((res) => res.statusCode).sort(), [200, 409]);
    const { body } = solved.find((res) => res.statusCode === 200);
    assert.equal(body.valid, true);
    assert.equal(body.streak, requested.size);
    assert.equal(body.balance, balanceBefore + body.reward);
    assert.equal((await submit()).statusCode, 409);
  }

  assert.equal(requested.size, 4);
  assert.equal(claims(), 4);
  assert.equal(user.puzzleSolves, 4);
  assert.deepEqual((await call(showStats, user)).body, {
    currentStreak: 4, bestStreak: 4, solvedToday: 4, totalSolved: 4,
    byType: { queens: 1, nonogram: 1, tango: 1, zip: 1 },
  });
});

test('puzzle rewards soften after 15 Cairo-day solves and reset at the next Cairo date', async (t) => {
  const user = player({ puzzleStreak: 14, bestPuzzleStreak: 14, puzzleSolves: 14 });
  const token = useTransaction(t);
  usePlayer(t, user, token);
  const dateKey = getCairoDateKey();
  const stats = new VisualPuzzleSession.Stats({
    _id: user._id, dateKey, solvedToday: 14, byType: { queens: 14 },
  });
  const { docs } = usePuzzleStore(t, user, token, stats);
  async function solveOne() {
    const { body } = await call(game.getNextPuzzle, user, {}, { type: 'queens' });
    docs.get(body.puzzleId).prompt = alternatives.queens.prompt;
    return (await call(game.solvePuzzle, user, {
      puzzleId: body.puzzleId, solution: alternatives.queens.canonical,
    })).body;
  }
  const fifteenth = await solveOne();
  const sixteenth = await solveOne();
  assert.equal(fifteenth.reward, 325);
  assert.ok(sixteenth.reward < fifteenth.reward && sixteenth.reward > 0);
  assert.equal(stats.solvedToday, 16);
  stats.dateKey = getPreviousCairoDateKey(dateKey);
  assert.equal((await call(game.getPuzzleStats, user)).body.solvedToday, 0);
  const nextDay = await solveOne();
  assert.equal(nextDay.reward, fifteenth.reward);
  assert.equal(stats.solvedToday, 1);
  assert.equal((await call(game.getPuzzleStats, user)).body.totalSolved, 17);
});

test('puzzle endpoint rejects expired sessions before validation and retires Daily Arcade with 410', async (t) => {
  const user = player();
  const token = useTransaction(t);
  usePlayer(t, user, token);
  const { docs, claims } = usePuzzleStore(t, user, token, new VisualPuzzleSession.Stats({ _id: user._id }));
  const { body } = await call(game.getNextPuzzle, user, {}, { type: 'zip', difficulty: 'hard' });
  docs.get(body.puzzleId).expiresAt = new Date(Date.now() - 1000);
  assert.equal((await call(game.solvePuzzle, user, { puzzleId: body.puzzleId })).statusCode, 404);
  assert.equal(claims(), 0);

  const retired = routeHandler(gameRoutes, 'get', '/daily-arcade');
  const retiredSolve = routeHandler(gameRoutes, 'post', '/daily-arcade/solve');
  for (const handler of [retired, retiredSolve]) {
    const result = await call(handler, user);
    assert.equal(result.statusCode, 410);
    assert.equal(result.body.next, '/api/games/puzzles/next');
  }
  assert.ok(gameRoutes.stack.every((layer) => layer.route?.path !== '/click-frenzy'));
});

test('progress hides retired arcade keys while Puzzle Rush still shares a Cairo-day board', async (t) => {
  const user = player({ gamblingWon: 40, gamblingLost: 10 });
  const token = useTransaction(t);
  const progress = new GameProgress({
    user: user.id, unlockedGames: ['rps', 'click-frenzy', 'daily-arcade'],
  });
  t.mock.method(progress, 'save', async ({ session }) => {
    assert.equal(session, token);
    return progress;
  });
  t.mock.method(GameProgress, 'findOneAndUpdate', () => ({
    lean: async () => progress, then: (resolve) => resolve(progress),
  }));
  const daily = new Map();
  t.mock.method(VisualPuzzleSession.RushBoard, 'findById', (id) => ({ lean: async () => daily.get(id) }));
  const create = t.mock.method(VisualPuzzleSession.RushBoard, 'findOneAndUpdate', (filter, update) => ({
    lean: async () => {
      assert.equal(filter._id, getCairoDateKey());
      const board = { _id: filter._id, puzzles: update.$setOnInsert.puzzles };
      daily.set(board._id, board);
      return board;
    },
  }));

  const summary = (await call(game.getProgress, user)).body;
  assert.deepEqual(summary.unlockedGames, ['rps', 'plinko', 'tower', 'puzzles']);
  assert.deepEqual(summary.gambling, { won: 40, lost: 10 });
  assert.equal(summary.cooldowns.clickFrenzy, undefined);
  assert.equal(summary.plays.clickFrenzy, undefined);
  const first = await call(game.getPuzzleRush, user);
  const second = await call(game.getPuzzleRush, user);
  assert.equal(first.statusCode, 200);
  assert.deepEqual(second.body.puzzles, first.body.puzzles);
  assert.deepEqual(first.body.puzzles.map((puzzle) => puzzle.type), ['match-3', 'sliding', 'memory', 'n-queens']);
  assert.ok(first.body.puzzles.every((puzzle) => !Object.hasOwn(puzzle, 'solution')));
  assert.equal(create.mock.callCount(), 1);
});
