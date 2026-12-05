const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const cron = require('node-cron');
const mongoose = require('mongoose');
const User = require('../models/User');
const UserHistory = require('../models/UserHistory');
const GameProgress = require('../models/GameProgress');
const StoreItem = require('../models/StoreItem');
const MarketAsset = require('../models/MarketAsset');
const Bet = require('../models/Bet');
const Auction = require('../models/Auction');
const BossRaid = require('../models/BossRaid');
const UserCard = require('../models/UserCard');
const ECONOMY_BOTS = require('../config/economyBots');
const RPS_BOTS = require('../config/rpsBots');
const checkAndAwardBadges = require('../utils/checkAndAwardBadges');
const checkAndAwardAchievements = require('../utils/checkAndAwardAchievements');
const { buyBotCardPack, getRaidDamage } = require('../controllers/economyController');
const {
  CAIRO_TIMEZONE, getCairoDateKey, getCairoHour, getPreviousCairoDateKey,
} = require('../utils/cairoTime');

const RPS_CHOICES = ['rock', 'paper', 'scissors'];
const RPS_BEATS = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
const HOUSE_TAX_RATE = 0.02;
const HOUR_MS = 60 * 60 * 1000;
const CASH_SOFT_LIMIT = 15000;
const NET_WORTH_LIMIT = 25000;
const MAX_POSITION_QUANTITY = 12;
const profilesByUsername = new Map(ECONOMY_BOTS.map((bot) => [bot.username, bot]));

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const chance = (probability) => Math.random() < probability;
const pick = (values) => values[Math.floor(Math.random() * values.length)];
const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const simulationEnabled = () => (
  process.env.BOT_SIMULATION_ENABLED === 'true' && process.env.ECONOMY_BOTS_ENABLED === 'true'
);

function getCairoActivityMultiplier(cairoHour) {
  if (cairoHour >= 1 && cairoHour < 9) return 0.12;
  if (cairoHour >= 9 && cairoHour < 17) return 0.45;
  return 0.85;
}

function botProfile(user) {
  return profilesByUsername.get(user.username) || {
    ...ECONOMY_BOTS[0],
    ...user.botProfile?.toObject(),
  };
}

function portfolioValue(portfolio, assetMap) {
  return portfolio.reduce((sum, position) => {
    const price = assetMap.get(position.symbol)?.currentPrice ?? position.avgPrice ?? 0;
    return sum + price * position.quantity;
  }, 0);
}

async function ensureEconomyBots() {
  const existing = await User.find({ username: { $in: [...profilesByUsername.keys()] } })
    .select('username').lean();
  const taken = new Set(existing.map((user) => user.username));
  const missing = ECONOMY_BOTS.filter((bot) => !taken.has(bot.username));
  if (!missing.length) return;

  const password = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
  const now = new Date();
  for (const bot of missing) {
    await User.updateOne(
      { username: bot.username },
      {
        $setOnInsert: {
          email: `${bot.username.toLowerCase()}@bots.rps.local`,
          password,
          balance: bot.startingBalance,
          emailVerified: true,
          isBot: true,
          createdAt: now,
          updatedAt: now,
          botProfile: {
            archetype: bot.archetype,
            risk: bot.risk,
            activity: bot.activity,
            spending: bot.spending,
          },
          games: {
            unlocked: ['casino', 'minefield', 'rps', 'puzzle-rush'],
          },
        },
      },
      { upsert: true, timestamps: false }
    );
  }
}

function applyBailout(user, assetMap, now) {
  if (user.balance >= 50 || user.balance + portfolioValue(user.portfolio, assetMap) >= 50) return;
  const lastBailoutAt = user.get('lastBailoutAt');
  if (lastBailoutAt && now - new Date(lastBailoutAt) < 2 * HOUR_MS) return;

  user.balance += 250;
  // Persist the shared cooldown even on versions of User that predate the bailout field.
  user.set('lastBailoutAt', now, { strict: false });
}

function simulatePuzzle(user, progress, now) {
  const dateKey = getCairoDateKey(now);
  const previous = progress.puzzleRushStreak;
  if (previous?.lastSolvedDate === dateKey) return;

  const reward = randomInt(150, 300);
  const current = previous?.lastSolvedDate === getPreviousCairoDateKey(dateKey)
    ? (previous.current || 0) + 1
    : 1;
  progress.puzzleRushStreak = {
    current,
    best: Math.max(previous?.best || 0, current),
    lastSolvedDate: dateKey,
    lastReward: reward,
  };
  user.puzzleSolves += 1;
  user.balance += reward;
}

async function simulateStore(user, bot, session) {
  const wealthy = user.balance > CASH_SOFT_LIMIT;
  if (!chance(wealthy ? 0.8 : 0.12 + bot.spending * 0.28)) return;

  const budget = user.balance * (wealthy ? 0.45 : 0.08 + bot.spending * 0.28);
  if (wealthy && chance(0.65)) {
    await buyBotCardPack(user, budget, session);
    return;
  }

  const item = await StoreItem.findOneAndUpdate(
    { active: true, stock: { $gt: 0 }, price: { $gt: 0, $lte: budget } },
    { $inc: { stock: -1 } },
    { sort: { price: -1 }, session }
  );
  if (!item) {
    if (wealthy) await buyBotCardPack(user, budget, session);
    return;
  }

  user.balance -= item.price;
  user.storePurchases += 1;
  const existing = user.inventory.find((slot) => String(slot.item) === String(item._id));
  if (existing) {
    existing.quantity += 1;
  } else {
    user.inventory.push({ item: item._id, quantity: 1 });
  }
  const purchasedAt = new Date();
  user.purchaseHistory = [...user.purchaseHistory, { item: item._id, purchasedAt }].slice(-25);
  await UserHistory.create([{
    user: user._id,
    kind: 'purchase',
    payload: { item: item._id, name: item.name, price: item.price, purchasedAt },
    createdAt: purchasedAt,
  }], { session });
}

function claimBotDividends(user, assetMap, now = new Date()) {
  let total = 0;
  for (const position of user.portfolio) {
    const asset = assetMap.get(position.symbol);
    if (!asset?.dividendYield) continue;
    if (position.lastDividendAt && !(now - new Date(position.lastDividendAt) >= 24 * HOUR_MS)) continue;

    const payout = Math.round(position.quantity * asset.currentPrice * asset.dividendYield);
    if (payout <= 0) continue;
    position.lastDividendAt = now;
    total += payout;
  }
  user.balance += total;
  user.dividendsClaimed += total;
  return total;
}

async function recordTrade(asset, quantity, session) {
  const result = await MarketAsset.updateOne(
    { _id: asset._id, currentPrice: asset.currentPrice, active: { $ne: false } },
    { $inc: { volume: quantity } },
    { session }
  );
  return result.modifiedCount === 1;
}

async function simulateMarkets(user, bot, { activeAssets, tradableAssets, assetMap }, session, now) {
  const currentValue = portfolioValue(user.portfolio, assetMap);
  const maxExposure = Math.min(10000, Math.max(1500, user.balance * (0.18 + bot.risk * 0.38)));

  if (activeAssets.length && user.balance > 600 && currentValue < maxExposure && chance(0.32 + bot.activity * 0.26)) {
    const preferred = activeAssets.filter((asset) => bot.marketBias.includes(asset.category));
    const asset = pick(preferred.length ? preferred : activeAssets);
    const position = user.portfolio.find((pos) => pos.symbol === asset.symbol);
    const budget = Math.min(maxExposure - currentValue, user.balance * (0.05 + bot.risk * 0.12));
    const quantity = Math.min(
      MAX_POSITION_QUANTITY - (position?.quantity || 0),
      Math.floor(budget / asset.currentPrice)
    );

    if (quantity > 0 && await recordTrade(asset, quantity, session)) {
      const cost = quantity * asset.currentPrice;
      if (position) {
        const totalQuantity = position.quantity + quantity;
        position.avgPrice = (position.avgPrice * position.quantity + cost) / totalQuantity;
        position.quantity = totalQuantity;
        position.dividendYield = asset.dividendYield;
      } else {
        user.portfolio.push({
          symbol: asset.symbol,
          name: asset.name,
          category: asset.category,
          quantity,
          avgPrice: asset.currentPrice,
          dividendYield: asset.dividendYield,
        });
      }
      user.balance -= cost;
      user.marketTrades += 1;
    }
  }

  if (user.portfolio.length && chance(0.08 + bot.risk * 0.14)) {
    const position = pick(user.portfolio);
    const asset = tradableAssets.get(position.symbol);
    if (asset && position.quantity > 0) {
      const sold = Math.min(position.quantity, Math.ceil(position.quantity * (0.2 + Math.random() * 0.4)));
      if (await recordTrade(asset, sold, session)) {
        position.quantity -= sold;
        user.balance += sold * asset.currentPrice;
        user.marketTrades += 1;
        user.portfolio = user.portfolio.filter((pos) => pos.quantity > 0);
      }
    }
  }

  if (user.portfolio.length && chance(0.08)) claimBotDividends(user, tradableAssets, now);
}

function netProfit(stake, multiplier = 1) {
  return Math.floor(stake * multiplier * (1 - HOUSE_TAX_RATE));
}

function casinoNet(game, stake, risk, roll = Math.random()) {
  switch (game) {
    case 'blackjack':
      if (roll < 0.445) return netProfit(stake);
      return roll < 0.53 ? 0 : -stake;
    case 'slots':
      return roll < 0.29 ? netProfit(stake, 2.1) : -stake;
    case 'minefield':
      return roll < 0.48 - risk * 0.14 ? netProfit(stake, 0.95 + risk * 0.65) : -stake;
    case 'coinflip':
      return roll < 0.485 ? netProfit(stake) : -stake;
    default:
      throw new Error(`Unknown economy bot game: ${game}`);
  }
}

function simulateRps(user, stake) {
  const opponent = pick(RPS_BOTS);
  const yourPick = pick(RPS_CHOICES);
  // A uniform player move makes the result fair against any opponent bias.
  const roll = Math.random();
  const theirPick = roll < opponent.bias.rock
    ? 'rock'
    : roll < opponent.bias.rock + opponent.bias.paper ? 'paper' : 'scissors';
  const outcome = yourPick === theirPick ? 'draw' : RPS_BEATS[yourPick] === theirPick ? 'win' : 'lose';
  user.rpsPlays += 1;
  if (outcome === 'win') user.rpsWins += 1;
  user.rpsHistory.push({
    opponent: opponent.name,
    opponentType: 'bot',
    opponentMood: opponent.mood,
    buyIn: stake,
    yourPick,
    theirPick,
    outcome,
  });
  if (outcome === 'draw') return 0;
  return outcome === 'win' ? netProfit(stake) : -stake;
}

function simulateGames(user, bot, progress, now) {
  const plays = Math.round(1 + bot.activity * 4);
  for (let i = 0; i < plays; i += 1) {
    const game = pick(bot.gameBias);
    if (game === 'puzzle') {
      simulatePuzzle(user, progress, now);
      continue;
    }

    const stake = clamp(Math.round(user.balance * (0.015 + bot.risk * 0.035)), 15, 400);
    if (user.balance < stake) continue;

    const net = game === 'rps' ? simulateRps(user, stake) : casinoNet(game, stake, bot.risk);
    if (game === 'minefield') {
      user.minefieldPlays += 1;
      if (net > 0) user.minefieldWins += 1;
    } else if (game !== 'rps') {
      user.casinoPlays += 1;
      if (net > 0) user.casinoWins += 1;
      if (game === 'slots') {
        user.slotsPlays += 1;
        if (net > 0) user.slotsWins += 1;
      }
    }

    user.balance += net;
    if (net > 0) user.gamblingWon += net;
    if (net < 0) user.gamblingLost -= net;
    if (net !== 0) user.recordGameOutcome?.(net > 0);
  }
}

async function predictOnBet(user, session) {
  if (user.balance < 100 || !chance(0.15)) return;

  const bet = await Bet.findOne({
    result: { $in: [null, ''] },
    endTime: { $gt: new Date() },
    'predictions.user': { $ne: user._id },
    'options.0': { $exists: true },
  }).sort({ endTime: 1 }).session(session);
  if (!bet) return;

  const option = pick(bet.options);
  const amount = randomInt(25, clamp(Math.floor(user.balance * 0.25), 25, 150));
  bet.predictions.push({ user: user._id, choice: option.text, amount });
  option.votes.addToSet(user._id);
  await bet.save({ session });
  user.balance -= amount;
  user.gamblingLost += amount;
  user.betsPlaced += 1;
  user.currentBets.addToSet(bet._id);
}

async function bidOnAuction(user, session) {
  const budget = Math.floor(user.balance * 0.15);
  if (budget < 50 || !chance(0.12)) return;

  const auction = await Auction.findOne({
    active: true,
    settled: false,
    endsAt: { $gt: new Date() },
    highestBidder: { $ne: user._id },
    startingBid: { $lte: budget },
    currentBid: { $lte: budget - 50 },
  }).sort({ endsAt: 1 }).session(session);
  if (!auction) return;

  const previous = auction.highestBidder;
  const previousAmount = auction.currentBid;
  const amount = Math.max(auction.startingBid, previousAmount + 50);
  auction.highestBidder = user._id;
  auction.currentBid = amount;
  auction.bids.push({ bidder: user._id, amount });
  await auction.save({ session });
  if (previous) {
    await User.updateOne({ _id: previous }, { $inc: { balance: previousAmount } }, { session });
  }
  user.balance -= amount;
}

async function hitBossRaid(user, session) {
  if (user.balance < 100 || !chance(0.15)) return;

  const raid = await BossRaid.findOne({
    active: true,
    defeated: false,
    hp: { $gt: 0 },
    endsAt: { $gt: new Date() },
  }).sort({ endsAt: 1 }).session(session);
  if (!raid) return;

  const amount = clamp(Math.floor(user.balance * 0.05), 20, 100);
  const cards = await UserCard.find({ user: user._id }).sort({ power: -1 }).limit(5).session(session);
  const damage = getRaidDamage(amount, cards);

  user.balance -= amount;
  raid.hp = Math.max(0, raid.hp - damage);
  raid.rewardPool += Math.floor(amount * 0.35);
  raid.contributions.push({ user: user._id, damage });
  if (raid.hp === 0) {
    raid.defeated = true;
    raid.active = false;
  }
  await raid.save({ session });
}

async function simulateSession(candidate, bot, market) {
  return mongoose.connection.transaction(async (session) => {
    const user = await User.findOne({
      _id: candidate._id,
      isBot: true,
      status: 'active',
      'botProfile.lastSimulatedAt': candidate.botProfile?.lastSimulatedAt || null,
    }).session(session);
    if (!user) return false;

    const now = new Date();
    const progress = (await GameProgress.findOne({ user: user._id }).session(session))
      || new GameProgress({ user: user._id });
    applyBailout(user, market.assetMap, now);
    simulateGames(user, bot, progress, now);
    await simulateMarkets(user, bot, market, session, now);
    await simulateStore(user, bot, session);
    await predictOnBet(user, session);
    await bidOnAuction(user, session);
    await hitBossRaid(user, session);

    user.botProfile = {
      archetype: bot.archetype,
      risk: bot.risk,
      activity: bot.activity,
      spending: bot.spending,
      lastSimulatedAt: now,
    };
    progress.rpsWins = user.rpsWins;
    progress.rpsGames = user.rpsPlays;
    progress.puzzleRushTotal = user.puzzleSolves;
    await user.save({ session });
    await progress.save({ session });
    return true;
  });
}

let running = false;
async function runBotSimulation() {
  if (!simulationEnabled() || running) return;

  running = true;
  try {
    await ensureEconomyBots();
    const bots = await User.find({ isBot: true, status: 'active' }).select('username botProfile');
    const activityMultiplier = getCairoActivityMultiplier(getCairoHour());
    const candidates = bots.map((user) => ({ user, bot: botProfile(user) }))
      .filter(({ bot }) => chance(bot.activity * activityMultiplier * 0.45));
    if (!candidates.length) return;

    const allAssets = await MarketAsset.find({}).select('symbol name category currentPrice dividendYield active').lean();
    const activeAssets = allAssets.filter((asset) => asset.active !== false && asset.currentPrice > 0);
    const market = {
      activeAssets,
      assetMap: new Map(allAssets.map((asset) => [asset.symbol, asset])),
      tradableAssets: new Map(activeAssets.map((asset) => [asset.symbol, asset])),
    };
    let processed = 0;

    for (const { user, bot } of candidates) {
      try {
        if (await simulateSession(user, bot, market)) {
          processed += 1;
          await checkAndAwardBadges(user._id);
          await checkAndAwardAchievements(user._id);
        }
      } catch (error) {
        console.error(`Economy bot simulation failed for ${user.username}:`, error);
      }
    }

    if (processed) {
      console.log(`[${new Date().toISOString()}] Economy bot simulation processed ${processed} bot players.`);
    }
  } finally {
    running = false;
  }
}

async function recalibrateBot(user, assetMap) {
  for (let attempt = 0; user && attempt < 3; attempt += 1) {
    const oldBalance = user.balance;
    const value = portfolioValue(user.portfolio, assetMap);
    if (oldBalance <= CASH_SOFT_LIMIT && oldBalance + value <= NET_WORTH_LIMIT) return null;

    const bot = botProfile(user);
    const target = Math.round(1500 + 7500 * (0.5 * bot.activity + 0.35 * bot.risk + 0.15 * (1 - bot.spending)));
    const newBalance = clamp(oldBalance, 1500, target);
    const largestPosition = user.portfolio.reduce((max, position) => Math.max(max, position.quantity), 1);
    const scale = Math.min(1, MAX_POSITION_QUANTITY / largestPosition, (NET_WORTH_LIMIT - newBalance) / Math.max(1, value));
    user.portfolio.forEach((position) => {
      position.quantity = Math.floor(position.quantity * scale);
    });
    user.portfolio = user.portfolio.filter((position) => position.quantity > 0);
    user.balance = newBalance;

    // Avoid overwriting a payment or trade that arrived after the bot snapshot.
    user.$where = { isBot: true, updatedAt: user.updatedAt ?? null };
    try {
      await user.save();
      return { username: user.username, oldBalance, newBalance };
    } catch (error) {
      const changed = error instanceof mongoose.Error.DocumentNotFoundError || error instanceof mongoose.Error.VersionError;
      if (!changed || attempt === 2) throw error;
      user = await User.findOne({ _id: user._id, isBot: true });
    }
  }
  return null;
}

async function recalibrateEconomyBots() {
  const bots = await User.find({ isBot: true });
  if (!bots.length) return { updatedCount: 0, bots: [] };

  const assets = await MarketAsset.find({}).select('symbol currentPrice').lean();
  const assetMap = new Map(assets.map((asset) => [asset.symbol, asset]));
  const updated = [];

  for (const user of bots) {
    const change = await recalibrateBot(user, assetMap);
    if (change) updated.push(change);
  }

  return { updatedCount: updated.length, bots: updated };
}

if (simulationEnabled()) {
  cron.schedule(process.env.BOT_SIMULATION_CRON || '*/5 * * * *', () => (
    runBotSimulation().catch((err) => console.error('Bot simulation failed:', err))
  ), { timezone: CAIRO_TIMEZONE });
}

module.exports = Object.assign(runBotSimulation, {
  recalibrateEconomyBots,
  getCairoActivityMultiplier,
  casinoNet,
  claimBotDividends,
});
