import { describe, expect, it } from 'vitest'
import type { DashboardExecution, DashboardFinding } from '@proofgate/contracts/dashboard'
import { latestExecutionsForFinding, verdictExplanation } from './evidence.ts'

const finding: DashboardFinding = {
  id: 'finding-1',
  runId: 'run-test',
  claim: 'Discount rounding regressed.',
  category: 'correctness',
  severity: 'high',
  confidence: 98,
  reproductionHash: 'a'.repeat(64),
  baseStatus: 'pass',
  prStatus: 'fail',
  patchedStatus: 'pass',
  regressionSuiteStatus: 'pass',
  verdict: 'resolved',
  patchCommit: 'b'.repeat(40),
  remainingUncertainty: '',
  affectedFiles: ['src/invoice.ts'],
  reproductionId: 'discount-rounding',
  runner: 'vitest',
  timeoutMs: 10_000,
}

describe('dashboard evidence helpers', () => {
  it('selects the latest execution for each revision', () => {
    const execution = (revision: DashboardExecution['revision'], finishedAt: string): DashboardExecution => ({
      reproductionHash: finding.reproductionHash,
      revision,
      status: revision === 'pr' ? 'fail' : 'pass',
      exitCode: revision === 'pr' ? 1 : 0,
      durationMs: 20,
      startedAt: '2026-07-20T12:00:00.000Z',
      finishedAt,
      stdoutExcerpt: '',
      stderrExcerpt: '',
      totalTests: 1,
      failedTests: revision === 'pr' ? 1 : 0,
      screenshotUrl: null,
    })
    const result = latestExecutionsForFinding(finding, [
      execution('base', '2026-07-20T12:00:01.000Z'),
      execution('base', '2026-07-20T12:00:02.000Z'),
      execution('pr', '2026-07-20T12:00:01.000Z'),
    ])
    expect(result.base?.finishedAt).toBe('2026-07-20T12:00:02.000Z')
    expect(result.pr?.status).toBe('fail')
    expect(result.patched).toBeNull()
  })

  it('explains a resolved verdict using all causal gates', () => {
    expect(verdictExplanation(finding)).toContain('passes after the candidate patch')
  })
})
