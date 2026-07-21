import { describe, expect, it } from 'vitest'
import {
  DashboardEventSchema,
  HumanReviewInputSchema,
} from './index.ts'

describe('dashboard contracts', () => {
  it('accepts a typed execution event', () => {
    const parsed = DashboardEventSchema.parse({
      sequence: 1,
      runId: 'run-test',
      type: 'execution.completed',
      payload: {
        findingId: 'finding-1',
        reproductionHash: 'a'.repeat(64),
        revision: 'pr',
        status: 'fail',
        durationMs: 120,
        totalTests: 4,
        failedTests: 1,
      },
      createdAt: '2026-07-20T12:00:00.000Z',
    })

    expect(parsed.type).toBe('execution.completed')
  })

  it('accepts bounded local security scan evidence', () => {
    const parsed = DashboardEventSchema.parse({
      sequence: 2,
      runId: 'run-test',
      type: 'security.scan.completed',
      payload: {
        signalCount: 1,
        ruleIds: ['authorization-guard-removed'],
      },
      createdAt: '2026-07-20T12:00:00.000Z',
    })

    expect(parsed.type).toBe('security.scan.completed')
  })

  it('accepts bounded local browser scan evidence', () => {
    const parsed = DashboardEventSchema.parse({
      sequence: 3,
      runId: 'run-test',
      type: 'browser.scan.completed',
      payload: {
        signalCount: 1,
        ruleIds: ['form-submit-handler-replaced'],
      },
      createdAt: '2026-07-20T12:00:00.000Z',
    })

    expect(parsed.type).toBe('browser.scan.completed')
  })

  it('rejects unbounded human review notes', () => {
    expect(() => HumanReviewInputSchema.parse({
      decision: 'approve_candidate',
      note: 'x'.repeat(1_001),
    })).toThrow()
  })
})
