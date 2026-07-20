import { describe, expect, it } from 'vitest'
import { renderCustomerNote } from '../src/sanitize.ts'

describe('customer note rendering', () => {
  it('escapes markup before returning the HTML fragment', () => {
    expect(renderCustomerNote('<strong>Paid</strong>')).toBe(
      '<p data-customer-note>&lt;strong&gt;Paid&lt;/strong&gt;</p>',
    )
  })
})
