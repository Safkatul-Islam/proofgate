# Project Brief

## Project

**Working name:** proofgate (rename later; keep the name in one config constant)
**Goal:** An autonomous, multi-agent release gate that converts PR review findings into causally verified evidence and safe, human-approved patches.
**Event:** OpenAI Build Week — Developer Tools track. Deadline: Tuesday, July 21, 5:00 PM PT.

One-line pitch: **proof-carrying pull requests.** Specialized agents must reproduce, fix, and independently verify every finding before humans see it. Findings without reproduction are rejected, not reported.

## The Signature Capability: Three-Way Causal Verification

For every alleged regression, run the same reproduction against three isolated git worktrees:

1. **Base branch** — behavior before the PR
2. **PR branch** — behavior introduced by the contributor
3. **Patched branch** — behavior after the agent's fix

Classification is deliberately split into execution status and causal verdict. A timeout or broken environment is never treated as evidence that a finding is true or false.

**Execution status:** `pass | fail | error | timeout | not_run`

Classification matrix (this is the product's core logic and the demo's money shot):

| Causal verdict | Base | PR | Patched | Meaning |
|---|---|---|---|---|
| `confirmed_regression` | pass | fail | not_run | The PR introduced a reproducible failure; no patch has been accepted yet. |
| `pre_existing_defect` | fail | fail | not_run | The defect already exists on base and is not blamed on the contributor. |
| `rejected_unreproduced` | any conclusive result | pass | not_run | The candidate cannot produce the alleged failure on the PR and is rejected. |
| `resolved` | pass | fail | pass | The same reproduction passes after the patch and the full regression suite is green. |
| `patch_failed` | pass | fail | fail | The patch ran conclusively but did not resolve the failure, or the broader regression suite failed. |
| `inconclusive` | error/timeout in any required run | any | any | Infrastructure or reproduction failure prevents a causal claim. |

## MVP Success Criteria

One seeded PR moves through this entire real workflow, live, with no mocked results:

1. Repository and PR are loaded; base and PR worktrees are checked out.
2. Change Mapper analyzes the diff and routes investigators.
3. At least three mapper-generated investigation tasks run concurrently. During the first P0 slice these may be separate Correctness Investigator instances over different hypotheses; Security and Browser QA replace lanes as their stages land.
4. A PR-introduced regression is reproduced (failing test on PR, passing on base).
5. A pre-existing defect is correctly distinguished from the regression.
6. One plausible false positive is rejected by the tribunal/verifier.
7. Patch Agent creates a minimal fix on a separate branch from confirmed findings only.
8. Independent Verifier reruns the reproduction across base/PR/patched and runs the regression suite.
9. Dashboard displays live agent activity and the evidence timeline.
10. A final report (GitHub Check or exportable release report) communicates the recommendation: safe to merge / merge with acknowledged risk / blocked.
11. Candidate patches may be generated automatically only in disposable worktrees. Human approval gates exporting or pushing a fix, modifying the contributor's branch, and every merge.

## Build-Order Priority (strict)

Build stages in this order. Do not start a stage until the previous is demonstrably working end-to-end. The fixture is a prerequisite, not a later feature.

1. **P0A — Repository + fixture foundation:** initialize the main git repository; track a plain `fixtures/demo-template` directory; copy it into an ignored runtime directory; initialize that copy as the seeded demo git repository with deterministic base and PR refs.
2. **P0B — Causal core:** worktree manager (base/PR/patched), structured reproduction runner with timeouts, execution-status and verdict classification logic, evidence store (SQLite). Prove it with a scripted non-agent reproduction first.
3. **P0C — Core agents:** Change Mapper → bounded parallel Correctness Investigator tasks → Patch Agent → Independent Verifier via OpenAI Agents SDK, GPT-5.6, and typed structured outputs. False-positive rejection is included.
4. **P0D — Evidence dashboard:** React/Vite + SSE live view of agent activity, evidence timeline, classification table, and human approval action.
5. **P1 — Security Investigator:** stable local scanner/test evidence + GPT-5.6 triage into the same evidence contract. Registry advisories are advisory candidates only and are never load-bearing demo evidence.
6. **P2 — Browser QA Investigator:** Playwright reproduction of an impacted user flow with screenshot evidence.
7. **P2 — GitHub Checks integration** (manual trigger remains the primary demo path).
8. **P3 — Documentation Agent and Release Arbiter polish** (fold arbiter into report generation if time is short).

If time runs out, a finished P0–P1 is a complete, submittable product. P2–P3 are additive, never load-bearing.

## Tech Stack

- TypeScript monorepo (pnpm workspaces): `packages/contracts`, `packages/orchestrator`, `apps/dashboard`, and a tracked plain fixture template at `fixtures/demo-template` that is copied into the ignored runtime demo repository.
- Node orchestrator/worker: direct `git` CLI calls through `child_process.spawn`/`execFile` with `shell: false`; process running; Fastify API and SSE event stream. Do not add `simple-git`.
- OpenAI Agents SDK (JS) with code-controlled orchestration: bounded specialists run through `Promise.allSettled`; deterministic code owns routing, retries, timeouts, and stage transitions. Do not use unconstrained handoffs to control the pipeline.
- GPT-5.6 via the Responses API; Zod-backed structured outputs for every agent result.
- Playwright for browser reproduction (P2)
- Deterministic tools: Vitest, `tsc`, and ESLint. `pnpm audit` output may create advisory candidates but cannot establish a demo finding without stable reproduction.
- `better-sqlite3` for run state, findings, events, and evidence metadata. Verify installation against the pinned Node version before building on it; do not introduce an ORM.
- React + Vite dashboard, server-sent events (no WebSocket complexity)
- GitHub App / Checks API through Octokit only at P2; primary trigger is manual PR selection.
- OpenAI Agents SDK tracing is enabled for the public seeded fixture and configurable by environment. Disable it by default for arbitrary private repositories and never put raw full-file contents in custom trace metadata.

These choices are the default dependency approval set. Pin exact versions in the lockfile. Replace a component only when a verified blocker prevents the current MVP stage and the milestone plan is amended first.

## Agent Boundaries

Deterministic orchestrator code controls the workflow; agents are bounded intelligence inside it. Every agent returns a typed structured result validated against the contracts package.

- **Change Mapper:** returns affected components, likely user journeys, recommended investigators. Cannot patch.
- **Correctness Investigator:** constructs testable regression hypotheses and writes reproduction tests. Reports hypotheses plus validated `ReproductionSpec` objects only; never returns an executable shell string.
- **Security Investigator (P1):** triages deterministic scanner output; must provide safe, reproducible evidence; authorized repos only.
- **Browser QA Investigator (P2):** describes and executes impacted user flows via Playwright.
- **Evidence Tribunal (deterministic + model-assisted):** reruns reproductions on base and PR; only confirmed findings pass through.
- **Patch Agent:** receives only tribunal-confirmed findings; minimal changes on an isolated patch branch; never modifies the original PR.
- **Independent Verifier:** receives no investigator conclusions as truth; independently reruns reproduction across all three worktrees plus the regression suite; rejects unsupported claims.
- **Release Arbiter (P3 or fold into reporting):** converts verified results into safe-to-merge / merge-with-risk / blocked.

## Evidence Contract

Every finding carries:

- claim and category (correctness / security / runtime)
- severity and confidence
- affected files
- immutable `ReproductionSpec` or typed browser-flow specification
- base-branch result, PR-branch result, patched-branch result
- evidence artifacts (logs, test output, screenshots)
- causal verdict (`confirmed_regression`, `pre_existing_defect`, `rejected_unreproduced`, `resolved`, `patch_failed`, or `inconclusive`)
- patch commit reference when applicable
- remaining uncertainty
- final verdict

This contract is the backbone of the store, the dashboard, the report, and the demo. All components import it from `contracts`.

### ReproductionSpec

An investigator never supplies a shell command. It returns a schema-validated reproduction artifact containing:

- an allowlisted runner identifier (for example `vitest`, `pnpm_script`, `tsc`, `eslint`, or `playwright`)
- an argument array, never a command string
- a repository-relative working directory that passes path-containment validation
- an optional test-only patch/artifact to apply identically to disposable base, PR, and patched worktrees
- expected outcome, timeout, and an allowlisted environment overlay

The deterministic tribunal materializes the same immutable reproduction artifact in each worktree, runs the approved executable with `shell: false`, and records `pass`, `fail`, `error`, or `timeout`. Reproduction files never modify product behavior and are discarded after the run. The Patch Agent changes product code separately.

## Seeded Demo Repo + Demo PR (deliverable, not an afterthought)

A small but realistic TypeScript web app (e.g., an invoice/cart calculator with a simple UI) with a fast test suite (< 30s), plus one demo PR containing:

1. One PR-introduced logic regression (e.g., discount rounding bug)
2. One browser-visible failure (P2; e.g., broken form submit)
3. One stable, local, safely reproducible security issue (P1; for example a missing authorization check or unsafe input-handling path). Do not make a changing registry advisory or intentionally vulnerable dependency load-bearing demo evidence.
4. One pre-existing defect on base (proves the system doesn't blame the contributor)
5. One tempting but incorrect finding surface (plausible-looking code that is actually correct — the false positive the verifier must reject)

Ship as a fixture repo with a setup script that creates the branches/PR locally.

## Configuration

`.env` (with `.env.example`): OpenAI API key and model id, target repo path, demo PR ref, worktree root, per-command timeout, max concurrent investigators, SQLite path, and tracing toggle. No secrets in source or git. The OpenAI key is not needed for P0A–P0B and is introduced only when P0C begins.

## Testing Priorities

- execution-status handling and causal verdict matrix, including `patch_failed` and `inconclusive`
- worktree isolation (writes in one never appear in another)
- evidence schema validation and rejection of malformed agent output
- false-positive rejection path
- reproduction runner timeout behavior
- end-to-end seeded-PR run (live-model, run separately)

Fakes for model calls in default tests.

## Guardrails

- No mocked agent results in the demo path — ever.
- Findings without reproduction are rejected, not reported.
- Verifier independence is absolute.
- Candidate patch generation is allowed only in a disposable isolated worktree. Human approval is required before export, push, contributor-branch modification, or merge.
- Agent commands execute only inside their assigned worktree, from an allowlist.
- Never fabricate evidence, citations, or test results.
- All spawned processes have timeouts.

## Out of Scope for v1

Multi-language support, Kubernetes/cloud infra, automatic merging, conversational chatbot UI, org analytics, persistent agent memory, agent trust scores, autonomous deployment, elaborate docs generation, auth/multi-tenancy, deployment hardening.

## Submission Requirements (hard checklist)

- Working project using Codex + GPT-5.6, Developer Tools track
- < 3-min public YouTube demo video; audio must cover how Codex AND GPT-5.6 were used
- Repo public (with license) or shared with testing@devpost.com and build-week-event@openai.com
- README: setup from fresh clone, sample/seeded data, run instructions, "How Codex and GPT-5.6 were used" section highlighting where Codex accelerated the work and where key decisions were made
- Codex `/feedback` session ID from the session where core functionality was built — capture this early, do not leave it to the end

## Judge Access / Hosted Demo

The submission guidelines ask dev-tool entries to give judges a way to test without rebuilding from scratch. Serve this in cost order — do not let hosting jeopardize the endgame:

1. **Required:** flawless fresh-clone local path. Installation is explicit and frozen, followed by one demo command that seeds the runtime fixture repo + PR, runs the pipeline, and prints/opens the dashboard URL:
   - Windows PowerShell: `pnpm.cmd install --frozen-lockfile`, then `pnpm.cmd demo`
   - macOS/Linux: `pnpm install --frozen-lockfile`, then `pnpm demo`
   Cross-platform Node helpers resolve `pnpm.cmd` on Windows; never require a PowerShell execution-policy change.
2. **Required:** demo video and README (these outrank any hosted instance).
3. **Cheap middle option:** a linked recording of a full dashboard run, referenced from the README next to the demo command.
4. **Only if 1–3 are done by Monday night:** an allowlisted hosted demo instance. Never debug deployment in the final hours; the local one-command path is the fallback of record.

## Definition of Done for v1

- Full seeded-PR pipeline run completes live with all P0–P1 finding types classified correctly, including the rejected false positive
- Dashboard shows the run in real time and the final classification table
- Fresh-clone rehearsal passes using only the README
- Demo video recorded from a real run
- Known limitations documented

A working, understandable, honest MVP — not a production platform.
