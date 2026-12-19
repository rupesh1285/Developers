// Local API on port 5000 with a throwaway in-memory database: npm run dev:local
// No .env or Atlas access needed. Data disappears when it stops.
// Start the client next to it: cd finalist-client && npm run dev:local
const crypto = require('crypto');
const { MongoMemoryServer } = require('mongodb-memory-server');

(async () => {
    const mongo = await MongoMemoryServer.create({ binary: { version: '8.0.4' } });
    process.env.MONGO_URI = mongo.getUri('finalist');
    process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
    // OAuth buttons won't work locally; email sign-up does
    for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GITHUB_CLIENT_ID', 'GITHUB_CLIENT_SECRET']) {
        process.env[key] ||= 'local';
    }

    const mongoose = require('mongoose');
    const app = require('../server/index');
    const { seedProblems } = require('../server/services/seedProblems');
    const { problems } = require('../server/judge');
    await mongoose.connect(process.env.MONGO_URI);
    await seedProblems([
        ...problems.map((p) => ({ title: p.title, difficulty: 'Easy', description: `${p.input}\n\n${p.output}`, tags: ['Judged'] })),
        ...require('../server/data/sampleProblems.json'),
    ]);

    const port = process.env.PORT || 5000;
    app.listen(port, () => console.log(`Local API with sample data: http://localhost:${port}`));
})();
