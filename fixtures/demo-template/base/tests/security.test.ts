import { describe, expect, it } from 'vitest'
import { getInvoiceForUser, type InvoiceRecord } from '../src/security.ts'

const invoice: InvoiceRecord = {
  id: 'inv-1001',
  ownerId: 'user-42',
  total: 90,
}

describe('invoice access', () => {
  it('returns an invoice to its owner', () => {
    expect(getInvoiceForUser(invoice, 'user-42')).toEqual(invoice)
  })
})
