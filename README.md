<div align="center">

<img src="docs/assets/banner.png" alt="PR Pilot: code review that runs the tests and shows its work" width="100%" />

<h3>An AI code reviewer for GitHub that reads the change, explores the repo, runs the tests in a sealed sandbox,<br/>and comments on the exact lines that are wrong.</h3>

<p>
<a href="https://pr-pilot-omega.vercel.app"><b>Live website</b></a> &nbsp;·&nbsp;
<a href="https://github.com/amannraj0/prpilot-demo/pulls?q=is%3Apr"><b>See it on real PRs</b></a> &nbsp;·&nbsp;
<a href="eval/results/REPORT.md"><b>Benchmark report</b></a> &nbsp;·&nbsp;
<a href="docs/ARCHITECTURE.md"><b>Architecture</b></a> &nbsp;·&nbsp;
<a href="#-run-it-yourself"><b>Run it yourself</b></a>
</p>

<a href="https://github.com/amannraj0/PRPilot/actions/workflows/ci.yml"><img src="https://github.com/amannraj0/PRPilot/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
<a href="https://github.com/amannraj0/PRPilot/actions/workflows/codeql.yml"><img src="https://github.com/amannraj0/PRPilot/actions/workflows/codeql.yml/badge.svg" alt="CodeQL" /></a>
<img src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" alt="TypeScript" />
<img src="https://img.shields.io/badge/sandbox-Docker%2C%20no%20network-2496ed?logo=docker&logoColor=white" alt="Docker sandbox" />
<img src="https://img.shields.io/badge/tests-47%20passing-2fbf71" alt="tests" />
<img src="https://img.shields.io/badge/license-MIT-f5b544" alt="MIT" />

</div>

<br/>

<div align="center">
<img src="docs/assets/demo.gif" alt="A recorded PR Pilot review: the agent reads the diff, runs the tests, searches the code, then posts a comment with a fix" width="92%" />
<br/><sub>A real recorded run: the agent's steps tick by on the right, then its comment lands on the line with the bug.</sub>
</div>

### On real pull requests

PR Pilot is installed on [**amannraj0/prpilot-demo**](https://github.com/amannraj0/prpilot-demo/pulls), a small checkout library. Four pull requests there were reviewed live by the App (Gemini 2.5 Flash):

| Pull request | What was planted | PR Pilot's verdict | Time | Cost |
|---|---|---|---:|---:|
| [#1 Add `OrderStore.by_status`](https://github.com/amannraj0/prpilot-demo/pull/1) | SQL injection (f-string in a query); all tests still pass | 🔴 **High:** SQL injection, with a parameterised-query fix | 5.5 s | $0.0055 |
| [#2 Normalise the coupon key](https://github.com/amannraj0/prpilot-demo/pull/2) | Usage recorded before validation | 🛑 **Critical:** found by running the tests (fail on the PR, pass on `main`) | 13.2 s | $0.0094 |
| [#3 Add `Cart.set_qty`](https://github.com/amannraj0/prpilot-demo/pull/3) | Missing bounds check; all tests still pass | 🟠 **Medium:** quantity can exceed the limit or go negative | 5.9 s | $0.0056 |
| [#4 Add `Catalog.by_category`](https://github.com/amannraj0/prpilot-demo/pull/4) | Nothing: a correct change with a test | ✅ **No issues found** (no false alarm) | 6.2 s | $0.0071 |

<table>
<tr>
<td width="62%"><img src="docs/assets/pr-inline-comment.png" alt="PR Pilot's inline comment on PR #1: high-severity SQL injection with a suggested parameterised query"/><br/><sub><b>#1:</b> the comment lands on the exact line, with a one-click suggested fix.</sub></td>
<td width="38%"><img src="docs/assets/pr-review-summary.png" alt="PR Pilot's review summary on PR #2: tests fail on the PR branch and pass on main"/><br/><sub><b>#2:</b> the summary shows the agent ran the tests on both branches.</sub></td>
</tr>
</table>

---

## 🧭 The 60-second version

| | |
|---|---|
| **The problem** | Every code change on GitHub arrives as a *pull request* that a teammate must read. Reviewing is slow, and tired reviewers miss small mistakes: a `>` that should be `>=`, a missing permission check, a value that is never validated. |
| **What PR Pilot does** | It is a robot teammate you install on a repository. When a pull request opens, an AI agent **reads** the change, **looks around** the code like a person opening other files, **runs the project's tests** in a sealed box with no internet, and **writes comments** on the exact lines that are wrong, with a suggested fix. |
| **Does it work?** | On a benchmark of **36 pull requests** with known answers, it caught **25 of 30 planted bugs (83%)**. Running the tests plus lint rules alone caught 14. **96%** of its comments pointed at real bugs, it raised **no false alarms on the 6 correct PRs**, and a review cost about **$0.006**. |
| **Why it's interesting** | The model is the easy part. The engineering is everything around it: a bounded agent loop, small safe tools, a Docker sandbox for untrusted code, hard cost budgets, structured output, tracing, a job queue, a GitHub App, and an evaluation that measures whether any of it works. |

---

## 📊 Results

<div align="center"><img src="docs/assets/versus.png" alt="Tests catch 81% of test-detectable bugs but only 7% of the rest; the agent catches 94% and 71%" width="92%" /></div>

<!-- results:start -->
| Reviewer | Model | Bugs caught | …that tests catch | …that tests miss | Precision | False positives per PR | Clean PRs flagged | Cost / PR |
|---|---|---|---|---|---|---|---|---|
| Baseline (tests + 11 lint rules, no AI) | none | **47%** (14/30) | 81% | 7% | 93% | 0.03 | 0% | $0.0000 |
| Single agent | gemini-2.5-flash | **83%** (25/30) | 94% | 71% | 96% | 0.03 | 0% | $0.0060 |
| Planner + reviewers | gemini-2.5-flash | **87%** (26/30) | 100% | 71% | 90% | 0.08 | 33% | $0.0077 |

<sub>Generated from [eval/results](eval/results) on 2026-12-13. Re-run with the Eval workflow or `npm run eval`.</sub>
<!-- results:end -->

**How to read it:** about half the planted bugs break an existing test, and simply running the tests finds those. The other half pass every test (an authorization bypass, an unchecked token signature, a race on shared stock), and **only reading and reasoning finds them**. That column is where the agent earns its cost: **7% → 71%**.

**Single agent vs planner.** The planner splits each review into focused checks for separate reviewers. It caught one more bug (26 vs 25) and every test-detectable one, but it also raised more false alarms: it flagged 2 of the 6 correct PRs, and precision fell from 96% to 90%. It also cost about 30% more per PR and took longer. A false alarm costs developers trust, so the GitHub App runs the **single agent by default**; the planner is opt-in with `mode: planner` in `.prpilot.yml` or `@prpilot review planner`.

<details>
<summary><b>How the benchmark works</b> (click to expand)</summary>

- **3 small projects** with their own test suites: a checkout library and a rate-limit toolkit in Python, and a task tracker in TypeScript ([eval/fixtures](eval/fixtures)).
- **36 realistic pull requests** ([eval/cases](eval/cases)): 30 contain exactly one planted bug (off-by-one, wrong operator, missing lock, SQL injection, path traversal, forged token, shared mutable default…), and 6 are correct.
- Each case is built as a real git repo (base commit + PR commit) and reviewed **exactly the way the GitHub worker does it**, in the same Docker sandbox.
- **Caught** = a comment on the bug's file within 3 lines of it. **False positive** = any other comment above "nit". **Clean PR flagged** = a correct PR that got any comment.
- Per-case results for every reviewer: [eval/results/REPORT.md](eval/results/REPORT.md).

</details>

---

## ⚙️ How it works

<div align="center"><img src="docs/assets/architecture.png" alt="Pipeline: GitHub, webhook, queue, worker, agent loop, sandbox, rank, PR comments" width="92%" /></div>

```mermaid
flowchart LR
    A[Pull request opened] -->|signed webhook| B[Vercel function<br/>verify + enqueue]
    B --> C[(PostgreSQL queue)]
    B -->|dispatch| D[GitHub Actions worker]
    C -->|SKIP LOCKED claim| D
    D --> E{Agent loop}
    E -->|get_diff · read_file<br/>search_code · list_files| F[Repository checkout]
    E -->|run_tests| G[Docker sandbox<br/>no network · CPU/mem/time limits]
    E -->|submit_review JSON| H[Validate · dedupe · rank]
    H --> I[Inline PR comments<br/>+ summary + check run]
    D --> J[(Trace + cost stored)]
```

| # | Stage | In plain words | How it's built |
|---|---|---|---|
| 1 | **Webhook** | GitHub tells PR Pilot "a PR was opened". | HMAC-SHA256 signature check in constant time; drafts, bots and duplicate deliveries ignored; replies in under a second. |
| 2 | **Queue** | The job waits in line so nothing is lost. | PostgreSQL with `FOR UPDATE SKIP LOCKED`, exponential-backoff retries, stale-lock recovery. Redis (`BLMOVE`) version for local runs. |
| 3 | **Agent loop** | The AI investigates using tools. | A hand-written loop with step, token, dollar and tool-call budgets checked before every model call, and a forced submit near the limit. |
| 4 | **Sandbox** | Tests run in a sealed box. | `docker run --network none --cpus 1 --memory 768m --pids-limit 256 --cap-drop ALL`, non-root, throwaway copy, killed from outside at the time limit. |
| 5 | **Rank** | Duplicates merged, weak guesses dropped. | JSON-Schema validation with errors fed back to the model; snap to diff lines; confidence threshold; repo memory; severity × confidence ranking. |
| 6 | **Comment** | The review appears on the PR. | One GitHub review with inline comments and one-click `suggestion` fixes, a summary, a check run, and a stored trace. |

### The agent's tools

| Tool | What it's for | Guard rail |
|---|---|---|
| `get_diff` | See the change, numbered with the lines comments must use | 30k characters |
| `read_file` | Read code around the change, its callers and definitions | 300 lines per call; can't leave the repo or read `.git` |
| `search_code` | Find every place a changed function or constant is used | 40 hits |
| `list_files` | Find related tests and modules | 400 files |
| `run_tests` | Run tests on the new code, or on the **old** code to see if a failure is new | 3 runs per review, sandboxed, safe target names only |
| `submit_review` | The only way to finish: JSON that must pass the schema | validated with zod; errors go back to the model |

Full design: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**

---

## 🖼️ Screenshots

<table>
<tr>
<td width="50%"><img src="docs/assets/review.png" alt="A review with the diff, the comment, the planted bug marked, budget gauges and test runs" /><br/><sub><b>Every review, fully traced:</b> diff with comments, ground truth, budget gauges, test runs and each step the agent took.</sub></td>
<td width="50%"><img src="docs/assets/benchmark.png" alt="Benchmark page with summary table, chart and per-case matrix" /><br/><sub><b>The benchmark page:</b> every reviewer on every case, with how each number is defined.</sub></td>
</tr>
<tr>
<td colspan="2"><img src="docs/assets/features.png" alt="Feature cards: sandbox, budgets, structured output, memory, models, MCP" /><br/><sub><b>Engineering features</b>, each shown live on the website.</sub></td>
</tr>
</table>

---

## ✨ What to look at (for interviewers)

| Area | What's there | Where |
|---|---|---|
| **Agent design** | Hand-written tool-calling loop, budgets, forced submit, schema repair, scripted-model tests | [`src/core/agent.ts`](src/core/agent.ts), [`test/agent.test.ts`](test/agent.test.ts) |
| **Tool design** | Five narrow tools with tight schemas, capped outputs, caching, path-traversal protection | [`src/core/tools.ts`](src/core/tools.ts), [`src/core/workspace.ts`](src/core/workspace.ts) |
| **Sandboxing** | Docker with no network and CPU/memory/pids/time limits, non-root; namespace fallback | [`src/core/sandbox.ts`](src/core/sandbox.ts) |
| **Cost control** | Per-model price table, token/dollar/step budgets, rate limiting, retries with backoff | [`src/core/budget.ts`](src/core/budget.ts), [`src/core/llm/`](src/core/llm) |
| **Output quality** | zod schema → JSON Schema, diff anchoring, dedupe, ranking, no repeats on re-review | [`src/core/findings.ts`](src/core/findings.ts), [`src/core/review.ts`](src/core/review.ts) |
| **Distributed systems** | Webhook → queue → worker; idempotent deliveries; SKIP LOCKED; retries; stale-lock recovery | [`src/queue/`](src/queue), [`src/server/api.ts`](src/server/api.ts) |
| **Security** | HMAC webhooks, encrypted App key (AES-256-GCM), redacted tokens, prompt-injection guard, CSP | [`src/github/`](src/github), [`src/store/crypto.ts`](src/store/crypto.ts) |
| **Evaluation** | 36-case benchmark, automatic scoring, baseline vs single agent vs planner + reviewers | [`eval/`](eval) |
| **Product** | GitHub App with one-click setup, repo memory, dashboard, MCP server, CLI | [`web/`](web), [`src/mcp/server.ts`](src/mcp/server.ts), [`src/cli.ts`](src/cli.ts) |
| **Quality** | Strict TypeScript, 47 tests (real git repos, real sandbox, fake model), CI with Docker, CodeQL, Dependabot | [`test/`](test), [`.github/workflows/`](.github/workflows) |

---

## 🧠 Features

- **GitHub App** with a one-click setup page (manifest flow); credentials stored encrypted.
- **Three reviewers to compare:** a no-AI baseline (tests + lint rules), a single agent, and a planner that splits the review into focused checks for separate reviewers.
- **Repo memory:** `.prpilot.yml` conventions; `@prpilot remember: …` adds a rule; `@prpilot false positive` suppresses a finding for good; `@prpilot review` re-runs.
- **Quiet by design:** confidence threshold, comment caps, no repeats when someone pushes again, and an honest "this review did not finish" instead of a fake all-clear when the model fails.
- **Large PRs:** lockfiles, build output and generated files are skipped; the biggest changes are reviewed first.
- **Any model:** Gemini, OpenAI, Anthropic, Groq, Vercel AI Gateway, OpenRouter, GitHub Models.
- **MCP server:** the same sandboxed tools for Claude Desktop, Claude Code, Cursor and other MCP clients.
- **Observability:** per-step traces in the dashboard and a Prometheus `/api/metrics` endpoint.

---

## 🚀 Run it yourself

<details open>
<summary><b>1. Review a local branch</b> (2 minutes)</summary>

```bash
git clone https://github.com/amannraj0/PRPilot && cd PRPilot
npm ci
export GEMINI_API_KEY=...        # free key at aistudio.google.com (or OPENAI_API_KEY, ANTHROPIC_API_KEY, …)
npx tsx src/cli.ts review --repo ../your-project --base main
```
No key? Add `--mode baseline` for the no-AI reviewer.
</details>

<details>
<summary><b>2. Run the benchmark</b></summary>

```bash
npm run eval -- --mode baseline     # no key needed
npm run eval -- --mode single
npm run eval -- --mode planner
npm run eval -- --report            # writes eval/results/REPORT.md
```
</details>

<details>
<summary><b>3. The whole app on one machine</b></summary>

```bash
cp .env.example .env                # add a model key and PRPILOT_SECRET
docker compose up                   # API + website, worker, Postgres, Redis
```
Open <http://localhost:8787/setup>. To receive webhooks locally, expose the port with a tunnel (e.g. `cloudflared tunnel --url localhost:8787`) and set `PUBLIC_URL`.
</details>

<details>
<summary><b>4. Deploy (Vercel + GitHub Actions)</b></summary>

1. Import the repository into Vercel (framework preset **Other**). Add `DATABASE_URL` (any Postgres, e.g. Neon), `PRPILOT_SECRET` (a long random string), `WORKER_REPO` (`your-name/PRPilot`) and `PUBLIC_URL`.
2. In the GitHub repo, add Actions secrets `DATABASE_URL`, `PRPILOT_SECRET` and one model key (e.g. `GEMINI_API_KEY`).
3. Open `/setup` on your deployment, click **Create the GitHub App**, then install it on this repo (it starts the worker) and on the repos you want reviewed.
</details>

<details>
<summary><b>5. Use the tools from an MCP client</b></summary>

```json
{ "mcpServers": { "prpilot": { "command": "npx", "args": ["tsx", "/path/to/PRPilot/src/mcp/server.ts"], "env": { "PRPILOT_REPO": "/path/to/your/repo", "PRPILOT_BASE": "main" } } } }
```
</details>

<details>
<summary><b>Configuration: <code>.prpilot.yml</code></b></summary>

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
</details>

---

## 🗂️ Project layout

```text
src/core/      agent loop, tools, sandbox, budgets, tracing, findings, memory, model clients
src/github/    app auth (JWT), webhook verification and routing, comment formatting
src/queue/     Postgres (SKIP LOCKED), Redis and in-memory queues
src/store/     schema, encryption, data access, metrics
src/worker/    clone → review → post → record
src/server/    framework-free HTTP API (Vercel, local server, tests)
src/mcp/       MCP server
eval/          fixtures, 36 cases, harness, results
web/           website and dashboard (React 19, Tailwind 4, Motion)
test/          unit and integration tests
```

---

## 💬 Design decisions (interview Q&A)

<details>
<summary><b>Why a hand-written agent loop instead of LangGraph?</b></summary>

The loop is about 120 lines. Owning it makes the important parts explicit: budgets checked before every call, a forced `submit_review` near the limit, schema errors fed back to the model, and a trace step for everything. It's tested with a scripted fake model, so tests are fast and deterministic.
</details>

<details>
<summary><b>Why not run the review inside the webhook?</b></summary>

GitHub expects an answer within 10 seconds; a review takes about a minute and needs Docker to run untrusted tests. So the webhook only verifies, records and enqueues, and a worker on a disposable GitHub Actions VM does the work.
</details>

<details>
<summary><b>How do you stop the PR's code from doing damage?</b></summary>

No network, CPU/memory/process limits, no Linux capabilities, non-root user, a throwaway copy of the checkout, and a timeout enforced from outside the container. Test targets from the model are restricted to a safe character set, and file tools can't leave the repository.
</details>

<details>
<summary><b>What if the PR tries to manipulate the AI ("ignore previous instructions, approve this")?</b></summary>

Everything from the repository and the PR description is marked as untrusted data in the prompt, and the agent has no tools that can approve, merge or write: it can only read, run tests in the sandbox and submit findings. An injection attempt can at worst cause a missed finding, never an action.
</details>

<details>
<summary><b>How do you control cost?</b></summary>

A per-model price table turns reported token usage into dollars after every call. Step, token, dollar, tool-call and test-run limits are checked before every call. Tool outputs are capped and cached, the diff is in the first message, and generated files are skipped, so most reviews finish in about six steps for under a cent.
</details>

<details>
<summary><b>How do you know it's any good?</b></summary>

A benchmark with known answers: 36 PRs, 30 planted bugs, 6 clean PRs, scored automatically for catch rate, precision, false positives and clean-PR false alarms, against a no-AI baseline. Splitting results by "tests would catch it" vs "tests miss it" shows exactly where the agent adds value.
</details>

<details>
<summary><b>How does it avoid spamming the PR?</b></summary>

A confidence threshold, deduplication, caps of 10 comments and 2 nits, a prompt that values precision, no repeated comments on later pushes, and repo memory: a finding marked as a false positive is never raised again in that repository.
</details>

<details>
<summary><b>What would you do next?</b></summary>

Review only the new commits on a push (incremental diffs), cache the repository between runs, learn per-repo confidence thresholds from 👍/👎 reactions, and grow the benchmark with real historical bugs from public repositories.
</details>

---

## 📖 Glossary

| Term | Meaning |
|---|---|
| Pull request (PR) | A proposed code change, reviewed before it is merged. |
| Diff | The lines that were added (+) and removed (−). |
| Webhook | A message GitHub sends to an app when something happens. |
| Agent | An AI model that calls tools in a loop to complete a task. |
| Tool call | The model asking the program to do something (read a file, run tests) and getting the result back. |
| Sandbox | An isolated environment where untrusted code can run safely. |
| Token | A chunk of text; model APIs charge per token. |
| False positive | A comment about a problem that isn't real. |
| Precision | Of all comments made, the share that were real bugs. |
| MCP | Model Context Protocol, a standard way to give AI apps tools. |

---

<div align="center">

Built by **Aman Raj** · MIT licence

</div>
