import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  ExecutionResultSchema,
  classifyCausalVerdict,
  recommendRelease,
  validateReproductionSpec,
  type AgentRole,
  type AgentRunRecord,
  type BrowserInvestigatorResult,
  type BrowserSignal,
  type ChangeMap,
  type ExecutionResult,
  type FindingEvidence,
  type InvestigationTask,
  type InvestigatorResult,
  type SecuritySignal,
  type RevisionRole,
  type ValidatedReproduction,
} from '@proofgate/contracts'
import { z } from 'zod'
import {
  DEMO_BASE_REF,
  DEMO_MANIFEST_PATH,
  DEMO_PR_REF,
  DEMO_REPOSITORY_ROOT,
  EVIDENCE_DATABASE_PATH,
  PROJECT_NAME,
  P0C_SUPPORT_FILES,
  P2_BROWSER_SUPPORT_FILES,
  PLAYWRIGHT_BROWSERS_PATH,
  RUNTIME_ROOT,
  VITE_CLI_PATH,
  VITEST_CLI_PATH,
} from '../../../../project.config.ts'
import { seedDemoRepository } from '../../../../tools/seed-demo.ts'
import type { AgentGateway, AgentCallResult } from '../agents/types.ts'
import { PROMPT_VERSIONS } from '../agents/prompts.ts'
import { buildPullRequestContext } from '../context/repository-context.ts'
import { WorktreeManager, type WorktreeSet } from '../git/worktree-manager.ts'
import { applyModelPatch } from '../patch/model-patch-applier.ts'
import { VitestReproductionRunner } from '../runner/vitest-runner.ts'
import { PlaywrightReproductionRunner } from '../runner/playwright-runner.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'
import { EvidenceStore, type StoredRunReport } from '../store/evidence-store.ts'
import {
  assertValidP0CChangeMap,
  assertValidP0CInvestigatorResult,
} from './p0c-output-policy.ts'
import { assertValidP1SecurityResult } from './p1-security-output-policy.ts'
import { scanSecurityChanges } from '../security/local-security-scanner.ts'
import { scanBrowserChanges } from '../browser/local-browser-scanner.ts'
import { assertValidP2BrowserResult } from './p2-browser-output-policy.ts'

const ManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  projectName: z.literal(PROJECT_NAME),
  repositoryPath: z.literal('.proofgate/demo-repo'),
  baseRef: z.literal(DEMO_BASE_REF),
  prRef: z.literal(DEMO_PR_REF),
  baseSha: z.string().regex(/^[0-9a-f]{40}$/),
  prSha: z.string().regex(/^[0-9a-f]{40}$/),
  changedFiles: z.array(z.string()).min(1),
})

const RunIdSchema = z.string().regex(
  /^run-[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
)

interface CandidateFinding {
  readonly reproduction: ValidatedReproduction
  readonly task: InvestigationTask | null
  readonly isRefinement: boolean
  finding: FindingEvidence
}

function toSecurityReproduction(
  signal: SecuritySignal,
  result: InvestigatorResult,
): ValidatedReproduction {
  assertValidP1SecurityResult(signal, result)
  const artifactPath = `.proofgate-reproductions/${result.reproduction.id}.test.ts`
  return validateReproductionSpec({
    id: result.reproduction.id,
    claim: result.reproduction.claim,
    category: 'security',
    affectedFiles: result.reproduction.affectedFiles,
    runner: 'vitest',
    args: ['run', artifactPath],
    cwd: '.',
    files: [{ path: artifactPath, content: result.reproduction.testContent }],
    expectedOutcome: 'pass',
    timeoutMs: 10_000,
    env: { CI: 'true', NO_COLOR: '1', TZ: 'UTC' },
  })
}

function toBrowserReproduction(
  signal: BrowserSignal,
  result: BrowserInvestigatorResult,
): ValidatedReproduction {
  assertValidP2BrowserResult(signal, result)
  return validateReproductionSpec({
    id: result.reproduction.id,
    claim: result.reproduction.claim,
    category: 'runtime',
    affectedFiles: result.reproduction.affectedFiles,
    runner: 'playwright',
    cwd: '.',
    steps: result.reproduction.steps,
    expectedOutcome: 'pass',
    timeoutMs: 15_000,
    env: { CI: 'true', NO_COLOR: '1', TZ: 'UTC' },
  })
}

export interface AgenticDemoOptions {
  readonly gateway: AgentGateway
  readonly model: string
  readonly maxConcurrentInvestigators: number
  readonly databasePath?: string
  readonly runId?: string
}

export interface AgenticDemoResult {
  readonly reportPath: string
  readonly databasePath: string
  readonly report: StoredRunReport
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function executionFromSettled(
  outcome: PromiseSettledResult<ExecutionResult>,
  reproductionHash: string,
  revision: RevisionRole,
): ExecutionResult {
  if (outcome.status === 'fulfilled') {
    return outcome.value
  }

  const timestamp = new Date().toISOString()
  return ExecutionResultSchema.parse({
    reproductionHash,
    revision,
    status: 'error',
    exitCode: null,
    durationMs: 0,
    startedAt: timestamp,
    finishedAt: timestamp,
    stdout: '',
    stderr: outcome.reason instanceof Error ? outcome.reason.message : 'Unknown runner error',
    reportPath: null,
    totalTests: null,
    failedTests: null,
  })
}

function toReproduction(
  task: InvestigationTask,
  result: InvestigatorResult,
): ValidatedReproduction {
  assertValidP0CInvestigatorResult(task, result)
  const artifactPath = `.proofgate-reproductions/${result.reproduction.id}.test.ts`
  return validateReproductionSpec({
    id: result.reproduction.id,
    claim: result.reproduction.claim,
    category: 'correctness',
    affectedFiles: result.reproduction.affectedFiles,
    runner: 'vitest',
    args: ['run', artifactPath],
    cwd: '.',
    files: [{ path: artifactPath, content: result.reproduction.testContent }],
    expectedOutcome: 'pass',
    timeoutMs: 10_000,
    env: { CI: 'true', NO_COLOR: '1', TZ: 'UTC' },
  })
}

interface StartedAgentRun {
  readonly id: string
  readonly startedAt: string
  readonly label: string
}

function agentRecord<T>(
  id: string,
  startedAt: string,
  runId: string,
  role: AgentRole,
  taskId: string | null,
  result: AgentCallResult<T>,
): AgentRunRecord {
  return {
    id,
    runId,
    role,
    taskId,
    status: 'completed',
    model: result.model,
    promptVersion: result.promptVersion,
    inputDigest: result.inputDigest,
    output: result.output,
    usage: result.usage,
    retryCount: result.retryCount,
    error: null,
    startedAt,
    finishedAt: result.finishedAt,
  }
}

function failedAgentRecord(options: {
  readonly id: string
  readonly runId: string
  readonly role: AgentRole
  readonly taskId: string | null
  readonly model: string
  readonly promptVersion: string
  readonly startedAt: string
  readonly error: unknown
}): AgentRunRecord {
  const finishedAt = new Date().toISOString()
  return {
    id: options.id,
    runId: options.runId,
    role: options.role,
    taskId: options.taskId,
    status: 'failed',
    model: options.model,
    promptVersion: options.promptVersion,
    inputDigest: digest({ role: options.role, taskId: options.taskId }),
    output: null,
    usage: null,
    retryCount: 1,
    error: options.error instanceof Error ? options.error.message : 'Unknown agent error',
    startedAt: options.startedAt,
    finishedAt,
  }
}

function startAgentRun(options: {
  readonly store: EvidenceStore
  readonly runId: string
  readonly role: AgentRole
  readonly taskId: string | null
  readonly model: string
  readonly promptVersion: string
  readonly label: string
}): StartedAgentRun {
  const started = {
    id: randomUUID(),
    startedAt: new Date().toISOString(),
    label: options.label,
  }
  options.store.recordAgentRun({
    id: started.id,
    runId: options.runId,
    role: options.role,
    taskId: options.taskId,
    status: 'running',
    model: options.model,
    promptVersion: options.promptVersion,
    inputDigest: digest({ role: options.role, taskId: options.taskId }),
    output: null,
    usage: null,
    retryCount: 0,
    error: null,
    startedAt: started.startedAt,
    finishedAt: null,
  })
  options.store.appendEvent(options.runId, 'agent.started', {
    agentRunId: started.id,
    role: options.role,
    taskId: options.taskId,
    label: options.label,
  })
  return started
}

function completeAgentRun<T>(options: {
  readonly store: EvidenceStore
  readonly runId: string
  readonly role: AgentRole
  readonly taskId: string | null
  readonly started: StartedAgentRun
  readonly result: AgentCallResult<T>
}): void {
  options.store.recordAgentRun(agentRecord(
    options.started.id,
    options.started.startedAt,
    options.runId,
    options.role,
    options.taskId,
    options.result,
  ))
  options.store.appendEvent(options.runId, 'agent.completed', {
    agentRunId: options.started.id,
    role: options.role,
    taskId: options.taskId,
    label: options.started.label,
    durationMs: Math.max(
      0,
      Date.parse(options.result.finishedAt) - Date.parse(options.started.startedAt),
    ),
    retryCount: options.result.retryCount,
  })
}

function failAgentRun(options: {
  readonly store: EvidenceStore
  readonly runId: string
  readonly role: AgentRole
  readonly taskId: string | null
  readonly model: string
  readonly promptVersion: string
  readonly started: StartedAgentRun
  readonly error: unknown
}): void {
  const record = failedAgentRecord({
    id: options.started.id,
    runId: options.runId,
    role: options.role,
    taskId: options.taskId,
    model: options.model,
    promptVersion: options.promptVersion,
    startedAt: options.started.startedAt,
    error: options.error,
  })
  options.store.recordAgentRun(record)
  options.store.appendEvent(options.runId, 'agent.failed', {
    agentRunId: options.started.id,
    role: options.role,
    taskId: options.taskId,
    label: options.started.label,
    message: (record.error ?? 'Unknown agent error').slice(0, 500),
  })
}

function appendExecutionEvent(
  store: EvidenceStore,
  runId: string,
  findingId: string,
  execution: ExecutionResult,
): void {
  store.appendEvent(runId, 'execution.completed', {
    findingId,
    reproductionHash: execution.reproductionHash,
    revision: execution.revision,
    status: execution.status,
    durationMs: execution.durationMs,
    totalTests: execution.totalTests,
    failedTests: execution.failedTests,
  })
}

async function classifyCandidate(options: {
  readonly candidate: CandidateFinding
  readonly vitestRunner: VitestReproductionRunner
  readonly browserRunner: PlaywrightReproductionRunner
  readonly store: EvidenceStore
  readonly runId: string
  readonly baseRoot: string
  readonly prRoot: string
}): Promise<void> {
  const [baseOutcome, prOutcome] = await Promise.allSettled([
    runCandidateReproduction(options, 'base', options.baseRoot),
    runCandidateReproduction(options, 'pr', options.prRoot),
  ])
  const base = executionFromSettled(
    baseOutcome,
    options.candidate.reproduction.hash,
    'base',
  )
  const pr = executionFromSettled(
    prOutcome,
    options.candidate.reproduction.hash,
    'pr',
  )
  options.store.recordExecution(options.runId, base)
  appendExecutionEvent(options.store, options.runId, options.candidate.finding.id, base)
  options.store.recordExecution(options.runId, pr)
  appendExecutionEvent(options.store, options.runId, options.candidate.finding.id, pr)
  const verdict = classifyCausalVerdict({ base: base.status, pr: pr.status })
  options.candidate.finding = {
    ...options.candidate.finding,
    baseStatus: base.status,
    prStatus: pr.status,
    verdict,
    remainingUncertainty: uncertaintyFor(verdict),
  }
  options.store.recordFinding(options.candidate.finding)
  options.store.appendEvent(options.runId, 'finding.classified', {
    findingId: options.candidate.finding.id,
    verdict,
  })
}

async function runCandidateReproduction(
  options: {
    readonly candidate: CandidateFinding
    readonly vitestRunner: VitestReproductionRunner
    readonly browserRunner: PlaywrightReproductionRunner
  },
  revision: RevisionRole,
  worktreeRoot: string,
): Promise<ExecutionResult> {
  return options.candidate.reproduction.spec.runner === 'playwright'
    ? await options.browserRunner.runReproduction(
        options.candidate.reproduction,
        revision,
        worktreeRoot,
      )
    : await options.vitestRunner.runReproduction(
        options.candidate.reproduction,
        revision,
        worktreeRoot,
      )
}

async function runInvestigators(options: {
  readonly tasks: readonly InvestigationTask[]
  readonly concurrency: number
  readonly operation: (task: InvestigationTask) => ReturnType<AgentGateway['investigate']>
}): Promise<readonly PromiseSettledResult<Awaited<ReturnType<AgentGateway['investigate']>>>[]> {
  const outcomes: PromiseSettledResult<Awaited<ReturnType<AgentGateway['investigate']>>>[] = []
  for (let index = 0; index < options.tasks.length; index += options.concurrency) {
    const batch = options.tasks.slice(index, index + options.concurrency)
    outcomes.push(...await Promise.allSettled(batch.map(options.operation)))
  }
  return outcomes
}

function uncertaintyFor(verdict: FindingEvidence['verdict']): string {
  switch (verdict) {
    case 'pre_existing_defect':
      return 'The reproduction fails on base, so this behavior predates the pull request.'
    case 'rejected_unreproduced':
      return 'The pull-request revision passed the exact reproduction.'
    case 'resolved':
      return 'The immutable reproduction and the existing regression suite passed after patching.'
    case 'patch_failed':
      return 'The candidate patch did not satisfy all deterministic verification gates.'
    case 'inconclusive':
      return 'An agent, reproduction, or verification step did not produce conclusive evidence.'
    default:
      return 'The pull request introduced the reproduced behavior and still requires verification.'
  }
}

function releaseSummary(recommendation: 'safe_to_merge' | 'merge_with_acknowledged_risk' | 'blocked'): string {
  if (recommendation === 'safe_to_merge') {
    return 'All reported regressions are resolved and no pre-existing defect requires acknowledgement.'
  }
  if (recommendation === 'merge_with_acknowledged_risk') {
    return 'All PR regressions are resolved; a pre-existing defect remains for explicit acknowledgement.'
  }
  return 'At least one finding remains confirmed, failed to patch, or is inconclusive.'
}

export async function runAgenticDemo(options: AgenticDemoOptions): Promise<AgenticDemoResult> {
  await seedDemoRepository()
  const manifest = ManifestSchema.parse(JSON.parse(await readFile(DEMO_MANIFEST_PATH, 'utf8')))
  const databasePath = assertContainedPath(
    RUNTIME_ROOT,
    options.databasePath ?? EVIDENCE_DATABASE_PATH,
    { allowRoot: false },
  )
  await mkdir(dirname(databasePath), { recursive: true })
  const runId = RunIdSchema.parse(options.runId ?? `run-${randomUUID()}`)
  const worktreeManager = new WorktreeManager()
  let worktrees: WorktreeSet | undefined
  let store: EvidenceStore | undefined
  let runCreated = false
  let disposed = false

  try {
    worktrees = await worktreeManager.create({
      repositoryRoot: DEMO_REPOSITORY_ROOT,
      runtimeRoot: RUNTIME_ROOT,
      runId,
      baseRef: manifest.baseRef,
      prRef: manifest.prRef,
    })
    const evidenceRoot = assertContainedPath(worktrees.runRoot, resolve(worktrees.runRoot, 'evidence'))
    await mkdir(evidenceRoot, { recursive: true })
    store = new EvidenceStore(databasePath)
    store.createRun({
      id: runId,
      projectName: PROJECT_NAME,
      repositoryPath: manifest.repositoryPath,
      baseSha: worktrees.baseSha,
      prSha: worktrees.prSha,
      patchedSha: null,
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
    })
    runCreated = true
    store.appendEvent(runId, 'run.started', {
      baseSha: worktrees.baseSha,
      prSha: worktrees.prSha,
      mode: 'live-agents',
    })
    store.appendEvent(runId, 'stage.started', {
      stage: 'context',
      label: 'Reading the pull request context',
    })

    const context = await buildPullRequestContext({
      repositoryRoot: DEMO_REPOSITORY_ROOT,
      prWorktreeRoot: worktrees.pr,
      baseSha: worktrees.baseSha,
      prSha: worktrees.prSha,
      changedFiles: manifest.changedFiles,
      supportFiles: [...P0C_SUPPORT_FILES, ...P2_BROWSER_SUPPORT_FILES],
    })
    store.appendEvent(runId, 'stage.completed', {
      stage: 'context',
      label: 'Pull request context ready',
    })
    const vitestRunner = new VitestReproductionRunner(VITEST_CLI_PATH, evidenceRoot)
    const browserRunner = new PlaywrightReproductionRunner({
      viteCliPath: VITE_CLI_PATH,
      evidenceRoot,
      browsersPath: PLAYWRIGHT_BROWSERS_PATH,
    })

    await options.gateway.withWorkflowTrace(runId, async () => {
      store!.appendEvent(runId, 'stage.started', {
        stage: 'investigation',
        label: 'Mapping changes and testing hypotheses',
      })
      const mapperStarted = startAgentRun({
        store: store!,
        runId,
        role: 'change_mapper',
        taskId: null,
        model: options.model,
        promptVersion: PROMPT_VERSIONS.changeMapper,
        label: 'Change Mapper',
      })
      let mapperResult: AgentCallResult<ChangeMap>
      try {
        mapperResult = await options.gateway.mapChanges({
          runId,
          context,
          prWorktreeRoot: worktrees!.pr,
        })
        assertValidP0CChangeMap(mapperResult.output, new Set(context.changedFiles))
        completeAgentRun({
          store: store!,
          runId,
          role: 'change_mapper',
          taskId: null,
          started: mapperStarted,
          result: mapperResult,
        })
      } catch (error) {
        failAgentRun({
          store: store!,
          runId,
          role: 'change_mapper',
          taskId: null,
          model: options.model,
          promptVersion: PROMPT_VERSIONS.changeMapper,
          started: mapperStarted,
          error,
        })
        throw error
      }
      store!.appendEvent(runId, 'change_map.completed', {
        taskCount: mapperResult.output.investigationTasks.length,
      })

      const tasks = mapperResult.output.investigationTasks
      const securitySignals = scanSecurityChanges(context)
      if (securitySignals.length !== 1) {
        throw new Error(`Seeded P1 run expected one local security signal, received ${securitySignals.length}`)
      }
      store!.appendEvent(runId, 'security.scan.completed', {
        signalCount: securitySignals.length,
        ruleIds: securitySignals.map((signal) => signal.ruleId),
      })
      const browserSignals = scanBrowserChanges(context)
      if (browserSignals.length !== 1) {
        throw new Error(`Seeded P2 run expected one local browser signal, received ${browserSignals.length}`)
      }
      store!.appendEvent(runId, 'browser.scan.completed', {
        signalCount: browserSignals.length,
        ruleIds: browserSignals.map((signal) => signal.ruleId),
      })
      const investigatorStarts = new Map<string, StartedAgentRun>()
      const outcomes = await runInvestigators({
        tasks,
        concurrency: options.maxConcurrentInvestigators,
        operation: async (task) => {
          investigatorStarts.set(task.id, startAgentRun({
            store: store!,
            runId,
            role: 'correctness_investigator',
            taskId: task.id,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.investigator,
            label: task.title,
          }))
          return await options.gateway.investigate({
            runId,
            task,
            context,
            prWorktreeRoot: worktrees!.pr,
          })
        },
      })

      const candidates: CandidateFinding[] = []
      const reproductionIds = new Set<string>()
      for (const [index, outcome] of outcomes.entries()) {
        const task = tasks[index]!
        const investigatorStarted = investigatorStarts.get(task.id)
        if (!investigatorStarted) {
          throw new Error(`Investigator start record missing for ${task.id}`)
        }
        if (outcome.status === 'rejected') {
          failAgentRun({
            store: store!,
            runId,
            role: 'correctness_investigator',
            taskId: task.id,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.investigator,
            started: investigatorStarted,
            error: outcome.reason,
          })
          continue
        }
        const result = outcome.value.output
        if (reproductionIds.has(result.reproduction.id)) {
          throw new Error(`Investigators returned duplicate reproduction ID: ${result.reproduction.id}`)
        }
        reproductionIds.add(result.reproduction.id)
        const reproduction = toReproduction(task, result)
        completeAgentRun({
          store: store!,
          runId,
          role: 'correctness_investigator',
          taskId: task.id,
          started: investigatorStarted,
          result: outcome.value,
        })
        store!.recordReproduction(reproduction.hash, reproduction.spec, new Date().toISOString())
        candidates.push({
          reproduction,
          task,
          isRefinement: false,
          finding: {
            id: `${runId}-${reproduction.spec.id}`,
            runId,
            claim: reproduction.spec.claim,
            category: reproduction.spec.category,
            severity: result.severity,
            confidence: result.confidence,
            reproductionHash: reproduction.hash,
            baseStatus: 'not_run',
            prStatus: 'not_run',
            patchedStatus: 'not_run',
            regressionSuiteStatus: 'not_run',
            verdict: 'inconclusive',
            patchCommit: null,
            remainingUncertainty: '',
          },
        })
      }

      for (const signal of securitySignals) {
        const securityStarted = startAgentRun({
          store: store!,
          runId,
          role: 'security_investigator',
          taskId: signal.id,
          model: options.model,
          promptVersion: PROMPT_VERSIONS.securityInvestigator,
          label: signal.title,
        })
        try {
          const securityResult = await options.gateway.investigateSecurity({
            runId,
            signal,
            context,
            prWorktreeRoot: worktrees!.pr,
          })
          const result = securityResult.output
          if (reproductionIds.has(result.reproduction.id)) {
            throw new Error(`Security Investigator returned duplicate reproduction ID: ${result.reproduction.id}`)
          }
          const reproduction = toSecurityReproduction(signal, result)
          reproductionIds.add(reproduction.spec.id)
          completeAgentRun({
            store: store!,
            runId,
            role: 'security_investigator',
            taskId: signal.id,
            started: securityStarted,
            result: securityResult,
          })
          store!.recordReproduction(reproduction.hash, reproduction.spec, new Date().toISOString())
          candidates.push({
            reproduction,
            task: null,
            isRefinement: false,
            finding: {
              id: `${runId}-${reproduction.spec.id}`,
              runId,
              claim: reproduction.spec.claim,
              category: 'security',
              severity: result.severity,
              confidence: result.confidence,
              reproductionHash: reproduction.hash,
              baseStatus: 'not_run',
              prStatus: 'not_run',
              patchedStatus: 'not_run',
              regressionSuiteStatus: 'not_run',
              verdict: 'inconclusive',
              patchCommit: null,
              remainingUncertainty: '',
            },
          })
        } catch (error) {
          failAgentRun({
            store: store!,
            runId,
            role: 'security_investigator',
            taskId: signal.id,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.securityInvestigator,
            started: securityStarted,
            error,
          })
          throw error
        }
      }

      for (const signal of browserSignals) {
        const browserStarted = startAgentRun({
          store: store!,
          runId,
          role: 'browser_qa_investigator',
          taskId: signal.id,
          model: options.model,
          promptVersion: PROMPT_VERSIONS.browserInvestigator,
          label: signal.title,
        })
        try {
          const browserResult = await options.gateway.investigateBrowser({
            runId,
            signal,
            context,
            prWorktreeRoot: worktrees!.pr,
          })
          const result = browserResult.output
          if (reproductionIds.has(result.reproduction.id)) {
            throw new Error(`Browser QA Investigator returned duplicate reproduction ID: ${result.reproduction.id}`)
          }
          const reproduction = toBrowserReproduction(signal, result)
          reproductionIds.add(reproduction.spec.id)
          completeAgentRun({
            store: store!,
            runId,
            role: 'browser_qa_investigator',
            taskId: signal.id,
            started: browserStarted,
            result: browserResult,
          })
          store!.recordReproduction(reproduction.hash, reproduction.spec, new Date().toISOString())
          candidates.push({
            reproduction,
            task: null,
            isRefinement: false,
            finding: {
              id: `${runId}-${reproduction.spec.id}`,
              runId,
              claim: reproduction.spec.claim,
              category: 'runtime',
              severity: result.severity,
              confidence: result.confidence,
              reproductionHash: reproduction.hash,
              baseStatus: 'not_run',
              prStatus: 'not_run',
              patchedStatus: 'not_run',
              regressionSuiteStatus: 'not_run',
              verdict: 'inconclusive',
              patchCommit: null,
              remainingUncertainty: '',
            },
          })
        } catch (error) {
          failAgentRun({
            store: store!,
            runId,
            role: 'browser_qa_investigator',
            taskId: signal.id,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.browserInvestigator,
            started: browserStarted,
            error,
          })
          throw error
        }
      }

      const expectedCandidateCount = tasks.length + securitySignals.length + browserSignals.length
      if (candidates.length !== expectedCandidateCount) {
        throw new Error(`Only ${candidates.length} of ${expectedCandidateCount} investigators completed`)
      }
      store!.appendEvent(runId, 'investigators.completed', { count: candidates.length })
      store!.appendEvent(runId, 'stage.completed', {
        stage: 'investigation',
        label: 'Investigation candidates ready',
      })
      store!.appendEvent(runId, 'stage.started', {
        stage: 'tribunal',
        label: 'Running the same reproductions on Base and PR',
      })

      for (const candidate of candidates) {
        await classifyCandidate({
          candidate,
          vitestRunner,
          browserRunner,
          store: store!,
          runId,
          baseRoot: worktrees!.base,
          prRoot: worktrees!.pr,
        })
      }
      store!.appendEvent(runId, 'stage.completed', {
        stage: 'tribunal',
        label: 'Initial causal verdicts recorded',
      })

      const refinementSource = candidates.find((candidate) =>
        candidate.task?.lane === 'changed_behavior' &&
        !candidate.isRefinement &&
        candidate.finding.verdict === 'rejected_unreproduced',
      )
      const refinementTask = refinementSource?.task
      if (refinementSource && refinementTask) {
        store!.appendEvent(runId, 'stage.started', {
          stage: 'investigation',
          label: 'Refining the unreproduced changed-behavior hypothesis',
        })
        const refinementStarted = startAgentRun({
          store: store!,
          runId,
          role: 'correctness_investigator',
          taskId: refinementTask.id,
          model: options.model,
          promptVersion: PROMPT_VERSIONS.investigator,
          label: `${refinementTask.title} · bounded refinement`,
        })
        let refinedCandidate: CandidateFinding | null = null
        try {
          if (refinementSource.reproduction.spec.runner !== 'vitest') {
            throw new Error('Correctness refinement requires a Vitest reproduction')
          }
          const refinedResult = await options.gateway.investigate({
            runId,
            task: refinementTask,
            context,
            prWorktreeRoot: worktrees!.pr,
            previousAttempt: {
              reproductionId: refinementSource.reproduction.spec.id,
              claim: refinementSource.reproduction.spec.claim,
              testContent: refinementSource.reproduction.spec.files[0]!.content,
              baseStatus: refinementSource.finding.baseStatus,
              prStatus: refinementSource.finding.prStatus,
            },
          })
          const result = refinedResult.output
          if (reproductionIds.has(result.reproduction.id)) {
            throw new Error(`Refinement returned duplicate reproduction ID: ${result.reproduction.id}`)
          }
          const reproduction = toReproduction(refinementTask, result)
          reproductionIds.add(reproduction.spec.id)
          completeAgentRun({
            store: store!,
            runId,
            role: 'correctness_investigator',
            taskId: refinementTask.id,
            started: refinementStarted,
            result: refinedResult,
          })
          store!.recordReproduction(reproduction.hash, reproduction.spec, new Date().toISOString())
          refinedCandidate = {
            reproduction,
            task: refinementTask,
            isRefinement: true,
            finding: {
              id: `${runId}-${reproduction.spec.id}`,
              runId,
              claim: reproduction.spec.claim,
              category: reproduction.spec.category,
              severity: result.severity,
              confidence: result.confidence,
              reproductionHash: reproduction.hash,
              baseStatus: 'not_run',
              prStatus: 'not_run',
              patchedStatus: 'not_run',
              regressionSuiteStatus: 'not_run',
              verdict: 'inconclusive',
              patchCommit: null,
              remainingUncertainty: '',
            },
          }
          candidates.push(refinedCandidate)
        } catch (error) {
          failAgentRun({
            store: store!,
            runId,
            role: 'correctness_investigator',
            taskId: refinementTask.id,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.investigator,
            started: refinementStarted,
            error,
          })
        }
        store!.appendEvent(runId, 'stage.completed', {
          stage: 'investigation',
          label: refinedCandidate
            ? 'Bounded changed-behavior refinement ready'
            : 'Bounded refinement ended without a valid candidate',
        })
        if (refinedCandidate) {
          store!.appendEvent(runId, 'stage.started', {
            stage: 'tribunal',
            label: 'Testing the refined reproduction on Base and PR',
          })
          await classifyCandidate({
            candidate: refinedCandidate,
            vitestRunner,
            browserRunner,
            store: store!,
            runId,
            baseRoot: worktrees!.base,
            prRoot: worktrees!.pr,
          })
          store!.appendEvent(runId, 'stage.completed', {
            stage: 'tribunal',
            label: 'Refined causal verdict recorded',
          })
        }
      }

      const confirmed = candidates.filter(
        (candidate) => candidate.finding.verdict === 'confirmed_regression',
      )
      if (confirmed.length > 0) {
        store!.appendEvent(runId, 'stage.started', {
          stage: 'patch',
          label: 'Generating a bounded candidate patch',
        })
        const allowedFiles = new Set(
          confirmed.flatMap((candidate) => candidate.reproduction.spec.affectedFiles),
        )
        const patchFiles = context.files.filter((file) => allowedFiles.has(file.path))
        const patchStarted = startAgentRun({
          store: store!,
          runId,
          role: 'patch_agent',
          taskId: null,
          model: options.model,
          promptVersion: PROMPT_VERSIONS.patchAgent,
          label: 'Patch Agent',
        })
        try {
          if (patchFiles.length === 0) {
            throw new Error('No confirmed changed source file is available to the Patch Agent')
          }
          const patchResult = await options.gateway.proposePatch({
            runId,
            findings: confirmed.map((candidate) => candidate.finding),
            affectedFilesByFinding: Object.fromEntries(
              confirmed.map((candidate) => [
                candidate.finding.id,
                candidate.reproduction.spec.affectedFiles,
              ]),
            ),
            files: patchFiles,
            patchedWorktreeRoot: worktrees!.patched,
          })
          const expectedIds = confirmed.map((candidate) => candidate.finding.id).sort()
          const returnedIds = [...patchResult.output.findingIds].sort()
          if (JSON.stringify(expectedIds) !== JSON.stringify(returnedIds)) {
            throw new Error('Patch Agent did not bind its proposal to every confirmed finding')
          }
          const patchCommit = await applyModelPatch({
            worktreeRoot: worktrees!.patched,
            proposal: patchResult.output,
            allowedFiles: new Set(patchFiles.map((file) => file.path)),
          })
          store!.setPatchedSha(runId, patchCommit)
          completeAgentRun({
            store: store!,
            runId,
            role: 'patch_agent',
            taskId: null,
            started: patchStarted,
            result: patchResult,
          })
          store!.appendEvent(runId, 'patch.applied', { patchCommit })
          store!.appendEvent(runId, 'stage.completed', {
            stage: 'patch',
            label: 'Candidate patch committed in its disposable worktree',
          })
          store!.appendEvent(runId, 'stage.started', {
            stage: 'verification',
            label: 'Independently rerunning causal evidence',
          })

          for (const candidate of confirmed) {
            let verificationExecutions: readonly ExecutionResult[] | undefined
            const verifierStarted = startAgentRun({
              store: store!,
              runId,
              role: 'independent_verifier',
              taskId: candidate.finding.id,
              model: options.model,
              promptVersion: PROMPT_VERSIONS.verifier,
              label: 'Independent Verifier',
            })
            try {
              const verifierResult = await options.gateway.verify({
                runId,
                findingId: candidate.finding.id,
                reproduction: candidate.reproduction,
                executeVerification: async () => {
                  const [baseOutcome, prOutcome, patchedOutcome] = await Promise.allSettled([
                    runCandidateReproduction({ candidate, vitestRunner, browserRunner }, 'base', worktrees!.base),
                    runCandidateReproduction({ candidate, vitestRunner, browserRunner }, 'pr', worktrees!.pr),
                    runCandidateReproduction({ candidate, vitestRunner, browserRunner }, 'patched', worktrees!.patched),
                  ])
                  const base = executionFromSettled(baseOutcome, candidate.reproduction.hash, 'base')
                  const pr = executionFromSettled(prOutcome, candidate.reproduction.hash, 'pr')
                  const patched = executionFromSettled(
                    patchedOutcome,
                    candidate.reproduction.hash,
                    'patched',
                  )
                  const regression = await vitestRunner.runRegressionSuite('patched', worktrees!.patched, 15_000)
                  verificationExecutions = [base, pr, patched, regression]
                  return {
                    findingId: candidate.finding.id,
                    baseStatus: base.status,
                    prStatus: pr.status,
                    patchedStatus: patched.status,
                    regressionSuiteStatus: regression.status,
                  }
                },
              })
              if (!verificationExecutions) {
                throw new Error('Verifier returned without executing independent evidence')
              }
              for (const execution of verificationExecutions) {
                store!.recordExecution(runId, execution)
                appendExecutionEvent(store!, runId, candidate.finding.id, execution)
              }
              const [base, pr, patched, regression] = verificationExecutions
              const verdict = classifyCausalVerdict({
                base: base!.status,
                pr: pr!.status,
                patched: patched!.status,
                regressionSuite: regression!.status,
              })
              candidate.finding = {
                ...candidate.finding,
                baseStatus: base!.status,
                prStatus: pr!.status,
                patchedStatus: patched!.status,
                regressionSuiteStatus: regression!.status,
                verdict,
                patchCommit: verdict === 'resolved' ? patchCommit : null,
                remainingUncertainty:
                  verifierResult.output.remainingUncertainty || uncertaintyFor(verdict),
              }
              store!.recordFinding(candidate.finding)
              completeAgentRun({
                store: store!,
                runId,
                role: 'independent_verifier',
                taskId: candidate.finding.id,
                started: verifierStarted,
                result: verifierResult,
              })
              store!.appendEvent(runId, 'finding.verified', {
                findingId: candidate.finding.id,
                verdict,
              })
            } catch (error) {
              failAgentRun({
                store: store!,
                runId,
                role: 'independent_verifier',
                taskId: candidate.finding.id,
                model: options.model,
                promptVersion: PROMPT_VERSIONS.verifier,
                started: verifierStarted,
                error,
              })
              candidate.finding = {
                ...candidate.finding,
                verdict: 'inconclusive',
                remainingUncertainty: uncertaintyFor('inconclusive'),
              }
              store!.recordFinding(candidate.finding)
            }
          }
          store!.appendEvent(runId, 'stage.completed', {
            stage: 'verification',
            label: 'Independent verification complete',
          })
        } catch (error) {
          failAgentRun({
            store: store!,
            runId,
            role: 'patch_agent',
            taskId: null,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.patchAgent,
            started: patchStarted,
            error,
          })
          for (const candidate of confirmed) {
            candidate.finding = {
              ...candidate.finding,
              verdict: 'inconclusive',
              remainingUncertainty: uncertaintyFor('inconclusive'),
            }
            store!.recordFinding(candidate.finding)
          }
        }
      }

      store!.appendEvent(runId, 'stage.started', {
        stage: 'release',
        label: 'Applying the deterministic release policy',
      })
      const verdicts = candidates.map((candidate) => candidate.finding.verdict)
      const recommendation = recommendRelease(verdicts)
      store!.recordReleaseDecision({
        runId,
        recommendation,
        summary: releaseSummary(recommendation),
        createdAt: new Date().toISOString(),
      })
      store!.appendEvent(runId, 'release.decided', { recommendation })
      store!.appendEvent(runId, 'stage.completed', {
        stage: 'release',
        label: 'Release recommendation ready',
      })
    })

    store.appendEvent(runId, 'stage.started', {
      stage: 'cleanup',
      label: 'Removing disposable worktrees',
    })
    await worktreeManager.dispose(DEMO_REPOSITORY_ROOT, worktrees)
    disposed = true
    store.appendEvent(runId, 'stage.completed', {
      stage: 'cleanup',
      label: 'Disposable worktrees removed',
    })
    store.appendEvent(runId, 'run.completed', {})
    store.finishRun(runId, 'completed', new Date().toISOString())
    const report = store.getRunReport(runId)
    const reportPath = assertContainedPath(worktrees.runRoot, resolve(worktrees.runRoot, 'report.json'))
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')
    return { reportPath, databasePath, report }
  } catch (error) {
    if (store && runCreated) {
      store.appendEvent(runId, 'run.failed', {
        message: error instanceof Error ? error.message : 'Unknown pipeline error',
      })
      try {
        store.finishRun(runId, 'failed', new Date().toISOString())
      } catch {
        // Preserve the original pipeline error.
      }
    }
    throw error
  } finally {
    if (worktrees && !disposed) {
      await worktreeManager.dispose(DEMO_REPOSITORY_ROOT, worktrees).catch(() => undefined)
    }
    store?.close()
  }
}
