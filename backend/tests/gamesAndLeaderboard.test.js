
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const game = require('../controllers/gameController');
const { oddsMultiplier, startRound, cashOut } = require('../controllers/minefieldController');
const { getCairoDateKey, getNextCairoMidnightISO, getPreviousCairoDateKey } = require('../utils/cairoTime');
const { getVersion } = require('../controllers/appMetaController');
const { getTopUsers } = require('../controllers/leaderboardController');
const { claimBailout, getFeed } = require('../controllers/userController');
const User = require('../models/User');
const GameProgress = require('../models/GameProgress');
const CrashSession = require('../models/CrashSession');
const ActivityFeed = require('../models/ActivityFeed');
const MarketAsset = require('../models/MarketAsset');
const MinefieldSession = require('../models/MinefieldSession');
const Task = require('../models/Task');
const { authenticate } = require('../middleware/auth');

function response() {
  return {
    statusCode: 200,
    status(statusCode) { this.statusCode = statusCode; return this; },
    json(body) { this.body = body; return this; },
    vary(header) { this.varyHeader = header; },
    set(header, value) { this[header] = value; },
  };
}

test('authentication distinguishes invalid tokens from an unavailable account lookup', async t => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'local-auth-fixture';
  t.after(() => {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  });
  t.mock.method(console, 'error', () => {});
  const lookup = t.mock.method(User, 'findById', () => ({
    select: async () => { throw new Error('Fixture database unavailable'); },
  }));
  const invalid = response();
  await authenticate({ headers: { authorization: 'Bearer invalid' } }, invalid, assert.fail);
  assert.equal(invalid.statusCode, 401);
  assert.equal(lookup.mock.callCount(), 0);

  const token = jwt.sign({ id: new mongoose.Types.ObjectId() }, process.env.JWT_SECRET);
  const unavailable = response();
  await authenticate({ headers: { authorization: `Bearer ${token}` } }, unavailable, assert.fail);
  assert.equal(unavailable.statusCode, 503);
  assert.equal(lookup.mock.callCount(), 1);
});

test('live Crash uses the specified curve and rounds down to cents', () => {
  const { crashMultiplierAt } = game;
  assert.equal(crashMultiplierAt(-1000), 1);
  assert.equal(crashMultiplierAt(0), 1);
  assert.equal(crashMultiplierAt(1000), 1.06);
  assert.equal(crashMultiplierAt(5000), 1.38);
  assert.equal(crashMultiplierAt(10000), 1.91);
  for (let ms = 100; ms <= 61000; ms += 100) {
    assert.ok(crashMultiplierAt(ms) >= crashMultiplierAt(ms - 100));
  }
});

test('Crash hides active points, settles once, caps manual payouts and forfeits expired stakes', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-04T12:00:00Z') });
  const user = new User({ username: 'test-player', balance: 1000 });
  let activeRound;
  let activityCount = 0;
  t.mock.method(mongoose.connection, 'transaction', (callback) => callback({}));
  t.mock.method(User, 'findOneAndUpdate', async (filter, update) => {
    assert.ok(user.balance >= filter.balance.$gte);
    user.balance += update.$inc.balance;
    return user;
  });
  t.mock.method(User, 'findById', () => ({ session: async () => user }));
  t.mock.method(user, 'save', async () => user);
  t.mock.method(CrashSession, 'findOne', (filter) => ({
    session: async () => {
      assert.equal(filter.user, user.id);
      if (filter._id) return activeRound?.id === filter._id ? activeRound : null;
      return activeRound?.status === filter.status ? activeRound : null;
    },
  }));
  t.mock.method(CrashSession.prototype, 'save', async function () {
    activeRound = this;
    return this;
  });
  t.mock.method(ActivityFeed, 'create', async () => { activityCount += 1; });
  t.mock.method(Math, 'random', () => 0.1);

  const started = response();
  await game.startCrash({ user, body: { betAmount: 100, autoCashout: 2.5 } }, started);
  assert.equal(started.statusCode, 200);
  assert.deepEqual(started.body, {
    sessionId: activeRound.id, bet: 100, autoCashout: 2.5, startedAt: activeRound.startedAt,
    curveRate: 0.065, balance: 900, winStreak: 0,
  });

  const conflict = response();
  await game.startCrash({ user, body: { betAmount: 100 } }, conflict);
  assert.equal(conflict.statusCode, 409);
  assert.equal(user.balance, 900);

  activeRound.startedAt = new Date(Date.now() - 15000);
  const settled = response();
  const request = { user, body: { sessionId: activeRound.id, clientMultiplier: 50 } };
  await game.cashOutCrash(request, settled);
  assert.deepEqual(settled.body, {
    game: 'crash', sessionId: activeRound.id, won: true, bet: 100, crashPoint: 9.69,
    cashedOutAt: 2.5, payout: 245, tax: 5, balance: 1145, winStreak: 1,
  });
  assert.equal(user.bestWinStreak, 1);
  assert.equal(user.casinoWins, 1);
  assert.equal(activityCount, 1);

  const retry = response();
  await game.cashOutCrash(request, retry);
  assert.deepEqual(retry.body, settled.body);
  assert.equal(user.balance, 1145);
  assert.equal(activityCount, 1);

  const manuallyStarted = response();
  await game.startCrash({ user, body: { betAmount: 100 } }, manuallyStarted);
  const manuallySettled = response();
  activeRound.startedAt = new Date(Date.now() - 5000);
  await game.cashOutCrash({
    user, body: { sessionId: manuallyStarted.body.sessionId, clientMultiplier: 50 },
  }, manuallySettled);
  assert.equal(manuallySettled.body.cashedOutAt, 1.38 * 1.04);
  assert.equal(manuallySettled.body.winStreak, 2);

  const abandoned = response();
  await game.startCrash({ user, body: { betAmount: 100 } }, abandoned);
  const expiredRound = activeRound;
  expiredRound.startedAt = new Date(Date.now() - 60000);
  const replacement = response();
  await game.startCrash({ user, body: { betAmount: 100 } }, replacement);
  assert.equal(expiredRound.status, 'busted');
  assert.equal(expiredRound.payout, 0);
  assert.notEqual(activeRound.id, expiredRound.id);
  assert.equal(replacement.body.balance, manuallySettled.body.balance - 200);
  assert.equal(user.winStreak, 0);
  assert.equal(user.bestWinStreak, 2);
});

test('Minefield odds increase after each safe reveal and cap at the available safe cells', () => {
  assert.equal(oddsMultiplier(0, 3, 9), 1);
  assert.equal(oddsMultiplier(1, 3, 9), 1.3);
  assert.equal(Number(oddsMultiplier(2, 3, 9).toFixed(3)), 1.768);
  for (let safeCount = 1; safeCount <= 6; safeCount++) {
    assert.ok(oddsMultiplier(safeCount, 3, 9) > oddsMultiplier(safeCount - 1, 3, 9));
  }
  assert.equal(oddsMultiplier(7, 3, 9), oddsMultiplier(6, 3, 9));
});

test('Minefield refunds unrevealed rounds and forfeits rounds with safe reveals', async (t) => {
  const user = new User({ username: 'test-player', balance: 200, winStreak: 2, bestWinStreak: 2 });
  const session = { withTransaction: (callback) => callback(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(User, 'findById', () => ({
    populate() { return this; },
    session: async () => user,
  }));
  t.mock.method(user, 'save', async () => user);
  const previous = { betAmount: 100, safeCount: 0, save: async () => {} };
  t.mock.method(MinefieldSession, 'findOne', () => ({ session: async () => previous }));
  t.mock.method(MinefieldSession, 'createNew', async ({ rows, cols, betAmount }) => ({
    _id: new mongoose.Types.ObjectId(), rows, cols, betAmount, mines: [0, 1, 2],
  }));

  const request = { user, body: { betAmount: 100, rows: 3, cols: 3, mines: 3 } };
  const refunded = response();
  await startRound(request, refunded);
  assert.equal(refunded.body.balance, 200);
  assert.equal(refunded.body.currentMultiplier, 1);
  assert.equal(refunded.body.nextMultiplier, 1.3);
  assert.equal(refunded.body.nextPotentialReward, 130);
  assert.equal(previous.cashedOut, true);
  assert.equal(user.winStreak, 2);

  previous.safeCount = 1;
  const forfeited = response();
  await startRound(request, forfeited);
  assert.equal(forfeited.body.balance, 100);
  assert.equal(previous.cashedOut, false);
  assert.equal(user.gamblingLost, 100);
  assert.equal(user.winStreak, 0);
});

test('Minefield cashout returns the full board and records a qualifying win', async (t) => {
  const user = new User({ username: 'test-player', balance: 200, winStreak: 1, bestWinStreak: 1 });
  const session = { withTransaction: (callback) => callback(), endSession: async () => {} };
  t.mock.method(mongoose, 'startSession', async () => session);
  t.mock.method(User, 'findById', () => ({ session: async () => user }));
  t.mock.method(user, 'save', async () => user);
  const mines = [0, 1, 2];
  t.mock.method(MinefieldSession, 'findOneAndUpdate', async () => ({
    mines, rows: 3, cols: 3, betAmount: 100, safeCount: 4, revealedCells: [3, 4, 5, 6],
  }));
  const activity = t.mock.method(ActivityFeed, 'create', async () => {});

  const res = response();
  await cashOut({ user, body: { sessionId: new mongoose.Types.ObjectId().toString() } }, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.mines, mines);
  assert.ok(res.body.reward >= 250);
  assert.equal(res.body.balance, 200 + res.body.reward);
  assert.equal(user.winStreak, 2);
  assert.equal(user.bestWinStreak, 2);
  assert.equal(activity.mock.calls[0].arguments[0].type, 'big_win');
});

test('Cairo midnight uses the local date in winter and daylight saving time', () => {
  assert.equal(getCairoDateKey(new Date('2026-12-03T21:59:59Z')), '2026-12-03');
  assert.equal(getCairoDateKey(new Date('2026-12-03T22:00:00Z')), '2026-12-04');
  assert.equal(getCairoDateKey(new Date('2026-07-31T20:59:59Z')), '2026-07-31');
  assert.equal(getCairoDateKey(new Date('2026-07-31T21:00:00Z')), '2026-08-01');
  assert.equal(getPreviousCairoDateKey('2026-08-01'), '2026-07-31');
  assert.equal(getNextCairoMidnightISO(new Date('2026-12-03T21:59:59.999Z')), '2026-12-03T22:00:00.000Z');
});

test('spinner badges count timers that have never run or reach their cooldown boundary', () => {
  assert.equal(game.countReadySpinners(undefined, 1000), 4);
  assert.equal(game.countReadySpinners({
    spinner: new Date(500),
    spinner12: new Date(1000),
    spinnerDaily: new Date(1001),
  }, 1000), 3);
});

test('leaderboard scopes and sorts profiles with compatibility defaults', async (t) => {
  const aggregate = t.mock.method(User, 'aggregate', async () => []);
  const cases = [
    [{}, { isBot: { $ne: true } }, { balance: -1, _id: 1 }],
    [{ scope: 'all', sort: 'wins' }, {}, { betsWon: -1, _id: 1 }],
    [{ scope: 'bots', sort: 'achievements' }, { isBot: true }, { achievementsCount: -1, _id: 1 }],
  ];
  for (const [query, match, sort] of cases) {
    const res = response();
    await getTopUsers({ query }, res);
    const [pipeline] = aggregate.mock.calls.at(-1).arguments;
    assert.deepEqual(pipeline[0], { $match: match });
    const sortIndex = pipeline.findIndex((stage) => stage.$sort);
    assert.deepEqual(pipeline[sortIndex], { $sort: sort });
    assert.ok(sortIndex < pipeline.findIndex((stage) => stage.$limit));
    assert.deepEqual(pipeline.at(-1).$project.winStreak, { $ifNull: ['$winStreak', 0] });
    assert.deepEqual(res.body, []);
  }
});

test('anonymous feed returns the latest 25 items without personal badges', async (t) => {
  const items = [{ title: 'Crash win' }];
  const query = {
    sort(order) { assert.deepEqual(order, { createdAt: -1, _id: -1 }); return this; },
    limit(count) { assert.equal(count, 25); return this; },
    lean: async () => items,
  };
  t.mock.method(ActivityFeed, 'find', () => query);
  const res = response();
  await getFeed({ headers: {} }, res);
  assert.deepEqual(res.body, { items });
  assert.equal(res.varyHeader, 'Authorization');
});

test('feed attaches claimable badges only for a valid current session', async (t) => {
  const originalSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'fixture-secret';
  t.after(() => {
    if (originalSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalSecret;
  });

  const user = new User({ username: 'test-player', balance: 12, tokenVersion: 4, betsWon: 2 });
  const items = [{ title: 'Recent win' }];
  t.mock.method(ActivityFeed, 'find', () => ({
    sort() { return this; },
    limit() { return this; },
    lean: async () => items,
  }));
  t.mock.method(User, 'findById', (id) => {
    assert.equal(id, user.id);
    return { select: async () => user };
  });
  t.mock.method(GameProgress, 'findOne', () => ({
    select() { return this; },
    lean: async () => ({ cooldowns: { spinner: new Date(Date.now() + 3600000) } }),
  }));
  const findTasks = t.mock.method(Task, 'find', () => ({
    select() { return this; },
    lean: async () => [
      { goalType: 'betsWon', goalAmount: 2 },
      { goalType: 'betsWon', goalAmount: 3 },
    ],
  }));

  const currentToken = jwt.sign({ id: user.id, tokenVersion: 4 }, process.env.JWT_SECRET);
  const authenticated = response();
  await getFeed({ headers: { authorization: 'Bearer ' + currentToken } }, authenticated);
  assert.deepEqual(authenticated.body, {
    items, badges: { readySpinners: 3, readyTasks: 1, canBailout: true },
  });
  assert.equal(authenticated['Cache-Control'], 'private, no-store');
  assert.equal(String(findTasks.mock.calls[0].arguments[0].completedBy.$ne), user.id);

  const revokedToken = jwt.sign({ id: user.id, tokenVersion: 3 }, process.env.JWT_SECRET);
  const revoked = response();
  await getFeed({ headers: { authorization: 'Bearer ' + revokedToken } }, revoked);
  assert.deepEqual(revoked.body, { items });
  assert.equal(findTasks.mock.callCount(), 1);
});

test('bailout uses live prices and enforces the cooldown after a successful claim', async (t) => {
  const user = new User({
    username: 'test-player',
    balance: 10,
    portfolio: [{ symbol: 'EXAMPLE', category: 'stock', quantity: 2, avgPrice: 1 }],
  });
  let currentPrice = 20;
  t.mock.method(mongoose.connection, 'transaction', (callback) => callback({}));
  t.mock.method(User, 'findById', () => ({ session: async () => user }));
  t.mock.method(user, 'save', async () => user);
  t.mock.method(MarketAsset, 'find', (filter) => {
    assert.deepEqual(filter, { symbol: { $in: ['EXAMPLE'] } });
    return {
      select() { return this; },
      session() { return this; },
      lean: async () => [{ symbol: 'EXAMPLE', currentPrice }],
    };
  });
  const createActivity = t.mock.method(ActivityFeed, 'create', async () => {});

  const ineligible = response();
  await claimBailout({ user }, ineligible);
  assert.equal(ineligible.statusCode, 400);
  assert.equal(user.balance, 10);

  currentPrice = 19;
  const eligible = response();
  await claimBailout({ user }, eligible);
  assert.equal(eligible.statusCode, 200);
  assert.equal(eligible.body.credited, 250);
  assert.equal(eligible.body.balance, 260);
  assert.equal(eligible.body.nextBailoutAt - user.lastBailoutAt, 7200000);
  assert.equal(createActivity.mock.calls[0].arguments[0].type, 'bailout');

  const cooldown = response();
  await claimBailout({ user }, cooldown);
  assert.equal(cooldown.statusCode, 429);
  assert.deepEqual(cooldown.body.nextBailoutAt, eligible.body.nextBailoutAt);
  assert.equal(user.balance, 260);
  assert.equal(createActivity.mock.callCount(), 1);
});

test('app metadata returns the Android contract with default and configured values', (t) => {
  const settings = {
    ANDROID_APP_VERSION_CODE: '15',
    ANDROID_APP_VERSION_NAME: '1.2.0',
    ANDROID_APK_URL: '/downloads/release-15.apk',
    ANDROID_RELEASE_NOTES: 'Release notes',
  };
  const keys = Object.keys(settings);
  const original = keys.map((key) => process.env[key]);
  t.after(() => keys.forEach((key, index) => {
    if (original[index] === undefined) delete process.env[key];
    else process.env[key] = original[index];
  }));
  keys.forEach((key) => delete process.env[key]);

  const res = response();
  getVersion({}, res);
  assert.equal(res.body.platform, 'android');
  assert.equal(res.body.versionCode, 3);
  assert.equal(res.body.versionName, '2.0.1');
  assert.equal(res.body.minSupportedVersionCode, 2);
  assert.equal(res.body.downloadUrl, '/api/app/download');
  assert.equal(res.body.apiDownloadUrl, '/api/app/download');
  assert.equal(typeof res.body.apkAvailable, 'boolean');
  assert.equal(
    res.body.releaseNotes,
    'RPS v2: redesigned game HUD, Plinko & Dragon Tower, infinite visual puzzles, tactile Member Stock pack rips, and instant Market.'
  );

  Object.assign(process.env, settings);
  getVersion({}, res);
  assert.equal(res.body.platform, 'android');
  assert.equal(res.body.versionCode, 15);
  assert.equal(res.body.versionName, '1.2.0');
  assert.equal(res.body.minSupportedVersionCode, 2);
  assert.equal(res.body.downloadUrl, '/downloads/release-15.apk');
  assert.equal(res.body.apiDownloadUrl, '/api/app/download');
  assert.equal(typeof res.body.apkAvailable, 'boolean');
  assert.equal(res.body.releaseNotes, 'Release notes');
});

