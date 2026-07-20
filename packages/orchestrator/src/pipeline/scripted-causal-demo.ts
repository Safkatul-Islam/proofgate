import { randomUUID } from 'node:crypto'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  classifyCausalVerdict,
  ExecutionResultSchema,
  type ExecutionResult,
  type ExecutionStatus,
  type FindingEvidence,
} from '@proofgate/contracts'
import { z } from 'zod'
import {
  DEMO_BASE_REF,
  DEMO_MANIFEST_PATH,
  DEMO_PR_REF,
  DEMO_REPOSITORY_ROOT,
  EVIDENCE_DATABASE_PATH,
  FIXTURE_FIX_PATCH_PATH,
  PROJECT_NAME,
  RUNTIME_ROOT,
  VITEST_CLI_PATH,
} from '../../../../project.config.ts'
import { seedDemoRepository } from '../../../../tools/seed-demo.ts'
import { applyTrustedFixturePatch } from '../git/patch-worktree.ts'
import { WorktreeManager, type WorktreeSet } from '../git/worktree-manager.ts'
import { VitestReproductionRunner } from '../runner/vitest-runner.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'
import { EvidenceStore, type StoredRunReport } from '../store/evidence-store.ts'
import { loadDemoReproductions } from './demo-scenarios.ts'

const ManifestSchema = z.strictObject({
  schemaVersion: z.literal(1),
  projectName: z.literal(PROJECT_NAME),
  repositoryPath: z.literal('.proofgate/demo-repo'),
  baseRef: z.literal(DEMO_BASE_REF),
  prRef: z.literal(DEMO_PR_REF),
  baseSha: z.string().regex(/^[0-9a-f]{40}$/),
  prSha: z.string().regex(/^[0-9a-f]{40}$/),
  changedFiles: z.array(z.string()),
})

const EXPECTED_DEMO_OUTCOMES = {
  'discount-rounding': {
    baseStatus: 'pass',
    prStatus: 'fail',
    patchedStatus: 'pass',
    regressionSuiteStatus: 'pass',
    verdict: 'resolved',
  },
  'late-fee-zero-balance': {
    baseStatus: 'fail',
    prStatus: 'fail',
    patchedStatus: 'not_run',
    regressionSuiteStatus: 'not_run',
    verdict: 'pre_existing_defect',
  },
  'safe-note-rendering': {
    baseStatus: 'pass',
    prStatus: 'pass',
    patchedStatus: 'not_run',
    regressionSuiteStatus: 'not_run',
    verdict: 'rejected_unreproduced',
  },
} as const

function executionFromSettled(
  outcome: PromiseSettledResult<ExecutionResult>,
  reproductionHash: string,
  revision: 'base' | 'pr',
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

function assertExpectedDemoOutcomes(findings: readonly FindingEvidence[]): void {
  for (const [scenarioId, expected] of Object.entries(EXPECTED_DEMO_OUTCOMES)) {
    const finding = findings.find((candidate) => candidate.id.endsWith(`-${scenarioId}`))
    if (!finding) {
      throw new Error(`Demo acceptance failed: missing finding ${scenarioId}`)
    }

    for (const [field, expectedValue] of Object.entries(expected)) {
      if (finding[field as keyof typeof expected] !== expectedValue) {
        throw new Error(
          `Demo acceptance failed: ${scenarioId}.${field} expected ${expectedValue} but received ${String(finding[field as keyof typeof expected])}`,
        )
      }
    }
  }
}

async function verifyWorktreeIsolation(worktrees: WorktreeSet): Promise<void> {
  const markerName = '.proofgate-isolation-check'
  const baseMarker = assertContainedPath(worktrees.base, resolve(worktrees.base, markerName))
  const prMarker = assertContainedPath(worktrees.pr, resolve(worktrees.pr, markerName))
  await writeFile(baseMarker, 'base-only', { encoding: 'utf8', flag: 'wx' })

  try {
    await access(prMarker)
    throw new Error('Worktree isolation failed: a base-only marker appeared in the PR worktree')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  } finally {
    await rm(baseMarker, { force: true })
  }
}

function uncertaintyFor(verdict: FindingEvidence['verdict']): string {
  if (verdict === 'rejected_unreproduced') {
    return 'The allegation was rejected because the PR revision passed the exact reproduction.'
  }
  if (verdict === 'pre_existing_defect') {
    return 'The behavior is reproducible but predates the pull request.'
  }
  if (verdict === 'resolved') {
    return 'The deterministic fixture patch passed the reproduction and existing regression suite.'
  }
  return ''
}

export async function runScriptedCausalDemo(): Promise<{
  readonly reportPath: string
  readonly databasePath: string
  readonly report: StoredRunReport
}> {
  await seedDemoRepository()
  const manifest = ManifestSchema.parse(JSON.parse(await readFile(DEMO_MANIFEST_PATH, 'utf8')))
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
    await verifyWorktreeIsolation(worktrees)
    const patchCommit = await applyTrustedFixturePatch({
      worktreeRoot: worktrees.patched,
      patchPath: FIXTURE_FIX_PATCH_PATH,
      allowedFiles: ['src/invoice.ts'],
    })
    const evidenceRoot = assertContainedPath(
      worktrees.runRoot,
      resolve(worktrees.runRoot, 'evidence'),
    )
    await mkdir(evidenceRoot, { recursive: true })
    store = new EvidenceStore(EVIDENCE_DATABASE_PATH)
    const startedAt = new Date().toISOString()
    store.createRun({
      id: runId,
      projectName: PROJECT_NAME,
      repositoryPath: manifest.repositoryPath,
      baseSha: worktrees.baseSha,
      prSha: worktrees.prSha,
      patchedSha: patchCommit,
      status: 'running',
      startedAt,
      finishedAt: null,
    })
    runCreated = true
    store.appendEvent(runId, 'run.started', {
      baseSha: worktrees.baseSha,
      prSha: worktrees.prSha,
      patchedSha: patchCommit,
    })
    store.appendEvent(runId, 'worktrees.isolated', { verified: true })

    const runner = new VitestReproductionRunner(VITEST_CLI_PATH, evidenceRoot)
    const reproductions = await loadDemoReproductions()

    for (const reproduction of reproductions) {
      store.recordReproduction(reproduction.hash, reproduction.spec, new Date().toISOString())
      store.appendEvent(runId, 'reproduction.started', {
        reproductionId: reproduction.spec.id,
        reproductionHash: reproduction.hash,
      })

      const [baseOutcome, prOutcome] = await Promise.allSettled([
        runner.runReproduction(reproduction, 'base', worktrees.base),
        runner.runReproduction(reproduction, 'pr', worktrees.pr),
      ])
      const baseResult = executionFromSettled(baseOutcome, reproduction.hash, 'base')
      const prResult = executionFromSettled(prOutcome, reproduction.hash, 'pr')
      store.recordExecution(runId, baseResult)
      store.recordExecution(runId, prResult)
      const initialVerdict = classifyCausalVerdict({
        base: baseResult.status,
        pr: prResult.status,
      })
      store.appendEvent(runId, 'finding.classified', {
        reproductionId: reproduction.spec.id,
        verdict: initialVerdict,
      })

      let patchedResult: ExecutionResult | undefined
      let regressionSuiteResult: ExecutionResult | undefined
      let patchedStatus: ExecutionStatus = 'not_run'
      let regressionSuiteStatus: ExecutionStatus = 'not_run'
      let finalVerdict = initialVerdict

      if (reproduction.spec.id === 'discount-rounding' && initialVerdict === 'confirmed_regression') {
        patchedResult = await runner.runReproduction(
          reproduction,
          'patched',
          worktrees.patched,
        )
        regressionSuiteResult = await runner.runRegressionSuite(
          'patched',
          worktrees.patched,
          15_000,
        )
        patchedStatus = patchedResult.status
        regressionSuiteStatus = regressionSuiteResult.status
        store.recordExecution(runId, patchedResult)
        store.recordExecution(runId, regressionSuiteResult)
        finalVerdict = classifyCausalVerdict({
          base: baseResult.status,
          pr: prResult.status,
          patched: patchedStatus,
          regressionSuite: regressionSuiteStatus,
        })
        store.appendEvent(runId, 'finding.verified', {
          reproductionId: reproduction.spec.id,
          verdict: finalVerdict,
        })
      }

      const finding: FindingEvidence = {
        id: `${runId}-${reproduction.spec.id}`,
        runId,
        claim: reproduction.spec.claim,
        category: reproduction.spec.category,
        severity: 'medium',
        confidence: 100,
        reproductionHash: reproduction.hash,
        baseStatus: baseResult.status,
        prStatus: prResult.status,
        patchedStatus,
        regressionSuiteStatus,
        verdict: finalVerdict,
        patchCommit: finalVerdict === 'resolved' ? patchCommit : null,
        remainingUncertainty: uncertaintyFor(finalVerdict),
      }
      store.recordFinding(finding)
    }

    assertExpectedDemoOutcomes(store.getRunReport(runId).findings)

    await worktreeManager.dispose(DEMO_REPOSITORY_ROOT, worktrees)
    disposed = true
    store.appendEvent(runId, 'run.completed', { findingCount: reproductions.length })
    store.finishRun(runId, 'completed', new Date().toISOString())
    const report = store.getRunReport(runId)
    const reportPath = assertContainedPath(
      worktrees.runRoot,
      resolve(worktrees.runRoot, 'report.json'),
    )
    await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8')

    return { reportPath, databasePath: EVIDENCE_DATABASE_PATH, report }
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
