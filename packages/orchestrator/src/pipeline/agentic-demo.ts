import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import {
  ChangeMapSchema,
  ExecutionResultSchema,
  classifyCausalVerdict,
  recommendRelease,
  validateReproductionSpec,
  type AgentRole,
  type AgentRunRecord,
  type ChangeMap,
  type ExecutionResult,
  type FindingEvidence,
  type InvestigationTask,
  type InvestigatorResult,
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
  RUNTIME_ROOT,
  VITEST_CLI_PATH,
} from '../../../../project.config.ts'
import { seedDemoRepository } from '../../../../tools/seed-demo.ts'
import type { AgentGateway, AgentCallResult } from '../agents/types.ts'
import { PROMPT_VERSIONS } from '../agents/prompts.ts'
import { buildPullRequestContext } from '../context/repository-context.ts'
import { WorktreeManager, type WorktreeSet } from '../git/worktree-manager.ts'
import { applyModelPatch } from '../patch/model-patch-applier.ts'
import { VitestReproductionRunner } from '../runner/vitest-runner.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'
import { EvidenceStore, type StoredRunReport } from '../store/evidence-store.ts'
import { assertSafeModelTest } from './reproduction-policy.ts'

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

interface CandidateFinding {
  readonly reproduction: ValidatedReproduction
  finding: FindingEvidence
}

export interface AgenticDemoOptions {
  readonly gateway: AgentGateway
  readonly model: string
  readonly maxConcurrentInvestigators: number
  readonly databasePath?: string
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

function assertValidChangeMap(changeMap: ChangeMap, changedFiles: ReadonlySet<string>): void {
  ChangeMapSchema.parse(changeMap)
  const taskIds = new Set(changeMap.investigationTasks.map((task) => task.id))
  if (taskIds.size !== changeMap.investigationTasks.length) {
    throw new Error('Change Mapper returned duplicate task IDs')
  }
  for (const component of changeMap.components) {
    if (!changedFiles.has(component.path)) {
      throw new Error(`Change Mapper referenced an unchanged component: ${component.path}`)
    }
  }
  for (const task of changeMap.investigationTasks) {
    if (task.targetFiles.some((path) => !changedFiles.has(path))) {
      throw new Error(`Change Mapper task ${task.id} targets a file outside the PR diff`)
    }
  }
}

function toReproduction(result: InvestigatorResult): ValidatedReproduction {
  assertSafeModelTest(result.reproduction.testContent)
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

function agentRecord<T>(
  runId: string,
  role: AgentRole,
  taskId: string | null,
  result: AgentCallResult<T>,
): AgentRunRecord {
  return {
    id: randomUUID(),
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
    startedAt: result.startedAt,
    finishedAt: result.finishedAt,
  }
}

function failedAgentRecord(options: {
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
    id: randomUUID(),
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
  const runId = `run-${randomUUID()}`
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

    const context = await buildPullRequestContext({
      repositoryRoot: DEMO_REPOSITORY_ROOT,
      prWorktreeRoot: worktrees.pr,
      baseSha: worktrees.baseSha,
      prSha: worktrees.prSha,
      changedFiles: manifest.changedFiles,
    })
    const runner = new VitestReproductionRunner(VITEST_CLI_PATH, evidenceRoot)

    await options.gateway.withWorkflowTrace(runId, async () => {
      const mapperStartedAt = new Date().toISOString()
      let mapperResult: AgentCallResult<ChangeMap>
      try {
        mapperResult = await options.gateway.mapChanges({
          runId,
          context,
          prWorktreeRoot: worktrees!.pr,
        })
        assertValidChangeMap(mapperResult.output, new Set(context.changedFiles))
        store!.recordAgentRun(agentRecord(runId, 'change_mapper', null, mapperResult))
      } catch (error) {
        store!.recordAgentRun(failedAgentRecord({
          runId,
          role: 'change_mapper',
          taskId: null,
          model: options.model,
          promptVersion: PROMPT_VERSIONS.changeMapper,
          startedAt: mapperStartedAt,
          error,
        }))
        throw error
      }
      store!.appendEvent(runId, 'change_map.completed', {
        taskCount: mapperResult.output.investigationTasks.length,
      })

      const tasks = mapperResult.output.investigationTasks
      const investigatorStarts = new Map<string, string>()
      const outcomes = await runInvestigators({
        tasks,
        concurrency: options.maxConcurrentInvestigators,
        operation: async (task) => {
          investigatorStarts.set(task.id, new Date().toISOString())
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
        if (outcome.status === 'rejected') {
          store!.recordAgentRun(failedAgentRecord({
            runId,
            role: 'correctness_investigator',
            taskId: task.id,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.investigator,
            startedAt: investigatorStarts.get(task.id) ?? new Date().toISOString(),
            error: outcome.reason,
          }))
          continue
        }
        const result = outcome.value.output
        if (result.taskId !== task.id) {
          throw new Error(`Investigator ${task.id} returned output for ${result.taskId}`)
        }
        if (reproductionIds.has(result.reproduction.id)) {
          throw new Error(`Investigators returned duplicate reproduction ID: ${result.reproduction.id}`)
        }
        reproductionIds.add(result.reproduction.id)
        const reproduction = toReproduction(result)
        store!.recordAgentRun(agentRecord(runId, 'correctness_investigator', task.id, outcome.value))
        store!.recordReproduction(reproduction.hash, reproduction.spec, new Date().toISOString())
        candidates.push({
          reproduction,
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
      if (candidates.length !== tasks.length) {
        throw new Error(`Only ${candidates.length} of ${tasks.length} investigators completed`)
      }
      store!.appendEvent(runId, 'investigators.completed', { count: candidates.length })

      for (const candidate of candidates) {
        const [baseOutcome, prOutcome] = await Promise.allSettled([
          runner.runReproduction(candidate.reproduction, 'base', worktrees!.base),
          runner.runReproduction(candidate.reproduction, 'pr', worktrees!.pr),
        ])
        const base = executionFromSettled(baseOutcome, candidate.reproduction.hash, 'base')
        const pr = executionFromSettled(prOutcome, candidate.reproduction.hash, 'pr')
        store!.recordExecution(runId, base)
        store!.recordExecution(runId, pr)
        const verdict = classifyCausalVerdict({ base: base.status, pr: pr.status })
        candidate.finding = {
          ...candidate.finding,
          baseStatus: base.status,
          prStatus: pr.status,
          verdict,
          remainingUncertainty: uncertaintyFor(verdict),
        }
        store!.recordFinding(candidate.finding)
        store!.appendEvent(runId, 'finding.classified', {
          findingId: candidate.finding.id,
          verdict,
        })
      }

      const confirmed = candidates.filter(
        (candidate) => candidate.finding.verdict === 'confirmed_regression',
      )
      if (confirmed.length > 0) {
        const allowedFiles = new Set(
          confirmed.flatMap((candidate) => candidate.reproduction.spec.affectedFiles),
        )
        const patchFiles = context.files.filter((file) => allowedFiles.has(file.path))
        const patchStartedAt = new Date().toISOString()
        try {
          if (patchFiles.length === 0) {
            throw new Error('No confirmed changed source file is available to the Patch Agent')
          }
          const patchResult = await options.gateway.proposePatch({
            runId,
            findings: confirmed.map((candidate) => candidate.finding),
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
          store!.recordAgentRun(agentRecord(runId, 'patch_agent', null, patchResult))
          store!.appendEvent(runId, 'patch.applied', { patchCommit })

          for (const candidate of confirmed) {
            let verificationExecutions: readonly ExecutionResult[] | undefined
            const verifierStartedAt = new Date().toISOString()
            try {
              const verifierResult = await options.gateway.verify({
                runId,
                findingId: candidate.finding.id,
                reproduction: candidate.reproduction,
                executeVerification: async () => {
                  const [baseOutcome, prOutcome, patchedOutcome] = await Promise.allSettled([
                    runner.runReproduction(candidate.reproduction, 'base', worktrees!.base),
                    runner.runReproduction(candidate.reproduction, 'pr', worktrees!.pr),
                    runner.runReproduction(candidate.reproduction, 'patched', worktrees!.patched),
                  ])
                  const base = executionFromSettled(baseOutcome, candidate.reproduction.hash, 'base')
                  const pr = executionFromSettled(prOutcome, candidate.reproduction.hash, 'pr')
                  const patched = executionFromSettled(
                    patchedOutcome,
                    candidate.reproduction.hash,
                    'patched',
                  )
                  const regression = await runner.runRegressionSuite('patched', worktrees!.patched, 15_000)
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
              store!.recordAgentRun(agentRecord(
                runId,
                'independent_verifier',
                candidate.finding.id,
                verifierResult,
              ))
              store!.appendEvent(runId, 'finding.verified', {
                findingId: candidate.finding.id,
                verdict,
              })
            } catch (error) {
              store!.recordAgentRun(failedAgentRecord({
                runId,
                role: 'independent_verifier',
                taskId: candidate.finding.id,
                model: options.model,
                promptVersion: PROMPT_VERSIONS.verifier,
                startedAt: verifierStartedAt,
                error,
              }))
              candidate.finding = {
                ...candidate.finding,
                verdict: 'inconclusive',
                remainingUncertainty: uncertaintyFor('inconclusive'),
              }
              store!.recordFinding(candidate.finding)
            }
          }
        } catch (error) {
          store!.recordAgentRun(failedAgentRecord({
            runId,
            role: 'patch_agent',
            taskId: null,
            model: options.model,
            promptVersion: PROMPT_VERSIONS.patchAgent,
            startedAt: patchStartedAt,
            error,
          }))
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

      const verdicts = candidates.map((candidate) => candidate.finding.verdict)
      const recommendation = recommendRelease(verdicts)
      store!.recordReleaseDecision({
        runId,
        recommendation,
        summary: releaseSummary(recommendation),
        createdAt: new Date().toISOString(),
      })
      store!.appendEvent(runId, 'release.decided', { recommendation })
    })

    await worktreeManager.dispose(DEMO_REPOSITORY_ROOT, worktrees)
    disposed = true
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
