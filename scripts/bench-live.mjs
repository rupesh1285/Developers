// Measures run latency per language and repeats key sandbox checks on a deployed API.
//   API=https://... RUNS=20 LANGS=java,c node scripts/bench-live.mjs
// Uses FINALIST_TOKEN if set, otherwise signs up a throwaway account with a random
// password that is never printed. Paced to stay inside the 20 runs/minute limit.
import { randomBytes } from 'node:crypto';

const API = process.env.API || 'https://finalist-api-v2.onrender.com';
const RUNS = Number(process.env.RUNS || 20);
const GAP_MS = 3200;

const post = async (path, body, token) => {
    const started = performance.now();
    const res = await fetch(API + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(90000),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 200) }; }
    return { status: res.status, data, ms: performance.now() - started };
};

let token = process.env.FINALIST_TOKEN;
if (!token) {
    const email = `bench-${Date.now()}@example.com`;
    const password = randomBytes(24).toString('hex');
    const signup = await post('/api/auth/signup', { name: 'Benchmark', email, password });
    token = signup.data.token || (await post('/api/auth/login', { email, password })).data.token;
    console.log(`account ${email}: signup ${signup.status}, token ${token ? 'ok' : 'MISSING'}`);
    if (!token) process.exit(1);
}

let last = 0;
const run = async (language, code, input = '') => {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return post('/api/run', { language, code, input }, token);
};

// Same task everywhere: read numbers from stdin, print their sum
const programs = {
    c: '#include <stdio.h>\nint main(){long s=0,x;while(scanf("%ld",&x)==1)s+=x;printf("%ld",s);}',
    cpp: '#include <bits/stdc++.h>\nusing namespace std;\nint main(){long long s=0,x;while(cin>>x)s+=x;cout<<s;}',
    java: 'import java.util.*;\npublic class Main{public static void main(String[] a){Scanner in=new Scanner(System.in);long s=0;while(in.hasNextLong())s+=in.nextLong();System.out.print(s);}}',
    python: 'import sys\nprint(sum(map(int, sys.stdin.read().split())))',
    javascript: 'console.log(require("fs").readFileSync(0,"utf8").trim().split(/\\s+/).reduce((s,x)=>s+Number(x),0))',
};
// LANGS=java,c limits the benchmark to some languages
if (process.env.LANGS) {
    for (const l of Object.keys(programs)) if (!process.env.LANGS.split(',').includes(l)) delete programs[l];
}
const input = Array.from({ length: 1000 }, (_, i) => i + 1).join(' ');
const pct = (sorted, p) => Math.round(sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]);

const samples = Object.fromEntries(Object.keys(programs).map((l) => [l, { server: [], total: [], failed: [] }]));
for (let i = 0; i < RUNS; i++) {
    for (const [language, code] of Object.entries(programs)) {
        const r = await run(language, code, input);
        const s = samples[language];
        if (r.data.success && r.data.output.trim() === '500500') {
            s.server.push(r.data.executionTime);
            s.total.push(r.ms);
        } else s.failed.push(`${r.status} ${String(r.data.error || r.data.message).slice(0, 150)}`);
    }
}
for (const [language, s] of Object.entries(samples)) {
    s.server.sort((a, b) => a - b);
    s.total.sort((a, b) => a - b);
    console.log(language.padEnd(11), s.server.length
        ? `ok ${s.server.length}/${RUNS}  server p50 ${pct(s.server, 0.5)} ms, p95 ${pct(s.server, 0.95)} ms  round trip p50 ${pct(s.total, 0.5)} ms, p95 ${pct(s.total, 0.95)} ms`
        : 'no successful run', s.failed.length ? `  first failure: ${s.failed[0]}` : '');
}

const checks = [
    ['runs as sandbox user', 'import os; print(os.getuid())', (d) => d.output?.trim() === '10001'],
    ['no server secrets in environment', 'import os; print([k for k in os.environ if any(w in k for w in ("MONGO","SECRET","KEY","TOKEN"))])', (d) => d.output?.trim() === '[]'],
    ['cannot read other processes\' environment', 'import glob\nn = 0\nfor f in glob.glob("/proc/[0-9]*/environ"):\n    try:\n        n += b"MONGO_URI" in open(f, "rb").read()\n    except OSError:\n        pass\nprint("readable with secrets:", n)', (d) => d.output?.trim() === 'readable with secrets: 0'],
    ['infinite loop is killed', 'while True: pass', (d) => !d.success && /timed out|CPU limit/.test(d.error) && d.executionTime < 7000],
    ['fork bomb is capped', 'import os, time\nn = 0\ntry:\n    while True:\n        if os.fork() == 0:\n            time.sleep(30); os._exit(0)\n        n += 1\nexcept OSError:\n    print("capped at", n)', (d) => /capped at \d+/.test(d.output || '')],
    ['nothing left running', 'import os\nn = 0\nfor p in filter(str.isdigit, os.listdir("/proc")):\n    try:\n        n += os.stat("/proc/" + p).st_uid == os.getuid()\n    except OSError:\n        pass\nprint(n)', (d) => d.output?.trim() === '1'],
    ['400 MB of real memory use', 'x = bytearray(b"1") * (400 * 1024 * 1024)\nprint("used")', () => true],
];
for (const [name, code, ok] of checks) {
    try {
        const r = await run('python', code);
        console.log(`${r.status === 200 && ok(r.data) ? 'PASS' : 'FAIL'}  ${name}: ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`);
    } catch (e) { console.log(`FAIL  ${name}: ${e.message}`); }
    const health = await fetch(API + '/api/health', { signal: AbortSignal.timeout(60000) }).then((r) => r.status, (e) => e.message);
    if (health !== 200) console.log(`      health afterwards: ${health}`);
}
