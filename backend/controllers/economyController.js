const Auction = require('../models/Auction');
const BossRaid = require('../models/BossRaid');
const EconomyEvent = require('../models/EconomyEvent');
const Guild = require('../models/Guild');
const InsurancePolicy = require('../models/InsurancePolicy');
const Loan = require('../models/Loan');
const MarketAsset = require('../models/MarketAsset');
const Stake = require('../models/Stake');
const User = require('../models/User');
const UserCard = require('../models/UserCard');
const mongoose = require('mongoose');
const { createHash } = require('node:crypto');
const { memberCards, TIER_META } = require('../config/memberTiers');
const { addMarketShares, getMarketCatalog, ensureMarketSeed } = require('./marketController');

const PACKS = {
  rookie: {
    cost: 750,
    count: 2,
    minRarity: null,
    stockDropChance: 0.02,
    stockMaxShares: 1,
    label: 'Rookie pack',
    description: 'Cheap entry pack with mostly lower-tier cards.',
  },
  standard: {
    cost: 1500,
    count: 3,
    minRarity: null,
    stockDropChance: 0.04,
    stockMaxShares: 1,
    label: 'Standard pack',
    description: 'Balanced starter pack for building copies.',
  },
  contender: {
    cost: 3500,
    count: 4,
    minRarity: 'uncommon',
    stockDropChance: 0.06,
    stockMaxShares: 2,
    label: 'Contender pack',
    description: 'Skips the weakest floor and improves upgrade odds.',
  },
  elite: {
    cost: 6000,
    count: 5,
    minRarity: 'rare',
    stockDropChance: 0.08,
    stockMaxShares: 2,
    label: 'Elite pack',
    description: 'Rare minimum for stronger roster progress.',
  },
  division: {
    cost: 12000,
    count: 5,
    minRarity: 'epic',
    stockDropChance: 0.10,
    stockMaxShares: 2,
    label: 'Division pack',
    description: 'Epic minimum for serious collection pushes.',
  },
  mythic: {
    cost: 22000,
    count: 6,
    minRarity: 'epic',
    stockDropChance: 0.12,
    stockMaxShares: 3,
    label: 'Mythic chase',
    description: 'High-card count with a strong rarity floor.',
  },
  anomaly: {
    cost: 50000,
    count: 7,
    minRarity: 'legendary',
    stockDropChance: 0.18,
    stockMaxShares: 3,
    label: 'Anomaly case',
    description: 'Expensive chase pack for top-tier cards.',
  },
  'stock-vault': {
    cost: 35000,
    count: 3,
    minRarity: 'rare',
    stockOnly: true,
    guaranteedStocks: 3,
    stockMinShares: 2,
    stockMaxShares: 6,
    label: 'Member Stock Vault',
    description: 'High-roller vault guaranteeing 3 live Member Stock drops plus rare bonus rewards.',
  },
};

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic', 'anomaly'];
const DAY = 24 * 60 * 60 * 1000;
const MAX_ECONOMY_AMOUNT = 1000000;
const STARTER_PACK = {
  count: 2, guaranteedStocks: 1, stockMinShares: 1, stockMaxShares: 1
};
const TAX_RATE = 0.03;
const LEAGUE_THRESHOLDS = [
  { name: 'Obsidian', netWorth: 1000000 },
  { name: 'Diamond', netWorth: 500000 },
  { name: 'Platinum', netWorth: 200000 },
  { name: 'Gold', netWorth: 75000 },
  { name: 'Silver', netWorth: 25000 },
  { name: 'Bronze', netWorth: 0 },
];

const parsePositiveInt = (value, maximum = MAX_ECONOMY_AMOUNT) => {
  if (!['number', 'string'].includes(typeof value) ||
      (typeof value === 'string' && !/^\d+$/.test(value.trim()))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= maximum ? number : null;
};

const cardDefs = () => memberCards();

function weightedPick(pool, weight) {
  const total = pool.reduce((sum, item) => sum + weight(item), 0);
  let roll = Math.random() * total;
  for (const item of pool) {
    roll -= weight(item);
    if (roll < 0) return item;
  }
  return pool.at(-1);
}

function cardPool(minRarity) {
  const minIndex = minRarity ? RARITY_ORDER.indexOf(minRarity) : 0;
  return cardDefs().filter(card => RARITY_ORDER.indexOf(card.rarity) >= minIndex);
}

function leagueFor(netWorth) {
  return LEAGUE_THRESHOLDS.find((league) => netWorth >= league.netWorth)?.name || 'Bronze';
}

async function awardCard(userId, card, quantity = 1, session = null) {
  const existing = await UserCard.findOne({ user: userId, cardKey: card.key }).session(session);
  if (existing) {
    existing.quantity += quantity;
    existing.xp += card.basePower * quantity;
    existing.power = card.basePower + existing.level * 4;
    await existing.save({ session });
    return existing;
  }

  return new UserCard({
    user: userId,
    cardKey: card.key,
    name: card.name,
    tier: card.tier,
    rarity: card.rarity,
    quantity,
    power: card.basePower,
    styleSeed: card.styleSeed,
  }).save({ session });
}

async function drawCardPack(userId, pack, session) {
  const pool = cardPool(pack.minRarity);
  const pulls = [];
  for (let i = 0; i < pack.count; i += 1) {
    pulls.push(await awardCard(userId, weightedPick(pool, card => card.packWeight), 1, session));
  }
  return pulls;
}

exports.buyBotCardPack = async (user, budget, session) => {
  const pack = Object.values(PACKS).reverse().find(candidate => !candidate.stockOnly && candidate.cost <= budget);
  if (!pack) return;

  await drawCardPack(user._id, pack, session);
  user.balance -= pack.cost;
};

exports.getEconomyOverview = async (req, res) => {
  try {
    const [cards, auctions, events, guild, loans, policies, stakes, raid, user] = await Promise.all(
      [
        UserCard.find({ user: req.user.id }).sort({ power: -1 }).lean(),
        Auction.find({ active: true, settled: false })
          .sort({ endsAt: 1 })
          .limit(12)
          .populate('highestBidder', 'username')
          .lean(),
        EconomyEvent.find({ active: true, endsAt: { $gt: new Date() } })
          .sort({ endsAt: 1 })
          .lean(),
        Guild.findOne({ members: req.user.id }).lean(),
        Loan.find({ user: req.user.id, status: 'active' }).lean(),
        InsurancePolicy.find({
          user: req.user.id,
          active: true,
          expiresAt: { $gt: new Date() },
        }).lean(),
        Stake.find({ user: req.user.id, status: 'active' }).lean(),
        BossRaid.findOne(activeRaidFilter()).sort({ createdAt: -1 }).lean(),
        User.findById(req.user.id).select('balance portfolio').lean(),
      ]
    );

    const portfolio = user?.portfolio || [];
    const symbols = [...new Set(portfolio.map((pos) => pos.symbol))];
    const assets = symbols.length
      ? await MarketAsset.find({ symbol: { $in: symbols } }).select('symbol currentPrice').lean()
      : [];
    const prices = new Map(assets.map((asset) => [asset.symbol, asset.currentPrice]));
    const portfolioValue = portfolio.reduce((sum, pos) => {
      const price = prices.has(pos.symbol) ? prices.get(pos.symbol) : (pos.avgPrice || 0);
      return sum + (pos.quantity || 0) * price;
    }, 0);
    res.json({
      balance: user?.balance || 0,
      league: leagueFor((user?.balance || 0) + portfolioValue),
      cards,
      auctions,
      events,
      guild,
      loans,
      policies,
      stakes,
      raid,
      meta: {
        taxRate: TAX_RATE,
        packs: PACKS,
        leagues: LEAGUE_THRESHOLDS,
      },
    });
  } catch (err) {
    console.error('Economy overview error:', err);
    res.status(500).json({ message: 'Failed to load economy overview' });
  }
};

function economyError(status, message, code) {
  return Object.assign(new Error(message), { status, code });
}

function economyFailure(res, err, fallback) {
  if (!err.status) console.error(fallback, err);
  return res.status(err.status || 500).json({
    message: err.status ? err.message : fallback,
    ...(err.status && typeof err.code === 'string' ? { code: err.code } : {}),
  });
}

function standaloneMongo(err) {
  return err?.code === 20 && /Transaction numbers are only allowed/i.test(err.message);
}

async function economyWrite(work, { compensate = false } = {}) {
  try {
    return await mongoose.connection.transaction(session => work(session, () => {}));
  } catch (err) {
    if (!standaloneMongo(err)) throw err;
    if (!compensate) throw economyError(503, 'This operation requires a database replica set');
  }

  const undo = [];
  try {
    return await work(null, action => undo.push(action));
  } catch (err) {
    const failures = [];
    for (const action of undo.reverse()) {
      try {
        await action();
      } catch (failure) {
        failures.push(failure);
      }
    }
    if (failures.length) throw new AggregateError([err, ...failures], 'Economy rollback failed');
    throw err;
  }
}

async function changeBalance(userId, amount, session, filter = {}) {
  const user = await User.findOneAndUpdate(
    { _id: userId, ...filter },
    { $inc: { balance: amount } },
    { returnDocument: 'after', session }
  ).select('balance portfolio').lean();
  if (!user) throw amount < 0
    ? economyError(400, 'Insufficient funds')
    : economyError(404, 'User not found');
  return user;
}

async function debitForGrant(userId, amount, session, undo) {
  const user = await changeBalance(userId, -amount, session, { balance: { $gte: amount } });
  undo(() => changeBalance(userId, amount, null));
  return user;
}

async function createReward(Model, fields, session) {
  return new Model(fields).save({ session });
}

async function upsertCard(userId, card, session, undo) {
  const match = { user: userId, cardKey: card.key };
  const update = {
    $setOnInsert: {
      name: card.name, tier: card.tier, rarity: card.rarity, power: card.basePower, styleSeed: card.styleSeed
    },
    $inc: { quantity: 1, xp: card.basePower }
  };
  const upsert = () => UserCard.findOneAndUpdate(match, update, {
    session, upsert: true, returnDocument: 'after', includeResultMetadata: true, setDefaultsOnInsert: true
  });
  let result;
  try {
    result = await upsert();
  } catch (err) {
    if (session || err.code !== 11000) throw err;
    result = await upsert();
  }

  const saved = result.value;
  const inserted = !result.lastErrorObject.updatedExisting;
  undo(async () => {
    if (inserted) {
      const removed = await UserCard.deleteOne({
        _id: saved._id, quantity: 1, xp: card.basePower, level: 1, power: card.basePower
      });
      if (removed.deletedCount) return;
    }
    const reversed = await UserCard.updateOne(
      { _id: saved._id, quantity: { $gt: 1 }, xp: { $gte: card.basePower } },
      { $inc: { quantity: -1, xp: -card.basePower } }
    );
    if (!reversed.modifiedCount) throw new Error('Could not reverse a member card grant');
  });
  return saved;
}

async function stockRewards(pack, starter) {
  const count = pack.guaranteedStocks || (Math.random() < pack.stockDropChance ? 1 : 0);
  if (!count) return [];

  await ensureMarketSeed();
  const { assets } = await getMarketCatalog();
  const pool = assets.filter(asset => asset.category === 'rps-member' &&
    asset.memberSlug && Object.hasOwn(TIER_META, asset.tier) &&
    Number.isFinite(asset.currentPrice) && asset.currentPrice > 0);
  if (pool.length < count) throw economyError(503, 'Member stocks are unavailable');

  const preferredTiers = starter ? ['S', 'A', 'B', 'C'] : ['S', 'A', 'B', 'Z'];
  const min = pack.stockMinShares ?? 1;
  return Array.from({ length: count }, () => {
    const asset = weightedPick(pool, entry => preferredTiers.includes(entry.tier) ? 5 : 1);
    pool.splice(pool.indexOf(asset), 1);
    return { asset, shares: min + Math.floor(Math.random() * (pack.stockMaxShares - min + 1)) };
  });
}

async function openPack(userId, pack, starter = false) {
  const grants = await stockRewards(pack, starter);
  const pool = cardPool(pack.minRarity);
  const cardCount = pack.stockOnly ? 1 : pack.count;
  const cards = Array.from({ length: cardCount }, () => weightedPick(pool, card => card.packWeight));
  const bonusCoins = starter ? 250 : pack.stockOnly && Math.random() < 0.15 ? 5000 : 0;
  const cost = pack.cost ?? 0;

  const { pulls, balance } = await economyWrite(async (session, undo) => {
    let user;
    if (starter) {
      // A missing flag is equivalent to false for accounts created before onboarding.
      user = await User.findOneAndUpdate(
        { _id: userId, starterPackClaimed: { $in: [false, null] } },
        { $set: { starterPackClaimed: true } },
        { returnDocument: 'after', session }
      ).select('balance portfolio').lean();
      if (!user) throw economyError(409, 'Starter pack already claimed', 'STARTER_PACK_ALREADY_CLAIMED');
      undo(async () => {
        const reversed = await User.updateOne(
          { _id: userId, starterPackClaimed: true }, { $set: { starterPackClaimed: false } }
        );
        if (!reversed.modifiedCount) throw new Error('Could not reopen an incomplete starter pack claim');
      });
    } else {
      user = await debitForGrant(userId, cost, session, undo);
    }

    const pulls = [];
    for (const card of cards) pulls.push(await upsertCard(userId, card, session, undo));
    if (grants.length || bonusCoins) {
      ({ user } = await addMarketShares(userId, grants, { bonus: bonusCoins, initialUser: user, session }));
    }
    return { pulls, balance: user.balance };
  }, { compensate: true });

  const stockDrops = grants.map(({ asset, shares }) => ({
    symbol: asset.symbol,
    name: asset.name,
    tier: asset.tier,
    memberSlug: asset.memberSlug,
    shares,
    currentPrice: asset.currentPrice,
    totalValue: shares * asset.currentPrice,
    rarity: TIER_META[asset.tier].rarity
  }));
  return { pulls, stockDrops, bonusCoins, balance };
}

exports.openCardPack = async (req, res) => {
  try {
    const name = req.body?.pack ?? 'standard';
    if (typeof name !== 'string' || !Object.hasOwn(PACKS, name)) throw economyError(400, 'Invalid card pack');
    const pack = PACKS[name];
    const result = await openPack(req.user.id, pack);
    res.json({ pack: name, cost: pack.cost, tax: Math.floor(pack.cost * TAX_RATE), ...result });
  } catch (err) {
    economyFailure(res, err, 'Could not open pack');
  }
};

exports.claimStarterPack = async (req, res) => {
  try {
    const result = await openPack(req.user.id, STARTER_PACK, true);
    res.json({ pack: 'starter-stock', ...result });
  } catch (err) {
    economyFailure(res, err, 'Could not claim starter pack');
  }
};

exports.upgradeCard = async (req, res) => {
  try {
    const card = await UserCard.findOne({ user: req.user.id, cardKey: req.body.cardKey });
    if (!card) return res.status(404).json({ message: 'Card not found' });
    const required = Math.min(10, 2 + card.level);
    if (card.quantity < required) {
      return res.status(400).json({ message: `Need ${required} copies to upgrade` });
    }

    card.quantity -= required;
    card.level += 1;
    card.power += 8 + card.level * 2;
    card.xp += 100;
    await card.save();
    res.json({ card, required });
  } catch (err) {
    console.error('Card upgrade error:', err);
    res.status(500).json({ message: 'Upgrade failed' });
  }
};

exports.craft = async (req, res) => {
  try {
    const userCards = await UserCard.find({ user: req.user.id, quantity: { $gte: 3 } })
      .sort({ power: 1 })
      .limit(3);
    if (userCards.length < 1)
      return res.status(400).json({ message: 'Need duplicate cards to craft' });

    const card = userCards[0];
    card.quantity -= 3;
    card.xp += 250;
    card.power += 12;
    await card.save();

    const user = await User.findById(req.user.id);
    const reward = 500 + card.level * 150;
    user.balance += reward;
    await user.save();
    res.json({ message: 'Crafted card shards into power', card, reward, balance: user.balance });
  } catch (err) {
    console.error('Craft error:', err);
    res.status(500).json({ message: 'Crafting failed' });
  }
};

exports.createAuction = async (req, res) => {
  try {
    const startingBid = parsePositiveInt(req.body.startingBid);
    const durationHours = parsePositiveInt(req.body.durationHours ?? 12, 72);
    if (!startingBid || !durationHours) throw economyError(400, 'Invalid starting bid or duration');
    const kind = req.body.kind || 'boost';
    const cardKey = req.body.cardKey || '';
    if (kind !== 'boost' && (kind !== 'card' || !cardDefs().some(card => card.key === cardKey))) {
      throw economyError(400, 'Invalid auction reward');
    }

    const title = String(req.body.title || 'Player Auction').slice(0, 80);
    const auction = await Auction.create({
      title, kind, cardKey,
      description: String(req.body.description || '').slice(0, 240),
      startingBid,
      currentBid: startingBid,
      endsAt: new Date(Date.now() + durationHours * 60 * 60 * 1000),
    });
    res.status(201).json({ auction });
  } catch (err) {
    economyFailure(res, err, 'Could not create auction');
  }
};

exports.bidAuction = async (req, res) => {
  try {
    const amount = parsePositiveInt(req.body.amount);
    if (!amount) throw economyError(400, 'Invalid bid amount');
    const { auction, balance } = await economyWrite(async session => {
      const previous = await Auction.findOneAndUpdate(
        {
          _id: req.params.id, active: true, settled: false,
          endsAt: { $gt: new Date() }, currentBid: { $lt: amount }
        },
        {
          $set: { currentBid: amount, highestBidder: req.user.id },
          $push: { bids: { bidder: req.user.id, amount } }
        },
        { returnDocument: 'before', session }
      );
      if (!previous) {
        const active = await Auction.exists({
          _id: req.params.id, active: true, settled: false, endsAt: { $gt: new Date() }
        }).session(session);
        if (active) throw economyError(400, 'Bid must beat current bid');
        throw economyError(404, 'Auction not available');
      }

      const ownBid = String(previous.highestBidder) === req.user.id;
      const debit = ownBid ? amount - previous.currentBid : amount;
      const user = await changeBalance(req.user.id, -debit, session, { balance: { $gte: debit } });
      if (previous.highestBidder && !ownBid) {
        await changeBalance(previous.highestBidder, previous.currentBid, session);
      }
      const auction = await Auction.findById(previous._id).session(session)
        .populate('highestBidder', 'username').lean();
      return { auction, balance: user.balance };
    });
    res.json({ auction, balance });
  } catch (err) {
    economyFailure(res, err, 'Bid failed');
  }
};

exports.settleAuction = async (req, res) => {
  try {
    const result = await economyWrite(async session => {
      const auction = await Auction.findOneAndUpdate(
        {
          _id: req.params.id, settled: false,
          $or: [{ endsAt: { $lte: new Date() } }, { active: false }]
        },
        { $set: { settled: true, active: false } },
        { returnDocument: 'after', session }
      );
      if (!auction) throw economyError(404, 'Auction is not ready to settle');

      let awardedCard = null;
      let awardedBoost = null;
      let refunded = 0;
      if (auction.highestBidder) {
        const winner = auction.highestBidder;
        if (!(await User.exists({ _id: winner }).session(session))) throw economyError(404, 'Winning bidder not found');
        const def = auction.kind === 'card' && cardDefs().find(card => card.key === auction.cardKey);
        if (def) {
          awardedCard = await upsertCard(winner, def, session, () => {});
        } else if (auction.kind === 'boost') {
          awardedBoost = {
            effectType: 'reward-multiplier',
            effectValue: 1.25,
            sourceName: auction.title,
            consumable: true,
            expiresAt: new Date(Date.now() + DAY)
          };
          const updated = await User.updateOne({ _id: winner }, { $push: { activeEffects: awardedBoost } }, { session });
          if (!updated.modifiedCount) throw economyError(404, 'Winning bidder not found');
        } else {
          // Older auctions can contain reward types with no associated item.
          refunded = auction.currentBid;
          await changeBalance(winner, refunded, session);
        }
        await auction.populate({ path: 'highestBidder', select: 'username', options: { session } });
      }
      return { auction, awardedCard, awardedBoost, refunded };
    });
    res.json(result);
  } catch (err) {
    economyFailure(res, err, 'Settlement failed');
  }
};

exports.borrowLoan = async (req, res) => {
  try {
    const principal = parsePositiveInt(req.body.amount, 100000);
    if (!principal) throw economyError(400, 'Invalid loan amount');
    const interestRate = principal > 25000 ? 0.18 : 0.12;
    const outstanding = Math.ceil(principal * (1 + interestRate));

    const { loan, balance } = await economyWrite(async (session, undo) => {
      const activeLoans = await Loan.find({ user: req.user.id, status: 'active' }).select('slot').session(session).lean();
      if (activeLoans.length >= 2) throw economyError(400, 'Too many active loans');
      const occupied = new Set(activeLoans.map(loan => loan.slot));
      const slot = [1, 2].find(candidate => !occupied.has(candidate));
      const loan = await createReward(Loan, {
        user: req.user.id, slot, principal, outstanding, interestRate,
        dueAt: new Date(Date.now() + 7 * DAY)
      }, session);
      undo(async () => {
        const removed = await Loan.deleteOne({ _id: loan._id, status: 'active', outstanding });
        if (!removed.deletedCount) throw new Error('Could not reverse an uncredited loan');
      });
      const user = await changeBalance(req.user.id, principal, session);
      return { loan, balance: user.balance };
    }, { compensate: true });
    res.status(201).json({ loan, balance });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'A concurrent loan request used the same slot' });
    economyFailure(res, err, 'Loan failed');
  }
};

exports.repayLoan = async (req, res) => {
  try {
    const { loan, balance } = await economyWrite(async (session, undo) => {
      const filter = { _id: req.params.id, user: req.user.id, status: 'active' };
      const current = await Loan.findOne(filter).session(session).lean();
      if (!current) throw economyError(404, 'Loan not found');
      const amount = parsePositiveInt(current.outstanding, Number.MAX_SAFE_INTEGER);
      if (!amount) throw economyError(409, 'Invalid outstanding loan balance');
      const user = await debitForGrant(req.user.id, amount, session, undo);
      const loan = await Loan.findOneAndUpdate(
        { ...filter, outstanding: amount },
        { $set: { outstanding: 0, status: 'repaid' } },
        { returnDocument: 'after', session }
      );
      if (!loan) throw economyError(409, 'Loan changed. Try again.');
      return { loan, balance: user.balance };
    }, { compensate: true });
    res.json({ loan, balance });
  } catch (err) {
    economyFailure(res, err, 'Repay failed');
  }
};

exports.buyInsurance = async (req, res) => {
  try {
    const type = req.body.type;
    if (!['casino', 'market', 'minefield'].includes(type)) throw economyError(400, 'Invalid policy type');
    const market = type === 'market';
    const premium = market ? 2500 : 1500;

    const result = await economyWrite(async (session, undo) => {
      const user = await debitForGrant(req.user.id, premium, session, undo);
      const policy = await createReward(InsurancePolicy, {
        user: req.user.id,
        type,
        premium,
        coverageRate: market ? 0.25 : 0.35,
        maxCoverage: market ? 15000 : 8000,
        expiresAt: new Date(Date.now() + DAY),
      }, session);
      return { policy, balance: user.balance };
    }, { compensate: true });
    res.status(201).json(result);
  } catch (err) {
    economyFailure(res, err, 'Insurance failed');
  }
};

exports.createStake = async (req, res) => {
  try {
    const amount = parsePositiveInt(req.body.amount);
    const days = parsePositiveInt(req.body.days ?? 7, 30);
    if (!amount || !days) throw economyError(400, 'Invalid stake amount or duration');

    const result = await economyWrite(async (session, undo) => {
      const user = await debitForGrant(req.user.id, amount, session, undo);
      const stake = await createReward(Stake, {
        user: req.user.id, amount, apr: days >= 14 ? 0.22 : 0.14,
        lockedUntil: new Date(Date.now() + days * DAY)
      }, session);
      return { stake, balance: user.balance };
    }, { compensate: true });
    res.status(201).json(result);
  } catch (err) {
    economyFailure(res, err, 'Stake failed');
  }
};

exports.claimStake = async (req, res) => {
  try {
    const result = await economyWrite(async (session, undo) => {
      const now = new Date();
      const stake = await Stake.findOneAndUpdate(
        { _id: req.params.id, user: req.user.id, status: 'active', lockedUntil: { $lte: now } },
        { $set: { status: 'claimed', claimedAt: now } },
        { returnDocument: 'after', session }
      );
      if (!stake) throw economyError(404, 'Stake not found, already claimed, or still locked');
      undo(async () => {
        const reversed = await Stake.updateOne(
          { _id: stake._id, status: 'claimed', claimedAt: now },
          { $set: { status: 'active', claimedAt: null } }
        );
        if (!reversed.modifiedCount) throw new Error('Could not reverse an unpaid stake claim');
      });

      const days = Math.max(1, (stake.lockedUntil - stake.createdAt) / DAY);
      const reward = Math.floor(stake.amount * (1 + stake.apr * (days / 365)));
      if (!parsePositiveInt(reward, Number.MAX_SAFE_INTEGER)) throw economyError(409, 'Invalid stake reward');
      const user = await changeBalance(req.user.id, reward, session);
      return { stake, reward, balance: user.balance };
    }, { compensate: true });
    res.json(result);
  } catch (err) {
    economyFailure(res, err, 'Claim failed');
  }
};

async function requireGuildSlot(userId, session) {
  // Serialize membership changes for the same user across different guilds.
  const locked = await User.updateOne({ _id: userId }, { $inc: { __v: 1 } }, { session });
  if (!locked.modifiedCount) throw economyError(404, 'User not found');
  return Guild.findOne({ members: userId }).session(session);
}

exports.createGuild = async (req, res) => {
  try {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    const tag = typeof req.body.tag === 'string' ? req.body.tag.trim().toUpperCase() : '';
    if (!name || name.length > 32 || !tag || tag.length > 5) {
      throw economyError(400, 'Guild name and tag must be 1-32 and 1-5 characters');
    }

    const guild = await economyWrite(async session => {
      if (await requireGuildSlot(req.user.id, session)) throw economyError(400, 'Already in a guild');
      return createReward(Guild, { name, tag, owner: req.user.id, members: [req.user.id] }, session);
    });
    res.status(201).json({ guild });
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'Guild name or tag is already in use' });
    economyFailure(res, err, 'Guild creation failed');
  }
};

exports.joinGuild = async (req, res) => {
  try {
    const guild = await economyWrite(async session => {
      const existing = await requireGuildSlot(req.user.id, session);
      if (existing) {
        if (String(existing._id) === req.params.id) return existing;
        throw economyError(400, 'Already in a guild');
      }
      const updated = await Guild.findByIdAndUpdate(
        req.params.id, { $addToSet: { members: req.user.id } }, { returnDocument: 'after', session }
      );
      if (!updated) throw economyError(404, 'Guild not found');
      return updated;
    });
    res.json({ guild });
  } catch (err) {
    economyFailure(res, err, 'Join failed');
  }
};

exports.contributeGuild = async (req, res) => {
  try {
    const amount = parsePositiveInt(req.body.amount);
    if (!amount) throw economyError(400, 'Invalid contribution');
    const result = await economyWrite(async (session, undo) => {
      const membership = { members: req.user.id };
      const current = await Guild.findOne(membership).select('_id').session(session).lean();
      if (!current) throw economyError(404, 'Join a guild first');
      const user = await debitForGrant(req.user.id, amount, session, undo);
      const guild = await Guild.findOneAndUpdate({ _id: current._id, ...membership }, [
        {
          $set: {
            treasury: { $add: [{ $ifNull: ['$treasury', 0] }, amount] },
            xp: { $add: [{ $ifNull: ['$xp', 0] }, Math.floor(amount / 10)] },
            seasonScore: { $add: [{ $ifNull: ['$seasonScore', 0] }, amount] }
          }
        },
        { $set: { level: { $add: [1, { $floor: { $divide: ['$xp', 5000] } }] } } }
      ], { returnDocument: 'after', updatePipeline: true, session });
      if (!guild) throw economyError(409, 'Guild membership changed. Try again.');
      return { guild, balance: user.balance };
    }, { compensate: true });
    res.json(result);
  } catch (err) {
    economyFailure(res, err, 'Contribution failed');
  }
};

function activeRaidFilter(now = new Date()) {
  return { active: true, endsAt: { $gt: now }, hp: { $gt: 0 } };
}

async function ensureRaid(session) {
  const existing = await BossRaid.findOne(activeRaidFilter()).sort({ createdAt: -1 }).session(session);
  if (existing) return existing;
  const last = await BossRaid.findOne().sort({ createdAt: -1, _id: -1 }).select('_id').session(session).lean();
  // Concurrent first attacks after a raid ends must contend on the same new raid.
  const suffix = last?._id.toString() ?? 'first';
  const key = createHash('sha256').update(`house-edge:${suffix}`).digest('hex').slice(0, 24);
  return createReward(BossRaid, {
    _id: new mongoose.Types.ObjectId(key),
    name: 'The House Edge',
    bossKey: 'house-edge',
    maxHp: 250000,
    hp: 250000,
    rewardPool: 50000,
    endsAt: new Date(Date.now() + 3 * DAY)
  }, session);
}

exports.getRaidDamage = (amount, cards) => {
  const cardPower = cards.reduce((sum, card) => sum + card.power, 0);
  return Math.floor(amount * 0.8 + cardPower * 3);
};

exports.attackRaid = async (req, res) => {
  try {
    const amount = parsePositiveInt(req.body.amount);
    if (!amount) throw economyError(400, 'Invalid attack amount');

    const result = await economyWrite(async session => {
      const cards = await UserCard.find({ user: req.user.id }).sort({ power: -1 }).limit(5).session(session);
      const raid = await ensureRaid(session);
      const damage = Math.max(1, exports.getRaidDamage(amount, cards));
      const hp = Math.max(0, raid.hp - damage);
      const user = await changeBalance(req.user.id, -amount, session, { balance: { $gte: amount } });
      const updated = await BossRaid.findOneAndUpdate(
        { _id: raid._id, ...activeRaidFilter() },
        {
          $set: { hp, active: hp > 0, defeated: hp === 0 },
          $inc: { rewardPool: Math.floor(amount * 0.35) },
          $push: { contributions: { user: req.user.id, damage } }
        },
        { returnDocument: 'after', session }
      );
      if (!updated) throw economyError(409, 'Raid ended. Try again.');
      return { raid: updated, damage, balance: user.balance };
    });
    res.json(result);
  } catch (err) {
    if (err.code === 11000) return res.status(409).json({ message: 'A new raid started. Try again.' });
    economyFailure(res, err, 'Raid attack failed');
  }
};

exports.claimRaidReward = async (req, res) => {
  try {
    const result = await economyWrite(async session => {
      const filter = {
        _id: req.params.id,
        $or: [{ active: false }, { endsAt: { $lte: new Date() } }],
        claimedBy: { $ne: req.user.id }
      };
      const raid = await BossRaid.findOneAndUpdate(
        filter, { $addToSet: { claimedBy: req.user.id } }, { returnDocument: 'after', session }
      );
      if (!raid) throw economyError(404, 'No claimable raid reward');

      let totalDamage = 0;
      let userDamage = 0;
      for (const entry of raid.contributions) {
        totalDamage += entry.damage || 0;
        if (String(entry.user) === req.user.id) userDamage += entry.damage || 0;
      }
      if (!totalDamage || !userDamage) throw economyError(400, 'No raid contribution found');

      const reward = Math.floor(raid.rewardPool * (userDamage / totalDamage));
      const user = await changeBalance(req.user.id, reward, session);
      return { raid, reward, balance: user.balance };
    });
    res.json(result);
  } catch (err) {
    economyFailure(res, err, 'Reward claim failed');
  }
};

exports.createMarketEvent = async (req, res) => {
  try {
    const presets = [
      {
        name: 'Dividend Week',
        type: 'market',
        description: 'Dividend assets get more attention.',
        modifier: 1.15,
      },
      {
        name: 'Member Stock Derby',
        type: 'member-stock',
        description: 'RPS member stocks move faster for a short window.',
        modifier: 1.25,
      },
      {
        name: 'Liquidity Drain',
        type: 'sink',
        description: 'Auction taxes and high-risk play remove more coins.',
        modifier: 1.1,
      },
    ];
    const preset = presets[Math.floor(Math.random() * presets.length)];
    const event = await EconomyEvent.create({
      ...preset,
      endsAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
    });
    res.status(201).json({ event });
  } catch (err) {
    console.error('Market event error:', err);
    res.status(500).json({ message: 'Could not create event' });
  }
};
