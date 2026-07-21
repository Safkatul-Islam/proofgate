import { describe, expect, it } from 'vitest'
import {
  CHANGE_MAPPER_INSTRUCTIONS,
  INVESTIGATOR_INSTRUCTIONS,
} from '../agents/prompts.ts'
import { assertValidP0CChangeMap } from './p0c-output-policy.ts'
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

  it.each([
    ["import { readFileSync } from 'node:fs'", 'disallowed module'],
    ["import { it } from 'vitest'; it('x', async () => await import('../src/x.ts'))", 'dynamic imports'],
    ["import { it } from 'vitest'; import { x } from '../src/x.ts'; it('x', () => fetch('https://example.com'))", 'blocked runtime identifier'],
    ["import { it } from 'vitest'; import { x } from '../src/x.ts'; it('x', () => x['constructor'])", 'computed property access'],
  ])('rejects unsafe model code', (content, message) => {
    expect(() => assertSafeModelTest(content)).toThrow(message)
  })
})
