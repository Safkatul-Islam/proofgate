import { describe, expect, it } from 'vitest'
import type { BrowserInvestigatorResult, BrowserSignal } from '@proofgate/contracts'
import {
  assertValidP2BrowserResult,
  normalizeP2BrowserResult,
} from './p2-browser-output-policy.ts'

const signal: BrowserSignal = {
  id: 'invoice-form-submit-handler',
  ruleId: 'form-submit-handler-replaced',
  title: 'Invoice form submit handler replaced',
  summary: 'Explicit submission behavior may be broken.',
  affectedFiles: ['src/main.ts'],
  severity: 'high',
  removedEvent: 'submit',
  addedEvent: 'change',
}

const result: BrowserInvestigatorResult = {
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
  rationale: 'The flow exercises explicit form submission and observes the rendered total.',
}

describe('P2 browser output policy', () => {
  it('accepts the bounded seeded browser flow', () => {
    expect(() => assertValidP2BrowserResult(signal, result)).not.toThrow()
  })

  it('guarantees the scanner signal files when the model omits them', () => {
    const missingFile: BrowserInvestigatorResult = {
      ...result,
      reproduction: { ...result.reproduction, affectedFiles: ['src/other.ts'] },
    }
    const normalized = normalizeP2BrowserResult(signal, missingFile)
    expect(normalized.reproduction.affectedFiles).toContain('src/main.ts')
    // Original is untouched (immutable normalization).
    expect(missingFile.reproduction.affectedFiles).toEqual(['src/other.ts'])
    expect(() => assertValidP2BrowserResult(signal, normalized)).not.toThrow()
  })

  it.each([
    ['wrong signal', { ...result, signalId: 'different-signal' }],
    ['wrong form', { ...result, reproduction: { ...result.reproduction, steps: [{ action: 'submit', locator: { by: 'id', value: 'other-form' } }, result.reproduction.steps[1]] } }],
    ['unsafe assertion', { ...result, reproduction: { ...result.reproduction, steps: [result.reproduction.steps[0], { action: 'expect_text', locator: { by: 'id', value: 'invoice-total' }, operator: 'equal', value: '$0.00' }] } }],
  ])('rejects %s', (_label, candidate) => {
    expect(() => assertValidP2BrowserResult(signal, candidate as BrowserInvestigatorResult)).toThrow()
  })
})
