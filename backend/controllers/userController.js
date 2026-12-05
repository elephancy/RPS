const User = require('../models/User');
const UserHistory = require('../models/UserHistory');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const checkAndAwardBadges = require('../utils/checkAndAwardBadges');
const checkAndAwardAchievements = require('../utils/checkAndAwardAchievements');
const { publicUploadUrl } = require('../utils/uploadStorage');
const generateToken = require('../utils/authToken');

const ActivityFeed = require('../models/ActivityFeed');
const GameProgress = require('../models/GameProgress');
const MarketAsset = require('../models/MarketAsset');
const Task = require('../models/Task');
const jwt = require('jsonwebtoken');
const progressStats = require('../utils/progressStats');
const recordActivity = require('../utils/recordActivity');
const { countReadySpinners } = require('./gameController');
const { pruneExpiredEffects } = require('../utils/applyEffects');

const BAILOUT_AMOUNT = 250;
const BAILOUT_THRESHOLD = 50;
const BAILOUT_COOLDOWN_MS = 2 * 60 * 60 * 1000;

async function getNetWorth(user, session = null) {
  const balance = user.balance || 0;
  if (balance >= BAILOUT_THRESHOLD || !user.portfolio?.length) return balance;

  const assets = await MarketAsset.find({ symbol: { $in: user.portfolio.map(({ symbol }) => symbol) } })
    .select('symbol currentPrice')
    .session(session)
    .lean();
  const prices = new Map(assets.map(({ symbol, currentPrice }) => [symbol, currentPrice]));
  return user.portfolio.reduce(
    (total, { symbol, quantity }) => total + quantity * (prices.get(symbol) || 0),
    balance
  );
}

function nextBailoutAt(user) {
  return user.lastBailoutAt && new Date(user.lastBailoutAt.getTime() + BAILOUT_COOLDOWN_MS);
}

async function getFeedUser(authorization) {
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return null;

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_SECRET);
  } catch {
    return null;
  }

  if (!mongoose.isObjectIdOrHexString(decoded?.id)) return null;
  const user = await User.findById(decoded.id).select('+tokenVersion');
  if (!user || (user.status && user.status !== 'active')) return null;
  if (Number(decoded.tokenVersion || 0) !== Number(user.tokenVersion || 0)) return null;
  return user;
}

exports.claimBailout = async (req, res) => {
  try {
    const result = await mongoose.connection.transaction(async (session) => {
      const now = new Date();
      const user = await User.findById(req.user.id).session(session);
      if (!user) return { status: 404, body: { message: 'User not found' } };

      const availableAt = nextBailoutAt(user);
      if (availableAt > now) {
        return {
          status: 429,
          body: { message: 'Bailout is on cooldown.', nextBailoutAt: availableAt },
        };
      }

      if (await getNetWorth(user, session) >= BAILOUT_THRESHOLD) {
        return {
          status: 400,
          body: { message: 'Bailout is only available when your net worth is under 50 coins.' },
        };
      }

      user.balance += BAILOUT_AMOUNT;
      user.lastBailoutAt = now;
      await user.save({ session });
      return {
        status: 200,
        user,
        body: { credited: BAILOUT_AMOUNT, balance: user.balance, nextBailoutAt: nextBailoutAt(user) },
      };
    });

    if (result.user) {
      await recordActivity({
        type: 'bailout',
        actor: result.user.username,
        isBot: result.user.isBot,
        title: 'Broke Bailout claimed',
        amount: BAILOUT_AMOUNT,
      });
    }
    return res.status(result.status).json(result.body);
  } catch (err) {
    console.error('Bailout error:', err);
    return res.status(500).json({ message: 'Failed to claim bailout' });
  }
};

exports.getFeed = async (req, res) => {
  try {
    res.vary('Authorization');
    const [items, user] = await Promise.all([
      ActivityFeed.find().sort({ createdAt: -1, _id: -1 }).limit(25).lean(),
      getFeedUser(req.headers.authorization),
    ]);
    if (!user) return res.json({ items });

    res.set('Cache-Control', 'private, no-store');
    const now = Date.now();
    const [progress, tasks, netWorth] = await Promise.all([
      GameProgress.findOne({ user: user._id }).select('cooldowns').lean(),
      Task.find({
        completedBy: { $ne: user._id },
        goalType: { $ne: 'clickFrenzyClicks' },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date(now) } }],
      }).select('goalType goalAmount').lean(),
      getNetWorth(user),
    ]);

    const stats = progressStats(user);
    return res.json({
      items,
      badges: {
        readySpinners: countReadySpinners(progress?.cooldowns, now),
        readyTasks: tasks.filter(({ goalType, goalAmount }) => stats[goalType] >= goalAmount).length,
        canBailout: netWorth < BAILOUT_THRESHOLD && !(nextBailoutAt(user) > now),
      },
    });
  } catch (err) {
    console.error('Activity feed error:', err);
    return res.status(500).json({ message: 'Failed to load activity feed' });
  }
};

exports.getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('username balance profileImage onboardingCompleted starterPackClaimed');
    if (!user) return res.status(404).json({ error: 'User not found' });
    const { username, balance, profileImage, onboardingCompleted, starterPackClaimed } = user;
    return res.json({ username, balance, profileImage, onboardingCompleted, starterPackClaimed });
  } catch (err) {
    console.error('getMe error:', err);
    return res.status(500).json({ error: 'Failed to fetch user info.' });
  }
};

exports.completeOnboarding = async (req, res) => {
  try {
    const user = await User.findByIdAndUpdate(req.user.id, { $set: { onboardingCompleted: true } }, {
      returnDocument: 'after',
      projection: 'balance',
    });
    if (!user) return res.status(404).json({ message: 'User not found' });
    return res.json({ onboardingCompleted: true, balance: user.balance });
  } catch (err) {
    console.error('Onboarding error:', err);
    return res.status(500).json({ message: 'Failed to complete onboarding' });
  }
};

exports.updateUser = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await User.findById(userId).select('+password +tokenVersion');

    const { username, password, currentPassword, profileImageUrl, avatarUrl } = req.body;
    const updates = {};

    if (username && username !== user.username) {
      const existingUsername = await User.findOne({ username });
      if (existingUsername) return res.status(400).json({ message: 'Username already taken' });
      updates.username = username;
    }

    if (password) {
      if (String(password).length < 8) {
        return res.status(400).json({ message: 'Password must be at least 8 characters' });
      }
      if (!currentPassword || !(await bcrypt.compare(currentPassword, user.password))) {
        return res.status(400).json({ message: 'Current password is incorrect' });
      }
      updates.password = await bcrypt.hash(password, 10);
      updates.tokenVersion = Number(user.tokenVersion || 0) + 1;
    }

    const remoteImage = (profileImageUrl || avatarUrl || '').trim();
    if (remoteImage && /^(https?:\/\/|\/)/i.test(remoteImage)) {
      updates.profileImage = remoteImage;
    }

    if (req.file && req.file.path) {
      updates.profileImage = publicUploadUrl(req.file);
    }

    const updatedUser = await User.findByIdAndUpdate(userId, updates, { returnDocument: 'after' }).select(
      '-password +tokenVersion'
    );
    const userData = updatedUser.toObject();
    delete userData.tokenVersion;
    if (password) {
      return res.json({ user: userData, token: generateToken(updatedUser) });
    }
    res.json({ user: userData });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Failed to update user' });
  }
};

exports.deleteUser = async (req, res) => {
  const { password } = req.body;
  const user = await User.findById(req.user.id).select('+password');
  if (!user) return res.status(404).json({ message: 'User not found' });
  const match = await bcrypt.compare(password, user.password);
  if (!match) return res.status(400).json({ message: 'Incorrect password' });

  await User.findByIdAndDelete(req.user.id);
  res.json({ message: 'Account deleted' });
};

exports.getLeaderboard = async (req, res) => {
  try {
    const users = await User.find({})
      .sort({ balance: -1 })
      .select('username balance profileImage inventory achievements')
      .populate({
        path: 'inventory',
        populate: {
          path: 'item',
          model: 'StoreItem',
          select: 'name emoji image',
        },
      })
      .populate('achievements', 'title icon')
      .lean();

    const out = users.map((u) => ({
      ...u,
      inventory: (u.inventory || []).map(({ item, quantity }) => ({ item, quantity })),
    }));

    res.json(out);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Error fetching leaderboard' });
  }
};

exports.sendMoney = async (req, res) => {
  try {
    const { recipientUsername, amount } = req.body;
    const senderId = req.user.id;
    const numericAmount = Math.floor(Number(amount));
    if (typeof recipientUsername !== 'string' || !recipientUsername.trim()) {
      return res.status(400).json({ message: 'Recipient username is required' });
    }
    if (!Number.isSafeInteger(numericAmount) || numericAmount < 2) {
      return res.status(400).json({ message: 'Send at least 2 coins so the recipient receives at least 1 coin after fees.' });
    }

    const netAmount = Math.floor(0.95 * numericAmount);
    const sender = await mongoose.connection.transaction(async session => {
      const recipient = await User.findOne({ username: recipientUsername.trim() }).session(session);
      if (!recipient) throw Object.assign(new Error('User not found'), { status: 404 });
      if (String(recipient._id) === String(senderId)) {
        throw Object.assign(new Error('Cannot send coins to yourself'), { status: 400 });
      }

      const debit = await User.findOneAndUpdate(
        { _id: senderId, balance: { $gte: numericAmount } },
        { $inc: { balance: -numericAmount } },
        { session, returnDocument: 'after', projection: 'balance' }
      );
      if (!debit) throw Object.assign(new Error('Insufficient funds'), { status: 400 });
      const credit = await User.updateOne({ _id: recipient._id }, { $inc: { balance: netAmount } }, { session });
      if (credit.modifiedCount !== 1) {
        throw Object.assign(new Error('Recipient no longer exists'), { status: 404 });
      }

      await UserHistory.create([
        { user: senderId, kind: 'transfer', payload: { type: 'send', amount: numericAmount, to: recipient._id } },
        { user: recipient._id, kind: 'transfer', payload: { type: 'receive', amount: netAmount, from: debit._id } },
      ], { session, ordered: true });
      return debit;
    });

    return res.json({ newBalance: sender.balance, received: netAmount });
  } catch (err) {
    if (!err.status) console.error('Transfer error:', err);
    return res.status(err.status || 500).json({ message: err.status ? err.message : 'Transfer failed' });
  }
};

exports.searchUsers = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const users = await User.find({
      _id: { $ne: req.user.id },
      username: { $regex: safe, $options: 'i' },
    })
      .select('username profileImage balance isBot')
      .sort({ username: 1 })
      .limit(8)
      .lean();
    res.json(users);
  } catch (err) {
    console.error('User search error:', err);
    res.status(500).json({ message: 'Failed to search users' });
  }
};

exports.getStats = async (req, res) => {
  try {
    await checkAndAwardBadges(req.user.id);
    await checkAndAwardAchievements(req.user.id);

    const user = await User.findById(req.user.id)
      .populate('achievements')
      .populate({
        path: 'inventory',
        populate: {
          path: 'item',
          model: 'StoreItem',
          select:
            'name type emoji image description price effect effectType effectValue consumable',
        },
      })
      .populate({
        path: 'currentBets',
        select: 'title options predictions result',
      })
      .lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const inventory = (user.inventory || [])
      .map(({ item, quantity }) => ({ item, quantity }))
      .filter((entry) => entry.item);

    const stats = {
      username: user.username,
      betsPlaced: user.betsPlaced,
      betsWon: user.betsWon,
      storePurchases: user.storePurchases,
      marketTrades: user.marketTrades || 0,
      dividendsClaimed: user.dividendsClaimed || 0,
      logins: user.loginCount,
      role: user.role,
      tasksCompleted: user.tasksCompleted,
      balance: user.balance,
      prestigeLevel: user.prestigeLevel,
      prestigeResets: user.prestigeResets,
      prestigeMultiplier: user.prestigeMultiplier,
      lastPrestigeAt: user.lastPrestigeAt,
      portfolio: user.portfolio || [],
      claimedAchievements: user.achievements || [],
      badges: user.badges || [],
      currentBets: user.currentBets || [],
      profileImage: user.profileImage,
      inventory,
      activeEffects: pruneExpiredEffects(user),
      minefieldPlays: user.minefieldPlays,
      minefieldWins: user.minefieldWins,
      puzzleSolves: user.puzzleSolves,
      rpsPlays: user.rpsPlays,
      rpsWins: user.rpsWins,
      onboardingCompleted: user.onboardingCompleted ?? false,
      starterPackClaimed: user.starterPackClaimed ?? false,
      puzzleStreak: user.puzzleStreak ?? 0,
      bestPuzzleStreak: user.bestPuzzleStreak ?? 0,
      casinoPlays: user.casinoPlays,
      casinoWins: user.casinoWins,
      slotsPlays: user.slotsPlays,
      slotsWins: user.slotsWins,
      winStreak: user.winStreak || 0,
      bestWinStreak: user.bestWinStreak || 0,
    };

    res.json({ userId: req.user.id, ...stats });
  } catch (err) {
    console.error('Error in getStats:', err);
    res.status(500).json({ message: 'Failed to load stats' });
  }
};

exports.getPublicProfile = async (req, res) => {
  try {
    const username = String(req.params.username || '').trim();
    const safeUsername = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const user = await User.findOne({ username: { $regex: `^${safeUsername}$`, $options: 'i' } })
      .select('username balance profileImage badges achievements inventory')
      .populate({
        path: 'inventory',
        populate: {
          path: 'item',
          model: 'StoreItem',
          select: 'name type emoji image description price',
        },
      })
      .populate('achievements')
      .populate('badges')
      .lean();

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const inventory = (user.inventory || [])
      .map(({ item, quantity }) => ({ item, quantity }))
      .filter((entry) => entry.item);
    const badges = (user.badges || []).filter((b) => typeof b === 'object');

    res.json({
      username: user.username,
      balance: user.balance,
      profileImage: user.profileImage,
      achievements: user.achievements,
      badges,
      inventory,
    });
  } catch (err) {
    console.error('Error in getPublicProfile:', err);
    res.status(500).json({ error: 'Server error' });
  }
};
