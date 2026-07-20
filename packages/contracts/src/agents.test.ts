import { describe, expect, it } from 'vitest'
import {
  ChangeMapSchema,
  InvestigatorResultSchema,
  PatchProposalSchema,
  recommendRelease,
} from './index.ts'

describe('agent contracts', () => {
  it('requires exactly three mapper-generated investigation tasks', () => {
    const task = {
      id: 'discount-rounding',
      title: 'Discount rounding',
      hypothesis: 'Fractional discounts are rounded down.',
      targetFiles: ['src/invoice.ts'],
      priority: 'high',
    }
    expect(() => ChangeMapSchema.parse({
      summary: 'Invoice behavior changed.',
      components: [{ path: 'src/invoice.ts', reason: 'Discount calculation changed.' }],
      investigationTasks: [task, { ...task, id: 'second-task' }],
    })).toThrow()
  })

  it('rejects malformed investigation and patch paths', () => {
    expect(() => InvestigatorResultSchema.parse({
      taskId: 'discount-rounding',
      severity: 'high',
      confidence: 90,
      reproduction: {
        id: 'discount-rounding',
        claim: 'Regression',
        affectedFiles: ['../outside.ts'],
        testContent: 'test',
      },
      rationale: 'Evidence',
    })).toThrow()

    expect(() => PatchProposalSchema.parse({
      findingIds: ['finding'],
      summary: 'Patch',
      edits: [{ path: '../outside.ts', expectedSha256: '0'.repeat(64), content: 'x' }],
      risks: [],
    })).toThrow()
  })

  it('computes deterministic release recommendations', () => {
    expect(recommendRelease(['resolved', 'rejected_unreproduced'])).toBe('safe_to_merge')
    expect(recommendRelease(['resolved', 'pre_existing_defect'])).toBe(
      'merge_with_acknowledged_risk',
    )
    expect(recommendRelease(['resolved', 'inconclusive'])).toBe('blocked')
  })
})
