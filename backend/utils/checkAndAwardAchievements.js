const Achievement = require('../models/Achievement');
const User = require('../models/User');
const mongoose = require('mongoose');
const progressStats = require('./progressStats');
const rewardMultiplier = require('./rewardMultiplier');

function achievementProgress(user, achievement) {
  const progress = progressStats(user)[achievement.criteria];
  return typeof progress === 'number' ? progress : null;
}

async function claimAchievement(userId, achievementId) {
  return mongoose.connection.transaction(async session => {
    const user = await User.findById(userId).session(session);
    const achievement = await Achievement.findById(achievementId).session(session);
    if (!user || !achievement) return { status: 404, message: 'Not found' };

    if (user.achievements.some(id => String(id) === String(achievementId))) {
      return { status: 400, message: 'Already claimed' };
    }
    const progress = achievementProgress(user, achievement);
    if (progress === null) return { status: 400, message: 'Invalid criteria' };
    if (progress < achievement.threshold) {
      return { status: 400, message: `Not enough progress: ${progress}/${achievement.threshold}` };
    }

    const claim = await Achievement.updateOne(
      { _id: achievement._id, claimedBy: { $ne: user._id } },
      { $addToSet: { claimedBy: user._id } },
      { session }
    );
    if (claim.modifiedCount !== 1) return { status: 400, message: 'Already claimed' };

    const reward = Math.round(achievement.reward * rewardMultiplier(user));
    user.$inc('balance', reward);
    user.achievements.addToSet(achievement._id);
    await user.save({ session });
    return { status: 200, message: 'Achievement claimed!', reward };
  });
}

async function checkAndAwardAchievements(userId) {
  const user = await User.findById(userId);
  if (!user) return;
  const achievements = await Achievement.find({ claimedBy: { $ne: user._id }, criteria: { $ne: 'clickFrenzyClicks' } });
  for (const achievement of achievements) {
    if (achievementProgress(user, achievement) >= achievement.threshold) {
      await claimAchievement(user._id, achievement._id);
    }
  }
}

module.exports = Object.assign(checkAndAwardAchievements, { claimAchievement });
