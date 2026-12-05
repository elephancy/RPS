const mongoose = require('mongoose');

const crashSessionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  betAmount: { type: Number, required: true, min: 1 },
  crashPoint: { type: Number, required: true, min: 1, max: 50 },
  autoCashout: { type: Number, default: null },
  cashedOutAt: { type: Number, default: null },
  payout: { type: Number, default: 0 },
  tax: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'cashed_out', 'busted'], default: 'active' },
  startedAt: { type: Date, default: Date.now },
  settledAt: { type: Date, default: null },
});

crashSessionSchema.index({ status: 1, settledAt: -1 });
crashSessionSchema.index({ user: 1, status: 1 });
crashSessionSchema.index({ settledAt: 1 }, { expireAfterSeconds: 14 * 24 * 60 * 60 });

module.exports = mongoose.model('CrashSession', crashSessionSchema);
