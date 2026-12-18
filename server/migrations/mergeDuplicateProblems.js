// One-time, idempotent migration: 13 problems were stored twice. The later copy (without
// constraints) is removed after everything users saved on it moves to the original.
const Problem = require('../models/Problem');
const Progress = require('../models/Progress');
const Workspace = require('../models/workSpace');

// [duplicate problemNumber, original problemNumber]
const DUPLICATES = [
    [141, 15], [142, 13], [143, 23], [148, 79], [149, 76], [150, 96], [151, 75],
    [152, 21], [153, 73], [154, 88], [156, 60], [157, 83], [158, 86],
];

const sameTitle = (a, b) => a.title.trim().toLowerCase() === b.title.trim().toLowerCase();

async function moveProgress(fromId, toId) {
    for (const extra of await Progress.find({ problem: fromId }).lean()) {
        const kept = await Progress.findOne({ user: extra.user, problem: toId }).lean();
        if (!kept) {
            await Progress.updateOne({ _id: extra._id }, { $set: { problem: toId } });
            continue;
        }
        // Solving or starring either copy counts for the merged problem
        const times = [...(kept.solveHistory || []), ...(extra.solveHistory || [])].map(Number);
        await Progress.updateOne({ _id: kept._id }, {
            $set: {
                solved: Boolean(kept.solved || extra.solved),
                starred: Boolean(kept.starred || extra.starred),
                solvedAt: kept.solvedAt || extra.solvedAt || null,
                solveHistory: [...new Set(times)].sort((a, b) => a - b).map((t) => new Date(t)),
            },
        });
        await Progress.deleteOne({ _id: extra._id });
    }
}

async function moveWorkspaces(fromId, toId) {
    for (const extra of await Workspace.find({ problem: fromId }).lean()) {
        const kept = await Workspace.findOne({ user: extra.user, problem: toId }).lean();
        if (!kept) {
            await Workspace.updateOne({ _id: extra._id }, { $set: { problem: toId } });
            continue;
        }
        const fill = {};
        if (!kept.code && extra.code) fill.code = extra.code;
        if (!kept.chat?.length && extra.chat?.length) fill.chat = extra.chat;
        if (Object.keys(fill).length) await Workspace.updateOne({ _id: kept._id }, { $set: fill });

        // If both copies hold different work, leave the extra record rather than lose it
        const codeSafe = !extra.code || 'code' in fill || extra.code === kept.code;
        const chatSafe = !extra.chat?.length || 'chat' in fill;
        if (codeSafe && chatSafe) await Workspace.deleteOne({ _id: extra._id });
    }
}

async function mergeDuplicateProblems() {
    let removed = 0;
    for (const [duplicateNumber, originalNumber] of DUPLICATES) {
        const duplicate = await Problem.findOne({ problemNumber: duplicateNumber }).lean();
        if (!duplicate) continue; // already merged
        const original = await Problem.findOne({ problemNumber: originalNumber }).lean();
        if (!original || !sameTitle(original, duplicate)) {
            console.warn(`[migration] problem #${duplicateNumber} does not match #${originalNumber}, skipped`);
            continue;
        }
        await moveProgress(duplicate._id, original._id);
        await moveWorkspaces(duplicate._id, original._id);
        await Problem.deleteOne({ _id: duplicate._id });
        removed++;
    }
    console.log(`[migration] problems: removed ${removed} duplicate(s)`);
    return removed;
}

module.exports = { mergeDuplicateProblems };
