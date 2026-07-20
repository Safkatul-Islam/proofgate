import { describe, expect, it } from 'vitest'
import { calculateDiscount } from '../src/invoice.ts'

describe('fractional discount rounding', () => {
  it('rounds to the nearest cent', () => {
    expect(calculateDiscount(19.99, 0.15)).toBe(3)
  })
})
