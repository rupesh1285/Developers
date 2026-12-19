const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../../models/User');
const Progress = require('../../models/Progress');
const Workspace = require('../../models/workSpace');
const { removeBenchAccounts } = require('../../migrations/removeBenchAccounts');

let mongo;
before(async () => {
    mongo = await MongoMemoryServer.create({ binary: { version: '8.0.4' } });
    await mongoose.connect(mongo.getUri());
});
after(async () => { await mongoose.disconnect(); await mongo.stop(); });

const bench = (n) => User.create({ name: 'Benchmark', email: `bench-179763299075${n}@example.com`, password: 'x' });

test('removes exactly the four benchmark accounts and their data', async () => {
    const problem = new mongoose.Types.ObjectId();
    const keep = await User.create([
        { name: 'Benchmark', email: 'bench-fan@example.com', password: 'x' },
        { name: 'Real', email: 'bench-1797632990799@example.com', password: 'x' },
        { name: 'Benchmark', email: 'bench-1797632990799@gmail.com', password: 'x' },
    ]);
    const users = [await bench(1), await bench(2), await bench(3)];
    assert.deepEqual({ ...(await removeBenchAccounts()) }, { found: 3, deleted: 0 });

    users.push(await User.create({ name: 'Benchmark', email: 'bench-probe-1797632990754@example.com', password: 'x' }));
    for (const u of [users[0], keep[0]]) {
        await Progress.create({ user: u._id, problem, solved: true });
        await Workspace.create({ user: u._id, problem, code: 'x' });
    }
    assert.deepEqual({ ...(await removeBenchAccounts()) }, { found: 4, deleted: 4, workspaces: 1, progress: 1 });
    assert.equal(await User.countDocuments(), 3);
    assert.equal(await Progress.countDocuments({ user: keep[0]._id }), 1);
    assert.equal(await Workspace.countDocuments({ user: keep[0]._id }), 1);
});
