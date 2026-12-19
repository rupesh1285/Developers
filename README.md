# Finalist

A coding interview practice platform. Solve data structure and algorithm problems in the browser in five languages, submit against hidden tests, get hints from an AI tutor, and track your progress by topic.

**[Live demo](https://finalist-v1.vercel.app)** · [Project page](https://rupesh1285.github.io/Developers/)

[![CI](https://github.com/rupesh1285/Developers/actions/workflows/ci.yml/badge.svg)](https://github.com/rupesh1285/Developers/actions/workflows/ci.yml)

![Problem workspace: an accepted Python solution to Two Sum](docs/images/workspace.webp)

![Dashboard with the problem list, difficulty progress and topic distribution (demo data)](docs/images/dashboard.webp)

> The API runs on a free host that sleeps when idle, so the first request can take up to a minute.

## Features

- **207 problems** in 35 topics, with filters for difficulty, status and topic.
- **Run code** in C, C++, Java, Python and JavaScript with your own input.
- **Submit for a verdict** on 20 problems (173 tests): Accepted, Wrong Answer, Time Limit Exceeded, Runtime Error, Compilation Error. An accepted solution marks the problem solved.
- **AI tutor** (Gemini) that sees your current code and gives hints before full answers.
- **Progress tracking**: streaks, a 16-week activity heatmap and solved problems by topic.
- **Saved work**: code and tutor chat are stored per problem for each user.
- **Sign in** with email, Google or GitHub.

## Architecture

```mermaid
flowchart LR
    A["React client<br/>Vercel"] -->|JWT| B["Express API<br/>Docker on Render"]
    B --> C[("MongoDB Atlas")]
    B --> D["Gemini API"]
    B --> E["Google and GitHub OAuth"]
    B --> F["Code runner<br/>separate user, resource limits"]
```

**Stack:** React 19, Vite, CodeMirror · Node.js, Express 5, Mongoose · MongoDB Atlas · Docker, GitHub Actions, Vercel, Render

## Engineering notes

### Running untrusted code

The API executes code written by strangers, so every run is isolated from the server:

- It runs as a separate unprivileged user that cannot read the server's files, including the hidden tests.
- It gets an almost empty environment, so it cannot read the server's secrets.
- `ulimit` caps CPU time (5 s), memory (512 MB for C, C++ and Python), processes (64), file size and open files. Output stops at 256 KB.
- Each run has its own process group. When the run ends, the whole group is killed, and a sweep removes processes that escaped it.

CI builds the production image and attacks it with fork bombs, infinite loops, large allocations and attempts to read secrets. It does this a second time without `CAP_KILL`, because the host removes that capability and an earlier version could not stop runaway processes there.

**Known limits:** runs share one sandbox user and have network access. The host does not allow nested containers, which would isolate runs from each other.

### Judging solutions

- The program is compiled once, then run on each test until one fails.
- Time limits use CPU time, not elapsed time, so a busy server does not fail a correct solution.
- Expected outputs come from reference solutions, which are tested against separate brute-force solutions.
- Large inputs reject slow solutions, such as an O(n²) Two Sum in Python.
- Hidden tests are not shown in the app, but their generator is in this public repository.

### Keeping progress correct

Two quick clicks on "solved" could create duplicate records. A unique index and a single atomic update fixed this. A test sends 10 requests at once and checks that exactly one record exists.

## Measurements

Measured on the live site on 19 December 2026.

**Compile and run time on the server.** 20 runs per language, one at a time, on a warm free-tier instance. The program reads 1,000 integers and prints their sum. Reproduce with [`scripts/bench-live.mjs`](scripts/bench-live.mjs).

| Language | Median | 95th percentile |
|---|---|---|
| Python | 24 ms | 95 ms |
| JavaScript | 200 ms | 298 ms |
| C | 490 ms | 583 ms |
| C++ | 1,977 ms | 2,236 ms |
| Java | 4,017 ms | 5,464 ms |

The Java median was 8,164 ms. Starting the compiler from a prebuilt class archive and using only the fast JIT tier cut it by 51%.

**Lighthouse 12, landing page.** Median of 3 runs.

| | Performance | Accessibility | Best practices | SEO |
|---|---|---|---|---|
| Mobile | 88 | 100 | 100 | 100 |
| Desktop | 98 | 100 | 100 | 100 |

## Tests

| Suite | Count | Covers |
|---|---|---|
| Jest | 85 | API validation, code runner, judge problems |
| Integration, with a real in-memory MongoDB | 14 | progress, submissions, seeding, migrations |
| Production image checks | 21 | sandbox attacks, judging in all five languages |

```bash
npm test   # the first two suites; CI runs all three
```

The runner tests need Python, gcc, g++ and a JDK on your machine.

## Run locally

Needs Node.js 22. You do not need a database or any API keys to try it.

```bash
git clone https://github.com/rupesh1285/Developers.git
cd Developers
npm install
npm run dev:local          # API on port 5000 with sample data in a temporary database
```

In a second terminal:

```bash
cd finalist-client
npm install
npm run dev:local          # open http://localhost:5173
```

Sign up with any email address. Google and GitHub sign-in and the AI tutor need real keys.

> Outside the production image, submitted code runs with your own user's permissions. Do not expose a local server to others.

<details>
<summary>Run with your own database and keys</summary>

Create `server/.env`:

```env
MONGO_URI=
JWT_SECRET=
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GEMINI_API_KEY=
ADMIN_EMAILS=          # optional, comma-separated: who may edit problems
```

Create `finalist-client/.env.local` with `VITE_API_URL=http://localhost:5000`. Then run `npm run seed` once to add sample problems, `npm start` for the API, and `npm run dev` in `finalist-client`.

</details>

## API

27 endpoints in 7 route modules. The main ones:

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/signup`, `/api/auth/login` | Create an account, sign in |
| GET | `/api/auth/google`, `/api/auth/github` | Start OAuth sign-in |
| GET | `/api/problems`, `/api/problems/:id` | List problems, read one |
| POST | `/api/run` | Run code with input |
| GET, POST | `/api/submit/:problemId` | Read the input format, submit a solution |
| POST | `/api/progress/toggle-solved/:problemId` | Mark solved or unsolved |
| GET | `/api/progress/analytics` | Streak, heatmap and topic data |
| GET | `/api/workspace/:problemId` | Load saved code and chat |
| POST | `/api/ai/ask` | Ask the AI tutor |

## Author

Rupesh Agarwal, IIIT Sonepat · [GitHub](https://github.com/rupesh1285) · [LinkedIn](https://linkedin.com/in/rupesh-agarwal-64164228a) · [Email](mailto:rupeshagarwal728@gmail.com)
