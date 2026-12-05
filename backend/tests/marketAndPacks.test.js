const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { isDeepStrictEqual } = require('node:util');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const marketAssets = require('../config/marketAssets');
const { memberCards, memberTickerFor } = require('../config/memberTiers');
const { getMarketUniverse } = require('../utils/marketUniverse');
const Auction = require('../models/Auction');
const BossRaid = require('../models/BossRaid');
const MarketAsset = require('../models/MarketAsset');
const User = require('../models/User');
const UserCard = require('../models/UserCard');
const Stake = require('../models/Stake');
const markets = require('../controllers/marketController');
const economy = require('../controllers/economyController');
const marketRouter = require('../routes/markets');
const economyRouter = require('../routes/economy');

const userId = '507f1f77bcf86cd799439011';
const now = new Date();
const alpha = {
  symbol: 'AAA', name: 'Alpha Company', category: 'stock', currentPrice: 120,
  risk: 0.3, dividendYield: 0.1, priceHistory: Array.from({ length: 96 }, (_, i) => ({
    price: i + 25, recordedAt: new Date(+now - (95 - i) * 300000)
  }))
};
const beta = {
  symbol: 'BBB', name: 'Beta Coin', category: 'crypto', currentPrice: 100,
  risk: 0.8, dividendYield: 0, priceHistory: [{ price: 100, recordedAt: now }]
};
const holding = {
  symbol: 'AAA', name: 'Alpha', category: 'stock', quantity: 2,
  avgPrice: 100, lastDividendAt: null
};

function query(run) {
  const result = {
    select: () => result,
    session: () => result,
    sort: () => result,
    populate: () => result,
    lean: async () => run(),
    then: (resolve, reject) => Promise.resolve().then(run).then(resolve, reject)
  };
  return result;
}

function setEnv(t, key, value) {
  const previous = process.env[key];
  process.env[key] = value;
  t.after(() => {
    if (previous === undefined) delete process.env[key];
    else process.env[key] = previous;
  });
}

async function request(handler, { body = {}, query = {}, params = {} } = {}) {
  const result = { status: 200 };
  const res = {
    status(code) {
      result.status = code;
      return res;
    },
    json(payload) {
      result.body = payload;
      return res;
    }
  };
  await handler({ user: { id: userId }, body, query, params }, res);
  return result;
}

function catalogFixture(t, initialRows = [alpha, beta]) {
  let rows = initialRows;
  const find = t.mock.method(MarketAsset, 'find', () => {
    let slice;
    const result = query(() => structuredClone(rows).map(row => ({
      ...row, priceHistory: slice < 0 ? row.priceHistory?.slice(slice) : row.priceHistory?.slice(0, slice),
    })));
    result.select = projection => { slice = projection?.priceHistory?.$slice; return result; };
    return result;
  });
  const bulk = t.mock.method(MarketAsset, 'bulkWrite', async ops => {
    assert.equal(ops.length, 89);
    assert.deepEqual(ops.at(-1).updateMany.update, { $set: { active: false } });
    rows = [alpha, beta];
  });
  const volume = t.mock.method(MarketAsset, 'updateOne', async () => ({ modifiedCount: 1 }));
  return { find, bulk, volume };
}

function accountFixture(t, fields = {}) {
  let account = { id: userId, balance: 100000, portfolio: [], ...structuredClone(fields) };
  t.mock.method(User, 'findById', () => query(() => structuredClone(account)));
  const update = t.mock.method(User, 'findOneAndUpdate', (filter, change) => query(() => {
    assert.equal(filter._id, userId);
    if (filter.balance && account.balance < filter.balance.$gte) return null;
    if (filter.starterPackClaimed && account.starterPackClaimed === true) return null;
    if (filter.$expr && !isDeepStrictEqual(account.portfolio, filter.$expr.$eq[1].$literal)) return null;
    if (filter.portfolio?.$elemMatch) {
      const { symbol, quantity } = filter.portfolio.$elemMatch;
      if (!account.portfolio.some(position => position.symbol === symbol && position.quantity >= quantity.$gte)) return null;
    }
    Object.assign(account, structuredClone(change.$set || {}));
    for (const [key, amount] of Object.entries(change.$inc || {})) {
      account[key] = (account[key] || 0) + amount;
    }
    return structuredClone(account);
  }));
  return {
    update,
    get state() { return structuredClone(account); },
    restore(snapshot) { account = structuredClone(snapshot); }
  };
}

function cardFixture(t, { failAt = Infinity } = {}) {
  const cards = new Map();
  let attempts = 0;
  const upsert = t.mock.method(UserCard, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(options.upsert, true);
    assert.equal(options.includeResultMetadata, true);
    if (++attempts === failAt) throw new Error('Card storage failed');
    const previous = cards.get(filter.cardKey);
    const value = previous ?? { _id: filter.cardKey, ...filter, ...update.$setOnInsert, quantity: 0, xp: 0, level: 1 };
    value.quantity += update.$inc.quantity;
    value.xp += update.$inc.xp;
    cards.set(filter.cardKey, value);
    return { value: { ...value }, lastErrorObject: { updatedExisting: Boolean(previous) } };
  });
  t.mock.method(UserCard, 'deleteOne', async ({ _id, quantity, xp }) => {
    const card = cards.get(_id);
    const deleted = card?.quantity === quantity && card.xp === xp && cards.delete(_id);
    return { deletedCount: Number(deleted) };
  });
  return { cards, upsert };
}

function mockTransaction(t, standalone = false) {
  const session = {};
  return t.mock.method(mongoose.connection, 'transaction', async block => {
    if (standalone) {
      throw Object.assign(new Error('Transaction numbers are only allowed on a replica set member or mongos'), { code: 20 });
    }
    return block(session);
  });
}

test.afterEach(async () => { await markets.stopMarketBackground(); });

test('curated universe has 28 stable member identities and exactly 32 options', () => {
  const cards = memberCards();
  const expected = 'SAFW EFFA FEEL SAME YEHI TOFY ZABA CEO CURL MOHA HAME ALY LEPO NOUR SURR OTHM FAM MIND FREE YASE HASS HATE JUST ZAGH AZAB ZOAI KHAL FANC'
    .split(' ').map(code => 'RPS-' + code);
  assert.equal(cards.length, 28);
  assert.deepEqual(cards.map(card => card.symbol), expected);
  const universe = getMarketUniverse();
  for (const catalog of [marketAssets, universe]) {
    assert.equal(catalog.length, 88);
    assert.equal(new Set(catalog.map(asset => asset.symbol)).size, catalog.length);
    const members = catalog.filter(asset => asset.category === 'rps-member');
    assert.equal(members.length, 28);
    for (const [i, card] of cards.entries()) {
      assert.equal(card.memberSlug, card.name.toLowerCase());
      const asset = members[i];
      assert.deepEqual([asset.symbol, asset.memberSlug, asset.linkedTo, asset.tier],
        [memberTickerFor(card.memberSlug), card.memberSlug, card.memberSlug, card.tier]);
    }
    const options = catalog.filter(asset => asset.category === 'option');
    const stocks = new Map(catalog.filter(asset => asset.category === 'stock').map(asset => [asset.symbol, asset]));
    assert.equal(stocks.size, 25);
    assert.equal(catalog.filter(asset => asset.category === 'crypto').length, 3);
    assert.equal(options.length, 32);
    for (const symbol of ['AAPL', 'NVDA', 'TSLA', 'MSFT', 'META', 'AMD', 'COIN', 'SPY']) {
      const expectedOptions = [0.95, 1.05].flatMap(strike => ['CALL', 'PUT'].map(type =>
        [symbol, type, Math.round(stocks.get(symbol).basePrice * strike)].join('-')
      ));
      assert.deepEqual(options.filter(option => option.externalSymbol === symbol).map(option => option.symbol), expectedOptions);
    }
  }
});

test('startup seed is single-flight and all market reads do no writes or HTTP', async t => {
  setEnv(t, 'ALPHA_VANTAGE_API_KEY', 'offline-market-test');
  const { find, bulk, volume } = catalogFixture(t, []);
  const account = accountFixture(t, { portfolio: [holding] });
  const network = t.mock.method(globalThis, 'fetch', async () => {
    throw new Error('GET must not fetch an external quote');
  });

  const cold = await request(markets.getMarket);
  assert.equal(cold.status, 200);
  assert.deepEqual(cold.body.assets, []);
  assert.equal(bulk.mock.callCount(), 0);

  const firstStart = markets.initMarketBackground();
  assert.equal(firstStart, markets.initMarketBackground());
  await firstStart;
  const [all, filtered] = await Promise.all([
    request(markets.getMarket),
    request(markets.getMarket, { query: { category: 'crypto' } })
  ]);
  assert.equal(bulk.mock.callCount(), 1);
  assert.equal(find.mock.callCount(), 2, 'one empty read and one seeded read total');
  assert.equal(all.status, 200);
  assert.equal(filtered.status, 200);
  assert.deepEqual(filtered.body.assets.map(asset => asset.symbol), ['BBB']);
  assert.deepEqual(filtered.body.portfolio, all.body.portfolio);
  assert.equal(filtered.body.portfolio[0].currentPrice, all.body.assets.find(asset => asset.symbol === 'AAA').currentPrice);
  assert.equal(filtered.body.portfolioValue, 240);
  assert.equal(filtered.body.portfolio[0].gainLoss, 40);
  const listed = all.body.assets.find(asset => asset.symbol === 'AAA');
  assert.deepEqual(listed.sparkline, Array.from({ length: 24 }, (_, i) => i + 97));
  assert.deepEqual(listed.priceHistory.map(point => point.price), listed.sparkline);

  const started = performance.now();
  for (let i = 0; i < 20; i += 1) assert.equal((await request(markets.getMarket)).status, 200);
  t.diagnostic(`Mean warm handler time with in-process database doubles: ${((performance.now() - started) / 20).toFixed(2)} ms`);
  assert.equal(bulk.mock.callCount(), 1);
  assert.equal(find.mock.callCount(), 2);
  assert.equal(volume.mock.callCount(), 0);
  assert.equal(account.update.mock.callCount(), 0);
  assert.equal(network.mock.callCount(), 0);
});

test('quote failures back off and background workers use the requested intervals', async t => {
  setEnv(t, 'ALPHA_VANTAGE_API_KEY', 'offline-market-test');
  let time = Date.now();
  t.mock.method(Date, 'now', () => time);
  t.mock.method(globalThis, 'setInterval', (run, interval) => ({ run, interval, unref() {} }));
  t.mock.method(globalThis, 'clearInterval', () => {});
  t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
  const external = { ...alpha, _id: userId, externalProvider: 'alphavantage', externalSymbol: 'AAA' };
  t.mock.method(MarketAsset, 'find', filter => query(() => filter.externalProvider ? [external] : [alpha]));
  await markets.initMarketBackground();
  const timers = globalThis.setInterval.mock.calls.map(call => call.result);
  assert.deepEqual(timers.map(timer => timer.interval), [300000, 900000]);
  assert.equal(globalThis.fetch.mock.callCount(), 0);

  const quoteTimer = timers[1];
  time += quoteTimer.interval;
  quoteTimer.run();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(globalThis.fetch.mock.callCount(), 1);
  time += quoteTimer.interval;
  quoteTimer.run();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(globalThis.fetch.mock.callCount(), 1);
  time += quoteTimer.interval;
  quoteTimer.run();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(globalThis.fetch.mock.callCount(), 2);
});

test('history route is mounted and returns all 96 stored points on demand', async t => {
  assert.ok(marketRouter.stack.some(layer => layer.route?.path === '/:symbol/history' && layer.route.methods.get));
  t.mock.method(MarketAsset, 'findOne', filter => {
    assert.deepEqual(filter, { symbol: 'AAA' });
    return query(() => alpha);
  });
  const response = await request(markets.getAssetHistory, { params: { symbol: 'aaa' } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { symbol: 'AAA', priceHistory: alpha.priceHistory });
});

test('market shutdown drains failed background work before restarting timers', async t => {
  const timers = t.mock.method(globalThis, 'setInterval', (run, interval) => ({ run, interval, unref() {} }));
  const clear = t.mock.method(globalThis, 'clearInterval', () => {});
  const log = t.mock.method(console, 'error', () => {});
  let rejectDrift;
  const drift = new Promise((resolve, reject) => { rejectDrift = reject; });
  t.mock.method(MarketAsset, 'find', filter => query(() => filter.lastDriftAt ? drift : [alpha]));
  await markets.initMarketBackground();
  timers.mock.calls[0].result.run();
  await new Promise(resolve => setImmediate(resolve));
  const stop = markets.stopMarketBackground();
  assert.equal(markets.stopMarketBackground(), stop);
  const restart = markets.initMarketBackground();
  assert.equal(timers.mock.callCount(), 2);
  assert.equal(clear.mock.callCount(), 2);
  rejectDrift(new Error('Fixture drift failure'));
  await Promise.all([stop, restart]);
  assert.equal(log.mock.callCount(), 1);
  assert.equal(timers.mock.callCount(), 4);
});

test('buy rejects malformed orders and atomically updates coins and cost basis', async t => {
  const { find, volume } = catalogFixture(t);
  const account = accountFixture(t, { balance: 1000, portfolio: [holding] });

  for (const quantity of [NaN, 'NaN', Infinity, -1, 0, 1.5, '1.5', '1junk', 10001, true, null, undefined]) {
    const response = await request(markets.buyAsset, { body: { symbol: 'AAA', quantity } });
    assert.equal(response.status, 400, String(quantity));
  }
  assert.equal(find.mock.callCount(), 0);
  assert.equal(account.update.mock.callCount(), 0);

  await request(markets.getMarket);
  const response = await request(markets.buyAsset, { body: { symbol: 'AAA', quantity: 2 } });
  assert.equal(response.status, 200);
  assert.equal(response.body.balance, 760);
  assert.equal(response.body.portfolioValue, 480);
  assert.deepEqual(response.body.portfolio[0], {
    ...holding, name: alpha.name, quantity: 4, avgPrice: 110, currentPrice: 120,
    currentValue: 480, gainLoss: 40, dividendYield: 0.1, risk: 0.3,
    acquiredAt: account.state.portfolio[0].acquiredAt
  });
  await request(markets.getMarket);
  assert.equal(find.mock.callCount(), 2, 'a committed order invalidates the catalog');
  assert.equal(volume.mock.callCount(), 1);
});

test('sell binds symbol and quantity in one element and liquidates fractional dust once', async t => {
  catalogFixture(t);
  const account = accountFixture(t, {
    portfolio: [{ ...holding, quantity: 0.25 }, { ...holding, symbol: 'BBB', quantity: 10 }]
  });
  const oversized = await request(markets.sellAsset, { body: { symbol: 'AAA', quantity: 2 } });
  assert.equal(oversized.status, 400);
  const [first, second] = await Promise.all([
    request(markets.sellAsset, { body: { symbol: 'AAA', amount: 'all' } }),
    request(markets.sellAsset, { body: { symbol: 'AAA', sellAll: true } })
  ]);
  assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  assert.deepEqual(account.update.mock.calls[0].arguments[0].portfolio, {
    $elemMatch: { symbol: 'AAA', quantity: { $gte: 0.25 } }
  });
  assert.equal(account.state.balance, 100030);
  assert.deepEqual(account.state.portfolio.map(position => position.symbol), ['BBB']);
});

test('dividend claims match the holding snapshot and credit one claim per 24 hours', async t => {
  catalogFixture(t);
  const account = accountFixture(t, { portfolio: [holding] });
  const [first, second] = await Promise.all([
    request(markets.claimDividends),
    request(markets.claimDividends)
  ]);
  assert.deepEqual([first.body.dividendTotal, second.body.dividendTotal].sort(), [0, 24]);
  assert.equal(account.state.balance, 100024);
  assert.equal(account.state.dividendsClaimed, 1);
  assert.ok(account.state.portfolio[0].lastDividendAt instanceof Date);
  const [filter, update] = account.update.mock.calls[0].arguments;
  assert.equal(filter.$expr.$eq[1].$literal[0].lastDividendAt, null);
  assert.deepEqual(update.$inc, { balance: 24, dividendsClaimed: 1 });
  const snapshot = account.state;
  snapshot.portfolio[0].lastDividendAt = new Date(Date.now() - 24 * 60 * 60 * 1000);
  account.restore(snapshot);
  assert.equal((await request(markets.claimDividends)).body.dividendTotal, 24);
  assert.equal(account.state.dividendsClaimed, 2);
});

test('Mongoose preserves the market sell predicate and exact portfolio snapshot on the wire', async t => {
  catalogFixture(t);
  t.mock.method(User, 'findById', () => query(() => ({ balance: 1000, portfolio: [holding] })));
  const write = t.mock.method(User.collection, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(filter._id.toString(), userId);
    assert.deepEqual(filter.$expr.$eq[1].$literal, [holding]);
    assert.deepEqual(filter.portfolio.$elemMatch, { symbol: 'AAA', quantity: { $gte: 2 } });
    assert.deepEqual(update.$inc, { balance: 240, marketTrades: 1 });
    assert.equal(update.$set.portfolio.length, 0);
    assert.equal(options.returnDocument, 'after');
    return { balance: 1240, portfolio: [] };
  });
  const response = await request(markets.sellAsset, { body: { symbol: 'AAA', quantity: 2 } });
  assert.equal(write.mock.callCount(), 1);
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { balance: 1240, payout: 240, portfolio: [], portfolioValue: 0 });
});

test('draw momentum is ignored before any database access', async t => {
  const lookup = t.mock.method(MarketAsset, 'findOne', () => assert.fail('A draw must not move prices'));
  await markets.applyRpsOutcome('safwat', 'draw');
  assert.equal(lookup.mock.callCount(), 0);
});

function memberCatalog(t) {
  const rows = marketAssets.filter(asset => asset.category === 'rps-member').map(asset => ({
    ...asset, currentPrice: asset.basePrice + 13, active: true
  }));
  catalogFixture(t, rows);
  return rows;
}

test('stock vault grants three distinct live stocks and a rare card within the purchase', async t => {
  const members = memberCatalog(t);
  const account = accountFixture(t);
  const transaction = mockTransaction(t);
  const { cards } = cardFixture(t);
  t.mock.method(Math, 'random', () => 0);
  const { status, body } = await request(economy.openCardPack, { body: { pack: 'stock-vault' } });
  assert.equal(status, 200);
  assert.equal(transaction.mock.callCount(), 1);
  assert.equal(body.cost, 35000);
  assert.equal(body.tax, 1050);
  assert.equal(body.bonusCoins, 5000);
  assert.equal(body.balance, 70000);
  assert.equal(body.pulls.length, 1);
  assert.notEqual(body.pulls[0].rarity, 'common');
  assert.equal(cards.size, 1);
  assert.equal(body.stockDrops.length, 3);
  assert.equal(new Set(body.stockDrops.map(drop => drop.symbol)).size, 3);
  for (const drop of body.stockDrops) {
    const asset = members.find(asset => asset.symbol === drop.symbol);
    const position = account.state.portfolio.find(position => position.symbol === drop.symbol);
    assert.deepEqual([drop.name, drop.memberSlug, drop.tier, drop.currentPrice],
      [asset.name, asset.memberSlug, asset.tier, asset.currentPrice]);
    assert.ok(drop.rarity);
    assert.equal(drop.shares, 2);
    assert.equal(drop.totalValue, asset.currentPrice * 2);
    assert.equal(position.quantity, drop.shares);
    assert.equal(position.avgPrice, drop.currentPrice);
  }
});

test('standard packs retain their cards and can roll a 4% stock drop', async t => {
  memberCatalog(t);
  const account = accountFixture(t);
  mockTransaction(t);
  const { cards } = cardFixture(t);
  const random = t.mock.method(Math, 'random', () => 0.039);
  const hit = await request(economy.openCardPack, { body: { pack: 'standard' } });
  assert.equal(hit.status, 200);
  assert.equal(hit.body.pulls.length, 3);
  assert.equal([...cards.values()].reduce((sum, card) => sum + card.quantity, 0), 3);
  assert.equal(hit.body.stockDrops.length, 1);
  assert.equal(account.state.portfolio[0].quantity, 1);
  assert.equal(hit.body.balance, 98500);

  random.mock.mockImplementation(() => 0.04);
  const miss = await request(economy.openCardPack, { body: { pack: 'standard' } });
  assert.equal(miss.status, 200);
  assert.equal(miss.body.stockDrops.length, 0);
});

test('mounted onboarding pack gives one share and two cards exactly once on replay', async t => {
  memberCatalog(t);
  const account = accountFixture(t, { balance: 1000 });
  mockTransaction(t);
  const { cards } = cardFixture(t);
  t.mock.method(Math, 'random', () => 0);

  const secret = 'local-market-test-signing-key';
  setEnv(t, 'JWT_SECRET', secret);
  const app = express();
  app.use('/api/economy', economyRouter);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => new Promise(resolve => server.close(resolve)));
  await once(server, 'listening');
  const token = jwt.sign({ id: userId }, secret);
  const url = `http://127.0.0.1:${server.address().port}/api/economy/starter-pack`;
  const post = () => fetch(url, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
  const responses = await Promise.all([post(), post()]);
  const [first, replay] = responses.sort((a, b) => a.status - b.status);
  const body = await first.json();
  assert.equal((await replay.json()).code, 'STARTER_PACK_ALREADY_CLAIMED');
  assert.equal(first.status, 200);
  assert.equal(replay.status, 409);
  assert.equal(body.pack, 'starter-stock');
  assert.equal(body.pulls.length, 2);
  assert.equal([...cards.values()].reduce((sum, card) => sum + card.quantity, 0), 2);
  assert.equal(body.stockDrops[0].shares, 1);
  assert.equal(body.stockDrops.length, 1);
  assert.equal(body.bonusCoins, 250);
  assert.equal(body.balance, 1250);
  assert.equal(account.state.portfolio[0].quantity, 1);
  assert.equal(account.state.starterPackClaimed, true);
});

test('standalone pack failure reverses the debit and a prior card grant', async t => {
  const account = accountFixture(t);
  mockTransaction(t, true);
  const { cards } = cardFixture(t, { failAt: 2 });
  t.mock.method(Math, 'random', () => 0.5);
  t.mock.method(console, 'error', () => {});
  const response = await request(economy.openCardPack, { body: { pack: 'standard' } });
  assert.equal(response.status, 500);
  assert.equal(cards.size, 0);
  assert.equal(account.state.balance, 100000);
  assert.deepEqual(account.state.portfolio, []);
});

test('standalone staking refunds a failed grant and rejects unbounded stakes', async t => {
  const account = accountFixture(t, { balance: 2000 });
  mockTransaction(t, true);
  t.mock.method(Stake.prototype, 'save', async () => { throw new Error('Stake storage failed'); });
  t.mock.method(console, 'error', () => {});
  for (const amount of [Infinity, true, 1.25, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await request(economy.createStake, { body: { amount, days: 30 } })).status, 400);
  }
  assert.equal(account.update.mock.callCount(), 0);
  assert.equal((await request(economy.createStake, { body: { amount: 1000 } })).status, 500);
  assert.equal(account.state.balance, 2000);
});

test('auction bid debits the new bidder and refunds the prior escrow in the auction session', async t => {
  const session = {};
  const priorBidder = '507f1f77bcf86cd799439012';
  const auctionId = '507f1f77bcf86cd799439013';
  t.mock.method(mongoose.connection, 'transaction', async work => work(session));
  t.mock.method(Auction, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.deepEqual(filter.currentBid, { $lt: 130 });
    assert.ok(filter.endsAt.$gt instanceof Date);
    assert.equal(update.$set.highestBidder, userId);
    return { _id: auctionId, highestBidder: priorBidder, currentBid: 100 };
  });
  t.mock.method(Auction, 'findById', () => query(() => ({ currentBid: 130 })));
  const balance = t.mock.method(User, 'findOneAndUpdate', (filter, update, options) => {
    assert.equal(options.session, session);
    return query(() => ({ balance: 870 }));
  });
  const response = await request(economy.bidAuction, { params: { id: auctionId }, body: { amount: 130 } });
  assert.equal(response.status, 200);
  assert.equal(response.body.balance, 870);
  assert.deepEqual(balance.mock.calls.map(call => call.arguments.slice(0, 2)), [
    [{ _id: userId, balance: { $gte: 130 } }, { $inc: { balance: -130 } }],
    [{ _id: priorBidder }, { $inc: { balance: 100 } }]
  ]);
});

test('boost settlement grants a reward multiplier once in the same transaction', async t => {
  const session = {};
  let settled = false;
  t.mock.method(mongoose.connection, 'transaction', async work => work(session));
  t.mock.method(Auction, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(filter.settled, false);
    if (settled) return null;
    settled = update.$set.settled;
    return { highestBidder: userId, kind: 'boost', title: 'Friday reward', populate: async () => {} };
  });
  t.mock.method(User, 'exists', () => query(() => true));
  const grant = t.mock.method(User, 'updateOne', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(filter._id, userId);
    assert.equal(update.$push.activeEffects.effectValue, 1.25);
    return { modifiedCount: 1 };
  });
  const result = await request(economy.settleAuction, { params: { id: userId } });
  assert.equal(result.status, 200);
  assert.equal(result.body.awardedBoost.effectType, 'reward-multiplier');
  assert.equal((await request(economy.settleAuction, { params: { id: userId } })).status, 404);
  assert.equal(grant.mock.callCount(), 1);
});

test('expired raid reward checks and credits share a transaction and reject a replay', async t => {
  const session = {};
  let claimed = false;
  t.mock.method(mongoose.connection, 'transaction', async work => work(session));
  t.mock.method(BossRaid, 'findOneAndUpdate', async (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(filter.claimedBy.$ne, userId);
    assert.ok(filter.$or[1].endsAt.$lte instanceof Date);
    if (claimed) return null;
    claimed = update.$addToSet.claimedBy === userId;
    return {
      contributions: [{ user: userId, damage: 25 }, { user: 'another', damage: 75 }],
      rewardPool: 50000
    };
  });
  const credit = t.mock.method(User, 'findOneAndUpdate', (filter, update, options) => {
    assert.equal(options.session, session);
    assert.equal(update.$inc.balance, 12500);
    return query(() => ({ balance: 13500 }));
  });
  const result = await request(economy.claimRaidReward, { params: { id: userId } });
  assert.equal(result.status, 200);
  assert.equal(result.body.reward, 12500);
  assert.equal((await request(economy.claimRaidReward, { params: { id: userId } })).status, 404);
  assert.equal(credit.mock.callCount(), 1);
});
