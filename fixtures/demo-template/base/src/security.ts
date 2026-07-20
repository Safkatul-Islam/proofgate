export interface InvoiceRecord {
  id: string
  ownerId: string
  total: number
}

export function getInvoiceForUser(
  invoice: InvoiceRecord,
  viewerId: string,
): InvoiceRecord | null {
  if (invoice.ownerId !== viewerId) {
    return null
  }

  return invoice
}
