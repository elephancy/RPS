const mongoose = require('mongoose');

const towerSessionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
  bet: { type: Number, required: true, min: 1, max: 100000 },
  traps: { type: [[Number]], required: true },
  picks: { type: [Number], default: [] },
  currentRow: { type: Number, default: 0, min: 0, max: 8 },
  ended: { type: Boolean, default: false },
  endedAt: { type: Date, default: null },
});

towerSessionSchema.index({ user: 1, ended: 1 });
towerSessionSchema.index({ endedAt: 1 }, { expireAfterSeconds: 14 * 24 * 60 * 60 });

module.exports = mongoose.model('TowerSession', towerSessionSchema);
