# proofgate

proofgate is an evidence-first release gate for pull requests. Its target workflow reproduces alleged regressions on the base revision, the pull-request revision, and an isolated patched revision before presenting a causal verdict to a human reviewer.

This repository has reached milestone **P2: Browser QA Investigator**. It seeds a deterministic local Git fixture, creates isolated base/PR/patched worktrees, runs immutable Vitest and Playwright reproductions with timeouts, classifies causal evidence, applies patches only in a disposable worktree, reruns the patched regression suite, persists an audit trail in SQLite, and streams the real run to a local human review dashboard.

The pipeline uses the OpenAI Agents SDK and GPT-5.6 for a Change Mapper, three bounded parallel Correctness Investigators, a Security Investigator, a Browser QA Investigator, a Patch Agent, and Independent Verifiers. Deterministic TypeScript owns concurrency, retries, local scanners, worktrees, Vitest and Playwright execution, verdicts, SSE delivery, and the final release recommendation. The React/Vite dashboard exposes the Base/PR/Patched causal tribunal, agent activity, browser screenshots, evidence events, and a local-only human decision. It does not modify or push a contributor branch.

New here? **[PIPELINE.md](PIPELINE.md)** walks through a single run stage by stage (with the causal verdict matrix), and **[ARCHITECTURE.md](ARCHITECTURE.md)** explains the system design and module map. Neither requires reading the code.

## Prerequisites

- Node.js 24.11.0
- pnpm 10.33.2
- Git

`pnpm install` also installs the pinned Playwright Chromium runtime under the ignored `.proofgate/playwright` directory. The first install downloads roughly 300 MB of browser assets.

On Windows PowerShell, use `pnpm.cmd` so setup does not depend on PowerShell execution-policy changes. Clone to a short path such as `C:\proofgate`: each run creates nested Git worktrees, and a deeply nested clone location can exceed the Windows 260-character path limit and fail with `'$GIT_DIR' too big`.

## Setup and verification

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd lint
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd seed:demo
pnpm.cmd verify:fixture
pnpm.cmd demo:causal
```

The seeder copies the tracked template into `.proofgate/demo-repo`, initializes a local repository there, and creates stable `main` and `demo/pr` refs. The causal demo then proves three distinct outcomes:

- a PR regression that passes on base, fails on the PR, and passes after a patch
- a defect that fails on both base and PR and is classified as pre-existing
- an allegation that passes on both revisions and is rejected as unreproduced

Each run prints a compact verdict table and writes a JSON report under `.proofgate/runs/<run-id>/report.json`. The durable evidence database is `.proofgate/evidence.sqlite`. All `.proofgate` content is runtime-only and ignored by Git.

No environment file or OpenAI API key is required for the scripted causal demo or default test suite. Default tests fake only the model boundary; Git operations, worktrees, reproduction runs, patch application, verifier reruns, and SQLite persistence remain real.

## Live evidence dashboard

Copy `.env.example` to `.env`, add an OpenAI API key, and run the single demo command:

```powershell
Copy-Item .env.example .env
pnpm.cmd demo
```

On macOS or Linux, use `cp .env.example .env` and `pnpm demo`. The command seeds the fixture if needed, builds the production dashboard, and serves it at `http://127.0.0.1:4317`. Select **Run proof gate** in the dashboard to begin the live analysis.

The live path makes real OpenAI API calls and has no mock or prerecorded fallback. Missing credentials are reported honestly in the interface and disable the run action. The dashboard consumes redacted, schema-validated REST responses and an append-only SSE event stream from the local SQLite evidence store. Tracing is enabled for the public seeded fixture by default and can be disabled with `OPENAI_TRACING_ENABLED=false`.

Each investigator receives the task-relevant removed and added diff, so it can challenge an incorrect mapper hypothesis instead of treating it as truth. If the primary changed-behavior reproduction still passes conclusively on the PR, deterministic orchestration permits exactly one bounded refinement with the prior execution evidence. The original rejected candidate remains in the ledger, and the refinement must independently pass the same tribunal before it can reach the Patch Agent.

P1 adds a deterministic local authorization rule that detects deletion of the seeded invoice-owner guard. Its bounded signal is triaged by a separate Security Investigator into a safe Vitest reproduction. The signal alone never becomes a finding: the identical authorization test must pass on Base, fail on the PR, and pass after the isolated candidate patch. Registry advisories are not used as demo proof.

P2 adds a deterministic browser-impact rule for the seeded form-event change. A separate Browser QA Investigator converts that lead into a schema-validated flow containing only allowlisted form submission and text observation steps. Deterministic Playwright code runs the same immutable flow on Base, PR, and Patched, captures a screenshot for each revision, and feeds the results through the existing tribunal and Independent Verifier. The model cannot return executable browser code, selectors outside the ID allowlist, external URLs, or shell commands.

To run the live agent pipeline without the dashboard, use `pnpm.cmd demo:agentic`. To work on the frontend with hot reload, run `pnpm.cmd dashboard:serve` in one terminal and `pnpm.cmd dashboard:dev` in another.

Model-authored reproductions are schema validated and pass a restrictive TypeScript policy before execution. They run with a minimal environment, fixed Vitest arguments, explicit timeouts, and no model-produced shell command. Candidate patches are hash-bound full-file replacements restricted to confirmed changed TypeScript source files in the disposable patched worktree.

## How Codex and GPT-5.6 were used

Proofgate uses the two tools for two different jobs: **GPT-5.6 is the product's runtime intelligence**, and **Codex was the development agent** that built the system.

### GPT-5.6 — the reasoning inside the product

Every agent in the live pipeline runs on GPT-5.6 through the OpenAI Agents SDK and the Responses API, and each returns a Zod-validated structured result:

- **Change Mapper** reads the diff and routes bounded investigation lanes.
- **Correctness Investigators** (three, in parallel) turn hypotheses into immutable Vitest reproduction specs.
- **Security Investigator** triages a deterministic scanner signal into a safe authorization reproduction.
- **Browser QA Investigator** turns a browser-impact lead into an allowlisted Playwright flow.
- **Patch Agent** proposes a minimal, hash-bound fix from confirmed findings only.
- **Independent Verifiers** re-run each reproduction across Base, PR, and Patched worktrees without trusting any investigator's conclusion.

Deterministic TypeScript — not the model — owns concurrency, retries, timeouts, worktree isolation, test execution, the causal verdict matrix, SSE delivery, and the final release recommendation. The model reasons; the harness decides and executes. Model output that fails validation is normalized where the answer is deterministic, and otherwise retried with the specific error fed back so the model can self-correct rather than aborting the run.

### Codex — the agent that built it

We used Codex as our primary engineering collaborator throughout Proofgate's development. It helped turn the initial concept into a milestone-based architecture, implement the TypeScript contracts and deterministic orchestration pipeline, integrate specialized OpenAI agents for correctness, security, browser QA, patching, and independent verification, and build the evidence dashboard. Codex also assisted with debugging, test creation, dependency verification, and documentation.

We kept workflow control — concurrency, retries, schema validation, worktree isolation, and causal verdict classification — in deterministic application code, while using agents only for bounded reasoning with structured outputs. This let us rapidly build a working end-to-end system in which every reported finding is reproduced against the base and proposed changes, patched in isolation, and independently reverified before being shown to the user.

The load-bearing decisions stayed human-directed: the three-way causal verdict matrix, the guardrail that a finding is rejected unless it is causally reproduced, the hard separation between bounded model intelligence and deterministic control, worktree isolation, and the demo's five-finding fixture (including the deliberate false positive the verifier must reject). Codex implemented those decisions; it did not make them.

#### P0 — Core causal verification system

- **P0A:** Established the TypeScript monorepo, shared contracts, configuration, seeded demo repository, deterministic demo PR, Git worktree isolation, and safety boundaries.
- **P0B:** Built the evidence engine: validated reproduction specifications, command execution with timeouts, SQLite persistence, and Base-versus-PR causal classification.
- **P0C:** Integrated the OpenAI Agents SDK with a Change Mapper, parallel Correctness Investigators, Patch Agent, and independent Verifiers. Agent outputs were schema-validated before use.
- **P0D:** Built the evidence dashboard showing agent activity, reproductions, execution results, patches, causal verdicts, and the final merge recommendation.
- **Reliability Gate:** Tested every verdict — including confirmed regressions, pre-existing defects, rejected findings, resolved issues, failed patches, and inconclusive results — and verified the complete seeded demo flow.

#### P1 — Security investigation

Added a dedicated Security Investigator and deterministic authorization-rule scanner. The agent generated a bounded Vitest reproduction for the seeded access-control regression, which was independently executed against Base, PR, and Patched revisions. Security findings were accepted only when this three-way evidence proved both the regression and its resolution.

#### P2 — Browser QA investigation

Added a Browser QA Investigator for user-facing regressions. A deterministic scanner detected the seeded form-submission change, while the agent returned a restricted, typed Playwright flow rather than arbitrary browser code. Proofgate executed that same flow in real headless Chromium against Base, PR, and Patched revisions, captured screenshots, and displayed the three-way visual evidence in the dashboard.

## Current limitations

- P2 supports the tracked seeded repository, Chromium desktop flows, and one active local run at a time.
- Human review is an append-only local record; exporting or pushing a candidate patch is intentionally not implemented.
- The local scanners currently contain one stable fixture-oriented authorization rule and one browser-impact rule; GitHub Checks are a later milestone.
- Authentication and hosted multi-user operation are out of scope; the server accepts loopback traffic only.
- On Windows, each run creates nested Git worktrees under `.proofgate/runs/<run-id>/worktrees`. Cloning to a deeply nested location can exceed the 260-character path limit; clone to a short path such as `C:\proofgate`.
