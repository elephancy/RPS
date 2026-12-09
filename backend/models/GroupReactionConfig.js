const mongoose = require('mongoose');

const topMessageSchema = new mongoose.Schema({
  authorKey: { type: String, required: true },
  snippet: { type: String, required: true, maxlength: 48 },
  reacts: { type: Number, required: true, min: 1 },
  dateKey: { type: String, default: '' },
}, { _id: false });

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, enum: ['default'], default: 'default' },
  dailyPrizes: { type: [Number], default: [2500, 1000, 500] },
  tiePolicy: { type: String, enum: ['split', 'full'], default: 'split' },
  stockMomentumEnabled: { type: Boolean, default: true },
  autoDailyBetsEnabled: { type: Boolean, default: true },
  lastIngestedAt: { type: Date, default: null },
  lastIngestDateKey: { type: String, default: '' },
  latestSnapshotAt: { type: Date, default: null, select: false },
  topMessagesTodayDateKey: { type: String, default: '' },
  topMessagesToday: [topMessageSchema],
  topMessagesAllTime: [topMessageSchema],
});

schema.statics.getDefault = async function (session = null) {
  return (await this.findOne({ key: 'default' }).session(session)) || new this();
};

module.exports = mongoose.model('GroupReactionConfig', schema);
