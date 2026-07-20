# proofgate

proofgate is an evidence-first release gate for pull requests. Its target workflow reproduces alleged regressions on the base revision, the pull-request revision, and an isolated patched revision before presenting a causal verdict to a human reviewer.

This repository is currently at milestone **P0A: repository and fixture foundation**. The implemented scope is intentionally narrow: it seeds and verifies a deterministic local Git fixture. Agent orchestration, causal worktrees, SQLite evidence, the dashboard, and OpenAI API calls are later milestones and are not implemented yet.

## Prerequisites

- Node.js 24.11.0
- pnpm 10.33.2
- Git

On Windows PowerShell, use `pnpm.cmd` so setup does not depend on PowerShell execution-policy changes.

## P0A commands

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd typecheck
pnpm.cmd test
pnpm.cmd seed:demo
pnpm.cmd verify:fixture
```

The seeder copies the tracked template into `.proofgate/demo-repo`, initializes a local repository there, and creates stable `main` and `demo/pr` refs. `.proofgate` is runtime-only and ignored by Git.

No OpenAI API key is required for P0A.
