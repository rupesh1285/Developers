// Attack tests for the production sandbox. Run inside the Docker image as root with
// NODE_ENV=production (CI does this), so submissions really run as the `sandbox` user:
//   docker run --rm -e SECRET_PROBE=leak-me finalist-api node server/tests/sandbox-smoke.js
const { execFileSync } = require('child_process');
const { runCode, judgeCode } = require('../services/codeRunner');
const { getJudgeProblem, getTests, sameOutput } = require('../judge');

const twoSum = getTests(getJudgeProblem('Two Sum'));
const judge = (language, code) => judgeCode(language, code, twoSum, sameOutput);
const accepted = (r) => r.verdict === 'Accepted' && r.passed === twoSum.length;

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
    ["the server's files and hidden tests cannot be read", () => runCode('javascript', `try { require(${JSON.stringify(require.resolve('../judge'))}); console.log('READ'); } catch (e) { console.log(e.code); }`),
        (r) => r.success && !r.output.includes('READ')],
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
    ['judge accepts C', () => judge('c', '#include <stdio.h>\n#include <stdlib.h>\ntypedef struct{long v;int i;}P;\nint cmp(const void*a,const void*b){long x=((P*)a)->v,y=((P*)b)->v;return (x>y)-(x<y);}\nint main(){int n;long t;scanf("%d %ld",&n,&t);P*a=malloc(n*sizeof(P));for(int i=0;i<n;i++){scanf("%ld",&a[i].v);a[i].i=i;}qsort(a,n,sizeof(P),cmp);int l=0,r=n-1;while(l<r){long s=a[l].v+a[r].v;if(s==t)break;if(s<t)l++;else r--;}int x=a[l].i,y=a[r].i;printf("%d %d",x<y?x:y,x<y?y:x);}'), accepted],
    ['judge accepts C++', () => judge('cpp', '#include <bits/stdc++.h>\nusing namespace std;\nint main(){int n;long long t;cin>>n>>t;unordered_map<long long,int>m;for(int i=0;i<n;i++){long long x;cin>>x;if(m.count(t-x)){cout<<m[t-x]<<" "<<i;return 0;}m[x]=i;}}'), accepted],
    ['judge accepts Java', () => judge('java', 'import java.util.*;\npublic class Solution{public static void main(String[] z){Scanner in=new Scanner(System.in);int n=in.nextInt();long t=in.nextLong();Map<Long,Integer> m=new HashMap<>();for(int i=0;i<n;i++){long x=in.nextLong();if(m.containsKey(t-x)){System.out.println(m.get(t-x)+" "+i);return;}m.put(x,i);}}}'), accepted],
    ['judge accepts Python', () => judge('python', 'n, t = map(int, input().split())\nseen = {}\nfor i, x in enumerate(map(int, input().split())):\n    if t - x in seen:\n        print(seen[t - x], i)\n        break\n    seen[x] = i'), accepted],
    ['judge accepts JavaScript', () => judge('javascript', 'const [[n, t], a] = require("fs").readFileSync(0, "utf8").trim().split("\\n").map((l) => l.split(" ").map(Number));\nconst m = new Map();\nfor (let i = 0; i < n; i++) { if (m.has(t - a[i])) { console.log(m.get(t - a[i]), i); break; } m.set(a[i], i); }'), accepted],
    ['judge rejects a correct but quadratic solution', () => judge('python', 'n, t = map(int, input().split())\na = list(map(int, input().split()))\nfor i in range(n):\n    for j in range(i + 1, n):\n        if a[i] + a[j] == t:\n            print(i, j)'),
        (r) => r.verdict === 'Time Limit Exceeded' && r.passed === twoSum.length - 1],
    ['judge reports compilation errors', () => judge('cpp', 'int main() { return x; }'), (r) => r.verdict === 'Compilation Error' && /undeclared/.test(r.error)],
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
