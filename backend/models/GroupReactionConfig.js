const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, enum: ['default'], default: 'default' },
  dailyPrizes: { type: [Number], default: [2500, 1000, 500] },
  tiePolicy: { type: String, enum: ['split', 'full'], default: 'split' },
  stockMomentumEnabled: { type: Boolean, default: true },
  autoDailyBetsEnabled: { type: Boolean, default: true },
  lastIngestedAt: { type: Date, default: null },
  lastIngestDateKey: { type: String, default: '' },
});

schema.statics.getDefault = async function (session = null) {
  return (await this.findOne({ key: 'default' }).session(session)) || new this();
};

module.exports = mongoose.model('GroupReactionConfig', schema);
