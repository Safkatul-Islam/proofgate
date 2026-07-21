import {
  ExecutionResultSchema,
  validateReproductionSpec,
  type AgentRunRecord,
  type FindingEvidence,
  type RunRecord,
} from '@proofgate/contracts'
import { describe, expect, it } from 'vitest'
import { EvidenceStore } from './evidence-store.ts'

const startedAt = '2026-07-19T20:00:00.000Z'
const finishedAt = '2026-07-19T20:00:01.000Z'
const reproduction = validateReproductionSpec({
  id: 'quoted-claim',
  claim: "A quote like ' does not alter SQL structure",
  category: 'correctness',
  affectedFiles: ['src/invoice.ts'],
  runner: 'vitest',
  args: ['run', '.proofgate-reproductions/quoted.test.ts'],
  cwd: '.',
  files: [
    {
      path: '.proofgate-reproductions/quoted.test.ts',
      content: "import { it } from 'vitest'\nit('runs', () => undefined)\n",
    },
  ],
  expectedOutcome: 'pass',
  timeoutMs: 5_000,
  env: {},
})

describe('evidence store', () => {
  it('persists a parameterized causal report and ordered events', () => {
    const store = new EvidenceStore(':memory:')
    const run: RunRecord = {
      id: 'run-store-test',
      projectName: 'proofgate',
      repositoryPath: '.proofgate/demo-repo',
      baseSha: 'a'.repeat(40),
      prSha: 'b'.repeat(40),
      patchedSha: null,
      status: 'running',
      startedAt,
      finishedAt: null,
    }
    const execution = ExecutionResultSchema.parse({
      reproductionHash: reproduction.hash,
      revision: 'base',
      status: 'pass',
      exitCode: 0,
      durationMs: 25,
      startedAt,
      finishedAt,
      stdout: '',
      stderr: '',
      reportPath: 'evidence/base.json',
      totalTests: 1,
      failedTests: 0,
    })
    const finding: FindingEvidence = {
      id: 'finding-with-quote',
      runId: run.id,
      claim: reproduction.spec.claim,
      category: 'correctness',
      severity: 'high',
      confidence: 95,
      reproductionHash: reproduction.hash,
      baseStatus: 'pass',
      prStatus: 'fail',
      patchedStatus: 'not_run',
      regressionSuiteStatus: 'not_run',
      verdict: 'confirmed_regression',
      patchCommit: null,
      remainingUncertainty: '',
    }

    store.createRun(run)
    store.recordReproduction(reproduction.hash, reproduction.spec, startedAt)
    store.recordExecution(run.id, execution)
    store.recordFinding(finding)
    const agentRun: AgentRunRecord = {
      id: 'agent-run',
      runId: run.id,
      role: 'change_mapper',
      taskId: null,
      status: 'completed',
      model: 'gpt-5.6-sol',
      promptVersion: 'change-mapper-v1',
      inputDigest: 'c'.repeat(64),
      output: { tasks: 3 },
      usage: { requests: 1, inputTokens: 100, outputTokens: 25, totalTokens: 125 },
      retryCount: 0,
      error: null,
      startedAt,
      finishedAt,
    }
    store.recordAgentRun({
      ...agentRun,
      status: 'running',
      output: null,
      usage: null,
      finishedAt: null,
    })
    store.recordAgentRun(agentRun)
    store.recordReleaseDecision({
      runId: run.id,
      recommendation: 'blocked',
      summary: 'A confirmed regression remains unresolved.',
      createdAt: finishedAt,
    })
    const review = {
      id: '11111111-1111-4111-8111-111111111111',
      runId: run.id,
      decision: 'reject_candidate' as const,
      note: "Keep the contributor's branch unchanged.",
      actor: 'local_reviewer' as const,
      createdAt: finishedAt,
    }
    store.recordHumanReview(review)
    store.appendEvent(run.id, 'run.started', { source: "quoted'value" })
    store.appendEvent(run.id, 'finding.classified', { verdict: finding.verdict })
    store.finishRun(run.id, 'completed', finishedAt)

    const report = store.getRunReport(run.id)
    expect(report.run.status).toBe('completed')
    expect(report.findings).toEqual([finding])
    expect(report.reproductions).toEqual([{
      hash: reproduction.hash,
      spec: reproduction.spec,
      createdAt: startedAt,
    }])
    expect(report.executions).toEqual([execution])
    expect(report.events.map((event) => event.sequence)).toEqual([1, 2])
    expect(report.events[0]?.payload).toEqual({ source: "quoted'value" })
    expect(report.agentRuns).toEqual([agentRun])
    expect(report.releaseDecision?.recommendation).toBe('blocked')
    expect(report.humanReview).toEqual(review)
    expect(store.listRuns()).toEqual([report.run])
    expect(store.getEventsAfter(run.id, 1).map((event) => event.sequence)).toEqual([2])
    store.close()
  })
})
