const mongoose = require("mongoose");

const logSchema = new mongoose.Schema({
  action: {
    type: String,
    required: true,
  },

  targetType: {
    type: String,
    enum: ["User", "Bet", "Task", "Achievement", "Item", "StoreItem"],
    required: false,
  },
  targetId: {
    type: mongoose.Schema.Types.ObjectId,
    required: false,
    refPath: "targetType",
  },

  admin: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },

  details: {
    type: String,
    default: "",
  },
  timestamp: {
    type: Date,
    default: Date.now,
  },
});

logSchema.index({ timestamp: -1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });

module.exports = mongoose.model("Log", logSchema);
