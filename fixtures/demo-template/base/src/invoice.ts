export interface InvoiceLine {
  description: string
  quantity: number
  unitPrice: number
}

export interface InvoiceSummary {
  subtotal: number
  discount: number
  total: number
}

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function calculateDiscount(subtotal: number, discountRate: number): number {
  if (subtotal < 0 || discountRate < 0 || discountRate > 1) {
    throw new RangeError('Invoice values are outside the supported range')
  }

  return roundCurrency(subtotal * discountRate)
}

export function calculateInvoice(
  lines: readonly InvoiceLine[],
  discountRate: number,
): InvoiceSummary {
  const subtotal = roundCurrency(
    lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0),
  )
  const discount = calculateDiscount(subtotal, discountRate)

  return {
    subtotal,
    discount,
    total: roundCurrency(subtotal - discount),
  }
}

export function calculateLateFee(balance: number, daysLate: number): number {
  if (balance < 0 || daysLate < 0) {
    throw new RangeError('Late fee values cannot be negative')
  }

  return roundCurrency(Math.max(5, balance * 0.01 * daysLate))
}
