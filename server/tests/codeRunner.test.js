const { runCode, normalizeLanguage } = require('../services/codeRunner');

describe('normalizeLanguage', () => {
    test.each([
        ['text/x-c++src', 'cpp'], ['C++', 'cpp'], ['c', 'c'], ['text/x-java', 'java'],
        ['python', 'python'], ['JavaScript', 'javascript'],
    ])('%s -> %s', (input, expected) => {
        expect(normalizeLanguage(input)).toBe(expected);
    });

    test('rejects unknown languages', () => {
        expect(normalizeLanguage('ruby')).toBeNull();
        expect(normalizeLanguage(undefined)).toBeNull();
    });
});

describe('runCode', () => {
    test('runs JavaScript and returns stdout', async () => {
        const result = await runCode('javascript', 'console.log(2 + 3)');
        expect(result.success).toBe(true);
        expect(result.output.trim()).toBe('5');
    });

    test('passes input to stdin', async () => {
        const code = 'let d = ""; process.stdin.on("data", c => d += c).on("end", () => console.log(d.trim().toUpperCase()));';
        const result = await runCode('javascript', code, 'finalist');
        expect(result.output.trim()).toBe('FINALIST');
    });

    test('runs Python with stdin', async () => {
        const result = await runCode('python', 'print(input()[::-1])', 'abc');
        expect(result.success).toBe(true);
        expect(result.output.trim()).toBe('cba');
    });

    test('does not expose server secrets to user code', async () => {
        process.env.FINALIST_TEST_SECRET = 'do-not-leak';
        const result = await runCode('javascript', 'console.log(JSON.stringify(process.env))');
        expect(result.output).not.toContain('do-not-leak');
        delete process.env.FINALIST_TEST_SECRET;
    });

    test('reports runtime errors', async () => {
        const result = await runCode('javascript', 'throw new Error("boom")');
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/boom/);
    });

    test('kills infinite loops', async () => {
        const result = await runCode('javascript', 'while (true) {}');
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/timed out|CPU limit/);
    }, 20000);

    test('caps runaway output', async () => {
        const result = await runCode('javascript', 'for (;;) console.log("x".repeat(1000))');
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/output/);
    }, 20000);

    test('rejects unsupported languages', async () => {
        const result = await runCode('ruby', 'puts 1');
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/not supported/);
    });
});
