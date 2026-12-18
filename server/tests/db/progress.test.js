// Run with Node's test runner (npm run test:db): the MongoDB driver's handshake breaks
// inside Jest's sandboxed globals.
// Integration tests against a real (in-memory) MongoDB: the duplicate-progress migration
// and the atomic toggle routes.
process.env.JWT_SECRET = 'test-secret';
['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'].forEach((k) => { process.env[k] = 'test'; });

const { describe, test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../../index');
const Progress = require('../../models/Progress');
const { dedupeProgress, mergeProgressDocs } = require('../../migrations/dedupeProgress');


let mongo;
const userId = new mongoose.Types.ObjectId();
const problemA = new mongoose.Types.ObjectId();
const problemB = new mongoose.Types.ObjectId();
const auth = () => `Bearer ${jwt.sign({ id: userId.toString() }, process.env.JWT_SECRET)}`;

before(async () => {
    mongo = await MongoMemoryServer.create({ binary: { version: '8.0.4' } }); // match Atlas (MongoDB 8)
    await mongoose.connect(mongo.getUri());
    await mongoose.connection.collection('users').insertOne({ _id: userId, name: 'Dev', email: 'dev@finalist.app', password: 'x' });
    await mongoose.connection.collection('problems').insertMany([
        { _id: problemA, title: 'Two Sum', difficulty: 'Easy', problemNumber: 1 },
        { _id: problemB, title: 'Valid Anagram', difficulty: 'Easy', problemNumber: 2 },
    ]);
});

after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
});

describe('mergeProgressDocs', () => {
    test('newest decides solved, any star wins, history is merged without duplicates', () => {
        const t1 = new Date('2026-12-01T10:00:00Z');
        const t2 = new Date('2026-12-02T10:00:00Z');
        const merged = mergeProgressDocs([
            { _id: 'old', solved: true, starred: true, solveHistory: [t1], createdAt: t1, updatedAt: t1 },
            { _id: 'new', solved: false, starred: false, solveHistory: [t1, t2], createdAt: t2, updatedAt: t2 },
        ]);
        assert.equal(merged.keepId, 'old');
        assert.deepEqual(merged.removeIds, ['new']);
        assert.equal(merged.update.solved, false);
        assert.equal(merged.update.starred, true);
        assert.deepEqual(merged.update.solveHistory.map(Number), [t1, t2].map(Number));
    });
});

describe('dedupeProgress migration', () => {
    test('merges existing duplicates and adds the unique index', async () => {
        const day = (d) => new Date(`2026-12-0${d}T10:00:00Z`);
        await Progress.collection.insertMany([
            { user: userId, problem: problemA, solved: true, starred: false, solveHistory: [day(1)], createdAt: day(1), updatedAt: day(1) },
            { user: userId, problem: problemA, solved: true, starred: true, solveHistory: [day(2)], createdAt: day(2), updatedAt: day(2) },
            { user: userId, problem: problemA, solved: true, starred: false, solveHistory: [day(2)], createdAt: day(3), updatedAt: day(3) },
        ]);

        const status = await dedupeProgress();
        assert.equal(status.duplicateGroups, 1);
        assert.equal(status.removed, 2);
        assert.equal(status.uniqueIndex, true);

        const docs = await Progress.find({ user: userId, problem: problemA }).lean();
        assert.equal(docs.length, 1);
        assert.equal(docs[0].starred, true);
        assert.equal(docs[0].solveHistory.length, 2);

        // Running it again changes nothing
        const again = await dedupeProgress();
        assert.equal(again.duplicateGroups, 0);

        // The index now rejects a second record
        await assert.rejects(Progress.collection.insertOne({ user: userId, problem: problemA }), /duplicate key/);
    });
});

describe('progress toggles', () => {
    test('ten simultaneous "solved" clicks all succeed and create exactly one record', async () => {
        const responses = await Promise.all(Array.from({ length: 10 }, () => request(app)
            .post(`/api/progress/toggle-solved/${problemB}`)
            .set('Authorization', auth())));
        assert.ok(responses.every((r) => r.status === 200), 'every click succeeds');
        assert.equal(await Progress.countDocuments({ user: userId, problem: problemB }), 1);
    });

    test('star toggles on and off', async () => {
        await Progress.deleteMany({ problem: problemB });
        const first = await request(app).post(`/api/progress/toggle-star/${problemB}`).set('Authorization', auth());
        const second = await request(app).post(`/api/progress/toggle-star/${problemB}`).set('Authorization', auth());
        assert.equal(first.body.starred, true);
        assert.equal(second.body.starred, false);
    });

    test('solve then unsolve on the same day clears today from history', async () => {
        await Progress.deleteMany({ problem: problemB });
        const on = await request(app).post(`/api/progress/toggle-solved/${problemB}`).set('Authorization', auth());
        const off = await request(app).post(`/api/progress/toggle-solved/${problemB}`).set('Authorization', auth());
        assert.equal(on.body.solved, true);
        assert.equal(on.body.solveHistory.length, 1);
        assert.equal(off.body.solved, false);
        assert.equal(off.body.solveHistory.length, 0);
    });

    test('summary counts the solved problem', async () => {
        await request(app).post(`/api/progress/toggle-solved/${problemA}`).set('Authorization', auth());
        const res = await request(app).get('/api/progress/summary').set('Authorization', auth());
        assert.equal(res.status, 200);
        assert.equal(res.body.totalProblems, 2);
    });
});
