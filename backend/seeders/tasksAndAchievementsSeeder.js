const mongoose = require('mongoose');
const Task = require('../models/Task');
const Achievement = require('../models/Achievement');

const DAY_MS = 24 * 60 * 60 * 1000;

const tasks = {
  daily: [
    ['Quick Login Check-In', 'Log in once.', 'logins', 1, 40],
    ['Visual Puzzle Warmup', 'Solve 2 visual puzzles.', 'puzzleSolves', 2, 90],
    ['Arcade High-Roller', 'Play 3 casino rounds.', 'casinoPlays', 3, 80],
    ['Lucky Streak', 'Win 2 casino rounds.', 'casinoWins', 2, 120],
    ['Mine Sweeper', 'Win 1 Minefield round.', 'minefieldWins', 1, 110],
    ['RPS Challenger', 'Play 2 rock-paper-scissors duels.', 'rpsPlays', 2, 60],
    ['Market Scout', 'Make 2 market trades.', 'marketTrades', 2, 90],
    ['Dividend Hunter', 'Claim dividends once.', 'dividendsClaimed', 1, 75],
    ['Bet Slip Action', 'Place 2 bets.', 'betsPlaced', 2, 80],
    ['Shopaholic', 'Make 1 store purchase.', 'storePurchases', 1, 60],
  ],
  weekly: [
    ['Puzzle Grandmaster', 'Solve 15 puzzles.', 'puzzleSolves', 15, 650],
    ['Casino Regular', 'Win 12 casino rounds.', 'casinoWins', 12, 550],
    ['Bomb Squad', 'Win 5 Minefield rounds.', 'minefieldWins', 5, 500],
    ['RPS Champion', 'Win 6 rock-paper-scissors duels.', 'rpsWins', 6, 450],
    ['Slot Spinner', 'Win 8 slots rounds.', 'slotsWins', 8, 500],
    ['Wolf of RPS', 'Make 15 market trades.', 'marketTrades', 15, 550],
    ['Diversified Whale', 'Hold 5 different market positions at once.', 'portfolioPositions', 5, 500],
    ['Prediction Pro', 'Win 5 bets.', 'betsWon', 5, 550],
    ['Dividend Baron', 'Claim dividends 5 times.', 'dividendsClaimed', 5, 400],
    ['Task Grinder', 'Complete 8 tasks.', 'tasksCompleted', 8, 450],
  ],
  bonus: [
    ['First Portfolio', 'Hold 3 different market positions at once.', 'portfolioPositions', 3, 250],
    ['High Stakes Victory', 'Win 5,000 coins from gambling.', 'gamblingWon', 5_000, 500],
    ["Collector's Shelf", 'Own 3 store items at once.', 'itemsOwned', 3, 250],
    ['Ten Thousand Club', 'Reach a balance of 10,000 coins.', 'balance', 10_000, 600],
    ['First Prestige', 'Reach prestige level 1.', 'prestigeLevel', 1, 2_000],
  ],
};

const achievements = [
  ['Puzzle Solver I', 'Solve 5 puzzles.', 'puzzleSolves', 5, 600],
  ['Puzzle Solver II', 'Solve 20 puzzles.', 'puzzleSolves', 20, 1_800],
  ['Puzzle Runner', 'Solve 75 puzzles.', 'puzzleSolves', 75, 5_500],
  ['Puzzle Architect', 'Solve 150 puzzles.', 'puzzleSolves', 150, 12_000],

  ['Arcade Regular', 'Play 25 casino rounds.', 'casinoPlays', 25, 1_000],
  ['Casino Floor', 'Play 75 casino rounds.', 'casinoPlays', 75, 2_400],
  ['Casino Closer', 'Win 15 casino rounds.', 'casinoWins', 15, 2_200],
  ['Casino Heat', 'Win 40 casino rounds.', 'casinoWins', 40, 5_200],
  ['Slot Runner', 'Win 10 slots rounds.', 'slotsWins', 10, 1_800],
  ['Slot Closer', 'Win 30 slots rounds.', 'slotsWins', 30, 6_000],
  ['Slot Volume', 'Play 100 slots rounds.', 'slotsPlays', 100, 2_800],

  ['Safe Stepper', 'Win 3 Minefield rounds.', 'minefieldWins', 3, 700],
  ['Field Champion', 'Win 10 Minefield rounds.', 'minefieldWins', 10, 2_000],
  ['Minefield Veteran', 'Win 25 Minefield rounds.', 'minefieldWins', 25, 6_000],
  ['Minefield Specialist', 'Play 50 Minefield rounds.', 'minefieldPlays', 50, 1_800],
  ['Rock Novice', 'Win 3 rock-paper-scissors duels.', 'rpsWins', 3, 400],
  ['Paper Master', 'Win 10 rock-paper-scissors duels.', 'rpsWins', 10, 1_200],
  ['RPS Specialist', 'Win 25 rock-paper-scissors duels.', 'rpsWins', 25, 2_500],
  ['RPS Champion', 'Win 75 rock-paper-scissors duels.', 'rpsWins', 75, 7_500],
  ['RPS Regular', 'Play 25 rock-paper-scissors duels.', 'rpsPlays', 25, 900],

  ['Bronze Bettor', 'Place 10 bets.', 'betsPlaced', 10, 500],
  ['Silver Bettor', 'Place 50 bets.', 'betsPlaced', 50, 1_200],
  ['Gold Bettor', 'Place 100 bets.', 'betsPlaced', 100, 2_500],
  ['Beginner Winner', 'Win 5 bets.', 'betsWon', 5, 800],
  ['Skilled Winner', 'Win 20 bets.', 'betsWon', 20, 2_000],
  ['Master Winner', 'Win 50 bets.', 'betsWon', 50, 5_000],

  ['First Position', 'Hold 1 market position.', 'portfolioPositions', 1, 500],
  ['Diversified Desk', 'Hold 5 different market positions at once.', 'portfolioPositions', 5, 2_600],
  ['Full Trading Desk', 'Hold 10 different market positions at once.', 'portfolioPositions', 10, 5_000],
  ['Market Regular', 'Make 25 market trades.', 'marketTrades', 25, 3_000],
  ['Market Maker', 'Make 100 market trades.', 'marketTrades', 100, 12_000],
  ['Position Builder', 'Hold 25 total market units.', 'portfolioQuantity', 25, 4_500],
  ['Dividend Start', 'Claim dividends 3 times.', 'dividendsClaimed', 3, 700],
  ['Dividend Engine', 'Claim dividends 25 times.', 'dividendsClaimed', 25, 4_000],

  ['Shop Novice', 'Make 3 store purchases.', 'storePurchases', 3, 300],
  ['Shopaholic', 'Make 10 store purchases.', 'storePurchases', 10, 1_500],
  ['Inventory Builder', 'Own 10 store items at once.', 'itemsOwned', 10, 1_600],
  ['Collector II', 'Own 25 store items at once.', 'itemsOwned', 25, 5_000],
  ['Collector III', 'Own 60 store items at once.', 'itemsOwned', 60, 14_000],

  ['Coin Cushion', 'Reach a balance of 5,000 coins.', 'balance', 5_000, 250],
  ['Well Funded', 'Reach a balance of 25,000 coins.', 'balance', 25_000, 1_000],
  ['Six Figure Club', 'Reach a balance of 100,000 coins.', 'balance', 100_000, 4_000],
  ['Half Million Mark', 'Reach a balance of 500,000 coins.', 'balance', 500_000, 15_000],
  ['Million Coin Mark', 'Reach a balance of 1,000,000 coins.', 'balance', 1_000_000, 50_000],
  ['Profit Track', 'Win 25,000 coins from gambling.', 'gamblingWon', 25_000, 4_500],
  ['Profit Engine', 'Win 100,000 coins from gambling.', 'gamblingWon', 100_000, 18_000],
  ['Prestige I', 'Reach prestige level 1.', 'prestigeLevel', 1, 10_000],
  ['Prestige III', 'Reach prestige level 3.', 'prestigeLevel', 3, 40_000],

  ['Welcome Back', 'Log in on 5 different days.', 'logins', 5, 200],
  ['Loyal User', 'Log in on 30 different days.', 'logins', 30, 1_200],
  ['Task Novice', 'Complete 5 tasks.', 'tasksCompleted', 5, 500],
  ['Task Master', 'Complete 20 tasks.', 'tasksCompleted', 20, 2_500],
];

async function seedCatalog({ replace = false } = {}) {
  const now = Date.now();
  const expiresAt = { daily: new Date(now + DAY_MS), weekly: new Date(now + 7 * DAY_MS), bonus: null };
  const taskUpserts = Object.entries(tasks).flatMap(([type, entries]) => entries.map(
    ([title, description, goalType, goalAmount, reward]) => ({
      updateOne: {
        filter: { title },
        update: {
          $set: { title, description, emoji: '', type, goalType, goalAmount, reward },
          $setOnInsert: { expiresAt: expiresAt[type] },
        },
        upsert: true,
      },
    }),
  ));
  const achievementUpserts = achievements.map(([title, description, criteria, threshold, reward]) => ({
    updateOne: {
      filter: { title },
      update: { $set: { title, description, icon: '', criteria, threshold, reward } },
      upsert: true,
    },
  }));

  await Task.bulkWrite(taskUpserts);
  await Achievement.bulkWrite(achievementUpserts);
  if (replace) {
    await Task.deleteMany({ title: { $nin: taskUpserts.map(({ updateOne }) => updateOne.filter.title) } });
    await Achievement.deleteMany({ title: { $nin: achievementUpserts.map(({ updateOne }) => updateOne.filter.title) } });
  }
  return { tasks: taskUpserts.length, achievements: achievementUpserts.length };
}

async function main(args) {
  if (args.some(arg => arg !== '--replace')) throw new Error('Only --replace is supported');
  require('dotenv').config({ path: __dirname + '/../.env' });
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const result = await seedCatalog({ replace: args.includes('--replace') });
    console.log(`Seeded ${result.tasks} tasks and ${result.achievements} achievements.`);
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { seedCatalog };
