// Checks every reference solution against a second, deliberately naive one.
const { problems, getTests, getJudgeProblem, sameOutput } = require('../judge');

const pairs = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n - i - 1 }, (__, k) => [i, i + k + 1])).flat();
const ranges = (n) => Array.from({ length: n }, (_, i) => Array.from({ length: n - i }, (__, k) => [i, i + k + 1])).flat();
const sum = (list) => list.reduce((a, b) => a + b, 0);

const naive = {
    'Two Sum': ([nums, t]) => {
        const found = pairs(nums.length).filter(([i, j]) => nums[i] + nums[j] === t);
        expect(found).toHaveLength(1); // the statement promises a unique answer
        return found[0].join(' ');
    },
    'Valid Parentheses': ([s]) => {
        let before;
        do { before = s; s = s.replace(/\(\)|\[\]|\{\}/g, ''); } while (s !== before);
        return s === '';
    },
    'Maximum Subarray': ([nums]) => Math.max(...ranges(nums.length).map(([i, j]) => sum(nums.slice(i, j)))),
    'Best Time to Buy and Sell Stock': ([p]) => Math.max(0, ...pairs(p.length).map(([i, j]) => p[j] - p[i])),
    'Climbing Stairs': ([n]) => { const f = (k) => (k < 2 ? 1 : f(k - 1) + f(k - 2)); return f(n); },
    'Coin Change': ([coins, amount]) => {
        let level = new Set([0]);
        const seen = new Set([0]);
        for (let steps = 0; level.size; steps++) {
            if (level.has(amount)) return steps;
            const next = new Set();
            for (const a of level) for (const c of coins) if (a + c <= amount && !seen.has(a + c)) { seen.add(a + c); next.add(a + c); }
            level = next;
        }
        return -1;
    },
    'House Robber': ([nums]) => { const f = (i) => (i >= nums.length ? 0 : Math.max(f(i + 1), nums[i] + f(i + 2))); return f(0); },
    'Number of Islands': ([grid]) => {
        // Union by repeated relabelling
        const id = grid.map((row, y) => [...row].map((c, x) => (c === '1' ? y * row.length + x + 1 : 0)));
        for (let changed = true; changed;) {
            changed = false;
            id.forEach((row, y) => row.forEach((v, x) => {
                for (const n of [id[y + 1]?.[x], id[y - 1]?.[x], row[x + 1], row[x - 1]]) if (v && n && n < id[y][x]) { id[y][x] = n; changed = true; }
            }));
        }
        return new Set(id.flat().filter(Boolean)).size;
    },
    'Merge Intervals': ([list]) => {
        const items = list.map((i) => [...i]);
        for (let again = true; again;) {
            again = false;
            for (const [i, j] of pairs(items.length)) {
                const [a, b] = [items[i], items[j]];
                if (a[0] <= b[1] && b[0] <= a[1]) {
                    items[i] = [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
                    items.splice(j, 1);
                    again = true;
                    break;
                }
            }
        }
        return items.sort((a, b) => a[0] - b[0]).flat().join(' ');
    },
    'Longest Substring Without Repeating Characters': ([s]) => Math.max(...ranges(s.length).filter(([i, j]) => new Set(s.slice(i, j)).size === j - i).map(([i, j]) => j - i)),
    'Contains Duplicate': ([nums]) => pairs(nums.length).some(([i, j]) => nums[i] === nums[j]),
    'Valid Anagram': ([s, t]) => {
        let rest = t;
        for (const c of s) { if (!rest.includes(c)) return false; rest = rest.replace(c, ''); }
        return rest === '';
    },
    'Binary Search': ([nums, t]) => nums.indexOf(t),
    'Product of Array Except Self': ([nums]) => nums.map((_, i) => nums.reduce((a, b, j) => (i === j ? a : a * b), 1)).join(' '),
    'Container With Most Water': ([h]) => Math.max(...pairs(h.length).map(([i, j]) => (j - i) * Math.min(h[i], h[j]))),
    'Trapping Rain Water': ([h]) => sum(h.map((x, i) => Math.min(Math.max(...h.slice(0, i + 1)), Math.max(...h.slice(i))) - x)),
    'Longest Common Subsequence': ([a, b]) => {
        const memo = {};
        const f = (i, j) => (i === a.length || j === b.length ? 0 : memo[`${i},${j}`] ??= a[i] === b[j] ? 1 + f(i + 1, j + 1) : Math.max(f(i + 1, j), f(i, j + 1)));
        return f(0, 0);
    },
    'Longest Consecutive Sequence': ([nums]) => Math.max(0, ...nums.map((x) => { let n = 0; while (nums.includes(x + n)) n++; return n; })),
    'Jump Game': ([nums]) => {
        const reach = [true];
        nums.forEach((x, i) => { if (reach[i]) for (let k = 1; k <= x && i + k < nums.length; k++) reach[i + k] = true; });
        return Boolean(reach[nums.length - 1]);
    },
    'Missing Number': ([nums]) => Array.from({ length: nums.length + 1 }, (_, i) => i).find((i) => !nums.includes(i)),
};

test('there are 20 judged problems', () => {
    expect(problems).toHaveLength(20);
    expect(getJudgeProblem(' two sum ')).toBe(problems[0]);
    expect(getJudgeProblem('LRU Cache')).toBeNull();
});

describe.each(problems.map((p) => [p.title, p]))('%s', (title, problem) => {
    test('reference answers match a naive solution', () => {
        // The naive versions are slow, so the large cases are left out
        const { random } = require('../judge');
        const small = [...problem.samples, ...problem.hidden(random(1)), ...problem.hidden(random(2))]
            .filter((args) => problem.format(args).length < 1300 && !(title === 'Climbing Stairs' && args[0] > 30)
                && !(title === 'House Robber' && args[0].length > 25));
        expect(small.length).toBeGreaterThanOrEqual(6);
        for (const args of small) expect(sameOutput(String(naive[title](args)), problem.solve(args))).toBe(true);
    });

    test('tests are well formed', () => {
        const tests = getTests(problem);
        expect(tests.length).toBeGreaterThanOrEqual(8);
        expect(tests.length).toBeLessThanOrEqual(10);
        for (const t of tests) {
            expect(t.expected).not.toMatch(/NaN|undefined|Infinity|e\+/);
            expect(t.expected.length).toBeLessThan(256 * 1024);
        }
    });
});

test('output comparison ignores layout and case, not values', () => {
    expect(sameOutput('True\n', 'true')).toBe(true);
    expect(sameOutput('1 6\r\n8 10\r\n', '1 6\n8 10')).toBe(true);
    expect(sameOutput('1 2', '2 1')).toBe(false);
    expect(sameOutput('', '0')).toBe(false);
    expect(sameOutput('12', '1 2')).toBe(false);
});
