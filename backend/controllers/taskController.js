const mongoose = require('mongoose');
const Task       = require("../models/Task");
const User       = require("../models/User");
const checkAndAwardBadges       = require("../utils/checkAndAwardBadges");
const checkAndAwardAchievements = require("../utils/checkAndAwardAchievements");
const rewardMultiplier             = require("../utils/rewardMultiplier");
const progressStats                = require("../utils/progressStats");

const availableTasks = now => ({
  goalType: { $ne: 'clickFrenzyClicks' },
  $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
});

exports.createTask = async (req, res) => {
  try {
    const { title, description, reward, type, goalType, goalAmount, expiresAt } = req.body;
    if (!title || !description || !reward || !type || !goalType || !goalAmount) {
      return res.status(400).json({ message: "All fields are required" });
    }
    const task = new Task({ title, description, reward, type, goalType, goalAmount, expiresAt });
    await task.save();
    res.status(201).json({ message: "Task created successfully", task });
  } catch (err) {
    console.error("Create Task Error:", err);
    res.status(500).json({ message: "Error creating task" });
  }
};

exports.getAllTasks = async (req, res) => {
  try {
    const tasks = await Task.find(availableTasks(new Date()));
    res.json({ tasks });
  } catch (err) {
    console.error("Get tasks error:", err);
    res.status(500).json({ message: "Error fetching tasks" });
  }
};

exports.completeTask = async (req, res) => {
  try {
    const userId = req.user._id;
    const { taskId } = req.body;
    const result = await mongoose.connection.transaction(async session => {
      const task = await Task.findById(taskId).session(session);
      if (!task) return { status: 404, error: 'Task not found' };
      if (task.expiresAt && task.expiresAt <= new Date()) return { status: 400, error: 'Task expired' };
      if (task.completedBy.some(id => String(id) === String(userId))) {
        return { status: 400, error: 'Task already completed' };
      }
      const user = await User.findById(userId).session(session);
      if (!user) return { status: 404, error: 'User not found' };

      const progress = progressStats(user)[task.goalType];
      if (typeof progress !== 'number') return { status: 400, error: 'Invalid goal type' };
      if (progress < task.goalAmount) {
        return { status: 400, error: `Progress not sufficient: ${progress}/${task.goalAmount}` };
      }

      const claim = await Task.updateOne(
        { ...availableTasks(new Date()), _id: task._id, completedBy: { $ne: user._id } },
        { $addToSet: { completedBy: user._id } },
        { session }
      );
      if (claim.modifiedCount !== 1) return { status: 400, error: 'Task already completed or expired' };
      const reward = Math.round(task.reward * rewardMultiplier(user));
      user.$inc('balance', reward);
      user.$inc('tasksCompleted', 1);
      await user.save({ session });
      return { reward };
    });
    if (result.error) return res.status(result.status).json({ error: result.error });

    const awards = await Promise.allSettled([checkAndAwardBadges(userId), checkAndAwardAchievements(userId)]);
    for (const award of awards) {
      if (award.status === 'rejected') console.error('Post-task award error:', award.reason);
    }
    return res.json({ message: 'Task completed.', reward: result.reward });
  } catch (err) {
    console.error('Complete Task Error:', err);
    return res.status(500).json({ error: 'Internal server error' });
  }
};
