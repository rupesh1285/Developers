process.env.JWT_SECRET = 'test-secret';
process.env.GOOGLE_CLIENT_ID = 'test';
process.env.GOOGLE_CLIENT_SECRET = 'test';
process.env.GITHUB_CLIENT_ID = 'test';
process.env.GITHUB_CLIENT_SECRET = 'test';

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');

// Replace the Mongoose model so the API can be tested without a database
jest.mock('../models/User', () => ({
    findOne: jest.fn(),
    findById: jest.fn(),
}));
jest.mock('../models/Problem', () => ({
    exists: jest.fn(),
}));
const User = require('../models/User');
const Problem = require('../models/Problem');
const app = require('../index');

const knownUser = { _id: '65f000000000000000000001', email: 'dev@finalist.app' };

beforeAll(async () => {
    knownUser.password = await bcrypt.hash('correct-horse-battery', 4);
});

beforeEach(() => {
    User.findOne.mockReset();
    User.findById.mockReset();
});

describe('health and headers', () => {
    test('GET /api/health reports status', async () => {
        const res = await request(app).get('/api/health');
        expect(res.status).toBe(200);
        expect(res.body.status).toBe('alive');
    });

    test('the web app may read /api/health', async () => {
        const res = await request(app).get('/api/health').set('Origin', 'https://finalist-v1.vercel.app');
        expect(res.headers['access-control-allow-origin']).toBe('https://finalist-v1.vercel.app');
    });

    test('API responses carry Helmet security headers', async () => {
        const res = await request(app).post('/api/auth/login').send({});
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
});

describe('POST /api/auth/login', () => {
    test('rejects non-string fields (blocks NoSQL operator injection)', async () => {
        const res = await request(app).post('/api/auth/login').send({ email: { $gt: '' }, password: 'x' });
        expect(res.status).toBe(400);
        expect(User.findOne).not.toHaveBeenCalled();
    });

    test('unknown email and wrong password give the same message', async () => {
        User.findOne.mockResolvedValueOnce(null);
        const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@x.com', password: 'whatever1' });

        User.findOne.mockResolvedValueOnce(knownUser);
        const wrong = await request(app).post('/api/auth/login').send({ email: knownUser.email, password: 'wrong-pass' });

        expect(unknown.status).toBe(400);
        expect(wrong.status).toBe(400);
        expect(unknown.body.message).toBe(wrong.body.message);
    });

    test('correct password returns a JWT for that user', async () => {
        User.findOne.mockResolvedValueOnce(knownUser);
        const res = await request(app).post('/api/auth/login').send({ email: knownUser.email, password: 'correct-horse-battery' });
        expect(res.status).toBe(200);
        expect(jwt.verify(res.body.token, process.env.JWT_SECRET).id).toBe(knownUser._id);
    });
});

describe('POST /api/auth/signup validation', () => {
    test.each([
        [{ email: 'a@b.com', password: 'longenough' }, /name/],
        [{ name: 'Dev', email: 'not-an-email', password: 'longenough' }, /email/],
        [{ name: 'Dev', email: 'a@b.com', password: 'short' }, /Password/],
    ])('rejects %j', async (body, message) => {
        const res = await request(app).post('/api/auth/signup').send(body);
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(message);
        expect(User.findOne).not.toHaveBeenCalled();
    });
});

describe('POST /api/run', () => {
    const tokenFor = (id) => jwt.sign({ id }, process.env.JWT_SECRET);

    test('requires authentication', async () => {
        const res = await request(app).post('/api/run').send({ language: 'javascript', code: '1' });
        expect(res.status).toBe(401);
    });

    test('rejects oversized code', async () => {
        User.findById.mockReturnValue({ select: () => Promise.resolve(knownUser) });
        const res = await request(app)
            .post('/api/run')
            .set('Authorization', `Bearer ${tokenFor(knownUser._id)}`)
            .send({ language: 'javascript', code: 'x'.repeat(70000) });
        expect(res.status).toBe(413);
    });

    test('runs code for a signed-in user', async () => {
        User.findById.mockReturnValue({ select: () => Promise.resolve(knownUser) });
        const res = await request(app)
            .post('/api/run')
            .set('Authorization', `Bearer ${tokenFor(knownUser._id)}`)
            .send({ language: 'javascript', code: 'console.log("ok")' });
        expect(res.status).toBe(200);
        expect(res.body.output.trim()).toBe('ok');
    });

    test('is rate limited', async () => {
        User.findById.mockReturnValue({ select: () => Promise.resolve(knownUser) });
        const res = await request(app)
            .post('/api/run')
            .set('Authorization', `Bearer ${tokenFor(knownUser._id)}`)
            .send({ language: 'javascript', code: 'console.log(1)' });
        expect(res.headers['ratelimit-policy']).toMatch(/20-in-1min/);
    });
});

describe('input validation on user data routes', () => {
    const token = () => jwt.sign({ id: knownUser._id }, process.env.JWT_SECRET);
    const signedIn = (req) => req.set('Authorization', `Bearer ${token()}`);
    const validId = '65f0000000000000000000aa';

    beforeEach(() => {
        User.findById.mockReturnValue({ select: () => Promise.resolve(knownUser) });
    });

    test('malformed problem id gives 400, not a database error', async () => {
        const res = await signedIn(request(app).post('/api/progress/toggle-solved/not-an-id'));
        expect(res.status).toBe(400);
    });

    test('progress cannot be recorded for a problem that does not exist', async () => {
        Problem.exists.mockResolvedValueOnce(null);
        const res = await signedIn(request(app).post(`/api/progress/toggle-star/${validId}`));
        expect(res.status).toBe(404);
    });

    test('workspace rejects code that is not text', async () => {
        const res = await signedIn(request(app).post(`/api/workspace/code/${validId}`)).send({ code: { $set: 1 } });
        expect(res.status).toBe(400);
    });

    test('workspace rejects chat messages with unknown roles', async () => {
        const res = await signedIn(request(app).post(`/api/workspace/chat/${validId}`))
            .send({ chat: [{ role: 'admin', content: 'hi' }] });
        expect(res.status).toBe(400);
    });

    test('notes must be text', async () => {
        const res = await signedIn(request(app).put('/api/auth/notes')).send({ notes: ['x'] });
        expect(res.status).toBe(400);
    });

    test('admin routes refuse non-admin users', async () => {
        process.env.ADMIN_EMAILS = 'owner@finalist.app';
        const res = await signedIn(request(app).delete(`/api/problems/${validId}`));
        expect(res.status).toBe(403);
    });

    test('an unverified account using the admin email is still refused', async () => {
        process.env.ADMIN_EMAILS = knownUser.email;
        const res = await signedIn(request(app).delete(`/api/problems/${validId}`));
        expect(res.status).toBe(403);
    });
});

describe('error handling', () => {
    test('malformed JSON gives a 400 without internals', async () => {
        const res = await request(app).post('/api/auth/login')
            .set('Content-Type', 'application/json').send('{"email": ');
        expect(res.status).toBe(400);
        expect(res.body.message).toBe('Malformed request.');
    });

    test('oversized bodies are rejected', async () => {
        const res = await request(app).post('/api/auth/login').send({ email: 'x'.repeat(300000) });
        expect(res.status).toBe(413);
    });

    test('unknown API routes return JSON 404', async () => {
        const res = await request(app).get('/api/does-not-exist');
        expect(res.status).toBe(404);
        expect(res.body.message).toBe('Route not found');
    });
});

describe('clientOffsetMinutes', () => {
    const { clientOffsetMinutes } = require('../utils/validate');
    const withHeader = (v) => ({ headers: { 'timezone-offset': v } });

    test.each([['-330', -330], ['0', 0], ['abc', 0], ['999999', 0], [undefined, 0]])(
        'header %p -> %p', (header, expected) => {
            expect(clientOffsetMinutes(withHeader(header))).toBe(expected);
        });
});
