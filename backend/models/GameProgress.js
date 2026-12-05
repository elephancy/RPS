const mongoose = require('mongoose');

const gameProgressSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    unique: true
  },

  unlockedGames: {
    type: [String],
    default: [
      'casino', 'crash', 'spinner', 'minefield', 'rps', 'market',
      'puzzle-rush', 'daily-arcade', 'plinko', 'tower', 'puzzles'
    ]
  },

  cooldowns: {
    type: {
      spinner: { type: Date },
      spinner12: { type: Date },
      spinnerDaily: { type: Date },
      spinnerWeekly: { type: Date }
    },
    default: {}
  },

  puzzleSolvedByType: { type: Map, of: Number, default: {} },
  rpsWins:            { type: Number, default: 0 },
  rpsGames:           { type: Number, default: 0 },
  puzzleRushTotal:    { type: Number, default: 0 },
  puzzleRushSolved:  { type: [String], default: [] },
  puzzleRushResetAt:  { type: Date,   default: null },
  puzzleRushStreak: {
    type: {
      current: { type: Number, default: 0 },
      best: { type: Number, default: 0 },
      lastSolvedDate: { type: String, default: null },
      lastReward: { type: Number, default: 0 }
    },
    default: {}
  },
  dailyArcadeSolved: {
    type: [{
      dateKey: String,
      gameId: String,
      reward: Number,
      solvedAt: { type: Date, default: Date.now }
    }],
    default: []
  },
  blackjack: {
    type: {
      active: { type: Boolean, default: false },
      bet: { type: Number, default: 0 },
      deck: { type: [mongoose.Schema.Types.Mixed], default: [] },
      playerHand: { type: [mongoose.Schema.Types.Mixed], default: [] },
      dealerHand: { type: [mongoose.Schema.Types.Mixed], default: [] },
      finished: { type: Boolean, default: false },
      result: { type: String, enum: ['player', 'dealer', 'push', null], default: null }
    },
    default: {}
  }
}, { timestamps: true });

module.exports = mongoose.model('GameProgress', gameProgressSchema);
