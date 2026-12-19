// One-time: removes the four accounts scripts/bench-live.mjs created on the live database.
// Does nothing unless exactly four match. Delete this file once it has run.
const User = require('../models/User');
const Progress = require('../models/Progress');
const Workspace = require('../models/workSpace');

const EXPECTED = 4;
const benchStatus = {};

async function removeBenchAccounts() {
    const users = await User.find({
        email: /^bench-(probe-)?\d{13}@example\.com$/,
        name: 'Benchmark',
        emailVerified: { $ne: true },
    }).select('_id').lean();
    benchStatus.found = users.length;
    benchStatus.deleted = 0;
    if (users.length !== EXPECTED) return benchStatus;

    const ids = users.map((u) => u._id);
    benchStatus.workspaces = (await Workspace.deleteMany({ user: { $in: ids } })).deletedCount;
    benchStatus.progress = (await Progress.deleteMany({ user: { $in: ids } })).deletedCount;
    benchStatus.deleted = (await User.deleteMany({ _id: { $in: ids } })).deletedCount;
    return benchStatus;
}

module.exports = { removeBenchAccounts, benchStatus };
