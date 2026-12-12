<div align="center">

<img src="web/public/favicon.svg" width="64" alt="PR Pilot logo" />

# PR Pilot

**An AI code reviewer for GitHub that reads the change, explores the repo, runs the tests in a locked-down sandbox, and comments on the exact lines that are wrong.**

[Website](https://pr-pilot-omega.vercel.app) · [Benchmark](eval/results/REPORT.md) · [Architecture](docs/ARCHITECTURE.md) · [Run it yourself](#run-it-yourself)

![CI](https://github.com/amannraj0/PRPilot/actions/workflows/ci.yml/badge.svg)
![CodeQL](https://github.com/amannraj0/PRPilot/actions/workflows/codeql.yml/badge.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6)
![License](https://img.shields.io/badge/license-MIT-green)

</div>

---

## In one minute (no coding knowledge needed)

When programmers change code, they open a **pull request**: a proposal that says "here is what I changed, please check it". A teammate then reads it and leaves comments. That check is slow, and tired reviewers miss small mistakes.

**PR Pilot is a robot teammate for that check.** You install it on a GitHub repository. Every time someone opens a pull request, it:

1. **reads** what changed,
2. **looks around** the rest of the code to understand it (like a person opening other files),
3. **runs the project's tests** inside a sealed box that has no internet, so untrusted code can't do harm,
4. **writes comments** on the exact lines that look wrong, with a suggested fix.

It works within a strict budget of steps and money (about a cent per review), and **every step it takes is recorded**, so you can see why it said what it said.

**Does it work?** We built a test set of 36 realistic pull requests, 30 of them with a hidden bug. The results are [below](#results).

---

## What a review looks like

```text
src/tasks.ts  line 41
  - const priority = input.priority ?? 3;
  + const priority = input.priority || 3;

  🔴 HIGH · bug: `||` turns the new priority 0 into 3
  `input.priority || 3` treats 0 as "missing", so a task created with the new
  "someday" priority 0 is silently stored as priority 3.

  Suggested change:
      const priority = input.priority ?? 3;
```

The review also includes a summary with test results, the number of steps and the cost, plus a GitHub check run. The [website](https://pr-pilot-omega.vercel.app/reviews) shows each review with its full trace.

---

## How it works

```mermaid
flowchart LR
    A[Pull request opened] -->|signed webhook| B[Vercel function<br/>verify + enqueue]
    B --> C[(PostgreSQL queue)]
    B -->|dispatch| D[GitHub Actions worker]
    C -->|SKIP LOCKED claim| D
    D --> E{Agent loop}
    E -->|get_diff / read_file<br/>search_code / list_files| F[Repository checkout]
    E -->|run_tests| G[Docker sandbox<br/>no network, CPU/mem/time limits]
    E -->|submit_review JSON| H[Validate · dedupe · rank]
    H --> I[Inline PR comments<br/>+ summary + check run]
    D --> J[(Trace + cost stored)]
```

| Step | In plain words | How it's built |
|---|---|---|
| Webhook | GitHub says "a PR was opened". | HMAC-SHA256 signature check, delivery-id idempotency, answers in under a second. |
| Queue | The job waits so nothing is lost. | PostgreSQL with `FOR UPDATE SKIP LOCKED`, retries with backoff. Redis version for local use. |
| Agent loop | The AI investigates with tools. | A hand-written loop with step, token, cost and tool-call budgets, and a forced submit near the limit. |
| Sandbox | Tests run in a sealed box. | `docker run --network none --cpus 1 --memory 768m --pids-limit 256 --cap-drop ALL`, non-root, on a throwaway copy, killed from outside. |
| Rank | Duplicates merged, weak guesses dropped. | JSON-Schema validation, snapping to diff lines, confidence threshold, memory of past false positives, severity × confidence ranking. |
| Comment | The review appears. | One GitHub review with inline comments and `suggestion` blocks, a summary and a check run. |

Full details: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

### The agent's tools

| Tool | What it's for | Limit |
|---|---|---|
| `get_diff` | See the change, with the line numbers that comments must use | 30k characters |
| `read_file` | Read code around the change, callers and definitions | 300 lines per call, repo-only paths |
| `search_code` | Find every use of a changed function or constant | 40 hits |
| `list_files` | Find related tests and modules | 400 files |
| `run_tests` | Run tests on the new code (`head`) or the old code (`base`) | 3 runs per review, sandboxed |
| `submit_review` | The only way to finish: JSON that must pass the schema | validated with zod |

---

## Results

**Benchmark:** 36 pull requests against three small projects with their own test suites: a checkout library and a rate-limit toolkit in Python, and a task tracker in TypeScript. 30 PRs hide one bug each (off-by-one, wrong operator, missing lock, SQL injection, unchecked signature, shared mutable default, …). 6 PRs are correct and should get no comments. About half of the bugs break an existing test; the other half pass every test.

<!-- results:start -->
| Reviewer | Model | Bugs caught | …that tests catch | …that tests miss | Precision | False positives per PR | Clean PRs flagged | Cost / PR |
|---|---|---|---|---|---|---|---|---|
| Baseline (tests + 11 lint rules, no AI) | none | **47%** (14/30) | 81% | 7% | 93% | 0.03 | 0% | $0.0000 |
| Single agent | gemini-2.5-flash | **83%** (25/30) | 94% | 71% | 96% | 0.03 | 0% | $0.0060 |

<sub>Generated from [eval/results](eval/results) on 2026-12-12. Re-run with the Eval workflow or `npm run eval`.</sub>
<!-- results:end -->

- **Caught** = a comment on the bug's file within 3 lines of it. **False positive** = any other comment above "nit".
- The baseline is the bar to beat: it runs the tests on the old and new code, maps new failures to changed lines, and applies simple lint rules.
- Every case, per reviewer: [eval/results/REPORT.md](eval/results/REPORT.md). Cases: [eval/cases](eval/cases).

---

## Features

- **GitHub App** with a one-click setup page (manifest flow); credentials stored encrypted (AES-256-GCM).
- **Agent loop** with 5 tools, structured output, schema repair, step/token/cost/tool budgets, and full tracing.
- **Sandboxed tests** in Docker: no network, CPU, memory, process and time limits, non-root; a namespace-based fallback where Docker isn't available.
- **Three reviewers to compare:** baseline (no AI), single agent, and planner + focused reviewers.
- **Repo memory:** `.prpilot.yml` conventions, `@prpilot remember: …`, and `@prpilot false positive` to suppress a finding for good.
- **Works with many model providers:** Gemini, OpenAI, Anthropic, Groq, Vercel AI Gateway, OpenRouter, GitHub Models.
- **MCP server:** the same tools for Claude Desktop, Claude Code, Cursor and other MCP clients.
- **Dashboard:** reviews, traces, budget gauges and the benchmark, on Vercel.
- **Tested:** 44 unit and integration tests (scripted fake model, real git repos, real sandbox), CI with the Docker sandbox, CodeQL, Dependabot.

---

## Run it yourself

### 1. Review a local branch (2 minutes)

```bash
git clone https://github.com/amannraj0/PRPilot && cd PRPilot
npm ci
export GEMINI_API_KEY=...          # free key: aistudio.google.com (or OPENAI_API_KEY, ANTHROPIC_API_KEY, …)
npx tsx src/cli.ts review --repo ../your-project --base main
```

Without a key, add `--mode baseline` to use the no-AI reviewer.

### 2. Run the benchmark

```bash
npm run eval -- --mode baseline     # no key needed
npm run eval -- --mode single
npm run eval -- --mode planner
npm run eval -- --report            # writes eval/results/REPORT.md
```

### 3. Run the whole app on one machine

```bash
cp .env.example .env                # add a model key and PRPILOT_SECRET
docker compose up                   # API + website, worker, Postgres, Redis
```

Open <http://localhost:8787/setup>. To receive webhooks locally, expose the port with a tunnel (e.g. `cloudflared tunnel --url localhost:8787`) and set `PUBLIC_URL` to the tunnel address.

### 4. Deploy (Vercel + GitHub Actions)

1. Import the repository into Vercel (framework preset **Other**; `vercel.json` sets the build). Add environment variables `DATABASE_URL` (any Postgres, e.g. Neon), `PRPILOT_SECRET` (a long random string), `WORKER_REPO` (`your-name/PRPilot`) and `PUBLIC_URL`.
2. In the GitHub repo, add Actions secrets `DATABASE_URL`, `PRPILOT_SECRET` and one model key (e.g. `GEMINI_API_KEY`).
3. Open `/setup` on your deployment and click **Create the GitHub App**, then install it on this repo (to start the worker) and on the repos you want reviewed.

### 5. Use the tools from an MCP client

```json
{ "mcpServers": { "prpilot": { "command": "npx", "args": ["tsx", "/path/to/PRPilot/src/mcp/server.ts"], "env": { "PRPILOT_REPO": "/path/to/your/repo", "PRPILOT_BASE": "main" } } } }
```

---

## Configuration: `.prpilot.yml`

```yaml
test_command: python -m pytest -q     # default: detected from the repo
setup_command: pip install -r requirements.txt   # the only step with network
image: python:3.12-slim
ignore: ["docs/**", "migrations/**"]
conventions:
  - Money is integer paise, never float
min_confidence: 0.6
max_comments: 8
mode: planner                         # single | planner | baseline
timeout_sec: 120
```

---

## Project layout

```text
src/core/      agent loop, tools, sandbox, budgets, tracing, findings, memory, LLM clients
src/github/    app auth (JWT), webhook verification and routing, comment formatting
src/queue/     Postgres (SKIP LOCKED), Redis and in-memory queues
src/store/     schema, encryption, data access
src/worker/    clone → review → post → record
src/server/    framework-free HTTP API (Vercel, local server, tests)
src/mcp/       MCP server
eval/          fixtures, 36 cases, harness, results
web/           website and dashboard (React 19, Tailwind 4, Motion)
test/          unit and integration tests
```

---

## Design decisions (and what I'd answer in an interview)

<details>
<summary><b>Why a hand-written agent loop instead of LangGraph?</b></summary>

The loop is ~120 lines. Owning it makes the important parts explicit: budgets checked before every call, a forced `submit_review` near the limit, schema errors fed back to the model, and a trace step for everything. It is tested with a scripted fake model, so the tests are fast and deterministic.
</details>

<details>
<summary><b>Why not run the review inside the webhook?</b></summary>

GitHub expects an answer within 10 seconds; a review takes about a minute and needs Docker to run untrusted tests. So the webhook only verifies, records and enqueues, and a worker on a disposable GitHub Actions VM does the work.
</details>

<details>
<summary><b>How do you stop the PR's code from doing damage?</b></summary>

No network, CPU/memory/process limits, no Linux capabilities, non-root user, a throwaway copy of the checkout, and a timeout enforced from outside the container. Test targets the model passes in are restricted to a safe character set, and file tools can't leave the repository.
</details>

<details>
<summary><b>How do you control cost?</b></summary>

A per-model price table turns reported token usage into dollars after every call. Limits on steps, tokens, dollars, tool calls and test runs are checked before every call. Tool outputs are capped and cached, and the diff is in the first message, so most reviews finish in a few steps.
</details>

<details>
<summary><b>How do you know it's any good?</b></summary>

A benchmark with known answers: 36 PRs, 30 planted bugs, 6 clean PRs, scored automatically for catch rate, precision, false positives and clean-PR false alarms, against a no-AI baseline. The split between "tests would catch it" and "tests miss it" shows where the agent adds value.
</details>

<details>
<summary><b>How does it avoid spamming the PR?</b></summary>

A confidence threshold, deduplication, a cap of 10 comments and 2 nits, a prompt that values precision, and repo memory: a finding marked as a false positive is never raised again in that repository.
</details>

---

## Glossary

| Term | Meaning |
|---|---|
| Pull request (PR) | A proposed code change, reviewed before it is merged. |
| Diff | The lines that were added (+) and removed (−). |
| Webhook | A message GitHub sends to an app when something happens. |
| Agent | An AI model that can call tools in a loop to complete a task. |
| Tool call | The model asking the program to do something (read a file, run tests) and getting the result back. |
| Sandbox | An isolated environment where untrusted code can run safely. |
| Token | A chunk of text; model APIs charge per token. |
| False positive | A comment about a problem that isn't real. |
| MCP | Model Context Protocol, a standard way to give AI apps tools. |

---

## License

MIT © Aman Raj
