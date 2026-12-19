// Problems that can be submitted for a verdict.
//
// Every problem is a stdin/stdout task, so one set of tests works for all languages:
//   samples    argument lists shown to the user (the first tests of every submission)
//   hidden     extra argument lists: edge cases, random cases and one large case that a
//              too-slow algorithm can't finish within the CPU limit
//   format     arguments -> stdin text
//   solve      reference solution; its answer is the expected output
// Titles match the Problem documents in the database.

const array = (nums) => `${nums.length}\n${nums.join(' ')}\n`;
const repeat = (count, make) => Array.from({ length: count }, (_, i) => make(i));
const LARGE = 50000;

const ARRAY_INPUT = 'Line 1: n, the number of elements.\nLine 2: n space-separated integers.';
const onlyArray = ([nums]) => array(nums);

const problems = [
    {
        title: 'Two Sum',
        input: 'Line 1: n and target.\nLine 2: n space-separated integers.',
        output: 'The two indices (0-based) in increasing order, separated by a space. Exactly one pair works.',
        samples: [[[2, 7, 11, 15], 9], [[3, 2, 4], 6], [[3, 3], 6]],
        hidden: (r) => {
            // Exactly one odd number and an odd target, so the valid pair is unique
            const unique = (n) => {
                const nums = repeat(n, (i) => (i - Math.floor(n / 2)) * 2);
                r.shuffle(nums);
                nums[n - 2] += 1;
                return [nums, nums[n - 2] + nums[n - 1]];
            };
            return [[[-5, 5], 0], [[0, 4, 3, 0], 0], unique(10), unique(501), unique(LARGE)];
        },
        format: ([nums, target]) => `${nums.length} ${target}\n${nums.join(' ')}\n`,
        solve: ([nums, target]) => {
            const seen = new Map();
            for (let i = 0; i < nums.length; i++) {
                if (seen.has(target - nums[i])) return `${seen.get(target - nums[i])} ${i}`;
                seen.set(nums[i], i);
            }
            return '';
        },
    },
    {
        title: 'Valid Parentheses',
        input: 'One line: the string s.',
        output: 'true or false.',
        samples: [['()'], ['()[]{}'], ['(]']],
        hidden: () => [
            ['('], [']'], ['([)]'], ['{[]}()[({})]'], ['((('],
            ['([{'.repeat(8000) + '}])'.repeat(8000)], ['('.repeat(10000) + ')'.repeat(9999) + ']'],
        ],
        format: ([s]) => `${s}\n`,
        solve: ([s]) => {
            const open = { ')': '(', ']': '[', '}': '{' };
            const stack = [];
            for (const c of s) {
                if (!open[c]) stack.push(c);
                else if (stack.pop() !== open[c]) return 'false';
            }
            return String(stack.length === 0);
        },
    },
    {
        title: 'Maximum Subarray',
        input: ARRAY_INPUT,
        output: 'The largest sum of a non-empty contiguous subarray.',
        samples: [[[-2, 1, -3, 4, -1, 2, 1, -5, 4]], [[1]], [[5, 4, -1, 7, 8]]],
        hidden: (r) => [[[-3]], [[-8, -3, -6, -2, -5]], [[0, 0, 0]], [r.ints(200, -50, 50)], [r.ints(LARGE, -10000, 10000)], [repeat(LARGE, () => 10000)]],
        format: onlyArray,
        solve: ([nums]) => {
            let best = -Infinity;
            let here = 0;
            for (const x of nums) {
                here = Math.max(x, here + x);
                best = Math.max(best, here);
            }
            return String(best);
        },
    },
    {
        title: 'Best Time to Buy and Sell Stock',
        input: 'Line 1: n, the number of days.\nLine 2: n space-separated prices.',
        output: 'The maximum profit, or 0 if no profit is possible.',
        samples: [[[7, 1, 5, 3, 6, 4]], [[7, 6, 4, 3, 1]], [[1, 2]]],
        hidden: (r) => [[[5]], [[2, 4, 1]], [[3, 3, 3]], [r.ints(300, 0, 1000)], [repeat(LARGE, (i) => (i < LARGE - 1 ? 10000 - Math.floor(i / 10) : 9000))], [r.ints(LARGE, 0, 10000)]],
        format: onlyArray,
        solve: ([prices]) => {
            let low = Infinity;
            let best = 0;
            for (const p of prices) {
                low = Math.min(low, p);
                best = Math.max(best, p - low);
            }
            return String(best);
        },
    },
    {
        title: 'Climbing Stairs',
        input: 'One integer n (1 to 45).',
        output: 'The number of distinct ways to climb to the top.',
        samples: [[2], [3], [4]],
        hidden: () => [[1], [5], [10], [30], [44], [45]],
        format: ([n]) => `${n}\n`,
        solve: ([n]) => {
            let [a, b] = [1, 1];
            for (let i = 1; i < n; i++) [a, b] = [b, a + b];
            return String(b);
        },
    },
    {
        title: 'Coin Change',
        input: 'Line 1: n, the number of coin types, and amount.\nLine 2: n space-separated coin values.',
        output: 'The fewest coins that make up the amount, or -1 if it is impossible.',
        samples: [[[1, 2, 5], 11], [[2], 3], [[1], 0]],
        hidden: () => [[[1, 3, 4], 6], [[2147483647], 2], [[186, 419, 83, 408], 6249], [[3, 7, 405, 436], 8839], [[2, 4, 6, 8, 10, 12], 9999], [[1, 2, 5, 10, 20, 50, 99, 101, 200, 333, 500, 777], 10000]],
        format: ([coins, amount]) => `${coins.length} ${amount}\n${coins.join(' ')}\n`,
        solve: ([coins, amount]) => {
            const best = new Array(amount + 1).fill(Infinity);
            best[0] = 0;
            for (let a = 1; a <= amount; a++) {
                for (const c of coins) if (c <= a) best[a] = Math.min(best[a], best[a - c] + 1);
            }
            return String(best[amount] === Infinity ? -1 : best[amount]);
        },
    },
    {
        title: 'House Robber',
        input: 'Line 1: n, the number of houses.\nLine 2: n space-separated amounts.',
        output: 'The most money you can take without robbing two adjacent houses.',
        samples: [[[1, 2, 3, 1]], [[2, 7, 9, 3, 1]], [[0]]],
        hidden: (r) => [[[5]], [[2, 1, 1, 2]], [[1, 400, 1]], [r.ints(20, 0, 400)], [r.ints(100, 0, 400)], [repeat(100, () => 400)]],
        format: onlyArray,
        solve: ([nums]) => {
            let [skip, take] = [0, 0];
            for (const x of nums) [skip, take] = [Math.max(skip, take), skip + x];
            return String(Math.max(skip, take));
        },
    },
    {
        title: 'Number of Islands',
        input: 'Line 1: m and n, the number of rows and columns.\nNext m lines: n characters each, 1 for land and 0 for water, without spaces.',
        output: 'The number of islands.',
        samples: [[['11000', '11000', '00100', '00011']], [['11110', '11010', '11000', '00000']], [['00', '00']]],
        hidden: (r) => {
            const grid = (m, n, land) => repeat(m, () => repeat(n, () => (r.next() < land ? '1' : '0')).join(''));
            return [[['1']], [['101', '010', '101']], [['1010101']], [grid(20, 30, 0.5)], [grid(300, 300, 0.4)], [repeat(100, () => '1'.repeat(100))]];
        },
        format: ([grid]) => `${grid.length} ${grid[0].length}\n${grid.join('\n')}\n`,
        solve: ([grid]) => {
            const land = grid.map((row) => [...row].map((c) => c === '1'));
            let count = 0;
            for (let i = 0; i < land.length; i++) {
                for (let j = 0; j < land[0].length; j++) {
                    if (!land[i][j]) continue;
                    count++;
                    land[i][j] = false;
                    const stack = [[i, j]];
                    while (stack.length) {
                        const [y, x] = stack.pop();
                        for (const [a, b] of [[y + 1, x], [y - 1, x], [y, x + 1], [y, x - 1]]) {
                            if (land[a]?.[b]) {
                                land[a][b] = false;
                                stack.push([a, b]);
                            }
                        }
                    }
                }
            }
            return String(count);
        },
    },
    {
        title: 'Merge Intervals',
        input: 'Line 1: n, the number of intervals.\nNext n lines: start and end of each interval.',
        output: 'The merged intervals sorted by start, one "start end" pair per line.',
        samples: [[[[1, 3], [2, 6], [8, 10], [15, 18]]], [[[1, 4], [4, 5]]], [[[1, 4], [0, 4]]]],
        hidden: (r) => {
            const random = (n, span, length) => repeat(n, () => {
                const start = r.int(0, span - length);
                return [start, start + r.int(0, length)];
            });
            return [[[[5, 5]]], [[[1, 10], [2, 3], [4, 5]]], [[[6, 8], [1, 2], [3, 5]]], [random(50, 500, 10)], [random(10000, 10000, 1)]];
        },
        format: ([intervals]) => `${intervals.length}\n${intervals.map((i) => i.join(' ')).join('\n')}\n`,
        solve: ([intervals]) => {
            const merged = [];
            for (const [start, end] of [...intervals].sort((a, b) => a[0] - b[0])) {
                const last = merged[merged.length - 1];
                if (last && start <= last[1]) last[1] = Math.max(last[1], end);
                else merged.push([start, end]);
            }
            return merged.map((i) => i.join(' ')).join('\n');
        },
    },
    {
        title: 'Longest Substring Without Repeating Characters',
        input: 'One line: the string s (letters and digits, no spaces).',
        output: 'The length of the longest substring without repeating characters.',
        samples: [['abcabcbb'], ['bbbbb'], ['pwwkew']],
        hidden: (r) => [['a'], ['abba'], ['dvdf'], ['tmmzuxt'], [r.text(300, 'abcdefghij')], [r.text(LARGE, 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')]],
        format: ([s]) => `${s}\n`,
        solve: ([s]) => {
            const last = new Map();
            let [start, best] = [0, 0];
            for (let i = 0; i < s.length; i++) {
                if (last.has(s[i])) start = Math.max(start, last.get(s[i]) + 1);
                last.set(s[i], i);
                best = Math.max(best, i - start + 1);
            }
            return String(best);
        },
    },
    {
        title: 'Contains Duplicate',
        input: ARRAY_INPUT,
        output: 'true if any value appears at least twice, otherwise false.',
        samples: [[[1, 2, 3, 1]], [[1, 2, 3, 4]], [[1, 1, 1, 3, 3, 4, 3, 2, 4, 2]]],
        hidden: (r) => {
            const distinct = r.shuffle(repeat(LARGE, (i) => i * 7 - 170000));
            return [[[1]], [[-1, 1]], [[1000000000, -1000000000, 1000000000]], [distinct], [[...distinct.slice(1), distinct[LARGE - 1]]]];
        },
        format: onlyArray,
        solve: ([nums]) => String(new Set(nums).size !== nums.length),
    },
    {
        title: 'Valid Anagram',
        input: 'Line 1: the string s.\nLine 2: the string t.',
        output: 'true or false.',
        samples: [['anagram', 'nagaram'], ['rat', 'car'], ['a', 'ab']],
        hidden: (r) => {
            const long = r.text(LARGE, 'abcdefghijklmnopqrstuvwxyz');
            const mixed = r.shuffle([...long]).join('');
            return [['a', 'a'], ['aacc', 'ccac'], ['ab', 'ba'], [long, mixed], [long, (mixed[0] === 'a' ? 'b' : 'a') + mixed.slice(1)]];
        },
        format: ([s, t]) => `${s}\n${t}\n`,
        solve: ([s, t]) => String([...s].sort().join('') === [...t].sort().join('')),
    },
    {
        title: 'Binary Search',
        input: 'Line 1: n and target.\nLine 2: n space-separated integers in increasing order.',
        output: 'The index (0-based) of target, or -1 if it is not present.',
        samples: [[[-1, 0, 3, 5, 9, 12], 9], [[-1, 0, 3, 5, 9, 12], 2], [[5], 5]],
        hidden: () => {
            const nums = repeat(10000, (i) => i * 2 - 9999);
            return [[[5], -5], [[1, 2], 1], [[1, 2], 2], [nums, nums[0]], [nums, nums[9999]], [nums, nums[6173]], [nums, 0]];
        },
        format: ([nums, target]) => `${nums.length} ${target}\n${nums.join(' ')}\n`,
        solve: ([nums, target]) => {
            let [lo, hi] = [0, nums.length - 1];
            while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                if (nums[mid] === target) return String(mid);
                if (nums[mid] < target) lo = mid + 1;
                else hi = mid - 1;
            }
            return '-1';
        },
    },
    {
        title: 'Product of Array Except Self',
        input: ARRAY_INPUT,
        output: 'n space-separated products. Every product fits in a 32-bit integer.',
        samples: [[[1, 2, 3, 4]], [[-1, 1, 0, -3, 3]], [[2, 2]]],
        hidden: (r) => [[[0, 0]], [[0, 5]], [[-1, -1, -1]], [r.ints(8, -5, 5)], [repeat(20000, (i) => (i % 2000 === 0 ? 2 : i % 3 ? 1 : -1))]],
        format: onlyArray,
        solve: ([nums]) => {
            const out = new Array(nums.length).fill(1);
            for (let i = 1; i < nums.length; i++) out[i] = out[i - 1] * nums[i - 1];
            let right = 1;
            for (let i = nums.length - 1; i >= 0; i--) {
                out[i] *= right;
                right *= nums[i];
            }
            return out.join(' ');
        },
    },
    {
        title: 'Container With Most Water',
        input: 'Line 1: n, the number of lines.\nLine 2: n space-separated heights.',
        output: 'The largest amount of water a container can hold.',
        samples: [[[1, 8, 6, 2, 5, 4, 8, 3, 7]], [[1, 1]], [[4, 3, 2, 1, 4]]],
        hidden: (r) => [[[0, 0]], [[1, 2, 1]], [[1, 2, 4, 3]], [r.ints(200, 0, 100)], [r.ints(LARGE, 0, 10000)]],
        format: onlyArray,
        solve: ([height]) => {
            let [i, j, best] = [0, height.length - 1, 0];
            while (i < j) {
                best = Math.max(best, (j - i) * Math.min(height[i], height[j]));
                if (height[i] < height[j]) i++;
                else j--;
            }
            return String(best);
        },
    },
    {
        title: 'Trapping Rain Water',
        input: 'Line 1: n, the number of bars.\nLine 2: n space-separated heights.',
        output: 'The units of water trapped. Use a 64-bit integer: the answer can exceed 2^31.',
        samples: [[[0, 1, 0, 2, 1, 0, 1, 3, 2, 1, 2, 1]], [[4, 2, 0, 3, 2, 5]], [[1, 1, 1]]],
        hidden: (r) => [[[5]], [[5, 0, 5]], [[5, 4, 1, 2]], [r.ints(300, 0, 50)], [[100000, ...repeat(LARGE - 2, () => 0), 100000]], [r.ints(LARGE, 0, 100000)]],
        format: onlyArray,
        solve: ([height]) => {
            let [i, j, left, right, water] = [0, height.length - 1, 0, 0, 0];
            while (i <= j) {
                if (left <= right) {
                    left = Math.max(left, height[i]);
                    water += left - height[i++];
                } else {
                    right = Math.max(right, height[j]);
                    water += right - height[j--];
                }
            }
            return String(water);
        },
    },
    {
        title: 'Longest Common Subsequence',
        input: 'Line 1: text1.\nLine 2: text2.',
        output: 'The length of the longest common subsequence, or 0.',
        samples: [['abcde', 'ace'], ['abc', 'abc'], ['abc', 'def']],
        hidden: (r) => [['a', 'a'], ['bl', 'yby'], ['oxcpqrsvwf', 'shmtulqrypy'], [r.text(60, 'abcd'), r.text(45, 'abcd')], [r.text(1000, 'abcdef'), r.text(1000, 'abcdef')]],
        format: ([a, b]) => `${a}\n${b}\n`,
        solve: ([a, b]) => {
            let row = new Array(b.length + 1).fill(0);
            for (const c of a) {
                const next = [0];
                for (let j = 1; j <= b.length; j++) next[j] = c === b[j - 1] ? row[j - 1] + 1 : Math.max(row[j], next[j - 1]);
                row = next;
            }
            return String(row[b.length]);
        },
    },
    {
        title: 'Longest Consecutive Sequence',
        input: 'Line 1: n, the number of elements (may be 0).\nLine 2: n space-separated integers.',
        output: 'The length of the longest run of consecutive values.',
        samples: [[[100, 4, 200, 1, 3, 2]], [[0, 3, 7, 2, 5, 8, 4, 6, 0, 1]], [[]]],
        hidden: (r) => [[[7]], [[1, 2, 0, 1]], [[-3, -1, -2, 5]], [r.ints(300, -200, 200)], [r.shuffle(repeat(LARGE, (i) => i - 20000))]],
        format: onlyArray,
        solve: ([nums]) => {
            const set = new Set(nums);
            let best = 0;
            for (const x of set) {
                if (set.has(x - 1)) continue;
                let end = x;
                while (set.has(end + 1)) end++;
                best = Math.max(best, end - x + 1);
            }
            return String(best);
        },
    },
    {
        title: 'Jump Game',
        input: ARRAY_INPUT,
        output: 'true if the last index can be reached, otherwise false.',
        samples: [[[2, 3, 1, 1, 4]], [[3, 2, 1, 0, 4]], [[0]]],
        hidden: (r) => [[[1, 0]], [[0, 1]], [[2, 0, 0]], [r.ints(100, 1, 4)], [repeat(10000, (i) => Math.max(0, 9998 - i))], [repeat(10000, () => 1)]],
        format: onlyArray,
        solve: ([nums]) => {
            let reach = 0;
            for (let i = 0; i < nums.length && i <= reach; i++) reach = Math.max(reach, i + nums[i]);
            return String(reach >= nums.length - 1);
        },
    },
    {
        title: 'Missing Number',
        input: 'Line 1: n, the number of elements.\nLine 2: n distinct integers from 0 to n.',
        output: 'The number from 0 to n that is missing.',
        samples: [[[3, 0, 1]], [[0, 1]], [[9, 6, 4, 2, 3, 5, 7, 0, 1]]],
        hidden: (r) => {
            const without = (n, missing) => r.shuffle(repeat(n + 1, (i) => i).filter((x) => x !== missing));
            return [[[0]], [[1]], [without(100, 0)], [without(1000, 777)], [without(LARGE, 31415)]];
        },
        format: onlyArray,
        solve: ([nums]) => String((nums.length * (nums.length + 1)) / 2 - nums.reduce((a, b) => a + b, 0)),
    },
];

module.exports = problems;
