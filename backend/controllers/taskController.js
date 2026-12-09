const mongoose = require('mongoose');
const Task       = require("../models/Task");
const User       = require("../models/User");
const Log        = require("../models/Log");
const checkAndAwardBadges       = require("../utils/checkAndAwardBadges");
const checkAndAwardAchievements = require("../utils/checkAndAwardAchievements");
const rewardMultiplier             = require("../utils/rewardMultiplier");
const progressStats                = require("../utils/progressStats");
const DAY_MS = 24 * 60 * 60 * 1000;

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

exports.getAllTasks = async (_req, res) => {
  try {
    const now = new Date();
    await Promise.all([['daily', 1], ['weekly', 7]].map(([type, days]) => Task.updateMany(
      { type, expiresAt: { $lt: now } },
      { $set: { expiresAt: new Date(now.getTime() + days * DAY_MS) } },
    )));
    const tasks = await Task.find(availableTasks(now));
    res.json({ tasks });
  } catch (err) {
    console.error("Get tasks error:", err);
    res.status(500).json({ message: "Error fetching tasks" });
  }
};

exports.getAdminTasks = async (_req, res) => {
  const tasks = await Task.find().sort({ type: 1, createdAt: 1 });
  return res.json({ tasks });
};

exports.deleteTask = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ message: 'Invalid task ID' });
  const task = await mongoose.connection.transaction(async session => {
    const deleted = await Task.findByIdAndDelete(id, { session });
    if (deleted) {
      await Log.create([{
        admin: req.user._id,
        action: 'delete',
        targetType: 'Task',
        targetId: deleted._id,
        details: `Deleted task ${deleted.title}`,
      }], { session });
    }
    return deleted;
  });
  if (!task) return res.status(404).json({ message: 'Task not found' });
  return res.json({ deleted: true });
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
