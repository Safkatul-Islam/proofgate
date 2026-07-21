# Architecture

proofgate is a TypeScript pnpm monorepo. One principle shapes every module:
**deterministic application code owns the workflow; GPT-5.6 agents are bounded
intelligence inside it and only ever return schema-validated structured output.**
The model reasons; the harness decides and executes.

For what actually happens during a run, see `PIPELINE.md`. This document covers
how the system is put together.

## Workspace layout

```
packages/contracts     Shared Zod schemas + types. The single source of truth,
                       imported by the orchestrator, the agents, and the UI.
packages/orchestrator  Deterministic control plane: git worktrees, reproduction
                       runners, agent gateway, evidence store, Fastify + SSE.
apps/dashboard         React + Vite evidence dashboard (read-only over REST/SSE).
tools/                 Cross-platform Node helpers: seed the fixture, run the
                       demo, verify the fixture, install the browser runtime.
fixtures/demo-template Tracked plain source for the seeded demo repo + demo PR.
                       Copied into an ignored runtime repo; never a live repo.
.proofgate/            Runtime-only, git-ignored: seeded repo, worktrees, the
                       SQLite evidence store, screenshots, browser runtime.
```

## The intelligence / control boundary

```mermaid
flowchart LR
    subgraph Agents["Bounded reasoning — GPT-5.6 via OpenAI Agents SDK"]
      CM[Change Mapper]
      CI[Correctness Investigators]
      SI[Security Investigator]
      BI[Browser QA Investigator]
      PA[Patch Agent]
      VF[Independent Verifier]
    end

    subgraph Control["Deterministic control plane — packages/orchestrator"]
      GW[Agent gateway<br/>schema validate · normalize · self-repair · timeout]
      WT[Worktree manager<br/>base / PR / patched]
      RN[Runners<br/>Vitest · Playwright]
      CL[Classifier<br/>causal verdict]
      ST[Evidence store<br/>SQLite]
      SV[Fastify server<br/>REST + SSE]
    end

    subgraph Contracts["packages/contracts — shared Zod schemas"]
      SC[(types)]
    end

    Agents <--> GW
    GW --> WT --> RN --> CL --> ST --> SV
    SV --> UI[apps/dashboard]
    Contracts -. imported by .-> Agents
    Contracts -. imported by .-> Control
    Contracts -. imported by .-> UI
```

Every arrow into an agent is a validated request; every arrow out is a validated
result. An agent never holds a file handle, spawns a process, or advances a
stage. Those are exclusively deterministic operations.

## Orchestrator modules (`packages/orchestrator/src`)

| Directory | Responsibility |
| --- | --- |
| `agents/` | `openai-agent-gateway.ts` wraps the OpenAI Agents SDK: builds the typed request, runs the agent, parses against the schema, normalizes deterministic fields, retries with self-repair feedback, enforces timeouts. `prompts.ts` holds the bounded instructions; `repository-tools.ts` exposes read-only repo access. |
| `git/` | `worktree-manager.ts` creates and disposes isolated base/PR/patched worktrees via the Git CLI (`spawn`, `shell: false`); `patch-worktree.ts` applies a candidate patch only in the disposable worktree. |
| `runner/` | `vitest-runner.ts` and `playwright-runner.ts` execute an immutable reproduction spec with a minimal environment, fixed arguments, and explicit timeouts; the browser runner captures a screenshot per revision. |
| `pipeline/` | Orchestrates the run (`agentic-demo.ts`) and the non-agent scripted proof (`scripted-causal-demo.ts`); `*-output-policy.ts` files hold the per-lane validators and normalizers. |
| `security/`, `browser/` | Deterministic local scanners that produce the authorization and browser-impact leads investigators triage. |
| `store/` | `evidence-store.ts` — append-only run state, findings, events, and evidence metadata in SQLite (`better-sqlite3`, no ORM). |
| `server/` | Fastify app serving redacted REST responses and an append-only SSE event stream; `demo-run-coordinator.ts` enforces one active local run. |
| `runtime/`, `process/`, `patch/`, `context/`, `config/` | Path-containment and identifier policies, bounded process execution, patch application, repository context extraction, and centralized configuration. |
| `cli/` | Entry points: `run-agentic-demo.ts` (live pipeline, headless), `run-causal-demo.ts` (deterministic proof), `serve-dashboard.ts` (build + serve). |

## Data flow

1. `tools/seed-demo.ts` copies `fixtures/demo-template` into `.proofgate/demo-repo`
   and creates stable `main` and `demo/pr` refs — a real local git repository.
2. A run creates isolated worktrees, drives the agents through the gateway, and
   executes every reproduction deterministically.
3. Findings, execution results, verdicts, patches, and events are written to the
   SQLite evidence store as they happen.
4. The Fastify server exposes that store as redacted, schema-validated REST
   responses plus a live SSE stream. The dashboard is a read-only consumer — it
   renders evidence, it does not produce it.

## Safety boundaries

- **No model-produced commands.** Only allowlisted executables run, with
  validated argument arrays, `shell: false`, and path-containment checks.
- **Worktree isolation.** Agent-driven work happens only inside its assigned
  disposable worktree; writes in one never appear in another.
- **No contributor mutation.** Patches live in a throwaway worktree. Human
  approval is required before any export, push, or merge — none of which the demo
  performs. The server accepts loopback traffic only.
- **Secrets stay out of git.** Configuration is centralized; the OpenAI key lives
  in `.env`. Full file contents are not placed in trace metadata by default.
- **Everything is timed out.** Every network call and every spawned process has an
  explicit timeout, so a hang is recorded as `inconclusive`, never as a verdict.

## Technology choices

TypeScript throughout · OpenAI Agents SDK + GPT-5.6 (Responses API) · Zod
structured outputs · direct Git CLI · Vitest and Playwright reproductions ·
`better-sqlite3` · Fastify + Server-Sent Events · React + Vite. Dependency
versions are pinned in the lockfile; `AGENTS.md` records the engineering and
demo-integrity rules the build followed.
