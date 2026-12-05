const mongoose = require('mongoose');

const { Schema } = mongoose;
const TYPES = ['queens', 'nonogram', 'tango', 'zip'];
const LIFETIME_MS = 24 * 60 * 60 * 1000;

const puzzleSessionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: TYPES, required: true },
  difficulty: { type: String, enum: ['standard', 'hard'], required: true },
  prompt: { type: Schema.Types.Mixed, required: true },
  baseReward: { type: Number, required: true },
  solved: { type: Boolean, default: false },
  expiresAt: { type: Date, default: () => new Date(Date.now() + LIFETIME_MS) },
});

puzzleSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Keep daily counts and lifetime totals after individual puzzle sessions expire.
const puzzleStatsSchema = new Schema({
  _id: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  dateKey: String,
  solvedToday: { type: Number, default: 0 },
  byType: {
    type: new Schema(
      Object.fromEntries(TYPES.map((type) => [type, { type: Number, default: 0 }])),
      { _id: false }
    ),
    default: () => ({}),
  },
});

const rushBoardSchema = new Schema({
  _id: { type: String, required: true },
  puzzles: { type: [Schema.Types.Mixed], required: true },
  createdAt: { type: Date, default: Date.now },
});

rushBoardSchema.index({ createdAt: 1 }, { expireAfterSeconds: 2 * LIFETIME_MS / 1000 });

module.exports = mongoose.model('VisualPuzzleSession', puzzleSessionSchema);
module.exports.Stats = mongoose.model('VisualPuzzleStats', puzzleStatsSchema);
module.exports.RushBoard = mongoose.model('PuzzleRushBoard', rushBoardSchema);
