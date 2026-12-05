const ECONOMY_BOTS = require('../config/economyBots');
const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const cron = require('node-cron');
const User = require('../models/User');
const MarketAsset = require('../models/MarketAsset');
const GameProgress = require('../models/GameProgress');
const StoreItem = require('../models/StoreItem');
const Bet = require('../models/Bet');
const Auction = require('../models/Auction');
const BossRaid = require('../models/BossRaid');
const UserCard = require('../models/UserCard');
const configuredBots = require('../config/economyBots');
const market = require('../controllers/marketController');
const { getEconomyOverview } = require('../controllers/economyController');
const { getMarketUniverse } = require('../utils/marketUniverse');
const { getCairoHour } = require('../utils/cairoTime');

delete process.env.MARKET_STOCK_LIMIT;
delete process.env.MARKET_CRYPTO_LIMIT;
const cronMock = test.mock.method(cron, 'schedule', () => {});
const runBotSimulation = require('../jobs/botSimulationJob');
cronMock.mock.restore();
const {
  casinoNet, getCairoActivityMultiplier, claimBotDividends, recalibrateEconomyBots,
} = runBotSimulation;

function seededRandom(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

test('casino simulations track the requested expected returns', (t) => {
  const stake = 100;
  const rounds = 10000;
  const scenarios = [
    ['blackjack', 0.5, -0.0339],
    ['slots', 0.5, -0.1155],
    ['minefield', 0, -0.0736],
    ['minefield', 0.5, -0.0816],
    ['minefield', 1, -0.1296],
    ['coinflip', 0.5, -0.0397],
  ];

  for (const [game, risk, expected] of scenarios) {
    const random = seededRandom(42);
    let net = 0;
    for (let round = 0; round < rounds; round += 1) {
      net += casinoNet(game, stake, risk, random());
    }
    const ev = net / (rounds * stake);
    t.diagnostic(`${game} (risk ${risk}): ${ev.toFixed(4)} of stake per round`);
    assert.ok(Math.abs(ev - expected) < 0.025, `${game} EV ${ev} differs from ${expected}`);
    assert.ok(ev < 0, `${game} EV ${ev} exceeds 0`);
  }
});

test('casino payout thresholds, tax, and blackjack pushes are exact', () => {
  assert.equal(casinoNet('blackjack', 400, 0.5, 0.44499), 392);
  assert.equal(casinoNet('blackjack', 400, 0.5, 0.445), 0);
  assert.equal(casinoNet('blackjack', 400, 0.5, 0.52999), 0);
  assert.equal(casinoNet('blackjack', 400, 0.5, 0.53), -400);
  assert.equal(casinoNet('slots', 100, 0.5, 0.28999), 205);
  assert.equal(casinoNet('slots', 100, 0.5, 0.29), -100);
  assert.equal(casinoNet('coinflip', 15, 0.5, 0.48499), 14);
  assert.equal(casinoNet('coinflip', 15, 0.5, 0.485), -15);
});

test('Cairo schedule covers sleep, daytime, evening, and local midnight', () => {
  for (const [hour, expected] of [[0, 0.85], [1, 0.12], [3, 0.12], [8, 0.12], [9, 0.45],
    [16, 0.45], [17, 0.85], [20, 0.85], [23, 0.85]]) {
    assert.equal(getCairoActivityMultiplier(hour), expected);
  }
  assert.ok(getCairoActivityMultiplier(3) < getCairoActivityMultiplier(20));
  assert.equal(getCairoActivityMultiplier(getCairoHour(new Date('2026-12-04T01:00:00Z'))), 0.12);
  for (const bot of configuredBots) {
    assert.equal(bot.startingBalance, Math.round(350 + bot.activity * 450 + bot.risk * 200));
    assert.ok(bot.startingBalance >= 400 && bot.startingBalance <= 1000);
  }
});

test('dividends pay once per position in any 24-hour window', () => {
  const user = new User({
    balance: 500,
    portfolio: [{ symbol: 'ABC', category: 'stock', quantity: 3 }],
  });
  const assets = new Map([['ABC', { currentPrice: 200, dividendYield: 0.05 }]]);
  const first = new Date('2026-12-03T21:59:00Z');
  const day = 24 * 60 * 60 * 1000;
  assert.equal(claimBotDividends(user, assets, first), 30);
  assert.equal(claimBotDividends(user, assets, new Date(+first + 5 * 60 * 1000)), 0);
  assert.equal(claimBotDividends(user, assets, new Date(+first + day - 1)), 0);
  assert.equal(claimBotDividends(user, assets, new Date(+first + day)), 30);
  assert.equal(user.balance, 560);
  assert.equal(user.dividendsClaimed, 60);
});

test('market drift converges toward base and stays within price bounds', (t) => {
  const random = t.mock.method(Math, 'random', () => 0.5);
  const asset = { basePrice: 100, category: 'stock', currentPrice: 250, volatility: 0.25 };
  for (let tick = 0; tick < 500; tick += 1) market.driftAsset(asset);
  assert.ok(Math.abs(asset.currentPrice - 100) <= 7, `Neutral price drifted to ${asset.currentPrice}`);

  random.mock.mockImplementation(seededRandom(123));
  for (let tick = 0; tick < 500; tick += 1) {
    market.driftAsset(asset);
    assert.ok(asset.currentPrice >= 25 && asset.currentPrice <= 400);
  }
  assert.equal(asset.priceHistory.at(-1).price, asset.currentPrice);

  random.mock.mockImplementation(() => 0);
  asset.volatility = 2;
  assert.equal(market.driftAsset(asset).currentPrice, 25);
  random.mock.mockImplementation(() => 0.999);
  asset.currentPrice = 100;
  asset.volatility = 20;
  assert.equal(market.driftAsset(asset).currentPrice, 400);
});

test('member results track the member perspective and reaction scores move literal slugs', async (t) => {
  t.mock.method(MarketAsset, 'updateOne', async () => ({}));
  t.mock.method(MarketAsset, 'updateMany', async () => ({}));
  const asset = new MarketAsset({ symbol: 'RPS-TEST', name: 'Test', category: 'rps-member', basePrice: 100, currentPrice: 100 });
  const save = t.mock.method(asset, 'save', async () => asset);
  t.mock.method(MarketAsset, 'findOne', async (query) => {
    assert.equal(query.category, 'rps-member');
    assert.ok(query.linkedTo.test('member.1'));
    assert.ok(!query.linkedTo.test('memberX1'));
    return asset;
  });

  await market.recordRpsMarketOutcome('MEMBER.1', false);
  assert.deepEqual([asset.games, asset.wins, asset.losses, asset.currentPrice], [1, 1, 0, 104]);
  await market.recordRpsMarketOutcome('MEMBER.1', true);
  assert.deepEqual([asset.games, asset.wins, asset.losses, asset.currentPrice], [2, 1, 1, 100]);
  await market.applyReactionMomentum('MEMBER.1', 10);
  assert.equal(asset.currentPrice, 106);
  await market.applyReactionMomentum('MEMBER.1', -1);
  assert.equal(asset.currentPrice, 100);
  assert.equal(asset.priceHistory.at(-1).price, 100);
  assert.equal(save.mock.callCount(), 4);
});

test('the default market uses 25 stock listings and BTC, ETH, and SOL', async () => {
  const assets = await getMarketUniverse();
  assert.equal(assets.filter((asset) => asset.category === 'stock').length, 25);
  assert.deepEqual(assets.filter((asset) => asset.category === 'crypto').map((asset) => asset.symbol),
    ['BTC', 'ETH', 'SOL']);
});

test('economy overview values listed shares at market and missing shares at cost', async (t) => {
  const query = {
    sort: () => query,
    limit: () => query,
    populate: () => query,
    lean: async () => [],
  };
  for (const model of ['UserCard', 'Auction', 'EconomyEvent', 'Loan', 'InsurancePolicy', 'Stake']) {
    t.mock.method(mongoose.model(model), 'find', () => query);
  }
  for (const model of ['Guild', 'BossRaid']) {
    t.mock.method(mongoose.model(model), 'findOne', () => query);
  }
  const user = {
    balance: 24000,
    portfolio: [
      { symbol: 'ABC', quantity: 2, avgPrice: 1 },
      { symbol: 'MISSING', quantity: 2, avgPrice: 200 },
    ],
  };
  t.mock.method(User, 'findById', () => ({ select: () => ({ lean: async () => user }) }));
  t.mock.method(MarketAsset, 'find', (filter) => {
    assert.deepEqual(filter, { symbol: { $in: user.portfolio.map((position) => position.symbol) } });
    return { select: () => ({ lean: async () => [{ symbol: 'ABC', currentPrice: 300 }] }) };
  });
  const responses = [];
  const req = { user: { id: 'test-user' } };
  const res = { json: (body) => responses.push(body) };

  await getEconomyOverview(req, res);
  assert.equal(responses[0].league, 'Silver');
  user.portfolio.pop();
  await getEconomyOverview(req, res);
  assert.equal(responses[1].league, 'Bronze');
});

test('recalibration uses live net worth, trims holdings proportionally, and is repeatable', async (t) => {
  const rich = new User({
    username: 'RazorMint', isBot: true, balance: 100000,
    portfolio: [
      { symbol: 'ABC', category: 'stock', quantity: 120, avgPrice: 1 },
      { symbol: 'DEF', category: 'stock', quantity: 60, avgPrice: 1 },
    ],
  });
  const illiquid = new User({
    username: 'StaticWarden', isBot: true, balance: 1000,
    portfolio: [{ symbol: 'EXPENSIVE', category: 'stock', quantity: 10, avgPrice: 1 }],
  });
  const modest = new User({ username: 'ClipForge', isBot: true, balance: 15000 });
  t.mock.method(User, 'find', async (query) => {
    assert.deepEqual(query, { isBot: true });
    return [rich, illiquid, modest];
  });
  t.mock.method(MarketAsset, 'find', () => ({ select: () => ({ lean: async () => [
    { symbol: 'ABC', currentPrice: 600 }, { symbol: 'DEF', currentPrice: 200 },
    { symbol: 'EXPENSIVE', currentPrice: 10000 },
  ] }) }));
  t.mock.method(User.prototype, 'save', async function () {
    assert.equal(this.$where.isBot, true);
    return this;
  });

  const summary = await recalibrateEconomyBots();
  assert.equal(summary.updatedCount, 2);
  assert.deepEqual(summary.bots, [
    { username: 'RazorMint', oldBalance: 100000, newBalance: rich.balance },
    { username: 'StaticWarden', oldBalance: 1000, newBalance: 1500 },
  ]);
  assert.ok(rich.balance >= 1500 && rich.balance <= 9000);
  assert.deepEqual(rich.portfolio.map((position) => position.quantity), [12, 6]);
  assert.equal(illiquid.portfolio[0].quantity, 2);
  assert.equal(modest.balance, 15000);
  assert.deepEqual(await recalibrateEconomyBots(), { updatedCount: 0, bots: [] });
});

test('the cron entry point keeps social spending and daily rewards in the same session', async (t) => {
  const savedEnv = { ...process.env };
  process.env.BOT_SIMULATION_ENABLED = process.env.ECONOMY_BOTS_ENABLED = 'true';
  t.after(() => {
    for (const key of ['BOT_SIMULATION_ENABLED', 'ECONOMY_BOTS_ENABLED']) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-03T20:00:00Z') });
  const random = t.mock.method(Math, 'random', () => 0.99);
  t.mock.method(console, 'log', () => {});
  const error = t.mock.method(console, 'error', () => {});
  const user = new User({ username: 'DriftPacket', isBot: true, balance: 2000 });
  const previous = new mongoose.Types.ObjectId();
  const session = {};
  const progress = new GameProgress({ user: user._id });
  const bet = new Bet({ title: 'Question', options: [{ text: 'Yes', odds: 2 }] });
  const auction = new Auction({ currentBid: 200, startingBid: 200, highestBidder: previous });
  const raid = new BossRaid({ hp: 60 });
  const transaction = t.mock.method(mongoose.connection, 'transaction', (callback) => callback(session));
  t.mock.method(User, 'find', (query) => ({
    select: () => query.username ? { lean: async () => configuredBots } : [user],
  }));
  t.mock.method(User, 'findOne', () => ({ session: async () => user }));
  t.mock.method(User, 'findById', async () => null);
  t.mock.method(MarketAsset, 'find', () => ({ select: () => ({ lean: async () => [] }) }));
  t.mock.method(GameProgress, 'findOne', () => ({ session: async () => progress }));
  t.mock.method(StoreItem, 'findOneAndUpdate', async () => null);
  for (const doc of [user, progress, bet, auction, raid]) {
    t.mock.method(doc, 'save', async (options) => assert.equal(options.session, session));
  }

  const query = (document) => ({ sort: () => ({ session: async () => document }) });
  t.mock.method(Bet, 'findOne', (filter) => {
    assert.equal(filter['predictions.user'].$ne, user._id);
    assert.ok(filter.endTime.$gt instanceof Date);
    return query(bet.predictions.length ? null : bet);
  });
  t.mock.method(Auction, 'findOne', (filter) => {
    assert.equal(filter.highestBidder.$ne, user._id);
    assert.ok(filter.currentBid.$lte <= user.balance * 0.15 - 50);
    return query(auction.bids.length ? null : auction);
  });
  t.mock.method(BossRaid, 'findOne', () => query(raid.defeated ? null : raid));
  t.mock.method(UserCard, 'find', () => ({ sort: () => ({ limit: () => ({ session: async () => [] }) }) }));
  const refund = t.mock.method(User, 'updateOne', async (filter, update, options) => {
    assert.equal(filter._id, previous);
    assert.deepEqual(update, { $inc: { balance: 200 } });
    assert.equal(options.session, session);
  });

  await runBotSimulation();
  assert.equal(transaction.mock.callCount(), 0);
  random.mock.mockImplementation(() => 0);
  await runBotSimulation();
  assert.equal(user.balance, 2000 + 150 - 25 - 250 - 93);
  assert.equal(user.betsPlaced, 1);
  assert.equal(user.gamblingLost, 25);
  assert.equal(user.puzzleSolves, 1);
  assert.equal(bet.predictions[0].amount, 25);
  assert.deepEqual([...bet.options[0].votes], [user._id]);
  assert.equal(auction.currentBid, 250);
  assert.equal(refund.mock.callCount(), 1);
  assert.equal(raid.contributions[0].damage, 74);
  assert.equal(raid.rewardPool, 32);
  assert.equal(raid.active, false);

  await runBotSimulation();
  assert.equal(user.puzzleSolves, 1);
  assert.equal(bet.predictions.length, 1);
  assert.equal(auction.bids.length, 1);
  user.balance = 0;
  await runBotSimulation();
  assert.equal(user.balance, 250);
  user.balance = 0;
  t.mock.timers.tick(60 * 60 * 1000);
  await runBotSimulation();
  assert.equal(user.balance, 0);
  t.mock.timers.tick(60 * 60 * 1000);
  await runBotSimulation();
  assert.equal(user.balance, 250 + 150);
  assert.equal(user.puzzleSolves, 2);

  assert.ok(ECONOMY_BOTS.every(bot => !bot.gameBias.includes('click')));
  assert.equal(user.schema.path('clickFrenzyClicks'), undefined);
  assert.equal(progress.schema.path('frenzyTotal'), undefined);

  user.username = 'ClipForge';
  user.balance = 20000;
  const rolls = [0, 0, 0.475, 0.4, 0.29, 0.9, 0.2, 0, 0.3];
  random.mock.mockImplementation(() => rolls.shift() ?? 0.99);
  await runBotSimulation();
  assert.equal(user.balance, 20384);
  assert.equal(user.casinoPlays, 4);
  assert.equal(user.casinoWins, 2);
  assert.equal(user.slotsPlays, 1);
  assert.equal(user.slotsWins, 0);
  assert.equal(user.gamblingWon, 784);
  assert.equal(user.gamblingLost, 425);

  user.balance = 20000;
  random.mock.mockImplementation(() => 0);
  t.mock.method(UserCard, 'findOne', () => ({ session: async () => null }));
  const packDraw = t.mock.method(UserCard.prototype, 'save', async function (options) {
    assert.equal(options.session, session);
    return this;
  });
  await runBotSimulation();
  assert.equal(user.balance, 20000 + 4 * 392 - 6000);
  assert.equal(packDraw.mock.callCount(), 5);
  assert.equal(error.mock.callCount(), 0);
});
