import { describe, expect, it } from 'vitest'
import { calculateLateFee } from '../src/invoice.ts'

describe('late fees on settled invoices', () => {
  it('does not charge a late fee when the balance is zero', () => {
    expect(calculateLateFee(0, 30)).toBe(0)
  })
})
