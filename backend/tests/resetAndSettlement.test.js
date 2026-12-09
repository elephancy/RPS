const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const User = require('../models/User');
const Bet = require('../models/Bet');
const Achievement = require('../models/Achievement');
const Log = require('../models/Log');
const Service = require('../models/Service');
const CrashSession = require('../models/CrashSession');
const MinefieldSession = require('../models/MinefieldSession');
const GameProgress = require('../models/GameProgress');
const UserHistory = require('../models/UserHistory');
const bets = require('../controllers/betController');
const users = require('../controllers/userController');
const services = require('../controllers/serviceController');
const { parseResetArgs, runReset } = require('../scripts/resetUserData');

const id = () => new mongoose.Types.ObjectId();
const sameId = (left, right) => String(left) === String(right);

function response() {
  return {
    statusCode: 200,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

async function call(handler, userId, body = {}) {
  const res = response();
  await handler({ user: { id: String(userId), role: 'admin' }, body }, res);
  return res;
}

function wagerFixtures(t, { standalone = false } = {}) {
  const user = new User({
    _id: id(), username: 'wager-user', password: 'unused', balance: 1000, loginCount: 7,
    activeEffects: [
      { effectType: 'reward-multiplier', effectValue: 99, expiresAt: new Date(0) },
      { effectType: 'reward-multiplier', effectValue: 2, consumable: true },
    ],
  });
  const markets = [2, 3, 4].map((odds, i) => new Bet({
    _id: id(), title: `Market ${i + 1}`, createdBy: user._id,
    endTime: new Date(Date.now() + 60_000),
    options: [{ text: 'Yes', odds }, { text: 'No', odds: 2 }],
  }));
  const history = new Map();
  const session = { fixtureSession: true };
  const debit = t.mock.method(User, 'findOneAndUpdate', async (query, update, options) => {
    assert.equal(options.session, standalone ? null : session);
    if (user.balance < query.balance.$gte) return null;
    for (const [field, increment] of Object.entries(update.$inc)) user.$inc(field, increment);
    user.currentBets.addToSet(...update.$addToSet.currentBets.$each);
    if (update.$push?.parlays) user.parlays.push(update.$push.parlays);
    return user;
  });
  const userQuery = { select: () => ({ lean: async () => ({ balance: user.balance }) }), session: async current => {
    assert.equal(current, session);
    return user;
  }, then: resolve => resolve(user) };
  t.mock.method(User, 'findById', () => userQuery);
  t.mock.method(Achievement, 'find', async () => []);
  t.mock.method(User.prototype, 'save', async function () { return this; });
  t.mock.method(Bet.prototype, 'save', async function (options) {
    assert.equal(options.session, session);
    return this;
  });
  t.mock.method(Bet, 'findById', marketId => ({
    session: async current => {
      assert.equal(current, standalone ? null : session);
      return markets.find(market => sameId(market._id, marketId)) || null;
    },
  }));
  t.mock.method(Bet, 'find', filter => {
    if (filter._id) return { session: async () => markets.filter(market => filter._id.$in.some(key => sameId(key, market._id))) };
    assert.ok(sameId(filter['predictions.user'], user._id));
    return { select: () => ({ sort: () => ({
      lean: async () => markets.filter(market => market.predictions.some(prediction => prediction.user.equals(user._id))),
    }) }) };
  });
  const placePrediction = t.mock.method(Bet, 'findOneAndUpdate', async (query, update, options) => {
    const market = markets.find(entry => entry._id.equals(query._id));
    assert.deepEqual(query.result, { $in: [null, ''] });
    assert.ok(query.endTime.$gt instanceof Date);
    assert.equal(options.session, standalone ? null : session);
    if (!market || market.result || market.endTime <= query.endTime.$gt) return null;
    const option = market.options.id(query.options.$elemMatch._id);
    if (query['predictions.user'] && market.predictions.some(prediction => prediction.user.equals(user._id))) return null;
    market.predictions.push(update.$push.predictions);
    option.votes.addToSet(update.$addToSet['options.$[selected].votes']);
    return market;
  });
  t.mock.method(Bet, 'updateOne', async (query, update, options) => {
    assert.ok(standalone);
    const market = markets.find(entry => entry._id.equals(query._id));
    if (update.$pull.predictions) {
      market.predictions.pull(update.$pull.predictions._id);
      return;
    }
    const remaining = query.predictions.$not.$elemMatch;
    if (!market.predictions.some(prediction => prediction.user.equals(remaining.user) && prediction.choice === remaining.choice)) {
      market.options.id(options.arrayFilters[0]['selected._id']).votes.pull(remaining.user);
    }
  });
  t.mock.method(UserHistory, 'create', async (entries, options) => {
    assert.equal(options.session, standalone ? null : session);
    for (const entry of entries) history.set(String(entry._id), entry.payload);
  });
  t.mock.method(UserHistory, 'updateOne', async (query, update, options) => {
    assert.equal(options.session, session);
    history.set(String(query._id), update.$set.payload);
  });
  t.mock.method(UserHistory, 'deleteOne', async query => history.delete(String(query._id)));
  t.mock.method(mongoose.connection, 'transaction', async work => {
    if (standalone) {
      throw Object.assign(new Error('Transaction numbers are only allowed on a replica set member or mongos'), { code: 20 });
    }
    return work(session);
  });
  return { user, markets, history, session, debit, placePrediction };
}

const pickYes = ({ _id }) => ({ betId: String(_id), choice: 'Yes' });

test('parlays reject duplicate IDs, closed legs and non-finite or out-of-range wagers before writing', async t => {
  const { user, markets, debit, placePrediction } = wagerFixtures(t);
  const [first, second] = markets;
  const legs = markets.slice(0, 2).map(pickYes);

  const duplicate = await call(bets.placeParlayBet, user.id, {
    amount: 50,
    bets: [pickYes(first), { ...pickYes(first), betId: first.id.toUpperCase() }],
  });
  assert.equal(duplicate.statusCode, 400);
  assert.match(duplicate.body.message, /same bet/);

  for (const amount of [Infinity, NaN, -1, 0.5, 1_000_001, true]) {
    assert.equal((await call(bets.placeParlayBet, user.id, { amount, bets: legs })).statusCode, 400);
    assert.equal((await call(bets.placeBet, user.id, { amount, ...legs[0] })).statusCode, 400);
  }
  second.result = 'Yes';
  assert.equal((await call(bets.placeParlayBet, user.id, { amount: 10, bets: legs })).statusCode, 400);
  assert.equal((await call(bets.placeBet, user.id, { amount: 10, ...legs[1] })).statusCode, 400);
  second.result = null;
  second.endTime = new Date(0);
  assert.equal((await call(bets.placeParlayBet, user.id, { amount: 10, bets: legs })).statusCode, 400);
  assert.equal(debit.mock.callCount(), 0);
  assert.equal(placePrediction.mock.callCount(), 0);
});

test('parlay pays once after its last leg and zero-stake placeholders leave the reward buff available', async t => {
  const { user, markets, history } = wagerFixtures(t);
  const [first, second] = markets;
  const placed = await call(bets.placeParlayBet, user.id, { amount: 50, bets: [pickYes(first), pickYes(second)] });
  assert.equal(placed.statusCode, 200);
  assert.deepEqual(Object.keys(placed.body).sort(), ['balance', 'bet', 'message', 'totalOdds']);
  assert.equal(placed.body.totalOdds, 6);
  assert.equal(placed.body.balance, 950);
  assert.equal(first.predictions[0].amount, 0);
  assert.equal(history.size, 1);

  const firstLeg = { betId: first.id, optionId: first.options[0].id };
  const lastLeg = { betId: second.id, optionId: second.options[0].id };
  assert.equal((await call(bets.finalizeBet, user.id, firstLeg)).statusCode, 200);
  assert.equal(user.balance, 950);
  assert.ok(user.activeEffects.some(effect => effect.effectValue === 2));
  assert.equal(user.currentBets.length, 1);

  assert.equal((await call(bets.finalizeBet, user.id, lastLeg)).statusCode, 200);
  assert.equal(user.balance, 1550);
  assert.equal(user.betsWon, 2);
  assert.equal(user.currentBets.length, 0);
  assert.equal(user.activeEffects.length, 0);
  assert.equal(history.get(String(placed.body.bet._id)).payout, 600);
  assert.equal(user.parlays[0].won, true);

  assert.equal((await call(bets.finalizeBet, user.id, lastLeg)).statusCode, 400);
  assert.equal(user.balance, 1550);
  assert.equal(history.size, 1);
});

test('direct stakes settle stats and balance on the same user and history comes from actual bets', async t => {
  const { user, markets } = wagerFixtures(t);
  const [market] = markets;
  for (const amount of [25, 75]) {
    const placed = await call(bets.placeBet, user.id, { ...pickYes(market), amount });
    assert.equal(placed.statusCode, 200);
  }
  assert.equal(user.balance, 900);
  assert.equal(market.options[0].votes.length, 1);
  assert.ok(market.predictions.every(prediction => prediction.odds === 2));
  market.options[0].odds = 1.5;
  assert.equal((await call(bets.finalizeBet, user.id, { betId: market.id, optionId: market.options[0].id })).statusCode, 200);
  assert.equal(user.balance, 1200);
  assert.equal(user.betsWon, 1);
  assert.equal(user.gamblingWon, 200);
  assert.equal(user.currentBets.length, 0);
  assert.deepEqual((await call(bets.getBetHistory, user.id)).body.history, [{
    betId: market._id, title: market.title, description: undefined, prediction: 'Yes', result: 'Yes', isCorrect: true,
  }]);
});

test('standalone rollback removes every prediction, vote and history row from an unaffordable parlay', async t => {
  const { user, markets, history } = wagerFixtures(t, { standalone: true });
  const result = await call(bets.placeParlayBet, user.id, { amount: 1001, bets: markets.map(pickYes) });
  assert.equal(result.statusCode, 400);
  assert.match(result.body.message, /Insufficient/);
  assert.equal(user.balance, 1000);
  assert.equal(user.currentBets.length, 0);
  assert.equal(user.parlays.length, 0);
  assert.equal(history.size, 0);
  assert.ok(markets.every(market => market.predictions.length === 0 && market.options[0].votes.length === 0));
  const retry = await call(bets.placeParlayBet, user.id, { amount: 30, bets: markets.map(pickYes) });
  assert.equal(retry.statusCode, 200);
  assert.equal(user.balance, 970);
  assert.equal(history.size, 1);
});

test('transfer aborts after the debit if the recipient credit modifies no document', async t => {
  const [sender, recipient] = [id(), id()];
  const session = { fixtureSession: true };
  let persistedBalance = 1000;
  let stagedBalance;
  let aborted = false;
  t.mock.method(mongoose.connection, 'transaction', async work => {
    stagedBalance = persistedBalance;
    try {
      const result = await work(session);
      persistedBalance = stagedBalance;
      return result;
    } catch (error) {
      aborted = true;
      throw error;
    }
  });
  t.mock.method(User, 'findOne', () => ({ session: async received => {
    assert.equal(received, session);
    return { _id: recipient };
  } }));
  t.mock.method(User, 'findOneAndUpdate', async (query, update, options) => {
    assert.ok(sameId(query._id, sender));
    assert.equal(options.session, session);
    stagedBalance += update.$inc.balance;
    return { _id: sender, balance: stagedBalance };
  });
  t.mock.method(User, 'updateOne', async (query, update, options) => {
    assert.ok(sameId(query._id, recipient));
    assert.equal(options.session, session);
    assert.equal(stagedBalance, 900);
    assert.equal(update.$inc.balance, 95);
    return { matchedCount: 0, modifiedCount: 0 };
  });
  const history = t.mock.method(UserHistory, 'create', async () => {});
  const res = await call(users.sendMoney, sender, { recipientUsername: 'deleted', amount: 100 });
  assert.equal(res.statusCode, 404);
  assert.equal(aborted, true);
  assert.equal(persistedBalance, 1000);
  assert.equal(history.mock.callCount(), 0);
});

test('service purchase preserves the first price when a transaction retries', async t => {
  const buyer = id();
  const listingId = id();
  const provider = id();
  const req = { user: { id: String(buyer) }, params: { serviceId: listingId } };
  const res = response();
  let price = 175;
  const firstSession = { attempt: 1 };
  const writeConflict = new Error('Write conflict');
  t.mock.method(mongoose.connection, 'transaction', async work => {
    await assert.rejects(work(firstSession), error => error === writeConflict);
    price = 250;
    return work({ attempt: 2 });
  });
  t.mock.method(Service, 'findById', () => ({
    session: async () => ({ _id: listingId, buyer: null, provider, price }),
  }));
  const lock = t.mock.method(Service, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(filter.price, 175);
    assert.equal(options.session, firstSession);
    assert.equal(update.$set.buyer, req.user.id);
    throw writeConflict;
  });
  const balanceChanges = t.mock.method(User, 'updateOne', async () => {});
  await services.buyService(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(lock.mock.callCount(), 1);
  assert.equal(balanceChanges.mock.callCount(), 0);
});

test('account and session schemas expose v2 defaults, retained games and terminal TTLs', async () => {
  const user = new User({ username: 'schema-fixture', password: 'unused' });
  for (const field of ['publicProfileCreated', 'starterCritterAdoptedAt', 'clickFrenzyClicks', 'games.nguLevel', 'games.nguRate', 'games.lastSpinDate', 'games.lastClickFrenzy']) {
    assert.equal(User.schema.path(field), undefined);
  }
  assert.equal(user.profileImage, '/assets/avatars/default-avatar.ico');
  assert.equal(user.onboardingCompleted, false);
  assert.equal(user.starterPackClaimed, false);
  assert.equal(user.puzzleStreak, 0);
  assert.equal(user.bestPuzzleStreak, 0);
  user.games.unlocked = ['plinko', 'tower', 'puzzles'];
  await user.validate();
  user.games.unlocked = ['click-frenzy'];
  await assert.rejects(user.validate(), error => error.errors['games.unlocked.0']?.kind === 'enum');
  assert.equal(GameProgress.schema.path('puzzleSolvedByType').instance, 'Map');

  const hasIndex = (model, spec, ttl) => model.schema.indexes().some(([keys, options]) =>
    JSON.stringify(keys) === JSON.stringify(spec) && options.expireAfterSeconds === ttl);
  const days = 24 * 60 * 60;
  assert.ok(hasIndex(User, { isBot: 1, balance: -1, _id: 1 }));
  assert.ok(hasIndex(User, { isBot: 1, betsWon: -1, _id: 1 }));
  assert.ok(hasIndex(Log, { timestamp: -1 }, 90 * days));
  assert.ok(hasIndex(CrashSession, { settledAt: 1 }, 14 * days));
  assert.ok(hasIndex(MinefieldSession, { endedAt: 1 }, 14 * days));
  assert.ok(hasIndex(UserHistory, { createdAt: 1 }, 180 * days));
  assert.ok(hasIndex(UserHistory, { user: 1, kind: 1, createdAt: -1 }));
});

test('RPS saves archive new rounds in the active session and keep the latest 25', async t => {
  class FixtureSession {
    transaction = {};
    inTransaction() { return true; }
  }
  const session = new FixtureSession();
  const userId = id();
  const recent = Array.from({ length: 25 }, (_, i) => ({
    opponent: `Opponent ${i}`, playedAt: new Date(2025, 1, i + 1),
  }));
  const user = User.hydrate({ _id: userId, __v: 0, username: 'rps-fixture', password: 'unused', rpsHistory: recent });
  const archived = t.mock.method(UserHistory, 'create', async (entries, options) => {
    assert.equal(options.session, session);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].kind, 'rps');
    assert.equal(entries[0].payload.opponent, 'New match');
    assert.deepEqual(entries[0].createdAt, entries[0].payload.playedAt);
  });
  const update = t.mock.method(User.collection, 'updateOne', async (filter, changes, options) => {
    assert.ok(sameId(filter._id, userId));
    assert.equal(options.session, session);
    assert.equal(changes.$set.rpsHistory.length, 25);
    assert.equal(changes.$set.rpsHistory[0].opponent, 'Opponent 1');
    assert.equal(changes.$set.rpsHistory.at(-1).opponent, 'New match');
    return { matchedCount: 1, modifiedCount: 1 };
  });
  user.rpsHistory.push({ opponent: 'New match', outcome: 'win' });
  await user.save({ session });
  assert.equal(update.mock.callCount(), 1);
  assert.equal(archived.mock.callCount(), 1);
});

test('shared settlement accepts tied group-reaction results and voids legs at neutral odds', async t => {
  const { user, markets, history, session } = wagerFixtures(t);
  const [tied, laterVoided] = markets;
  const autoTag = '[Auto-Daily 2026-12-05]';
  tied.description = autoTag;
  laterVoided.description = autoTag;
  const placed = await call(bets.placeParlayBet, user.id, { amount: 40, bets: [pickYes(tied), pickYes(laterVoided)] });

  tied.result = 'No / Yes';
  await bets.settleBetPredictions(tied, session, new Set(['No', 'Yes']));
  assert.equal(user.balance, 960);
  laterVoided.result = 'Void \u2014 no reactions';
  await bets.settleBetPredictions(laterVoided, session, new Set(), true);
  assert.equal(user.balance, 1120);
  assert.equal(user.betsWon, 1);
  assert.equal(history.get(String(placed.body.bet._id)).settledOdds, 2);
});

function resetDatabase(initial, { missingOnDrop } = {}) {
  const collections = new Map(Object.entries(structuredClone(initial)));
  const writes = [];
  const matches = (document, query) => Object.entries(query).every(([key, value]) => {
    if (value && typeof value === 'object' && '$ne' in value) return document[key] !== value.$ne;
    if (value && typeof value === 'object' && ('$in' in value || '$nin' in value)) {
      const included = (value.$in || value.$nin).some(candidate => (
        candidate instanceof RegExp ? candidate.test(document[key]) : candidate === document[key]
      ));
      return value.$in ? included : !included;
    }
    return document[key] === value;
  });
  const update = (document, changes) => {
    for (const [key, value] of Object.entries(structuredClone(changes.$set))) {
      const [parent, child] = key.split('.');
      if (child) (document[parent] ??= {})[child] = value;
      else document[key] = value;
    }
    for (const key of Object.keys(changes.$unset || {})) delete document[key];
  };
  const db = {
    listCollections: () => ({ toArray: async () => [...collections.keys()].map(name => ({ name })) }),
    collection(name) {
      const documents = () => collections.get(name) || [];
      return {
        countDocuments: async query => documents().filter(doc => matches(doc, query)).length,
        find: query => documents().filter(doc => matches(doc, query)),
        async updateMany(query, changes) {
          writes.push(['updateMany', name]);
          documents().filter(doc => matches(doc, query)).forEach(doc => update(doc, changes));
        },
        async updateOne(query, changes) {
          writes.push(['updateOne', name]);
          update(documents().find(doc => matches(doc, query)), changes);
        },
        async deleteMany(query) {
          writes.push(['deleteMany', name]);
          collections.set(name, documents().filter(doc => !matches(doc, query)));
        },
        async drop() {
          writes.push(['drop', name]);
          collections.delete(name);
          if (name === missingOnDrop) throw Object.assign(new Error('ns not found'), { code: 26 });
        },
      };
    },
  };
  return { mongooseInstance: { connection: { db } }, collections, writes };
}

test('reset defaults to exact read-only counts and execution preserves every credential field', async t => {
  t.mock.method(console, 'log', () => {});
  const password = await bcrypt.hash('local-fixture-secret', 4);
  const human = {
    _id: 'human', username: 'Human', email: 'human@example.invalid', password, emailVerified: true,
    profileImage: '/custom.webp', isBot: false, botProfile: { archetype: '', risk: 0.5 }, role: 'admin',
    status: 'inactive', createdAt: new Date('2024-01-01'), tokenVersion: 7, loginCount: 51,
  };
  const bot = { ...human, _id: 'bot', username: 'DriftPacket', email: 'bot@example.invalid', isBot: true,
    botProfile: { archetype: 'Preserved profile', risk: 0.7, lastSimulatedAt: new Date('2024-01-02') } };
  const old = {
    balance: 50000, betsPlaced: 17, casinoWins: 9, puzzleStreak: 7, bestPuzzleStreak: 15,
    onboardingCompleted: true, starterPackClaimed: true, winStreak: 4, bestWinStreak: 10,
    prestigeLevel: 2, prestigeResets: 2, prestigeMultiplier: 1.5, lastPrestigeAt: new Date(),
    lastBailoutAt: new Date(), inventory: [{ item: 'old', quantity: 2 }], portfolio: [{}],
    activeEffects: [{}], currentBets: ['old'], purchaseHistory: [{}], rpsHistory: [{}],
    transactionHistory: [{}], parlays: [{}], badges: [{}], achievements: ['old'],
    games: { unlocked: ['gacha', 'rps'], nguLevel: 77 }, starterCritterAdoptedAt: new Date(),
    publicProfileCreated: true, clickFrenzyClicks: 359,
  };
  const initial = {
    users: [{ ...human, ...old }, { ...bot, ...old }],
    userhistories: [{}, {}], predictions: [{}, {}, {}], towersessions: [{}], visualpuzzlesessions: [{}], visualpuzzlestats: [{}],
    critters: [{}, {}], userinventories: [{}], servicecatalog: [{ untouched: true }],
    tasks: [{ goalType: 'betsPlaced', completedBy: ['human'] }, { goalType: 'clickFrenzyClicks' }],
    achievements: [{ criteria: 'balance', claimedBy: ['human'] }, { criteria: 'clickFrenzyClicks' }],
  };
  const { mongooseInstance, collections, writes } = resetDatabase(initial, { missingOnDrop: 'critters' });
  const preview = await runReset({ mongooseInstance });
  assert.equal(preview.dryRun, true);
  assert.equal(preview.usersPreserved, 2);
  assert.equal(preview.collectionsToClear.find(entry => entry.name === 'predictions').documents, 3);
  assert.equal(preview.legacyCollectionsToDrop.find(entry => entry.name === 'critters').documents, 2);
  assert.deepEqual(writes, []);
  assert.deepEqual(Object.fromEntries(collections), initial);

  await runReset({ dryRun: false, startingBalance: 1250, mongooseInstance });
  for (const [identity, saved] of [[human, collections.get('users')[0]], [bot, collections.get('users')[1]]]) {
    for (const key of Object.keys(identity)) assert.deepEqual(saved[key], identity[key], key);
    assert.ok(await bcrypt.compare('local-fixture-secret', saved.password));
    assert.deepEqual(saved.games, { unlocked: [] });
    for (const key of ['inventory', 'portfolio', 'activeEffects', 'currentBets', 'purchaseHistory',
      'rpsHistory', 'transactionHistory', 'parlays', 'badges', 'achievements']) assert.deepEqual(saved[key], [], key);
    for (const key of ['betsPlaced', 'casinoWins', 'puzzleStreak', 'bestPuzzleStreak', 'winStreak',
      'bestWinStreak', 'prestigeLevel', 'prestigeResets']) assert.equal(saved[key], 0, key);
    assert.equal(saved.onboardingCompleted, false);
    assert.equal(saved.starterPackClaimed, false);
    assert.equal(saved.prestigeMultiplier, 1);
    assert.equal(saved.lastPrestigeAt, null);
    assert.equal(saved.lastBailoutAt, null);
    for (const key of ['starterCritterAdoptedAt', 'publicProfileCreated', 'clickFrenzyClicks']) assert.ok(!(key in saved));
  }
  assert.equal(collections.get('users')[0].balance, 1250);
  assert.equal(collections.get('users')[1].balance, 697);
  for (const name of ['userhistories', 'predictions', 'towersessions', 'visualpuzzlesessions', 'visualpuzzlestats']) {
    assert.deepEqual(collections.get(name), []);
  }
  for (const name of ['critters', 'userinventories']) assert.ok(!collections.has(name));
  assert.deepEqual(collections.get('tasks'), [{ goalType: 'betsPlaced', completedBy: [] }]);
  assert.deepEqual(collections.get('achievements'), [{ criteria: 'balance', claimedBy: [] }]);
  assert.deepEqual(collections.get('servicecatalog'), [{ untouched: true }]);
});

test('--wipe-users-except=feel keeps the matching admin and bots and clears group reactions', async t => {
  t.mock.method(console, 'log', () => {});
  const admin = {
    _id: 'admin', username: 'Feel', email: 'feel@example.invalid', password: 'fixture-hash',
    role: 'admin', status: 'active', emailVerified: true, profileImage: '/feel.png',
  };
  const bot = { _id: 'bot', username: 'DriftPacket', isBot: true };
  const initial = {
    users: [
      { ...admin, balance: 50_000, inventory: ['item'], loginCount: 21, lastLoginDate: new Date() },
      { _id: 'other', username: 'feel-good', isBot: false },
      { _id: 'legacy', username: 'legacy-user' },
      { ...bot, balance: 50_000, botProfile: { risk: 0.7, lastSimulatedAt: new Date() } },
    ],
    groupreactionparticipants: [{ participantKey: 'test' }],
    groupreactionconfigs: [{
      dailyPrizes: [100], lastIngestedAt: new Date(), lastIngestDateKey: '2024-01-01',
      latestSnapshotAt: new Date(), topMessagesTodayDateKey: '2024-01-01',
      topMessagesToday: [{}], topMessagesAllTime: [{}],
    }],
  };
  const { mongooseInstance, collections, writes } = resetDatabase(initial);
  const flag = '--wipe-users-except=feel';
  assert.throws(() => parseResetArgs(['--wipe-users-except=,']), /username/i);
  const preview = await runReset({ mongooseInstance, ...parseResetArgs([flag]) });
  assert.equal(preview.usersToDelete, 2);
  assert.equal(preview.usersPreserved, 2);
  assert.equal(preview.collectionsToClear.find(entry => entry.name === 'groupreactionparticipants').documents, 1);
  assert.deepEqual(writes, []);
  assert.deepEqual(Object.fromEntries(collections), initial);

  await runReset({ mongooseInstance, ...parseResetArgs([flag, '--execute']) });
  const [savedAdmin, savedBot] = collections.get('users');
  assert.deepEqual(collections.get('users').map(({ _id }) => _id), ['admin', 'bot']);
  for (const [key, value] of Object.entries(admin)) assert.equal(savedAdmin[key], value, key);
  assert.equal(savedAdmin.balance, 1000);
  assert.equal(savedAdmin.onboardingCompleted, true);
  assert.equal(savedAdmin.loginCount, 0);
  assert.equal(savedAdmin.lastLoginDate, undefined);
  assert.deepEqual(savedAdmin.inventory, []);
  assert.equal(savedBot.isBot, true);
  assert.equal(savedBot.balance, 1000);
  assert.deepEqual(savedBot.botProfile, { risk: 0.7, lastSimulatedAt: null });
  assert.deepEqual(collections.get('groupreactionparticipants'), []);
  assert.deepEqual(collections.get('groupreactionconfigs'), [{
    dailyPrizes: [100], lastIngestedAt: null, lastIngestDateKey: '',
    latestSnapshotAt: null, topMessagesTodayDateKey: '', topMessagesToday: [], topMessagesAllTime: [],
  }]);
});
