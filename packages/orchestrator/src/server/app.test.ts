import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { RUNTIME_ROOT } from '../../../../project.config.ts'
import { validateReproductionSpec } from '@proofgate/contracts'
import { EvidenceStore } from '../store/evidence-store.ts'
import { createDashboardServer } from './app.ts'
import { DemoRunCoordinator } from './demo-run-coordinator.ts'

const cleanupPaths: string[] = []
const hostHeaders = { host: '127.0.0.1:4317' }
const postHeaders = { ...hostHeaders, origin: 'http://127.0.0.1:4317' }

function createCompletedRun(databasePath: string, runner: 'vitest' | 'playwright' = 'vitest'): string {
  const store = new EvidenceStore(databasePath)
  const runId = `run-${randomUUID()}`
  const startedAt = '2026-07-20T12:00:00.000Z'
  const finishedAt = '2026-07-20T12:00:01.000Z'
  const reproduction = validateReproductionSpec(runner === 'vitest' ? {
    id: 'dashboard-evidence',
    claim: 'A dashboard test claim is reproducible.',
    category: 'correctness',
    affectedFiles: ['src/invoice.ts'],
    runner: 'vitest',
    args: ['run', '.proofgate-reproductions/dashboard-evidence.test.ts'],
    cwd: '.',
    files: [{
      path: '.proofgate-reproductions/dashboard-evidence.test.ts',
      content: "import { it } from 'vitest'\nit('runs', () => undefined)\n",
    }],
    expectedOutcome: 'pass',
    timeoutMs: 5_000,
    env: {},
  } : {
    id: 'dashboard-browser-evidence',
    claim: 'A dashboard browser claim is reproducible.',
    category: 'runtime',
    affectedFiles: ['src/main.ts'],
    runner: 'playwright',
    cwd: '.',
    steps: [
      { action: 'submit', locator: { by: 'id', value: 'invoice-form' } },
      { action: 'expect_text', locator: { by: 'id', value: 'invoice-total' }, operator: 'not_equal', value: '$0.00' },
    ],
    expectedOutcome: 'pass',
    timeoutMs: 5_000,
    env: {},
  })
  store.createRun({
    id: runId,
    projectName: 'proofgate',
    repositoryPath: '.proofgate/demo-repo',
    baseSha: 'a'.repeat(40),
    prSha: 'b'.repeat(40),
    patchedSha: 'c'.repeat(40),
    status: 'running',
    startedAt,
    finishedAt: null,
  })
  store.recordReproduction(reproduction.hash, reproduction.spec, startedAt)
  store.recordExecution(runId, {
    reproductionHash: reproduction.hash,
    revision: 'patched',
    status: 'pass',
    exitCode: 0,
    durationMs: 20,
    startedAt,
    finishedAt,
    stdout: ['OPENAI_API_KEY', 'fixture-secret-value'].join('='),
    stderr: '',
    reportPath: runner === 'playwright' ? `${reproduction.hash}/patched.png` : 'private/report.json',
    totalTests: 1,
    failedTests: 0,
  })
  store.recordFinding({
    id: `${runId}-dashboard-evidence`,
    runId,
    claim: reproduction.spec.claim,
    category: 'correctness',
    severity: 'high',
    confidence: 98,
    reproductionHash: reproduction.hash,
    baseStatus: 'pass',
    prStatus: 'fail',
    patchedStatus: 'pass',
    regressionSuiteStatus: 'pass',
    verdict: 'resolved',
    patchCommit: 'c'.repeat(40),
    remainingUncertainty: '',
  })
  store.recordReleaseDecision({
    runId,
    recommendation: 'safe_to_merge',
    summary: 'The reproduced regression is resolved.',
    createdAt: finishedAt,
  })
  store.appendEvent(runId, 'run.completed', {})
  store.finishRun(runId, 'completed', finishedAt)
  store.close()
  return runId
}

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { force: true, recursive: true })))
})

describe('dashboard server', () => {
  it('returns redacted run data and records a same-origin local review', async () => {
    const testRoot = resolve(RUNTIME_ROOT, 'dashboard-server-tests', randomUUID())
    cleanupPaths.push(testRoot)
    await mkdir(testRoot, { recursive: true })
    const databasePath = resolve(testRoot, 'evidence.sqlite')
    const runId = createCompletedRun(databasePath)
    const app = await createDashboardServer({
      databasePath,
      coordinator: new DemoRunCoordinator(null, 'Test launcher unavailable.'),
    })

    const reportResponse = await app.inject({
      method: 'GET',
      url: `/api/runs/${runId}`,
      headers: hostHeaders,
    })
    expect(reportResponse.statusCode).toBe(200)
    const report = reportResponse.json()
    expect(report.executions[0].stdoutExcerpt).toContain('[REDACTED]')
    expect(report.executions[0]).not.toHaveProperty('reportPath')
    expect(report.agentRuns).toEqual([])

    const rejectedReview = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/reviews`,
      headers: hostHeaders,
      payload: { decision: 'approve_candidate', note: '' },
    })
    expect(rejectedReview.statusCode).toBe(403)

    const reviewResponse = await app.inject({
      method: 'POST',
      url: `/api/runs/${runId}/reviews`,
      headers: postHeaders,
      payload: { decision: 'approve_candidate', note: 'Evidence reviewed locally.' },
    })
    expect(reviewResponse.statusCode).toBe(201)

    const refreshedResponse = await app.inject({
      method: 'GET',
      url: `/api/runs/${runId}`,
      headers: hostHeaders,
    })
    expect(refreshedResponse.json().humanReview.decision).toBe('approve_candidate')
    await app.close()
  })

  it('allows only one active live run', async () => {
    const testRoot = resolve(RUNTIME_ROOT, 'dashboard-server-tests', randomUUID())
    cleanupPaths.push(testRoot)
    let finishRun: (() => void) | undefined
    const coordinator = new DemoRunCoordinator(async () => await new Promise<void>((resolveRun) => {
      finishRun = resolveRun
    }))
    const app = await createDashboardServer({
      databasePath: resolve(testRoot, 'evidence.sqlite'),
      coordinator,
    })

    const first = await app.inject({
      method: 'POST',
      url: '/api/demo-runs',
      headers: postHeaders,
    })
    const second = await app.inject({
      method: 'POST',
      url: '/api/demo-runs',
      headers: postHeaders,
    })
    expect(first.statusCode).toBe(202)
    expect(second.statusCode).toBe(409)
    finishRun?.()
    await app.close()
  })

  it('serves only screenshot artifacts bound to a browser execution in the selected run', async () => {
    const testRoot = resolve(RUNTIME_ROOT, 'dashboard-server-tests', randomUUID())
    cleanupPaths.push(testRoot)
    await mkdir(testRoot, { recursive: true })
    const databasePath = resolve(testRoot, 'evidence.sqlite')
    const runId = createCompletedRun(databasePath, 'playwright')
    const store = new EvidenceStore(databasePath)
    const execution = store.getRunReport(runId).executions[0]!
    store.close()
    const artifactPath = execution.reportPath!
    const artifactDirectory = resolve(testRoot, 'runs', runId, 'evidence', execution.reproductionHash)
    await mkdir(artifactDirectory, { recursive: true })
    await writeFile(resolve(testRoot, 'runs', runId, 'evidence', artifactPath), Buffer.from('png-evidence'))

    const app = await createDashboardServer({
      databasePath,
      runtimeRoot: testRoot,
      coordinator: new DemoRunCoordinator(null, 'Test launcher unavailable.'),
    })
    const artifact = await app.inject({
      method: 'GET',
      url: `/api/runs/${runId}/artifacts/${artifactPath}`,
      headers: hostHeaders,
    })
    expect(artifact.statusCode).toBe(200)
    expect(artifact.headers['content-type']).toContain('image/png')

    const unbound = await app.inject({
      method: 'GET',
      url: `/api/runs/${runId}/artifacts/${'f'.repeat(64)}/patched.png`,
      headers: hostHeaders,
    })
    expect(unbound.statusCode).toBe(404)
    await app.close()
  })
})
