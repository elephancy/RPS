const User = require('../models/User');

exports.getTopUsers = async (req, res) => {
  try {
    const { scope, sort } = req.query;
    const filter = scope === 'all' ? {} : { isBot: scope === 'bots' ? true : { $ne: true } };
    const sortOptions = {
      balance: { balance: -1 },
      wins: { betsWon: -1 },
      achievements: { achievementsCount: -1 },
    };

    const sortBy = Object.hasOwn(sortOptions, sort) ? sortOptions[sort] : sortOptions.balance;
    const users = await User.aggregate([
      { $match: filter },
      {
        $addFields: {
          achievementsCount: { $size: { $ifNull: ['$achievements', []] } },
        },
      },
      { $sort: { ...sortBy, _id: 1 } },
      { $limit: 50 },
      {
        $project: {
          _id: 1,
          username: 1,
          balance: 1,
          profileImage: 1,
          betsWon: { $ifNull: ['$betsWon', 0] },
          achievementsCount: 1,
          isBot: { $ifNull: ['$isBot', false] },
          winStreak: { $ifNull: ['$winStreak', 0] },
          bestWinStreak: { $ifNull: ['$bestWinStreak', 0] },
        },
      },
    ]);

    res.json(users);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to fetch leaderboard users' });
  }
};
