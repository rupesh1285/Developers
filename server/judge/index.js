const problems = require('./problems');

// Small seeded generator (mulberry32): every server start builds identical tests
function random(seed) {
    let a = seed;
    const next = () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (min, max) => min + Math.floor(next() * (max - min + 1));
    return {
        next,
        int,
        ints: (n, min, max) => Array.from({ length: n }, () => int(min, max)),
        text: (n, letters) => Array.from({ length: n }, () => letters[int(0, letters.length - 1)]).join(''),
        shuffle: (list) => {
            for (let i = list.length - 1; i > 0; i--) {
                const j = int(0, i);
                [list[i], list[j]] = [list[j], list[i]];
            }
            return list;
        },
    };
}

const normalizeTitle = (title) => String(title).trim().toLowerCase();
const byTitle = new Map(problems.map((p) => [normalizeTitle(p.title), p]));
const testCache = new Map();

const getJudgeProblem = (title) => byTitle.get(normalizeTitle(title)) || null;

const toTest = (problem, hidden) => (args) => ({ input: problem.format(args), expected: problem.solve(args), hidden });

/** All tests of a problem, samples first. Built on first use, then cached. */
function getTests(problem) {
    if (!testCache.has(problem.title)) {
        testCache.set(problem.title, [
            ...problem.samples.map(toTest(problem, false)),
            ...problem.hidden(random(20261219)).map(toTest(problem, true)),
        ]);
    }
    return testCache.get(problem.title);
}

/** Whitespace layout and letter case (Python prints True) don't matter; values and order do. */
const tokens = (text) => text.trim().toLowerCase().split(/\s+/);
function sameOutput(actual, expected) {
    const a = tokens(actual);
    const b = tokens(expected);
    return a.length === b.length && a.every((token, i) => token === b[i]);
}

module.exports = { random, problems, getJudgeProblem, getTests, sameOutput };
