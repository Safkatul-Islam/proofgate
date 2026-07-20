# proofgate

proofgate is an evidence-first release gate for pull requests. Its target workflow reproduces alleged regressions on the base revision, the pull-request revision, and an isolated patched revision before presenting a causal verdict to a human reviewer.

This repository is currently implementing milestone **P0C: core agents**. It seeds a deterministic local Git fixture, creates isolated base/PR/patched worktrees, runs immutable reproductions with timeouts, classifies causal evidence, applies patches only in a disposable worktree, reruns the patched regression suite, and persists an audit trail in SQLite.

The P0C pipeline uses the OpenAI Agents SDK and GPT-5.6 for a Change Mapper, three bounded parallel Correctness Investigators, a Patch Agent, and an Independent Verifier. Deterministic TypeScript owns concurrency, retries, worktrees, reproduction execution, verdicts, and the final release recommendation. The dashboard and GitHub integration are later milestones.

## Prerequisites

- Node.js 24.11.0
- pnpm 10.33.2
- Git

On Windows PowerShell, use `pnpm.cmd` so setup does not depend on PowerShell execution-policy changes.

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

## Live P0C agent demo

Copy `.env.example` to `.env`, add an OpenAI API key, and run:

```powershell
Copy-Item .env.example .env
pnpm.cmd demo:agentic
```

The live command makes real OpenAI API calls and does not provide a mock or prerecorded fallback. It prints the agent activity, causal verdicts, release recommendation, report path, and SQLite path. Tracing is enabled for the public seeded fixture by default and can be disabled with `OPENAI_TRACING_ENABLED=false`.

Model-authored reproductions are schema validated and pass a restrictive TypeScript policy before execution. They run with a minimal environment, fixed Vitest arguments, explicit timeouts, and no model-produced shell command. Candidate patches are hash-bound full-file replacements restricted to confirmed changed TypeScript source files in the disposable patched worktree.
