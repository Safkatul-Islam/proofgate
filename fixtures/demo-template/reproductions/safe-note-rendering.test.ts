import { describe, expect, it } from 'vitest'
import { renderCustomerNote } from '../src/sanitize.ts'

describe('customer note HTML handling', () => {
  it('escapes active markup before creating the rendered fragment', () => {
    const rendered = renderCustomerNote('<img src=x onerror=alert(1)>')

    expect(rendered).not.toContain('<img')
    expect(rendered).toContain('&lt;img')
  })
})
