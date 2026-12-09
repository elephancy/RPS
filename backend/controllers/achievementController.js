const mongoose = require('mongoose');
const Achievement = require("../models/Achievement");
const Log = require('../models/Log');
const { claimAchievement } = require('../utils/checkAndAwardAchievements');

exports.getAllAchievements = async (req, res) => {
  try {
    const achievements = await Achievement.find({ criteria: { $ne: 'clickFrenzyClicks' } });
    res.json(achievements);
  } catch (err) {
    console.error("Error fetching achievements:", err);
    res.status(500).json({ message: "Server error" });
  }
};

exports.completeAchievement = async (req, res) => {
  try {
    const { status, ...body } = await claimAchievement(req.user._id, req.body.achievementId);
    return res.status(status).json(body);
  } catch (err) {
    console.error('Achievement claim error:', err);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

exports.createAchievement = async (req, res) => {
  try {
    const achievement = new Achievement(req.body);
    await achievement.save();
    res.status(201).json(achievement);
  } catch (error) {
    console.warn("Error creating achievement:", error);
    res.status(500).json({ message: "Server error" });
  }
};

exports.deleteAchievement = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isObjectIdOrHexString(id)) return res.status(400).json({ message: 'Invalid achievement ID' });
  const achievement = await mongoose.connection.transaction(async session => {
    const deleted = await Achievement.findByIdAndDelete(id, { session });
    if (deleted) {
      await Log.create([{
        admin: req.user._id,
        action: 'delete',
        targetType: 'Achievement',
        targetId: deleted._id,
        details: `Deleted achievement ${deleted.title}`,
      }], { session });
    }
    return deleted;
  });
  if (!achievement) return res.status(404).json({ message: 'Achievement not found' });
  return res.json({ deleted: true });
};
