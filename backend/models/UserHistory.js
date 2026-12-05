const mongoose = require('mongoose');

const userHistorySchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: ['transfer', 'purchase', 'rps', 'parlay'], required: true },
  payload: { type: mongoose.Schema.Types.Mixed, required: true },
  createdAt: { type: Date, default: Date.now, required: true },
});

userHistorySchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 });
userHistorySchema.index({ user: 1, kind: 1, createdAt: -1 });

module.exports = mongoose.model('UserHistory', userHistorySchema);
