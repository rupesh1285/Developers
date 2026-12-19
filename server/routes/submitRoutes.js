const express = require('express');
const Problem = require('../models/Problem');
const Progress = require('../models/Progress');
const protect = require('../middleware/authMiddleware');
const { requireObjectIdParam } = require('../utils/validate');
const { judgeCode, normalizeLanguage, JUDGE } = require('../services/codeRunner');
const { getJudgeProblem, getTests, sameOutput } = require('../judge');

const router = express.Router();
const MAX_CODE_CHARS = 64000;
const clip = (text, max = 1500) => (text && text.length > max ? `${text.slice(0, max)}\n… (truncated)` : text);

async function loadJudgeProblem(req, res, next) {
    try {
        const problem = await Problem.findById(req.params.problemId).select('title').lean();
        if (!problem) return res.status(404).json({ error: 'Problem not found' });
        req.judgeProblem = getJudgeProblem(problem.title);
        next();
    } catch (error) {
        next(error);
    }
}
router.use('/:problemId', requireObjectIdParam('problemId'));

// Solving by submission: marks solved, never un-solves. One atomic upsert.
async function markSolved(userId, problemId) {
    const history = { $ifNull: ['$solveHistory', []] };
    await Progress.updateOne(
        { user: userId, problem: problemId },
        [{
            $set: {
                solveHistory: { $cond: [{ $ifNull: ['$solved', false] }, history, { $concatArrays: [history, [new Date()]] }] },
                solvedAt: { $ifNull: ['$solvedAt', null] },
                starred: { $ifNull: ['$starred', false] },
                solved: true,
            },
        }],
        { upsert: true, updatePipeline: true }
    );
}

// GET /api/submit/:problemId - input/output format and sample tests
router.get('/:problemId', loadJudgeProblem, (req, res) => {
    const problem = req.judgeProblem;
    if (!problem) return res.json({ supported: false });
    const tests = getTests(problem);
    res.json({
        supported: true,
        inputFormat: problem.input,
        outputFormat: problem.output,
        samples: tests.filter((t) => !t.hidden).map(({ input, expected }) => ({ input, expected })),
        totalTests: tests.length,
        cpuSeconds: JUDGE.cpuSeconds,
    });
});

// POST /api/submit/:problemId - run every test and return a verdict
router.post('/:problemId', protect, async (req, res, next) => {
    const { language, code } = req.body || {};
    if (typeof code !== 'string' || !code.trim() || typeof language !== 'string' || !normalizeLanguage(language)) {
        return res.status(400).json({ error: 'Send your code and a supported language.' });
    }
    if (code.length > MAX_CODE_CHARS) return res.status(413).json({ error: `Code must be under ${MAX_CODE_CHARS / 1000} KB.` });
    next();
}, loadJudgeProblem, async (req, res, next) => {
    try {
        if (!req.judgeProblem) return res.status(404).json({ error: 'This problem has no test cases yet.' });
        const tests = getTests(req.judgeProblem);
        const { failedIndex, output, error, ...result } = await judgeCode(req.body.language, req.body.code, tests, sameOutput);

        if (error) result.error = clip(error);
        if (failedIndex !== undefined) {
            const test = tests[failedIndex];
            // Hidden tests only reveal their number
            result.failedTest = test.hidden
                ? { number: failedIndex + 1, hidden: true }
                : { number: failedIndex + 1, input: test.input, expected: test.expected, output: clip(output) };
        }
        if (result.verdict === 'Accepted') await markSolved(req.user._id, req.params.problemId);
        res.json(result);
    } catch (error) {
        next(error);
    }
});

module.exports = router;
