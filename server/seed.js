// Adds the sample problems to the database in MONGO_URI: npm run seed
// Insert-only: existing problems are skipped, nothing is changed or deleted.
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const mongoose = require('mongoose');
const { seedProblems } = require('./services/seedProblems');
const sampleProblems = require('./data/sampleProblems.json');

async function main() {
    if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set (see server/.env).');
    await mongoose.connect(process.env.MONGO_URI);
    const { added, skipped } = await seedProblems(sampleProblems);
    console.log(`Seed finished: ${added} added, ${skipped} already present.`);
}

main()
    .catch((err) => {
        console.error('Seed failed:', err.message);
        process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
