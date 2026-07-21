import { describe, expect, it } from 'vitest'
import type { InvestigationTask, InvestigatorResult } from '@proofgate/contracts'
import {
  CHANGE_MAPPER_INSTRUCTIONS,
  INVESTIGATOR_INSTRUCTIONS,
} from '../agents/prompts.ts'
import {
  assertValidP0CChangeMap,
  assertValidP0CInvestigatorResult,
  normalizeP0CInvestigatorResult,
} from './p0c-output-policy.ts'
import { assertSafeModelTest } from './reproduction-policy.ts'

describe('model reproduction policy', () => {
  it('accepts a bounded product assertion', () => {
    expect(() => assertSafeModelTest(`
      import { describe, expect, it } from 'vitest'
      import { calculateDiscount } from '../src/invoice.ts'
      describe('rounding', () => {
        it('rounds cents', () => expect(calculateDiscount(19.99, 0.15)).toBe(3))
      })
    `)).not.toThrow()
  })

  it('tells investigators to use the import form accepted by policy', () => {
    expect(INVESTIGATOR_INSTRUCTIONS).toContain('top-level static named import')
    expect(INVESTIGATOR_INSTRUCTIONS).toContain('Dynamic import() is rejected')
    expect(INVESTIGATOR_INSTRUCTIONS).toContain('new expressions are rejected')
  })

  it('keeps P0C mapper tasks inside the Node correctness lane', () => {
    expect(CHANGE_MAPPER_INSTRUCTIONS).toContain('Node-only correctness tasks')
    expect(CHANGE_MAPPER_INSTRUCTIONS).toContain('Defer authorization and security')
    expect(CHANGE_MAPPER_INSTRUCTIONS).toContain('Defer DOM and browser-event')
    expect(CHANGE_MAPPER_INSTRUCTIONS).toContain('zero-balance late-fee invariant')
    expect(INVESTIGATOR_INSTRUCTIONS).toContain('complete supplied sanitize helper')
  })

  it('rejects a plausible-safe lane routed to the invoice module', () => {
    expect(() => assertValidP0CChangeMap({
      summary: 'Invalid lane routing.',
      components: [
        { path: 'src/invoice.ts', reason: 'Changed.' },
        { path: 'src/main.ts', reason: 'Changed.' },
      ],
      investigationTasks: [
        {
          id: 'changed',
          lane: 'changed_behavior',
          title: 'Changed behavior',
          hypothesis: 'Changed calculation.',
          targetFiles: ['src/invoice.ts'],
          priority: 'high',
        },
        {
          id: 'adjacent',
          lane: 'adjacent_invariant',
          title: 'Adjacent invariant',
          hypothesis: 'Adjacent calculation.',
          targetFiles: ['src/invoice.ts'],
          priority: 'medium',
        },
        {
          id: 'safe',
          lane: 'plausible_safe_helper',
          title: 'Safe helper',
          hypothesis: 'Plausible concern.',
          targetFiles: ['src/invoice.ts'],
          priority: 'low',
        },
      ],
    }, new Set(['src/invoice.ts', 'src/main.ts']))).toThrow(
      'plausible_safe_helper must target only src/main.ts',
    )
  })

  it('guarantees plausible-safe lane targets when the model omits src/main.ts', () => {
    const task: InvestigationTask = {
      id: 'safe',
      lane: 'plausible_safe_helper',
      title: 'Customer note escaping',
      hypothesis: 'A plausible HTML handling concern may be safe.',
      targetFiles: ['src/main.ts'],
      priority: 'low',
    }
    // The model returned a valid, safe reproduction but only listed the helper
    // it imported, omitting the lane's PR file. This previously aborted the run.
    const result: InvestigatorResult = {
      taskId: 'safe',
      severity: 'medium',
      confidence: 50,
      reproduction: {
        id: 'safe-note-check',
        claim: 'Active markup is escaped by the sanitizer.',
        affectedFiles: ['src/sanitize.ts'],
        testContent: [
          "import { describe, expect, it } from 'vitest'",
          "import { renderNote } from '../src/sanitize.ts'",
          "describe('note', () => { it('escapes', () => expect(renderNote('<b>')).toContain('&lt;')) })",
        ].join('\n'),
      },
      rationale: 'The imported sanitizer escapes active markup.',
    }

    const normalized = normalizeP0CInvestigatorResult(task, result)
    expect(normalized.reproduction.affectedFiles).toContain('src/main.ts')
    expect(normalized.reproduction.affectedFiles).toContain('src/sanitize.ts')
    // The original result is untouched (immutable normalization).
    expect(result.reproduction.affectedFiles).toEqual(['src/sanitize.ts'])
    // The normalized result now satisfies the validator that used to reject it.
    expect(() => assertValidP0CInvestigatorResult(task, normalized)).not.toThrow()
  })

  it('does not duplicate lane targets the model already supplied', () => {
    const task: InvestigationTask = {
      id: 'changed',
      lane: 'changed_behavior',
      title: 'Changed behavior',
      hypothesis: 'Changed calculation.',
      targetFiles: ['src/invoice.ts'],
      priority: 'high',
    }
    const result: InvestigatorResult = {
      taskId: 'changed',
      severity: 'high',
      confidence: 80,
      reproduction: {
        id: 'discount-rounding-check',
        claim: 'Discount rounds to the nearest cent.',
        affectedFiles: ['src/invoice.ts'],
        testContent: [
          "import { describe, expect, it } from 'vitest'",
          "import { calculateDiscount } from '../src/invoice.ts'",
          "describe('rounding', () => { it('rounds', () => expect(calculateDiscount(19.99, 0.15)).toBe(3)) })",
        ].join('\n'),
      },
      rationale: 'Rounding boundary distinguishes the implementations.',
    }

    const normalized = normalizeP0CInvestigatorResult(task, result)
    expect(normalized.reproduction.affectedFiles).toEqual(['src/invoice.ts'])
  })

  it.each([
    ["import { readFileSync } from 'node:fs'", 'disallowed module'],
    ["import { it } from 'vitest'; it('x', async () => await import('../src/x.ts'))", 'dynamic imports'],
    ["import { it } from 'vitest'; import { x } from '../src/x.ts'; it('x', () => fetch('https://example.com'))", 'blocked runtime identifier'],
    ["import { it } from 'vitest'; import { x } from '../src/x.ts'; it('x', () => x['constructor'])", 'computed property access'],
  ])('rejects unsafe model code', (content, message) => {
    expect(() => assertSafeModelTest(content)).toThrow(message)
  })
})
