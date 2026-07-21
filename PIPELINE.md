# Pipeline

This document explains what happens during a single proofgate run, from clicking
**Run proof gate** to the final release recommendation. It is the flow you watch
live in the dashboard.

The guiding rule: **a finding is never shown to a human until the same
reproduction has been executed against the base revision, the PR revision, and —
when a fix is proposed — an isolated patched revision.** Findings without a
reproduction are rejected, not reported.

## The two kinds of work

Every stage is either **deterministic control** (plain TypeScript that owns
scheduling, execution, and every decision) or **bounded agent reasoning**
(GPT-5.6 producing a schema-validated structured result and nothing else).

| Deterministic control owns | Agents (GPT-5.6) only do |
| --- | --- |
| Concurrency, retries, timeouts, stage transitions | Read a diff and propose where to investigate |
| Git worktree isolation (base / PR / patched) | Turn a hypothesis into a validated reproduction spec |
| Running Vitest and Playwright reproductions | Triage a scanner signal into a safe reproduction |
| Classifying the causal verdict | Propose a minimal candidate patch |
| Persisting evidence and streaming it to the UI | (never schedule, execute, or decide anything) |

An agent can *suggest*; it can never *act*. Deterministic code executes and
classifies.

## Stage-by-stage

```mermaid
flowchart TD
    A[Run initialized<br/>read PR diff, prepare base/PR worktrees] --> B[Change Mapper<br/>route investigation lanes]
    B --> C{Investigation — bounded parallel}
    C --> C1[Correctness Investigator x3]
    C --> C2[Security Investigator]
    C --> C3[Browser QA Investigator]
    C1 --> D[Evidence Tribunal<br/>run each reproduction on Base and PR]
    C2 --> D
    C3 --> D
    D --> E{Any confirmed regression?}
    E -->|yes| F[Patch Agent<br/>minimal fix in a disposable patched worktree]
    E -->|no| H
    F --> G[Independent Verifier<br/>re-run reproduction on Base/PR/Patched + regression suite]
    G --> H[Release recommendation<br/>+ local human decision gate]
```

1. **Run initialized.** Deterministic code reads the PR diff and prepares
   isolated `base` and `PR` git worktrees. Nothing an agent says can change what
   these worktrees contain.

2. **Change Mapper** (agent). Reads the diff and returns a typed list of bounded
   investigation lanes with the file each lane targets. It cannot patch and
   cannot execute anything.

3. **Investigation** (agents, bounded parallel via `Promise.allSettled`). Up to
   five investigators run concurrently and each returns one **validated
   reproduction spec** — an allowlisted runner, an argument array (never a shell
   string), a contained working directory, expected outcome, and a timeout:
   - three **Correctness Investigators** over different hypotheses,
   - one **Security Investigator** triaging a deterministic authorization-rule
     scanner signal,
   - one **Browser QA Investigator** returning a restricted, typed Playwright
     flow (allowlisted form-submit and text-assertion steps only).

4. **Evidence Tribunal** (deterministic). For each candidate, the *same immutable
   reproduction artifact* is materialized in the base and PR worktrees and run
   with `shell: false`. The execution status (`pass | fail | error | timeout`)
   and the causal verdict are recorded. This is where a plausible-but-wrong
   finding is rejected: if it does not fail on the PR, it is dropped.

5. **Patch Agent** (agent, confirmed findings only). Proposes a minimal,
   hash-bound full-file replacement, applied only in a **disposable patched
   worktree**. It never touches the contributor's branch.

6. **Independent Verifier** (deterministic + agent tool-call). Re-runs each
   reproduction across base, PR, **and** patched worktrees plus the broader
   regression suite. It receives no investigator conclusion as truth — it proves
   the result itself.

7. **Release recommendation + human gate.** The dashboard shows the final
   classification table and a local-only human decision (approve / acknowledge
   risk / reject). No branch is modified and nothing is pushed.

## Causal verdict matrix

The verdict is a pure function of execution statuses
(`packages/contracts/src/classification.ts`). Infrastructure failures are never
treated as evidence for or against a finding.

| Base | PR | Patched | Regression suite | Verdict |
| --- | --- | --- | --- | --- |
| pass | fail | not_run | — | `confirmed_regression` |
| pass | fail | pass | pass | `resolved` |
| pass | fail | pass | fail | `patch_failed` |
| pass | fail | fail | — | `patch_failed` |
| fail | fail | — | — | `pre_existing_defect` |
| pass or fail | pass | — | — | `rejected_unreproduced` |
| error/timeout in any required run | any | any | any | `inconclusive` |

The seeded demo PR is built to exercise every branch: a confirmed regression that
gets resolved, a pre-existing defect (so the contributor is not blamed), and a
tempting false positive the tribunal rejects.

## Reliability guarantees

The live path makes real GPT-5.6 calls with no mock fallback, so it is hardened
against imperfect model output without ever weakening the causal rules:

- **Schema validation.** Every agent result is parsed against its contract before
  the pipeline consumes it. Prose is never parsed with regex to recover a value.
- **Deterministic normalization.** Where a required field is already known
  deterministically (for example, the file a lane targets), it is guaranteed
  rather than trusted, so a harmless metadata omission cannot abort a run.
- **Self-repair retry.** If output still fails validation, the specific error is
  fed back and the agent is asked to correct it, instead of blindly repeating.
- **Bounded execution.** Reproductions run with a minimal environment, fixed
  arguments, explicit timeouts, path-containment checks, and no model-produced
  shell command. Model-authored reproduction files never modify product behavior
  and are discarded after the run.

See `ARCHITECTURE.md` for how these stages map onto modules, and
`PROJECT_BRIEF.md` for the milestone history and product rationale.
