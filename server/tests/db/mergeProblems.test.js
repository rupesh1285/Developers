const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Problem = require('../../models/Problem');
const Progress = require('../../models/Progress');
const Workspace = require('../../models/workSpace');
const { mergeDuplicateProblems } = require('../../migrations/mergeDuplicateProblems');

let mongo;
before(async () => {
    mongo = await MongoMemoryServer.create({ binary: { version: '8.0.4' } });
    await mongoose.connect(mongo.getUri());
    await Progress.createIndexes();
    await Workspace.createIndexes();
});
after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
});

test('duplicates are removed without losing user data', async () => {
    const make = (problemNumber, title) => Problem.create({ problemNumber, title, difficulty: 'Easy', description: 'd' });
    const original = await make(13, 'Min Stack');
    const duplicate = await make(142, 'min stack');
    await make(15, 'Reverse Linked List');
    await make(141, 'A Different Problem'); // title mismatch: must survive
    const both = new mongoose.Types.ObjectId();
    const onlyDuplicate = new mongoose.Types.ObjectId();
    const d1 = new Date('2026-05-01T10:00:00Z');
    const d2 = new Date('2026-05-02T10:00:00Z');

    await Progress.create([
        { user: both, problem: original._id, starred: true, solveHistory: [d2] },
        { user: both, problem: duplicate._id, solved: true, solveHistory: [d1, d2] },
        { user: onlyDuplicate, problem: duplicate._id, solved: true, solveHistory: [d1] },
    ]);
    await Workspace.create([
        { user: both, problem: original._id, code: 'mine' },
        { user: both, problem: duplicate._id, code: 'other attempt', chat: [{ role: 'user', content: 'hint?' }] },
        { user: onlyDuplicate, problem: duplicate._id, code: 'solo' },
    ]);

    assert.equal(await mergeDuplicateProblems(), 1);
    assert.deepEqual((await Problem.find().sort('problemNumber')).map((p) => p.problemNumber), [13, 15, 141]);

    const merged = await Progress.find({ user: both }).lean();
    assert.equal(merged.length, 1);
    assert.ok(merged[0].solved && merged[0].starred && merged[0].problem.equals(original._id));
    assert.deepEqual(merged[0].solveHistory.map(Number), [d1, d2].map(Number));
    assert.equal(await Progress.countDocuments({ user: onlyDuplicate, problem: original._id, solved: true }), 1);

    const workspace = await Workspace.findOne({ user: both, problem: original._id }).lean();
    assert.equal(workspace.code, 'mine');
    assert.equal(workspace.chat.length, 1);
    assert.equal(await Workspace.countDocuments({ code: 'other attempt' }), 1); // conflicting code kept
    assert.equal(await Workspace.countDocuments({ user: onlyDuplicate, problem: original._id, code: 'solo' }), 1);

    assert.equal(await mergeDuplicateProblems(), 0); // safe to repeat
});
