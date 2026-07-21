import { describe, expect, it } from 'vitest'
import {
  ChangeMapSchema,
  InvestigatorResultSchema,
  PatchProposalSchema,
  recommendRelease,
} from './index.ts'

describe('agent contracts', () => {
  it('requires exactly one task for each P0C investigation lane', () => {
    const task = {
      id: 'discount-rounding',
      lane: 'changed_behavior',
      title: 'Discount rounding',
      hypothesis: 'Fractional discounts are rounded down.',
      targetFiles: ['src/invoice.ts'],
      priority: 'high',
    }
    const valid = {
      summary: 'Three bounded lanes.',
      components: [{ path: 'src/invoice.ts', reason: 'Calculation changed.' }],
      investigationTasks: [
        { ...task, lane: 'changed_behavior' },
        { ...task, id: 'adjacent-check', lane: 'adjacent_invariant' },
        { ...task, id: 'safe-helper-check', lane: 'plausible_safe_helper' },
      ],
    }

    expect(() => ChangeMapSchema.parse(valid)).not.toThrow()
    expect(() => ChangeMapSchema.parse({
      ...valid,
      investigationTasks: valid.investigationTasks.map((entry) => ({
        ...entry,
        lane: 'changed_behavior',
      })),
    })).toThrow()
  })

  it('requires exactly three mapper-generated investigation tasks', () => {
    const task = {
      id: 'discount-rounding',
      lane: 'changed_behavior',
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
