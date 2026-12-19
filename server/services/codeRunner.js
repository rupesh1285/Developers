const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

/**
 * Code runner for C, C++, Java, Python and JavaScript.
 *
 * Production (Render, inside the project Dockerfile):
 *   - user code runs as an unprivileged `sandbox` user, never as the server user
 *   - the child gets a minimal environment, so server secrets are not visible
 *   - ulimit caps CPU time, memory, processes, file size and open files
 *   - wall-clock timeouts kill the process, output is capped, stdin is supported
 *
 * Local development: runs with host tools if present, otherwise in a locked-down
 * Docker container (no network, memory/CPU/process limits).
 */

const JOBS_DIR = path.join(os.tmpdir(), 'finalist-jobs');
fs.mkdirSync(JOBS_DIR, { recursive: true });

const LIMITS = {
    compileTimeoutMs: 15000,
    runTimeoutMs: 5000,
    cpuSeconds: 5,
    memoryKb: 512 * 1024,        // address-space cap for native/Python/Node code
    compileMemoryKb: 1536 * 1024,
    maxProcesses: 64,
    jvmMaxProcesses: 256,        // the JVM needs many threads, and threads count as processes
    maxFileKb: 10 * 1024,
    maxOpenFiles: 64,
    maxOutputBytes: 256 * 1024,
};

// Minimal environment for user code: no server secrets. On Windows (local dev only)
// the host PATH and SystemRoot are needed for tools to start.
const SAFE_ENV = process.platform === 'win32'
    ? { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, LANG: 'C.UTF-8' }
    : { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin', LANG: 'C.UTF-8' };

const SANDBOX_UID = Number(process.env.SANDBOX_UID || 10001);
const SANDBOX_GID = Number(process.env.SANDBOX_GID || 10001);
const IS_ROOT = typeof process.getuid === 'function' && process.getuid() === 0;
const IS_PRODUCTION = process.env.NODE_ENV === 'production' && process.platform === 'linux';

// User code runs as the separate sandbox user only in production, where the server is root
const SANDBOX_ACTIVE = IS_PRODUCTION && IS_ROOT;

if (IS_PRODUCTION && !IS_ROOT) {
    console.warn('[CodeRunner] Not running as root: user code cannot be moved to the sandbox user.');
}

// Precompiled <bits/stdc++.h> header built by the Dockerfile; makes C++ compiles much faster.
const CPP_PCH = '/usr/include/stdc++.h.pch';
const HAS_PCH = fs.existsSync(CPP_PCH);

// Class-data archive of javac itself, also built by the Dockerfile: the compiler starts from
// preloaded classes instead of parsing them every time. Flags must match the Dockerfile.
const JAVAC_CDS = '/opt/javac.jsa';
const JAVAC_FLAGS = [
    '-J-Xmx256m', '-J-XX:+UseSerialGC', '-J-XX:TieredStopAtLevel=1',
    ...(fs.existsSync(JAVAC_CDS) ? [`-J-XX:SharedArchiveFile=${JAVAC_CDS}`] : []),
];

const LANGUAGES = {
    cpp: {
        file: 'main.cpp',
        compile: (f, docker) => docker
            ? ['g++', ['-O0', f, '-o', 'main']]
            : ['clang++', [...(HAS_PCH ? ['-include-pch', CPP_PCH] : []), '-O0', f, '-o', 'main']],
        run: () => ['./main', []],
    },
    c: {
        file: 'main.c',
        compile: (f, docker) => [docker ? 'gcc' : 'clang', ['-O0', f, '-o', 'main']],
        run: () => ['./main', []],
    },
    python: { file: 'main.py', run: (f) => [process.platform === 'win32' ? 'python' : 'python3', [f]] },
    // V8 and the JVM reserve large virtual address ranges up front, so `ulimit -v` would stop them
    // from starting; their heaps are capped with runtime flags instead.
    javascript: { file: 'main.js', noAddressLimit: true, run: (f) => ['node', ['--max-old-space-size=256', f]] },
    java: {
        jvm: true,
        noAddressLimit: true,
        compile: (f) => ['javac', [...JAVAC_FLAGS, '-proc:none', f]],
        run: (_f, cls) => ['java', ['-Xmx256m', '-Xss64m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-cp', '.', cls]],
    },
};

const ALIASES = {
    'text/x-c++src': 'cpp', 'cpp': 'cpp', 'c++': 'cpp',
    'text/x-csrc': 'c', 'c': 'c',
    'python': 'python',
    'javascript': 'javascript',
    'text/x-java': 'java', 'java': 'java',
};

const DOCKER_IMAGES = {
    cpp: 'gcc:13', c: 'gcc:13', python: 'python:3.12-slim', javascript: 'node:20-slim', java: 'eclipse-temurin:17-jdk',
};

const normalizeLanguage = (language) => ALIASES[String(language || '').toLowerCase()] || null;

/**
 * Wraps a command in `bash -c 'ulimit ...; exec cmd args'` so limits apply to it and its children.
 * bash, not sh: on Debian `sh` is dash, which has no `ulimit -u` and aborts on it.
 */
function withLimits(cmd, args, { memoryKb, maxProcesses, cpuSeconds = LIMITS.cpuSeconds }) {
    const limits = [
        `ulimit -t ${cpuSeconds}`,
        // RLIMIT_NPROC counts every process and thread of the *user*, not of this run, so it
        // only makes sense for the dedicated sandbox user. Elsewhere (dev, CI) the shared
        // user's existing processes would eat the budget and Node could not start its threads.
        SANDBOX_ACTIVE ? `ulimit -u ${maxProcesses}` : null,
        `ulimit -f ${LIMITS.maxFileKb}`,
        `ulimit -n ${LIMITS.maxOpenFiles}`,
        memoryKb ? `ulimit -v ${memoryKb}` : null,
    ].filter(Boolean).join(' && ');
    return ['bash', ['-c', `${limits} || exit 125; exec "$0" "$@"`, cmd, ...args]];
}

/**
 * Sends SIGKILL from a process running *as* the sandbox user. Some hosts (Render) drop
 * CAP_KILL from the container, so even root may not signal another user's processes,
 * but a user may always signal their own. `target` is "-<pgid>" or "-1" (all of them).
 */
function killAsSandbox(target) {
    return new Promise((resolve) => {
        const giveUp = setTimeout(resolve, 2000);
        const done = () => { clearTimeout(giveUp); resolve(); };
        const killer = spawn('bash', ['-c', 'kill -KILL -- "$1"', 'kill', target], {
            uid: SANDBOX_UID, gid: SANDBOX_GID, env: SAFE_ENV, cwd: '/', stdio: 'ignore', detached: true,
        });
        killer.on('error', (e) => { console.error('[CodeRunner] kill failed:', e.message); done(); });
        killer.on('exit', done);
    });
}

function killGroup(pid) {
    if (process.platform === 'win32' || !pid) return;
    try {
        process.kill(-pid, 'SIGKILL');
    } catch (e) {
        if (e.code === 'EPERM' && SANDBOX_ACTIVE) killAsSandbox(`-${pid}`);
        // ESRCH: the group is already gone
    }
}

// A program can escape its process group with setsid(). When no run is active, kill every
// process the sandbox user still owns, found by scanning /proc. Repeated a few times
// because a fork bomb may still be forking while we kill. New runs wait for the sweep.
let activeRuns = 0;
let sweeping = null;
function sandboxHasProcesses() {
    return fs.readdirSync('/proc').some((name) => {
        if (!/^\d+$/.test(name)) return false;
        try { return fs.statSync(`/proc/${name}`).uid === SANDBOX_UID; } catch { return false; }
    });
}
function sweepSandboxUser() {
    if (!SANDBOX_ACTIVE || activeRuns > 0 || sweeping) return;
    sweeping = (async () => {
        for (let pass = 0; pass < 5 && sandboxHasProcesses(); pass++) {
            await killAsSandbox('-1');
            await new Promise((r) => setTimeout(r, 20)); // let init reap them
        }
    })()
        .catch((e) => console.error('[CodeRunner] sweep failed:', e))
        .finally(() => { sweeping = null; });
}

async function beginRun() {
    while (sweeping) await sweeping;
    activeRuns++;
}
function endRun(job) {
    activeRuns--;
    sweepSandboxUser();
    if (job) fs.rm(job.jobDir, { recursive: true, force: true }, () => {});
}

/**
 * Runs one process and always resolves with { ok, stdout, stderr, reason }.
 * Uses spawn with `detached` so the program leads a fresh process group (libuv calls
 * setsid() in the child). Killing that group stops everything the program forked.
 */
function exec(cmd, args, { cwd, timeoutMs, input, sandboxed }) {
    return new Promise((resolve) => {
        const posix = process.platform !== 'win32';
        const options = {
            cwd,
            env: { ...SAFE_ENV, HOME: cwd },
            windowsHide: true,
            detached: posix,
        };
        if (sandboxed && SANDBOX_ACTIVE) {
            options.uid = SANDBOX_UID;
            options.gid = SANDBOX_GID;
        }

        const out = [];
        const err = [];
        let bytes = 0;
        let reason = null; // set when we stop the program ourselves
        let settled = false;
        let child;

        const stop = (why) => {
            if (!reason) reason = why;
            if (posix) killGroup(child.pid);
            else child.kill('SIGKILL');
        };
        const finish = (result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            clearTimeout(hardStop);
            resolve(result);
        };

        try {
            child = spawn(cmd, args, options);
        } catch (e) {
            return resolve({ ok: false, stdout: '', stderr: e.message, reason: e.code === 'ENOENT' ? 'missing' : 'error' });
        }

        const collect = (chunks) => (data) => {
            bytes += data.length;
            if (bytes > LIMITS.maxOutputBytes) return stop('output');
            chunks.push(data);
        };
        child.stdout.on('data', collect(out));
        child.stderr.on('data', collect(err));

        const timer = setTimeout(() => stop('timeout'), timeoutMs);
        // If something that escaped the group still holds the pipes open, give up on them
        const hardStop = setTimeout(() => {
            child.stdout.destroy();
            child.stderr.destroy();
            finish({ ok: false, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString(), reason: reason || 'timeout' });
        }, timeoutMs + 3000);

        child.on('error', (e) => finish({
            ok: false, stdout: '', stderr: e.message, reason: e.code === 'ENOENT' ? 'missing' : 'error',
        }));
        // The main program ended: stop anything it left running so the pipes can close
        child.on('exit', () => { if (posix) killGroup(child.pid); });
        child.on('close', (code, signal) => {
            const stdout = Buffer.concat(out).toString();
            const stderr = Buffer.concat(err).toString();
            if (reason) return finish({ ok: false, stdout, stderr, reason });
            if (code === 0) return finish({ ok: true, stdout, stderr });
            const killed = signal === 'SIGKILL' || signal === 'SIGXCPU';
            finish({ ok: false, stdout, stderr: stderr || `Exited with ${signal || `code ${code}`}`, reason: killed ? 'timeout' : 'error' });
        });

        child.stdin.on('error', () => {}); // the program may exit before reading all input
        child.stdin.end(input ? String(input) : '');
    });
}

function describeFailure(stage, result) {
    if (result.reason === 'timeout') return `${stage} timed out or exceeded the CPU limit.`;
    if (result.reason === 'output') return `${stage} produced more than ${LIMITS.maxOutputBytes / 1024} KB of output.`;
    return `${stage} Error:\n${result.stderr}`;
}

function prepareJob(code, langKey) {
    const jobDir = path.join(JOBS_DIR, crypto.randomUUID());
    fs.mkdirSync(jobDir, { mode: 0o700 });

    let fileName = LANGUAGES[langKey].file;
    let className = null;
    if (langKey === 'java') {
        const match = code.match(/public\s+class\s+([A-Za-z_]\w*)/);
        className = match ? match[1] : 'Solution';
        fileName = `${className}.java`;
    }
    fs.writeFileSync(path.join(jobDir, fileName), code, { mode: 0o600 });

    if (SANDBOX_ACTIVE) {
        fs.chownSync(jobDir, SANDBOX_UID, SANDBOX_GID);
        fs.chownSync(path.join(jobDir, fileName), SANDBOX_UID, SANDBOX_GID);
    }
    return { jobDir, fileName, className };
}

/** Compiles (if needed) and returns { failure } or { execute(input, limits) }. */
async function prepareNative(langKey, job) {
    const lang = LANGUAGES[langKey];
    const maxProcesses = lang.jvm ? LIMITS.jvmMaxProcesses : LIMITS.maxProcesses;
    const useUlimit = process.platform !== 'win32';

    const call = (cmd, args, timeoutMs, memoryKb, stdin, cpuSeconds) => {
        const [c, a] = useUlimit ? withLimits(cmd, args, { memoryKb, maxProcesses, cpuSeconds }) : [cmd, args];
        return exec(c, a, { cwd: job.jobDir, timeoutMs, input: stdin, sandboxed: true });
    };

    if (lang.compile) {
        const [cc, ccArgs] = lang.compile(job.fileName);
        const compiled = await call(cc, ccArgs, LIMITS.compileTimeoutMs, lang.noAddressLimit ? null : LIMITS.compileMemoryKb, '');
        if (!compiled.ok) return { failure: compiled };
    }

    let [rc, rcArgs] = lang.run(job.fileName, job.className);
    if (process.platform === 'win32' && rc === './main') rc = path.join(job.jobDir, 'main.exe');
    const memoryKb = lang.noAddressLimit ? null : LIMITS.memoryKb;
    return {
        execute: (input, { timeoutMs = LIMITS.runTimeoutMs, cpuSeconds } = {}) =>
            call(rc, rcArgs, timeoutMs, memoryKb, input, cpuSeconds),
    };
}

async function runNative(langKey, job, input) {
    const { failure, execute } = await prepareNative(langKey, job);
    if (failure) return { result: failure, stage: 'Compilation' };
    return { result: await execute(input), stage: 'Runtime' };
}

async function runInDocker(langKey, job, input) {
    const lang = LANGUAGES[langKey];
    const steps = [];
    if (lang.compile) steps.push(lang.compile(job.fileName, true));
    steps.push(lang.run(job.fileName, job.className));
    const script = steps
        .map(([c, a]) => [c, ...a].map((p) => `'${String(p).replace(/'/g, `'\\''`)}'`).join(' '))
        .join(' && ');

    const dockerArgs = [
        'run', '--rm', '-i',
        '--network', 'none',
        '--memory', '512m', '--cpus', '1', '--pids-limit', String(lang.jvm ? LIMITS.jvmMaxProcesses : LIMITS.maxProcesses),
        '--security-opt', 'no-new-privileges',
        '-v', `${job.jobDir}:/app`, '-w', '/app',
        DOCKER_IMAGES[langKey], 'sh', '-c', script,
    ];
    const result = await exec('docker', dockerArgs, {
        cwd: job.jobDir, timeoutMs: 60000, input, sandboxed: false,
    });
    return { result, stage: 'Execution' };
}

/** Public entry point. Always resolves with { success, output, error, executionTime }. */
const runCode = async (language, code, input = '') => {
    const startTime = Date.now();
    const langKey = normalizeLanguage(language);
    if (!langKey) {
        return { success: false, output: '', error: `Language '${language}' is not supported.`, executionTime: 0 };
    }

    let job;
    await beginRun();
    try {
        job = prepareJob(code, langKey);
        let { result, stage } = await runNative(langKey, job, input);

        if (!result.ok && result.reason === 'missing' && !IS_PRODUCTION) {
            ({ result, stage } = await runInDocker(langKey, job, input));
        }

        const executionTime = Date.now() - startTime;
        if (result.ok) return { success: true, output: result.stdout, error: null, executionTime };
        if (result.reason === 'missing') {
            return { success: false, output: '', error: 'The compiler or runtime for this language is not installed on the server.', executionTime };
        }
        return { success: false, output: result.stdout, error: describeFailure(stage, result), executionTime };
    } catch (err) {
        console.error('[CodeRunner] system error:', err);
        return { success: false, output: '', error: 'Runner system error. Please try again.', executionTime: Date.now() - startTime };
    } finally {
        endRun(job);
    }
};

// Verdicts are based on CPU time, which does not depend on how busy the server is.
// The longer wall limit only catches programs that wait forever.
const JUDGE = {
    cpuSeconds: { c: 2, cpp: 2, java: 5, python: 5, javascript: 5 },
    wallMs: 12000,
    totalMs: 60000, // whole submission, below the host's request timeout
};

/**
 * Runs a program against tests ([{ input, expected }]) and stops at the first failure.
 * Resolves with { verdict, passed, total, timeMs, error?, failedIndex?, output? }.
 */
async function judgeCode(language, code, tests, sameOutput) {
    const langKey = normalizeLanguage(language);
    if (!langKey) throw new Error(`Unsupported language: ${language}`);

    const total = tests.length;
    let passed = 0;
    let timeMs = 0;
    let job;
    await beginRun();
    try {
        const startedAt = Date.now();
        job = prepareJob(code, langKey);
        const { failure, execute } = await prepareNative(langKey, job);
        if (failure) {
            if (failure.reason === 'missing') return { verdict: 'Judge Error', passed, total, error: 'This language is not installed on the server.' };
            return { verdict: 'Compilation Error', passed, total, error: describeFailure('Compilation', failure) };
        }

        for (const [index, test] of tests.entries()) {
            const remaining = JUDGE.totalMs - (Date.now() - startedAt);
            if (remaining <= 0) return { verdict: 'Judge Error', passed, total, error: 'The judge is busy. Please submit again.' };

            const testStart = Date.now();
            const result = await execute(test.input, {
                timeoutMs: Math.min(JUDGE.wallMs, remaining), cpuSeconds: JUDGE.cpuSeconds[langKey],
            });
            timeMs = Math.max(timeMs, Date.now() - testStart);

            if (!result.ok) {
                if (result.reason === 'missing') return { verdict: 'Judge Error', passed, total, error: 'This language is not installed on the server.' };
                const verdict = { timeout: 'Time Limit Exceeded', output: 'Output Limit Exceeded' }[result.reason] || 'Runtime Error';
                return { verdict, passed, total, timeMs, failedIndex: index, output: result.stdout, error: verdict === 'Runtime Error' ? result.stderr : undefined };
            }
            if (!sameOutput(result.stdout, test.expected)) {
                return { verdict: 'Wrong Answer', passed, total, timeMs, failedIndex: index, output: result.stdout };
            }
            passed++;
        }
        return { verdict: 'Accepted', passed, total, timeMs };
    } finally {
        endRun(job);
    }
}

module.exports = { runCode, judgeCode, normalizeLanguage, LIMITS, JUDGE };
