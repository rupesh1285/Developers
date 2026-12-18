const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Problem = require('../../models/Problem');
const { seedProblems } = require('../../services/seedProblems');
const samples = require('../../data/sampleProblems.json');

let mongo;
before(async () => {
    mongo = await MongoMemoryServer.create({ binary: { version: '8.0.4' } });
    await mongoose.connect(mongo.getUri());
});
after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
});

test('seeding is insert-only and safe to repeat', async () => {
    // An existing problem with the same title (different case) must survive untouched
    await Problem.create({ problemNumber: 7, title: samples[0].title.toUpperCase(), difficulty: 'Hard', description: 'mine' });

    const first = await seedProblems(samples);
    assert.deepEqual(first, { added: samples.length - 1, skipped: 1 });
    assert.equal((await Problem.findOne({ problemNumber: 7 })).description, 'mine');

    const second = await seedProblems(samples);
    assert.deepEqual(second, { added: 0, skipped: samples.length });
    assert.equal(await Problem.countDocuments(), samples.length);
});
