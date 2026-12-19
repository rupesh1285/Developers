process.env.JWT_SECRET = 'test-secret';
['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET'].forEach((k) => { process.env[k] = 'test'; });

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const { MongoMemoryServer } = require('mongodb-memory-server');

const app = require('../../index');
const Problem = require('../../models/Problem');
const Progress = require('../../models/Progress');

let mongo;
let twoSum;
let unsupported;
const userId = new mongoose.Types.ObjectId();
const submit = (language, code, problem = twoSum) => request(app)
    .post(`/api/submit/${problem._id}`)
    .set('Authorization', `Bearer ${jwt.sign({ id: userId.toString() }, process.env.JWT_SECRET)}`)
    .send({ language, code });

before(async () => {
    mongo = await MongoMemoryServer.create({ binary: { version: '8.0.4' } });
    await mongoose.connect(mongo.getUri());
    await mongoose.connection.collection('users').insertOne({ _id: userId, name: 'Dev', email: 'dev@finalist.app', password: 'x' });
    twoSum = await Problem.create({ problemNumber: 1, title: 'Two Sum', difficulty: 'Easy', description: 'd' });
    unsupported = await Problem.create({ problemNumber: 2, title: 'LRU Cache', difficulty: 'Medium', description: 'd' });
});
after(async () => {
    await mongoose.disconnect();
    await mongo.stop();
});

const READ = 'const [[n, t], a] = require("fs").readFileSync(0, "utf8").trim().split("\\n").map(l => l.split(" ").map(Number));\n';

test('judge info shows samples but not hidden tests', async () => {
    const { body } = await request(app).get(`/api/submit/${twoSum._id}`);
    assert.equal(body.supported, true);
    assert.deepEqual(body.samples[0], { input: '4 9\n2 7 11 15\n', expected: '0 1' });
    assert.equal(body.samples.length, 3);
    assert.ok(body.totalTests > 3);
    assert.deepEqual((await request(app).get(`/api/submit/${unsupported._id}`)).body, { supported: false });
});

test('wrong answer on a sample shows the case and does not solve', async () => {
    const { body } = await submit('javascript', 'console.log("1 0")');
    assert.equal(body.verdict, 'Wrong Answer');
    assert.deepEqual(body.failedTest, { number: 1, input: '4 9\n2 7 11 15\n', expected: '0 1', output: '1 0\n' });
    assert.equal(await Progress.countDocuments(), 0);
});

test('failing a hidden test reveals only its number', async () => {
    // Hard-codes the three samples
    const { body } = await submit('javascript', `${READ}console.log(n === 3 ? "1 2" : "0 1")`);
    assert.equal(body.verdict, 'Wrong Answer');
    assert.equal(body.passed, 4);
    assert.deepEqual(body.failedTest, { number: 5, hidden: true });
});

test('runtime error reports the message', async () => {
    const { body } = await submit('python', 'raise ValueError("boom")');
    assert.equal(body.verdict, 'Runtime Error');
    assert.match(body.error, /boom/);
});

test('correct solutions are accepted in JavaScript and Python and mark the problem solved once', async () => {
    const js = await submit('javascript', `${READ}const m = new Map();\nfor (let i = 0; i < n; i++) { if (m.has(t - a[i])) { console.log(m.get(t - a[i]), i); break; } m.set(a[i], i); }`);
    assert.equal(js.body.verdict, 'Accepted', JSON.stringify(js.body));
    assert.equal(js.body.passed, js.body.total);
    const py = await submit('python', 'n, t = map(int, input().split())\na = list(map(int, input().split()))\nseen = {}\nfor i, x in enumerate(a):\n    if t - x in seen:\n        print(seen[t - x], i)\n        break\n    seen[x] = i');
    assert.equal(py.body.verdict, 'Accepted', JSON.stringify(py.body));

    const progress = await Progress.find({ user: userId }).lean();
    assert.equal(progress.length, 1);
    assert.equal(progress[0].solved, true);
    assert.equal(progress[0].solveHistory.length, 1);
});

test('bad requests', async () => {
    assert.equal((await submit('ruby', 'x')).status, 400);
    assert.equal((await submit('python', 'print(1)', unsupported)).status, 404);
    assert.equal((await request(app).post(`/api/submit/${twoSum._id}`).send({ language: 'python', code: 'x' })).status, 401);
    assert.equal((await request(app).get('/api/submit/abc')).status, 400);
});
