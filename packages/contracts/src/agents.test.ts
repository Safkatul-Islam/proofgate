import { describe, expect, it } from 'vitest'
import {
  ChangeMapSchema,
  BrowserInvestigatorResultSchema,
  BrowserSignalSchema,
  InvestigatorResultSchema,
  PatchProposalSchema,
  SecuritySignalSchema,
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

  it('validates bounded local security scanner signals', () => {
    const signal = {
      id: 'invoice-owner-guard',
      ruleId: 'authorization-guard-removed',
      title: 'Invoice owner guard removed',
      summary: 'A PR deletion removes the owner mismatch branch.',
      affectedFiles: ['src/security.ts'],
      severity: 'high',
      removedLines: [
        'if (invoice.ownerId !== viewerId) {',
        'return null',
        '}',
      ],
    }

    expect(() => SecuritySignalSchema.parse(signal)).not.toThrow()
    expect(() => SecuritySignalSchema.parse({
      ...signal,
      affectedFiles: ['../outside.ts'],
    })).toThrow()
  })

  it('validates bounded browser signals and typed investigator flows', () => {
    const signal = {
      id: 'invoice-form-submit-handler',
      ruleId: 'form-submit-handler-replaced',
      title: 'Invoice submit handler replaced',
      summary: 'The PR replaces submit handling with change handling.',
      affectedFiles: ['src/main.ts'],
      severity: 'high',
      removedEvent: 'submit',
      addedEvent: 'change',
    }
    expect(() => BrowserSignalSchema.parse(signal)).not.toThrow()
    expect(() => BrowserInvestigatorResultSchema.parse({
      signalId: signal.id,
      severity: 'high',
      confidence: 96,
      reproduction: {
        id: 'invoice-form-submit',
        claim: 'Submitting the invoice form no longer updates the total.',
        affectedFiles: ['src/main.ts'],
        steps: [
          { action: 'submit', locator: { by: 'id', value: 'invoice-form' } },
          { action: 'expect_text', locator: { by: 'id', value: 'invoice-total' }, operator: 'not_equal', value: '$0.00' },
        ],
      },
      rationale: 'The flow observes the form submission result.',
    })).not.toThrow()
  })

  it('computes deterministic release recommendations', () => {
    expect(recommendRelease(['resolved', 'rejected_unreproduced'])).toBe('safe_to_merge')
    expect(recommendRelease(['resolved', 'pre_existing_defect'])).toBe(
      'merge_with_acknowledged_risk',
    )
    expect(recommendRelease(['resolved', 'inconclusive'])).toBe('blocked')
  })
})
