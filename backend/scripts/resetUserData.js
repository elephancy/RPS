const path = require('node:path');
const mongoose = require('mongoose');
const economyBots = require('../config/economyBots');

const TRANSACTIONAL_MODELS = [
  'UserCard', 'UserHistory', 'Bet', 'Prediction', 'BetRequest', 'Auction', 'BossRaid', 'EconomyEvent',
  'Guild', 'Loan', 'InsurancePolicy', 'Stake', 'Trade', 'Log', 'ActivityFeed', 'CrashSession',
  'MinefieldSession', 'RPSChallenge', 'GameProgress', 'GroupReactionPayout', 'TowerSession', 'VisualPuzzleSession', 'VisualPuzzleStats',
];
const RETIRED_COLLECTIONS = [
  'critters', 'critterspecies', 'cosmeticitems', 'petitems', 'pendingbreeds',
  'minigamesessions', 'userinventories', 'games', 'tokens', 'dailypuzzles',
];
const BOT_BALANCES = new Map(economyBots.map(bot => [bot.username, bot.startingBalance]));
const RESET_FIELDS = {
  winStreak: 0,
  bestWinStreak: 0,
  prestigeLevel: 0,
  prestigeResets: 0,
  prestigeMultiplier: 1,
  lastPrestigeAt: null,
  lastBailoutAt: null,
  onboardingCompleted: false,
  starterPackClaimed: false,
  puzzleStreak: 0,
  bestPuzzleStreak: 0,
  betsPlaced: 0,
  betsWon: 0,
  storePurchases: 0,
  marketTrades: 0,
  dividendsClaimed: 0,
  tasksCompleted: 0,
  minefieldPlays: 0,
  minefieldWins: 0,
  puzzleSolves: 0,
  casinoPlays: 0,
  casinoWins: 0,
  rpsPlays: 0,
  rpsWins: 0,
  slotsPlays: 0,
  slotsWins: 0,
  spinnerPlays: 0,
  gamblingWon: 0,
  gamblingLost: 0,
  portfolio: [],
  inventory: [],
  activeEffects: [],
  purchaseHistory: [],
  currentBets: [],
  parlays: [],
  achievements: [],
  badges: [],
  transactionHistory: [],
  rpsHistory: [],
  games: { unlocked: [] },
};
const RETIRED_USER_FIELDS = {
  starterCritterAdoptedAt: '',
  publicProfileCreated: '',
  clickFrenzyClicks: '',
  clickFrenzyPlays: '',
};
const RETIRED_TASK = { goalType: 'clickFrenzyClicks' };
const RETIRED_ACHIEVEMENT = { criteria: 'clickFrenzyClicks' };

async function runReset({ dryRun = true, startingBalance = 1000, mongooseInstance = mongoose } = {}) {
  if (typeof dryRun !== 'boolean') throw new TypeError('dryRun must be a boolean');
  if (!Number.isSafeInteger(startingBalance) || startingBalance < 0) {
    throw new RangeError('Starting balance must be a nonnegative safe integer');
  }
  const db = mongooseInstance.connection.db;
  if (!db) throw new Error('A connected database is required');

  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map(({ name }) => name));
  const collectionName = mongoose.pluralize();
  const users = db.collection('users');
  const bots = { isBot: true };
  const humans = { isBot: { $ne: true } };
  async function counts(names) {
    return Promise.all(names.map(async name => ({
      name,
      exists: existing.has(name),
      documents: existing.has(name) ? await db.collection(name).countDocuments({}) : 0,
    })));
  }

  const [humanUsers, botUsers, collectionsToClear, legacyCollectionsToDrop] = await Promise.all([
    users.countDocuments(humans),
    users.countDocuments(bots),
    counts(TRANSACTIONAL_MODELS.map(name => collectionName(name))),
    counts(RETIRED_COLLECTIONS),
  ]);
  const report = {
    dryRun,
    startingBalance,
    usersPreserved: humanUsers + botUsers,
    humanUsers,
    botUsers,
    collectionsToClear,
    legacyCollectionsToDrop: legacyCollectionsToDrop.filter(({ exists }) => exists),
  };
  console.log(JSON.stringify(report, null, 2));
  if (dryRun) return report;

  const resetUpdate = balance => ({
    $set: { ...RESET_FIELDS, balance, updatedAt: new Date() },
    $unset: RETIRED_USER_FIELDS,
  });
  if (humanUsers) await users.updateMany(humans, resetUpdate(startingBalance));

  // Keep existing bot accounts and profiles and restore their configured bankrolls.
  if (botUsers) {
    for await (const bot of users.find(bots, { projection: { username: 1 } })) {
      await users.updateOne({ _id: bot._id, isBot: true }, resetUpdate(BOT_BALANCES.get(bot.username) ?? 800));
    }
  }

  for (const { name, exists } of collectionsToClear) {
    if (exists) await db.collection(name).deleteMany({});
  }
  for (const { name } of report.legacyCollectionsToDrop) {
    try {
      await db.collection(name).drop();
    } catch (error) {
      if (error.code !== 26) throw error; // Namespace disappeared after the inventory was read.
    }
  }
  for (const [name, retired, claims] of [
    ['tasks', RETIRED_TASK, 'completedBy'],
    ['achievements', RETIRED_ACHIEVEMENT, 'claimedBy'],
  ]) {
    if (!existing.has(name)) continue;
    const collection = db.collection(name);
    await collection.deleteMany(retired);
    await collection.updateMany({}, { $set: { [claims]: [] } });
  }
  return report;
}

async function main(args) {
  const options = {};
  for (const arg of args) {
    if (arg === '--execute') options.dryRun = false;
    else if (/^--starting-balance=\d+$/.test(arg)) options.startingBalance = Number(arg.split('=')[1]);
    else throw new Error(`Unknown or invalid argument: ${arg}`);
  }
  require('dotenv').config({ path: path.join(__dirname, '../.env') });
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');

  try {
    await mongoose.connect(process.env.MONGO_URI, { autoCreate: false, autoIndex: false });
    await runReset(options);
    if (options.dryRun === false) console.log('User data reset completed.');
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error('User data reset failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { runReset };
