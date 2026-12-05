const mongoose = require('mongoose');

const activityFeedSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: [
        'big_win',
        'reaction_crown',
        'bet_opened',
        'bet_settled',
        'raid_win',
        'market_move',
        'bailout',
      ],
      required: true,
      index: true,
    },
    actor: { type: String, default: '' },
    isBot: { type: Boolean, default: false },
    title: { type: String, required: true },
    detail: { type: String, default: '' },
    amount: { type: Number, default: 0 },
    multiplier: { type: Number, default: null },
    createdAt: { type: Date, default: Date.now, expires: 7 * 24 * 60 * 60 },
  },
  { versionKey: false }
);

activityFeedSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ActivityFeed', activityFeedSchema);
