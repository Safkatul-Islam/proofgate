# proofgate

proofgate is an evidence-first release gate for pull requests. Its target workflow reproduces alleged regressions on the base revision, the pull-request revision, and an isolated patched revision before presenting a causal verdict to a human reviewer.

This repository is currently at milestone **P0B: causal core**. It seeds a deterministic local Git fixture, creates isolated base/PR/patched worktrees, runs immutable reproductions with timeouts, classifies causal evidence, applies a trusted fixture patch, reruns the patched regression suite, and persists an audit trail in SQLite.

Agent orchestration, the dashboard, GitHub integration, and OpenAI API calls are later milestones and are not implemented yet.

## Prerequisites

- Node.js 24.11.0
- pnpm 10.33.2
- Git

On Windows PowerShell, use `pnpm.cmd` so setup does not depend on PowerShell execution-policy changes.

## P0B commands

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

No environment file or OpenAI API key is required for P0B.
