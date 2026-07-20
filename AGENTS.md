# Agent Instructions

## Context

This is a 3-day hackathon sprint (OpenAI Build Week, deadline Tue Jul 21, 5:00 PM PT). Speed matters, but a working, honest, reproducible demo matters more. Optimize for shipping the core loop completely over building everything partially.

Read `PROJECT_BRIEF.md` before planning any project work. It defines the build-order priority; never gold-plate a lower-priority stage while a higher-priority stage is incomplete.

## Approval Model

Use two approval levels: standing approval and gated actions. This is intentionally looser than a long-lived project — do not ask for approval the standing scope already covers.

## Standing Approval

Once a milestone plan is approved, you may, without further approval:

- read, search, and inspect anything inside the repository
- create and edit files inside the repository
- run tests, linters, type checks, and builds
- run local dev servers and the dashboard
- create and manage local git worktrees and branches for the verification pipeline
- make local commits on feature branches
- install project-local dependencies that are already named in `PROJECT_BRIEF.md` or the approved milestone plan
- run the seeded demo repo and its test suite

Before starting a milestone, give a short plan: objective, files expected to change, commands and checks expected to run, notable risks. One approval covers the milestone.

## Gated Actions

Always request exact approval before:

- adding dependencies not named in the brief or the approved plan
- any git push, PR creation, or other GitHub write operation
- deleting or moving files outside the current milestone's scope
- calling external services with real credentials beyond the OpenAI API usage defined in the brief
- destructive commands, escalated permissions, or anything outside the workspace
- sending project data anywhere other than the OpenAI API

State the exact command, affected paths, and reversibility.

## Working Style

- Working MVP first. Build the main flow end-to-end before polishing anything.
- Follow the build-order priority in `PROJECT_BRIEF.md` strictly.
- Prefer simple, clear implementations over elaborate abstractions.
- Make low-risk assumptions and state them briefly; only stop to ask when ambiguity affects scope, cost, credentials, or the demo.
- Avoid ghost code, dead dependencies, speculative architecture, and unrelated refactors.
- Keep plans and reports concise. Report at milestone boundaries, not after every command.

## Engineering Standards

- TypeScript throughout. Shared types live in one contracts package/module; frontend, orchestrator, and agents all import from it.
- Deterministic application code controls the workflow. Agents provide bounded intelligence inside it and return typed structured outputs. Free-form prose is for human-facing explanation only, never for workflow control.
- Deterministic code also controls concurrency, retries, timeouts, and stage transitions. Use bounded parallel execution with `Promise.allSettled`; an LLM must never control process scheduling or failure semantics.
- Every agent result must validate against its schema before the pipeline consumes it. Reject and retry on invalid output; never parse prose with regex to recover.
- Reproductions are validated structured specifications, not raw shell strings. The same immutable reproduction artifact must be applied to disposable base, PR, and patched worktrees before causal classification.
- Small modules with clear responsibilities: orchestrator, worktree management, agent definitions, evidence store, dashboard, contracts.
- Use official, maintained libraries; verify usage against official docs (OpenAI Agents SDK, Playwright, direct Git CLI, Fastify, and the selected SQLite driver). Do not copy poorly understood code.
- Keep configuration centralized; secrets in `.env`, never in source or git.
- Explicit timeouts on all network calls and all spawned test/command processes.

## Demo Integrity (strict — never relax these)

- No mocked, faked, or pre-recorded agent results anywhere in the demo path. Every finding shown in the demo must come from a real pipeline run.
- Do not describe planned behavior as implemented — in code comments, README, or reports.
- Do not overstate completion or hide unresolved issues. Never claim a stage works without having run it.
- The verifier must be genuinely independent: it reruns reproductions itself and never trusts an investigator's conclusion as input truth.
- Findings without a reproduction are rejected, not reported. This rule is the product; do not weaken it to make output look richer.

## Reproducibility (judges will run this)

- Everything must work from a fresh clone by following README instructions alone: install, configure env, seed the demo repo, run the pipeline, open the dashboard.
- Provide the seeded demo repo and demo PR as part of the deliverable (fixture repo or setup script).
- Pin dependency versions. Test the fresh-clone path before submission and treat any failure as a release blocker.
- Sample `.env.example` with every required variable and a comment on where to get it.
- On Windows PowerShell, use the `.cmd` shims (`pnpm.cmd`, `npx.cmd`) because script execution policy may block the `.ps1` shims. Cross-platform Node process helpers must resolve the Windows command names explicitly; do not change the machine execution policy.

## Security Basics

- Validate all external input, including the target repo path and PR refs.
- Agent-executed commands run only inside their assigned worktree. Spawn approved executables with `shell: false`, validated argument arrays, path-containment checks, and an allowlist; never execute a model-produced command string.
- Keep credentials out of git; do not log secrets or full file contents by default.
- Do not send anything other than necessary code context to the OpenAI API.

## Testing Standards

- Test critical pipeline behavior: worktree isolation, evidence schema validation, three-way verdict classification logic, false-positive rejection path.
- Cover the main success path plus every causal verdict (`confirmed_regression`, `pre_existing_defect`, `rejected_unreproduced`, `resolved`, `patch_failed`, and `inconclusive`).
- Use fakes for model calls in default tests; live-model tests run separately.
- Keep tests proportional to a 3-day build. Document meaningful gaps in the README.

## Git Rules

- Local commits on feature branches are covered by standing approval; commit at meaningful checkpoints with clear messages.
- All pushes, merges to main, and PR/issue operations require exact approval.
- Never discard local changes without explicit approval.

## Reporting

After each milestone, one concise report: what was built, files changed, commands/tests run, what was verified working (with evidence), unexpected issues, known limitations, and the single next most useful step.

Report immediately if a meaningful command fails repeatedly, anything outside scope is touched, credentials may have been exposed, or the milestone can no longer be completed as planned.

## Completion Requirements

Before calling any milestone complete:

- run the relevant end-to-end flow, not just unit tests
- confirm the demo path still works from the dashboard
- confirm the fresh-clone instructions still hold if setup changed
- report limitations honestly

Before calling the project complete: full fresh-clone rehearsal, full seeded-PR pipeline run producing the complete evidence dashboard, and README accuracy check.
