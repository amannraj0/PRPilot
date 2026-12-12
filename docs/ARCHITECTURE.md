# PR Pilot architecture

This document explains how PR Pilot is built and why: the request path, the agent loop, the tools, the sandbox, cost control, the data model and the evaluation. Code references point to files in this repository.

## 1. The request path

```mermaid
sequenceDiagram
    autonumber
    participant GH as GitHub
    participant API as Webhook (Vercel function)
    participant PG as PostgreSQL (Neon)
    participant W as Worker (GitHub Actions)
    participant SB as Docker sandbox
    participant LLM as Model API

    GH->>API: pull_request.opened (signed)
    API->>API: verify HMAC, skip drafts and bots
    API->>PG: record delivery id, INSERT job
    API->>GH: dispatch review-worker.yml
    API-->>GH: 202 Accepted (under 1 s)
    W->>PG: claim job (FOR UPDATE SKIP LOCKED)
    W->>GH: create check run "in progress"
    W->>GH: clone repo at PR head (installation token)
    loop agent loop (bounded)
        W->>LLM: messages + tool schemas
        LLM-->>W: tool calls
        W->>SB: run_tests (no network, limits)
        SB-->>W: pass/fail + failing lines
    end
    LLM-->>W: submit_review(JSON)
    W->>W: validate, dedupe, rank
    W->>GH: one review with inline comments
    W->>GH: complete check run
    W->>PG: store review + trace
```

Why split webhook and worker? GitHub expects a webhook reply within 10 seconds and retries otherwise. A review takes 30–90 seconds and runs untrusted tests, which a serverless function cannot do (no Docker, short timeouts). So the webhook only verifies, records and enqueues; the worker does the slow, risky part on a machine with Docker.

Why GitHub Actions as the worker? It gives a fresh, disposable VM with Docker for every run, at no cost for public repositories. The same worker also runs as a long-lived process (`npm run worker -- --loop`) in docker-compose.

## 2. Components

| Path | What it is |
|---|---|
| `src/core/diff.ts` | Unified-diff parser. Knows which new-file lines GitHub accepts comments on, and snaps findings onto them. |
| `src/core/workspace.ts` | A checkout the agent may read. All paths go through `resolveSafe` (no `..`, no `.git`). |
| `src/core/tools.ts` | The five tools and their JSON schemas, with result caps and a call cache. |
| `src/core/sandbox.ts` | `DockerSandbox` and `ProcessSandbox`, test-command detection, test-output parsing. |
| `src/core/agent.ts` | The hand-written agent loop. |
| `src/core/budget.ts` | Price table and step/token/cost/tool/test budgets. |
| `src/core/trace.ts` | Step tracing. |
| `src/core/findings.ts` | Output schema (zod → JSON Schema), dedupe and ranking. |
| `src/core/review.ts` | Orchestrates baseline / single / planner modes. |
| `src/core/baseline.ts` | The no-LLM reviewer: base-vs-head test regressions plus lint rules. |
| `src/core/memory.ts` | `.prpilot.yml` and learned memory (conventions, false-positive suppressions). |
| `src/core/llm/*` | Provider-neutral client: OpenAI-compatible (OpenAI, Gemini, Groq, Vercel AI Gateway, OpenRouter, GitHub Models) and Anthropic, plus a scripted fake for tests. |
| `src/github/*` | App JWT, installation tokens, webhook verification and routing, comment formatting, manifest. |
| `src/queue/*` | Postgres queue (SKIP LOCKED), Redis queue (BLMOVE reliable queue), in-memory queue. |
| `src/store/*` | Schema, AES-256-GCM secret encryption, data access. |
| `src/worker/*` | Clone → review → post → record. |
| `src/server/api.ts` | Framework-free HTTP handler used by Vercel, the local server and tests. |
| `src/mcp/server.ts` | MCP server exposing the same tools. |
| `eval/*` | Benchmark fixtures, 36 cases, harness and results. |
| `web/*` | The website and dashboard (React, Tailwind, Motion). |

## 3. The agent loop

`runAgentLoop` in `src/core/agent.ts` is about 120 lines and has no framework underneath. One iteration:

1. Check the budget. If exhausted, stop. If nearly exhausted, append a message telling the model to submit, and force `tool_choice = submit_review`.
2. Call the model with the conversation and the tool schemas, `tool_choice = required`.
3. Charge the budget with the reported token usage, priced from `budget.ts`.
4. For each tool call: if it is `submit_review`, validate the arguments with zod. Valid → done. Invalid → send the exact schema errors back as the tool result so the model can fix them (at most three times). Any other tool → execute it, trace it, append the result.
5. If the model answered with prose instead of tools, nudge it (twice), then give up with `no-progress`.

Why hand-written rather than LangGraph? The loop is small, and owning it makes budgets, forced submission, schema repair and tracing explicit and testable with a scripted model (`test/agent.test.ts`). A graph framework would add a dependency without removing any of that logic.

### Planner + reviewers

`mode: planner` first runs a planner (read-only tools, at most 3 steps) that must call `submit_plan` with 1–3 focused checks, for example "boundary handling of the discount threshold in pricing.py". Each check then gets a fresh reviewer context with its own slice of the remaining step budget, and only the tools it needs. Findings from all reviewers are merged by the same dedupe and ranking step. The eval compares this with the single agent on cost and catch rate.

## 4. Tool design

| Tool | Input | Output cap | Notes |
|---|---|---|---|
| `get_diff` | `path?` | 30k chars | Left column is the new-file line number, so the model cites lines without arithmetic. |
| `read_file` | `path, start_line?, end_line?` | 300 lines | Tells the model how to page. Rejects paths outside the repo and `.git`. |
| `search_code` | `query, regex?, path_glob?` | 40 hits | ripgrep, falls back to a JS scan. Invalid regexes are reported, not thrown. |
| `list_files` | `dir?` | 400 files | Tracked files only; skips `node_modules`, `dist`, virtualenvs. |
| `run_tests` | `target?, ref: head\|base` | pass/fail, counts, failing tests with file:line, 2k-char tail | 3 runs per review. `ref=base` runs the same tests before the change, which separates new failures from old ones. Targets are restricted to `[A-Za-z0-9_./:\-[\] ]`. |
| `submit_review` | the review schema | — | The only way out of the loop. |

Every tool returns errors as text (`ERROR: …`) instead of throwing, so one bad call does not end the review, and identical calls are served from a cache.

## 5. The sandbox

A pull request can edit its own tests, so running them is running untrusted code. `DockerSandbox.run` uses:

```
docker run --rm --network none --cpus 1 --memory 768m --memory-swap 768m \
  --pids-limit 256 --cap-drop ALL --security-opt no-new-privileges \
  --tmpfs /tmp:rw,size=256m -v <throwaway copy>:/work -w /work <image> sh -c "<test command>"
```

* The checkout is copied first (without `.git`), so tests cannot modify what the agent reads next and leave nothing behind.
* The timeout is enforced from outside: the container is killed by name.
* Images: `python:3.12-slim` or `node:22-slim`, chosen from the repo, or set in `.prpilot.yml`.
* An optional `setup_command` (e.g. `pip install -r requirements.txt`) is the one step with network, and it runs before any PR code.

`ProcessSandbox` is the fallback where Docker is not available. It still removes the network with a fresh user + network namespace (`unshare -rn`), and applies CPU-time, address-space and process limits with `prlimit`. The trace records which isolation was actually used.

## 6. Cost control

`Budget` tracks steps, input and output tokens, dollar cost (from a per-model price table, overridable with `PRPILOT_PRICE`), tool calls and test runs. Defaults per review: 10 steps, 24 tool calls, 250k input tokens, 20k output tokens, $0.10, 3 test runs. Planner mode gets 16 steps and 36 tool calls. Results are bounded, identical calls are cached and the first message already contains the diff, which keeps a typical review to a handful of steps.

## 7. From findings to comments

1. Validation: zod schema, so every finding has a path, a positive line, a severity, a category, a title, a body and a confidence.
2. Filter: confidence below `min_confidence` (default 0.5), paths in the repo's `ignore` list, and titles previously marked as false positives in this repo.
3. Anchor: snap the line onto the nearest commentable diff line (within 6 lines, preferring added lines). Findings that cannot be anchored go into the summary instead.
4. Merge duplicates: same file, and either within 3 lines with overlapping wording, or within 1 line with the same category.
5. Rank by severity weight × confidence (+0.5 with tool evidence). Cap nits at 2 and comments at 10.
6. Post one review (`event: COMMENT`) with inline comments, ```` ```suggestion ```` blocks and a hidden marker that lets a later reply identify the finding. A 422 from GitHub (a line that is no longer in the diff) falls back to a summary-only review.

## 8. Repo memory

* `.prpilot.yml`: test command, image, setup command, ignore globs, conventions, thresholds, mode.
* `@prpilot remember: <text>` adds a convention to the system prompt of future reviews.
* `@prpilot false positive` as a reply to a PR Pilot comment suppresses that finding (by normalised title) in future reviews of the repo.
* `@prpilot review [planner|single|baseline]` re-runs a review.

## 9. Data model

`src/store/schema.sql`: `app_config` (encrypted App credentials from the manifest flow), `installations`, `deliveries` (webhook idempotency), `jobs` (the queue), `reviews` (findings, tests, usage, full trace), `memory`.

## 10. Evaluation

`eval/author_cases.py` builds each case by applying edits to a fixture and producing a real `git diff`. `eval/run.ts` rebuilds base and head commits, runs the reviewer exactly as the worker does, and scores:

* caught: a non-nit finding on the bug's file within ±3 lines of the planted bug;
* false positive: any other non-nit finding;
* clean-PR alarm: a clean PR with at least one non-nit finding;
* tests-detectable: whether the repo's own tests fail on head and pass on base (computed once per case).

`npm run eval -- --report` writes `eval/results/REPORT.md` and `summary.json`, which the website reads.

## 11. Security notes

* Webhooks: HMAC-SHA256 with constant-time comparison; deliveries are idempotent.
* GitHub App permissions: contents read, pull requests / checks / issues write, metadata read, actions write (only used to start the worker in this repository).
* Installation tokens are never logged; clone errors are redacted.
* App private key and webhook secret are stored with AES-256-GCM, keyed by `PRPILOT_SECRET`.
* The website sends a strict Content-Security-Policy and never needs the model key.
