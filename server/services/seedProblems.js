const Problem = require('../models/Problem');

/**
 * Adds problems whose title is not in the database yet. Never edits or deletes
 * existing problems, so it is safe to run repeatedly and against live data.
 */
async function seedProblems(problems) {
    const normalize = (title) => title.trim().toLowerCase();

    const existing = await Problem.find().select('title problemNumber').lean();
    const titles = new Set(existing.map((p) => normalize(p.title)));
    let nextNumber = existing.reduce((max, p) => Math.max(max, p.problemNumber || 0), 0) + 1;

    const toInsert = [];
    for (const problem of problems) {
        const key = normalize(problem.title);
        if (titles.has(key)) continue;
        titles.add(key);
        toInsert.push({ ...problem, problemNumber: nextNumber++ });
    }

    if (toInsert.length) await Problem.insertMany(toInsert);
    return { added: toInsert.length, skipped: problems.length - toInsert.length };
}

module.exports = { seedProblems };
