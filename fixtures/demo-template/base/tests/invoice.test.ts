import { describe, expect, it } from 'vitest'
import { calculateInvoice, calculateLateFee } from '../src/invoice.ts'

describe('invoice calculations', () => {
  it('applies a conventional percentage discount', () => {
    expect(
      calculateInvoice(
        [{ description: 'Consulting', quantity: 2, unitPrice: 50 }],
        0.1,
      ),
    ).toEqual({ subtotal: 100, discount: 10, total: 90 })
  })

  it('calculates a late fee for an outstanding balance', () => {
    expect(calculateLateFee(100, 10)).toBe(10)
  })
})
