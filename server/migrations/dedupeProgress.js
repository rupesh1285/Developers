// One-time, idempotent migration: before the unique (user, problem) index existed, a
// double click could create two Progress documents for the same problem. This merges
// them into one and then builds the unique index so it cannot happen again.
const Progress = require('../models/Progress');

const status = { checked: false, duplicateGroups: 0, removed: 0, uniqueIndex: false };

/**
 * Merges Progress documents for the same (user, problem), oldest first.
 * The newest document decides `solved` (it reflects the user's last action);
 * starred is kept if any copy was starred; solve history is the union of all copies.
 */
function mergeProgressDocs(docs) {
    const sorted = [...docs].sort((a, b) => new Date(a.createdAt || 0) - new Date(b.createdAt || 0));
    const latest = [...docs].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))[0];

    const seen = new Set();
    const solveHistory = [];
    for (const doc of sorted) {
        for (const date of doc.solveHistory || []) {
            const key = new Date(date).getTime();
            if (!seen.has(key)) {
                seen.add(key);
                solveHistory.push(new Date(date));
            }
        }
    }
    solveHistory.sort((a, b) => a - b);

    const solvedAts = sorted.map((d) => d.solvedAt).filter(Boolean);
    return {
        keepId: sorted[0]._id,
        removeIds: sorted.slice(1).map((d) => d._id),
        update: {
            solved: Boolean(latest.solved),
            starred: docs.some((d) => d.starred),
            solveHistory,
            solvedAt: solvedAts.length ? solvedAts[solvedAts.length - 1] : null,
        },
    };
}

async function dedupeProgress() {
    const groups = await Progress.aggregate([
        { $group: { _id: { user: '$user', problem: '$problem' }, ids: { $push: '$_id' }, count: { $sum: 1 } } },
        { $match: { count: { $gt: 1 } } },
    ]);

    for (const group of groups) {
        const docs = await Progress.find({ _id: { $in: group.ids } }).lean();
        const { keepId, removeIds, update } = mergeProgressDocs(docs);
        await Progress.updateOne({ _id: keepId }, { $set: update });
        const { deletedCount } = await Progress.deleteMany({ _id: { $in: removeIds } });
        status.removed += deletedCount;
    }
    status.duplicateGroups = groups.length;

    await Progress.createIndexes();
    const indexes = await Progress.collection.indexes();
    status.uniqueIndex = indexes.some((i) => i.unique && i.key.user === 1 && i.key.problem === 1);
    status.checked = true;
    console.log(`[migration] progress: merged ${groups.length} duplicate group(s), removed ${status.removed} doc(s), unique index ${status.uniqueIndex ? 'ready' : 'MISSING'}`);
    return status;
}

module.exports = { dedupeProgress, mergeProgressDocs, migrationStatus: status };
