const mongoose = require('mongoose');

const schema = new mongoose.Schema({
  participantKey: { type: String, required: true, unique: true },
  pushNameHint: { type: String, default: '' },
  displayName: { type: String, default: '' },
  linkedUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  linkedMemberSlug: { type: String, default: '' },
  visible: { type: Boolean, default: true },
  todayDateKey: { type: String, default: '' },
  todayReacts: { type: Number, default: 0, min: 0 },
  allTimeReacts: { type: Number, default: 0, min: 0 },
  dailyTotals: { type: Map, of: Number, default: () => ({}) },
  lastSeenAt: { type: Date, default: Date.now },
  dailySnapshotTimes: { type: Map, of: Date, default: () => ({}), select: false },
  latestSnapshotAt: { type: Date, default: null, select: false },
});

module.exports = mongoose.model('GroupReactionParticipant', schema);
