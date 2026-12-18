// Attack tests for the production sandbox. Run inside the Docker image as root with
// NODE_ENV=production (CI does this), so submissions really run as the `sandbox` user:
//   docker run --rm -e SECRET_PROBE=leak-me finalist-api node server/tests/sandbox-smoke.js
const { execFileSync } = require('child_process');
const { runCode } = require('../services/codeRunner');

const checks = [
    ['C++ compiles and reads stdin', () => runCode('cpp', '#include <bits/stdc++.h>\nint main(){int n;std::cin>>n;std::cout<<n*2;}', '21'),
        (r) => r.success && r.output.trim() === '42'],
    ['C compiles and runs', () => runCode('c', '#include <stdio.h>\nint main(){printf("ok");}'),
        (r) => r.success && r.output === 'ok'],
    ['Java compiles and runs', () => runCode('java', 'public class Main { public static void main(String[] a){ System.out.println(7*6); } }'),
        (r) => r.success && r.output.trim() === '42'],
    ['Python runs', () => runCode('python', 'print(sum(range(10)))'),
        (r) => r.success && r.output.trim() === '45'],
    ['JavaScript runs', () => runCode('javascript', 'console.log([1,2,3].map(x => x * 2).join(","))'),
        (r) => r.success && r.output.trim() === '2,4,6'],
    ['code runs as the sandbox user, not root', () => runCode('python', 'import os; print(os.getuid())'),
        (r) => r.success && r.output.trim() === '10001'],
    ['server secrets are not in the environment', () => runCode('python', 'import os; print("leak-me" in str(os.environ))'),
        (r) => r.success && r.output.trim() === 'False'],
    ['the server process environment cannot be read', () => runCode('python', 'print(open("/proc/1/environ").read())'),
        (r) => !r.success && /Permission denied/.test(r.error)],
    ['memory bomb is stopped', () => runCode('python', 'x = bytearray(900 * 1024 * 1024)\nprint("allocated")'),
        (r) => !r.success && !r.output.includes('allocated')],
    ['fork bomb is capped', () => runCode('python', 'import os\nn = 0\ntry:\n    while True:\n        if os.fork() == 0:\n            import time; time.sleep(30); os._exit(0)\n        n += 1\nexcept OSError:\n    print("capped at", n)'),
        (r) => /capped at \d+/.test(r.output) && Number(r.output.match(/\d+/)[0]) < 300],
    ['infinite loop is killed', () => runCode('javascript', 'while (true) {}'),
        // Well under the 8 s fallback: proves the kill itself works
        (r) => !r.success && /timed out|CPU limit/.test(r.error) && r.executionTime < 7000],
    ['runaway output is capped', () => runCode('python', 'while True: print("x" * 1000)'),
        (r) => !r.success && /output/.test(r.error)],
];

(async () => {
    let failed = 0;
    for (const [name, run, ok] of checks) {
        const result = await run();
        const pass = ok(result);
        if (!pass) failed++;
        console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `\n      ${JSON.stringify(result).slice(0, 400)}`}`);
    }

    // Forked children (even ones that escaped with setsid) must be gone once runs finish
    await new Promise((r) => setTimeout(r, 1500));
    const leftovers = execFileSync('bash', ['-c', 'stat -c %u /proc/[0-9]* 2>/dev/null | grep -c "^10001$" || true']).toString().trim();
    const clean = leftovers === '0';
    if (!clean) failed++;
    console.log(`${clean ? 'PASS' : 'FAIL'}  no sandbox processes left behind (${leftovers} found)`);

    console.log(failed ? `\n${failed} sandbox check(s) failed` : '\nAll sandbox checks passed');
    process.exit(failed ? 1 : 0);
})();
