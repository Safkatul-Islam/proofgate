import { describe, expect, it } from 'vitest'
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

  it.each([
    ["import { readFileSync } from 'node:fs'", 'disallowed module'],
    ["import { it } from 'vitest'; import { x } from '../src/x.ts'; it('x', () => fetch('https://example.com'))", 'blocked runtime identifier'],
    ["import { it } from 'vitest'; import { x } from '../src/x.ts'; it('x', () => x['constructor'])", 'computed property access'],
  ])('rejects unsafe model code', (content, message) => {
    expect(() => assertSafeModelTest(content)).toThrow(message)
  })
})
