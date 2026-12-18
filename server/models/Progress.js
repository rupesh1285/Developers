const mongoose = require("mongoose");

const progressSchema = new mongoose.Schema({
  user: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true
  },
  problem: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Problem",
    required: true
  },
  solved: {
    type: Boolean,
    default: false
  },
  starred: {
    type: Boolean,
    default: false
  },
  // Legacy field (kept so your current test data doesn't crash)
  solvedAt: { 
    type: Date,
    default: null
  },
  // 🌟 THE FIX: Immutable Event Log!
  // Records every single time they check the box.
  solveHistory: [{ 
    type: Date 
  }]
}, {
  timestamps: true,
  // Built by migrations/dedupeProgress.js after old duplicates are merged
  autoIndex: false
});

// One progress record per user per problem
progressSchema.index({ user: 1, problem: 1 }, { unique: true });

module.exports = mongoose.model("Progress", progressSchema);