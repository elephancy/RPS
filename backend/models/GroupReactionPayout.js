const mongoose = require('mongoose');

const linkedUserId = { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null };

const winnerSchema = new mongoose.Schema({
  rank: Number,
  participantKey: String,
  displayName: String,
  linkedUserId,
  linkedUsername: String,
  reacts: Number,
  coinsAwarded: Number,
  paid: { type: Boolean, default: false },
}, { _id: false });

const creditSchema = new mongoose.Schema({
  participantKey: String,
  linkedUserId,
  amount: Number,
}, { _id: false });

const schema = new mongoose.Schema({
  dateKey: { type: String, required: true, unique: true },
  settledAt: { type: Date, default: Date.now },
  tiePolicy: { type: String, enum: ['split', 'full'], default: 'split' },
  totalAwarded: { type: Number, default: 0 },
  winners: [winnerSchema],
  credits: { type: [creditSchema], select: false },
});

module.exports = mongoose.model('GroupReactionPayout', schema);
