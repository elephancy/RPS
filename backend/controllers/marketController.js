const MarketAsset = require('../models/MarketAsset');
const User = require('../models/User');
const rewardMultiplier = require('../utils/rewardMultiplier');
const { fetchAlphaCryptoQuote, fetchAlphaQuote } = require('../utils/marketData');
const { getMarketUniverse } = require('../utils/marketUniverse');
const {
  PRESTIGE_RESET_BALANCE,
  prestigeMultiplier,
  prestigeThreshold
} = require('../utils/prestige');

function clampPrice(price) {
  return Math.max(5, Math.round(price));
}

function roundDecimal(value, places = 3) {
  const number = Number(value) || 0;
  return Number(number.toFixed(places));
}

function normalizeMarketAsset(asset) {
  return {
    ...asset,
    risk: roundDecimal(asset.risk, 3),
    dividendYield: roundDecimal(asset.dividendYield, 4),
    volatility: roundDecimal(asset.volatility, 4),
    externalChange24h: asset.externalChange24h == null ? null : roundDecimal(asset.externalChange24h, 2)
  };
}

function assetVolatility(asset) {
  return Math.max(0.02, Number(asset.volatility) || 0.1);
}

function meanReversion(base, current) {
  return ((base - current) / Math.max(1, base)) * 0.08;
}

function movePrice(asset, rate) {
  const base = asset.basePrice;
  const current = asset.currentPrice || base;
  const min = Math.max(5, Math.round(base * 0.25));
  const max = Math.max(min, Math.round(base * 4));
  asset.currentPrice = Math.max(min, Math.min(max, Math.round(current * (1 + rate))));
  recordPricePoint(asset);
}

async function findMemberAsset(memberSlug) {
  const escaped = memberSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = new RegExp(`^${escaped}(?![\\s\\S])`, 'i');
  const active = { category: 'rps-member', active: true };
  return await MarketAsset.findOne({ ...active, linkedTo: exact }) ||
    MarketAsset.findOne({ ...active, memberSlug: exact });
}

function recordPricePoint(asset) {
  asset.priceHistory = Array.isArray(asset.priceHistory) ? asset.priceHistory : [];
  const now = new Date();
  const last = asset.priceHistory[asset.priceHistory.length - 1];
  const point = {
    price: Number(asset.currentPrice) || Number(asset.basePrice) || 0,
    externalPrice: asset.externalPrice ?? null,
    change24h: asset.externalChange24h ?? null,
    recordedAt: now
  };

  if (last && now - new Date(last.recordedAt || 0) < 5 * 60 * 1000) {
    asset.priceHistory[asset.priceHistory.length - 1] = point;
  } else {
    asset.priceHistory.push(point);
  }

  if (asset.priceHistory.length > 96) {
    asset.priceHistory = asset.priceHistory.slice(-96);
  }
}

function driftAsset(asset) {
  const current = asset.currentPrice || asset.basePrice;
  const randomSwing = (Math.random() - 0.5) * assetVolatility(asset);
  movePrice(asset, meanReversion(asset.basePrice, current) + randomSwing);
  asset.lastDriftAt = new Date();
  return asset;
}

exports.driftAsset = driftAsset;

const DRIFT_INTERVAL = 5 * 60 * 1000;
const QUOTE_INTERVAL = 15 * 60 * 1000;
const CATALOG_TTL = 15 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const USER_FIELDS = 'balance portfolio prestigeLevel activeEffects';
const CATEGORIES = new Set(['rps-member', 'stock', 'crypto', 'option', 'all']);

let seedPromise;
let seeded = false;
let catalog;
let catalogLoad;
let generation = 0;
let background;
let stoppingBackground;
let nextQuoteAttempt = 0;
let quoteFailures = 0;

function invalidateCatalog() {
  catalog = null;
  generation += 1;
}

function ensureMarketSeed() {
  if (seeded) return Promise.resolve();
  if (!seedPromise) {
    seedPromise = (async () => {
      const assets = getMarketUniverse();
      const now = new Date();
      await MarketAsset.bulkWrite([
        ...assets.map(asset => ({
          updateOne: {
            filter: { symbol: asset.symbol },
            update: {
              $set: { ...asset, active: true },
              $setOnInsert: {
                currentPrice: asset.basePrice,
                priceHistory: [{ price: asset.basePrice, recordedAt: now }],
                lastDriftAt: now
              }
            },
            upsert: true
          }
        })),
        {
          updateMany: {
            filter: { symbol: { $nin: assets.map(asset => asset.symbol) }, active: { $ne: false } },
            update: { $set: { active: false } }
          }
        }
      ]);
      seeded = true;
      invalidateCatalog();
    })().finally(() => { seedPromise = null; });
  }
  return seedPromise;
}
exports.ensureMarketSeed = ensureMarketSeed;

function applyExternalQuote(asset, quote) {
  if (!Number.isFinite(quote?.price) || quote.price <= 0) return false;
  const base = asset.basePrice;
  const change = Number.isFinite(quote.change24h) ? quote.change24h : 0;
  const direction = asset.symbol.includes('-PUT-') ? -1 : 1;

  asset.currentPrice = asset.category === 'option'
    ? clampPrice(base * (1 + direction * (change / 100) * 2.5))
    : clampPrice(base * Math.max(0.2, Math.min(5, quote.price / base)));
  asset.externalPrice = quote.price;
  asset.externalChange24h = Number.isFinite(quote.change24h) ? quote.change24h : null;
  // Use the local fetch time so a market closure does not requeue the same symbol immediately.
  asset.externalUpdatedAt = new Date();
  asset.lastDriftAt = new Date();
  recordPricePoint(asset);
  return true;
}

async function savePriceChange(load, change) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const asset = await load();
    if (!asset || change(asset) === false) return null;
    // Serialize price and history changes while allowing concurrent volume increments.
    asset.$where = { __v: asset.__v ?? { $exists: false } };
    asset.increment();
    try {
      const updated = await asset.save();
      invalidateCatalog();
      return updated;
    } catch (err) {
      if (!['VersionError', 'DocumentNotFoundError'].includes(err.name) || attempt === 3) throw err;
    }
  }
}

async function driftMarket() {
  const now = Date.now();
  const filter = {
    active: true,
    lastDriftAt: { $lte: new Date(now - DRIFT_INTERVAL) },
    $or: [{ externalUpdatedAt: null }, { externalUpdatedAt: { $lte: new Date(now - QUOTE_INTERVAL) } }]
  };
  const assets = await MarketAsset.find(filter).select('_id').lean();
  for (let offset = 0; offset < assets.length; offset += 8) {
    const results = await Promise.allSettled(assets.slice(offset, offset + 8).map(({ _id }) =>
      savePriceChange(() => MarketAsset.findOne({ _id, ...filter }), driftAsset)
    ));
    const failure = results.find(result => result.status === 'rejected');
    if (failure) console.error('Market drift update failed:', failure.reason);
  }
}

async function refreshExternalPrices() {
  if (!process.env.ALPHA_VANTAGE_API_KEY || Date.now() < nextQuoteAttempt) return;
  const cutoff = new Date(Date.now() - QUOTE_INTERVAL);
  const due = { $or: [{ externalUpdatedAt: null }, { externalUpdatedAt: { $lte: cutoff } }] };
  const filter = { active: true, externalProvider: 'alphavantage', ...due };
  const assets = await MarketAsset.find(filter)
    .sort({ externalUpdatedAt: 1, symbol: 1 }).select('_id category externalSymbol').lean();

  const groups = new Map();
  for (const asset of assets) {
    const crypto = asset.category === 'crypto';
    const key = (crypto ? 'crypto:' : 'quote:') + asset.externalSymbol;
    if (!groups.has(key)) groups.set(key, { crypto, symbol: asset.externalSymbol, ids: [] });
    groups.get(key).ids.push(asset._id);
  }

  const limit = Math.max(1, Math.min(50, Math.trunc(Number(process.env.MARKET_QUOTE_BATCH_SIZE)) || 8));
  const batch = [...groups.values()].slice(0, limit);
  let failed = false;
  for (let offset = 0; offset < batch.length && !failed; offset += 3) {
    const results = await Promise.allSettled(batch.slice(offset, offset + 3).map(async group => {
      const fetchQuote = group.crypto ? fetchAlphaCryptoQuote : fetchAlphaQuote;
      const quote = await fetchQuote(group.symbol);
      if (!Number.isFinite(quote?.price) || quote.price <= 0) return false;
      for (const _id of group.ids) {
        await savePriceChange(() => MarketAsset.findOne({ _id, ...filter }), asset =>
          applyExternalQuote(asset, quote)
        );
      }
      return true;
    }));
    failed = results.some(result => result.status === 'rejected' || !result.value);
  }

  quoteFailures = failed ? Math.min(5, quoteFailures + 1) : 0;
  nextQuoteAttempt = failed ? Date.now() + QUOTE_INTERVAL * 2 ** quoteFailures : 0;
}

exports.initMarketBackground = function initMarketBackground() {
  if (background) return background.ready;
  if (stoppingBackground) return stoppingBackground.then(exports.initMarketBackground);
  const state = { timers: [], tasks: new Set() };
  background = state;

  function schedule(task, interval) {
    let running = false;
    const timer = setInterval(() => {
      if (running || background !== state) return;
      running = true;
      const work = Promise.resolve().then(task)
        .catch(err => console.error('Market background task failed:', err))
        .finally(() => {
          running = false;
          state.tasks.delete(work);
        });
      state.tasks.add(work);
    }, interval);
    timer.unref();
    state.timers.push(timer);
  }

  state.ready = ensureMarketSeed().then(async () => {
    await getMarketCatalog();
    if (background !== state) return;
    schedule(driftMarket, DRIFT_INTERVAL);
    schedule(refreshExternalPrices, QUOTE_INTERVAL);
  }).catch(err => {
    if (background === state) background = null;
    state.timers.forEach(clearInterval);
    throw err;
  });
  return state.ready;
};

exports.stopMarketBackground = function stopMarketBackground() {
  if (stoppingBackground) return stoppingBackground;
  const state = background;
  background = null;
  state?.timers.forEach(clearInterval);
  stoppingBackground = Promise.allSettled(state ? [state.ready, ...state.tasks] : []).then(() => {
    nextQuoteAttempt = 0;
    quoteFailures = 0;
    invalidateCatalog();
    stoppingBackground = null;
  });
  return stoppingBackground;
};

async function readCatalog() {
  // Include retired assets for valuation and liquidation of legacy holdings.
  return MarketAsset.find({})
    .select({ __v: 0, priceHistory: { $slice: -24 } })
    .sort({ category: 1, symbol: 1 }).lean();
}

async function getMarketCatalog() {
  if (catalog && Date.now() < catalog.expiresAt) return catalog;
  if (!catalogLoad) {
    catalogLoad = (async () => {
      if (seedPromise) await seedPromise;
      let version = generation;
      let rows = await readCatalog();
      for (let attempt = 0; version !== generation && attempt < 3; attempt += 1) {
        version = generation;
        rows = await readCatalog();
      }
      const bySymbol = new Map();
      const assets = [];
      for (const row of rows) {
        const asset = normalizeMarketAsset(row);
        bySymbol.set(asset.symbol, asset);
        if (asset.active === false) continue;
        const priceHistory = (asset.priceHistory || []).slice(-24).map(point => ({
          price: point.price,
          recordedAt: point.recordedAt,
          ...(point.externalPrice == null ? {} : { externalPrice: point.externalPrice }),
          ...(point.change24h == null ? {} : { change24h: point.change24h })
        }));
        assets.push({ ...asset, priceHistory, sparkline: priceHistory.map(point => point.price).filter(Number.isFinite) });
      }
      const snapshot = { assets, bySymbol, expiresAt: Date.now() + CATALOG_TTL };
      if (version === generation) catalog = snapshot;
      return snapshot;
    })().finally(() => { catalogLoad = null; });
  }
  return catalogLoad;
}
exports.getMarketCatalog = getMarketCatalog;

function getPortfolioSnapshot(user, { bySymbol }) {
  const portfolio = (user.portfolio || []).map(position => {
    const asset = bySymbol.get(position.symbol);
    const quantity = position.quantity || 0;
    const avgPrice = position.avgPrice || 0;
    const currentPrice = asset?.currentPrice ?? avgPrice;
    const currentValue = Math.round(quantity * currentPrice);
    return {
      ...position,
      name: position.name && asset?.active === false ? position.name : asset?.name || position.name || position.symbol,
      category: asset?.category || position.category,
      quantity,
      avgPrice,
      currentPrice,
      currentValue,
      gainLoss: currentValue - Math.round(quantity * avgPrice),
      risk: asset?.risk ?? 0,
      dividendYield: asset?.dividendYield ?? position.dividendYield ?? 0,
      lastDividendAt: position.lastDividendAt ?? null
    };
  });
  return { portfolio, portfolioValue: portfolio.reduce((sum, position) => sum + position.currentValue, 0) };
}

function marketError(status, message) {
  return Object.assign(new Error(message), { status });
}

function respondError(res, err, fallback) {
  if (!err.status) console.error(fallback, err);
  return res.status(err.status || 500).json({ message: err.status ? err.message : fallback });
}

async function updatePortfolio(userId, plan, { session = null, initialUser } = {}) {
  let user = initialUser;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    user ??= await User.findById(userId).select(USER_FIELDS).session(session).lean();
    if (!user) throw marketError(404, 'User not found');

    const portfolio = user.portfolio || [];
    const { update, filter, result } = plan(user, portfolio);
    if (!update) return { user, result };

    // Match the array used to calculate quantities, cost basis, and cooldowns.
    // Balance increments stay independent of deposits and other credits.
    const updated = await User.findOneAndUpdate({
      _id: userId,
      ...filter,
      $expr: { $eq: [{ $ifNull: ['$portfolio', []] }, { $literal: portfolio }] }
    }, update, { returnDocument: 'after', session }).select(USER_FIELDS).lean();
    if (updated) return { user: updated, result };
    user = null;
  }
  throw marketError(409, 'Portfolio changed. Try again.');
}

function addMarketShares(userId, grants, { debit = 0, bonus = 0, trade = false, session, initialUser } = {}) {
  return updatePortfolio(userId, (user, portfolio) => {
    if (debit > 0 && user.balance < debit) throw marketError(400, 'Insufficient funds');
    const positions = new Map(portfolio.map((position, index) => [position.symbol, index]));
    const next = portfolio.slice();
    for (const { asset, shares } of grants) {
      const index = positions.get(asset.symbol);
      const existing = next[index];
      const quantity = (existing?.quantity || 0) + shares;
      const avgPrice = ((existing?.avgPrice || 0) * (existing?.quantity || 0) + asset.currentPrice * shares) / quantity;
      const position = {
        ...existing,
        symbol: asset.symbol,
        name: asset.name,
        category: asset.category,
        quantity,
        avgPrice,
        dividendYield: asset.dividendYield,
        lastDividendAt: existing?.lastDividendAt ?? null,
        acquiredAt: existing?.acquiredAt || new Date()
      };
      if (index === undefined) {
        positions.set(asset.symbol, next.length);
        next.push(position);
      } else {
        next[index] = position;
      }
    }
    const increment = {};
    if (bonus !== debit) increment.balance = bonus - debit;
    if (trade) increment.marketTrades = 1;
    return {
      filter: debit > 0 ? { balance: { $gte: debit } } : {},
      update: { $set: { portfolio: next }, ...(Object.keys(increment).length && { $inc: increment }) }
    };
  }, { session, initialUser });
}
exports.addMarketShares = addMarketShares;

function orderQuantity(value) {
  if (!['number', 'string'].includes(typeof value) || (typeof value === 'string' && !/^\d+$/.test(value.trim()))) {
    return null;
  }
  const amount = Number(value);
  return Number.isInteger(amount) && amount > 0 && amount <= 10000 ? amount : null;
}

function orderSymbol(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9.-]{0,31}$/i.test(value) ? value.toUpperCase() : null;
}

async function recordVolume(symbol, amount) {
  invalidateCatalog();
  try {
    await MarketAsset.updateOne({ symbol }, { $inc: { volume: amount } });
  } catch (err) {
    // Volume is telemetry. The trade was already committed in the user's document.
    console.error('Market volume update failed:', err);
  } finally {
    invalidateCatalog();
  }
}

exports.getMarket = async (req, res) => {
  try {
    const category = req.query?.category ?? 'all';
    if (!CATEGORIES.has(category)) throw marketError(400, 'Invalid market category');
    const authenticatedUser = req.user;
    // The auth middleware already loaded this account.
    const userRead = typeof authenticatedUser.toObject === 'function'
      ? {
          balance: authenticatedUser.balance,
          prestigeLevel: authenticatedUser.prestigeLevel,
          portfolio: (authenticatedUser.portfolio || []).map(position => position.toObject())
        }
      : User.findById(authenticatedUser.id).select('balance portfolio prestigeLevel').lean();
    const [snapshot, user] = await Promise.all([
      getMarketCatalog(),
      userRead
    ]);
    if (!user) throw marketError(404, 'User not found');

    const balance = user.balance || 0;
    const prestigeLevel = user.prestigeLevel || 0;
    const threshold = prestigeThreshold(prestigeLevel);
    res.json({
      assets: category === 'all' ? snapshot.assets : snapshot.assets.filter(asset => asset.category === category),
      ...getPortfolioSnapshot(user, snapshot),
      balance,
      prestigeLevel,
      prestigeMultiplier: prestigeMultiplier(prestigeLevel),
      threshold,
      nextThreshold: threshold,
      nextMultiplier: prestigeMultiplier(prestigeLevel + 1),
      canPrestige: balance >= threshold
    });
  } catch (err) {
    respondError(res, err, 'Failed to load market');
  }
};

exports.getAssetHistory = async (req, res) => {
  try {
    const symbol = orderSymbol(req.params.symbol);
    if (!symbol) throw marketError(404, 'Asset not found');
    const asset = await MarketAsset.findOne({ symbol }).select({ symbol: 1, priceHistory: { $slice: -96 } }).lean();
    if (!asset) throw marketError(404, 'Asset not found');
    res.json({ symbol: asset.symbol, priceHistory: (asset.priceHistory || []).slice(-96) });
  } catch (err) {
    respondError(res, err, 'Failed to load market history');
  }
};

exports.buyAsset = async (req, res) => {
  try {
    const { symbol: input, quantity, amount = quantity } = req.body || {};
    const shares = orderQuantity(amount);
    if (!shares) throw marketError(400, 'Quantity must be an integer from 1 to 10000');
    const symbol = orderSymbol(input);
    if (!symbol) throw marketError(404, 'Asset not found');
    const snapshot = await getMarketCatalog();
    const asset = snapshot.bySymbol.get(symbol);
    if (!asset || asset.active === false) throw marketError(404, 'Asset not found');
    if (!Number.isFinite(asset.currentPrice) || asset.currentPrice <= 0) {
      throw marketError(503, 'Asset price unavailable');
    }

    const { user } = await addMarketShares(req.user.id, [{ asset, shares }], {
      debit: asset.currentPrice * shares, trade: true
    });
    await recordVolume(symbol, shares);
    res.json({ balance: user.balance, ...getPortfolioSnapshot(user, snapshot) });
  } catch (err) {
    respondError(res, err, 'Purchase failed');
  }
};

exports.sellAsset = async (req, res) => {
  try {
    const { symbol: input, quantity, amount = quantity, sellAll } = req.body || {};
    const all = sellAll === true || amount === 'all';
    const shares = all ? null : orderQuantity(amount);
    if (!all && !shares) throw marketError(400, 'Quantity must be an integer from 1 to 10000 or all');
    const symbol = orderSymbol(input);
    if (!symbol) throw marketError(404, 'Asset not found');
    const snapshot = await getMarketCatalog();
    const asset = snapshot.bySymbol.get(symbol);
    if (!asset) throw marketError(404, 'Asset not found');
    if (!Number.isFinite(asset.currentPrice) || asset.currentPrice <= 0) {
      throw marketError(503, 'Asset price unavailable');
    }

    const { user, result } = await updatePortfolio(req.user.id, (user, portfolio) => {
      const index = portfolio.findIndex(position => position.symbol === symbol && position.quantity > 0);
      const position = portfolio[index];
      const amountSold = all ? position?.quantity : shares;
      if (!position || !Number.isFinite(amountSold) || position.quantity < amountSold) {
        throw marketError(400, 'Not enough holdings');
      }
      const payout = asset.currentPrice * amountSold;
      const next = portfolio.slice();
      if (position.quantity === amountSold) next.splice(index, 1);
      else next[index] = { ...position, quantity: position.quantity - amountSold };

      return {
        filter: { portfolio: { $elemMatch: { symbol, quantity: { $gte: amountSold } } } },
        update: { $set: { portfolio: next }, $inc: { balance: payout, marketTrades: 1 } },
        result: { payout, amountSold }
      };
    });
    await recordVolume(symbol, result.amountSold);
    res.json({ balance: user.balance, payout: result.payout, ...getPortfolioSnapshot(user, snapshot) });
  } catch (err) {
    respondError(res, err, 'Sell failed');
  }
};

exports.claimDividends = async (req, res) => {
  try {
    const snapshot = await getMarketCatalog();
    const now = new Date();
    const { user, result: dividendTotal } = await updatePortfolio(req.user.id, (user, portfolio) => {
      let total = 0;
      const multiplier = rewardMultiplier(user);
      const next = portfolio.map(position => {
        const asset = snapshot.bySymbol.get(position.symbol);
        if (!asset?.dividendYield || asset.active === false ||
            now - new Date(position.lastDividendAt || 0) < DAY) return position;
        const amount = Math.round(position.quantity * asset.currentPrice * asset.dividendYield * multiplier);
        if (!Number.isFinite(amount) || amount <= 0) return position;
        total += amount;
        return { ...position, lastDividendAt: now };
      });
      return {
        update: total ? { $set: { portfolio: next }, $inc: { balance: total, dividendsClaimed: 1 } } : null,
        result: total
      };
    });
    res.json({ dividendTotal, balance: user.balance, ...getPortfolioSnapshot(user, snapshot) });
  } catch (err) {
    respondError(res, err, 'Failed to claim dividends');
  }
};

exports.prestige = async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('prestigeLevel').lean();
    if (!user) throw marketError(404, 'User not found');
    const currentLevel = user.prestigeLevel || 0;
    const required = prestigeThreshold(currentLevel);
    const nextLevel = currentLevel + 1;
    const updated = await User.findOneAndUpdate({
      _id: req.user.id,
      prestigeLevel: currentLevel === 0 ? { $in: [0, null] } : currentLevel,
      balance: { $gte: required }
    }, {
      $set: {
        balance: PRESTIGE_RESET_BALANCE, portfolio: [], prestigeLevel: nextLevel,
        prestigeMultiplier: prestigeMultiplier(nextLevel), lastPrestigeAt: new Date()
      },
      $inc: { prestigeResets: 1 }
    }, { returnDocument: 'after' }).select('balance prestigeLevel prestigeMultiplier').lean();
    if (!updated) throw marketError(400, `Reach ${required.toLocaleString()} coins to prestige.`);

    res.json({
      message: 'Prestige complete',
      balance: updated.balance,
      prestigeLevel: updated.prestigeLevel,
      prestigeMultiplier: updated.prestigeMultiplier,
      nextThreshold: prestigeThreshold(nextLevel),
      nextMultiplier: prestigeMultiplier(nextLevel + 1)
    });
  } catch (err) {
    respondError(res, err, 'Prestige failed');
  }
};

async function applyRpsOutcome(memberSlug, outcome) {
  if (typeof memberSlug !== 'string' || !memberSlug.trim() || !['win', 'lose', 'loss'].includes(outcome)) return;
  const userWon = outcome === 'win';
  try {
    return await savePriceChange(() => findMemberAsset(memberSlug.trim()), asset => {
      asset.games += 1;
      if (userWon) {
        asset.losses += 1;
        asset.streak = asset.streak <= 0 ? asset.streak - 1 : -1;
      } else {
        asset.wins += 1;
        asset.streak = asset.streak >= 0 ? asset.streak + 1 : 1;
      }
      const trend = userWon ? -0.04 : 0.04;
      movePrice(asset, trend + 0.1 * meanReversion(asset.basePrice, asset.currentPrice));
      asset.lastDriftAt = new Date();
    });
  } catch (err) {
    console.error('Market RPS outcome update failed:', err);
  }
}
exports.applyRpsOutcome = applyRpsOutcome;
exports.recordRpsMarketOutcome = (memberSlug, outcome) =>
  applyRpsOutcome(memberSlug, typeof outcome === 'boolean' ? (outcome ? 'win' : 'lose') : outcome);

exports.applyReactionMomentum = async (memberSlug, relativeScore) => {
  if (typeof memberSlug !== 'string' || !memberSlug.trim() || !Number.isFinite(relativeScore)) return;
  return savePriceChange(() => findMemberAsset(memberSlug.trim()), asset => {
    const momentum = Math.max(-0.06, Math.min(0.06, relativeScore * 0.06));
    asset.currentPrice = clampPrice((asset.currentPrice || asset.basePrice) * (1 + momentum));
    recordPricePoint(asset);
  });
};
