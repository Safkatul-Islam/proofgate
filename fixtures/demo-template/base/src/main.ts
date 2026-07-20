import './style.css'
import { calculateInvoice } from './invoice.ts'
import { renderCustomerNote } from './sanitize.ts'

const form = document.querySelector<HTMLFormElement>('#invoice-form')
const totalOutput = document.querySelector<HTMLOutputElement>('#invoice-total')
const notePreview = document.querySelector<HTMLDivElement>('#customer-note-preview')

if (!form || !totalOutput || !notePreview) {
  throw new Error('Invoice UI failed to initialize')
}

form.addEventListener('submit', (event) => {
  event.preventDefault()

  const formData = new FormData(form)
  const subtotal = Number(formData.get('subtotal'))
  const discountRate = Number(formData.get('discount'))
  const note = String(formData.get('customerNote') ?? '')
  const invoice = calculateInvoice(
    [{ description: 'Professional services', quantity: 1, unitPrice: subtotal }],
    discountRate,
  )

  totalOutput.value = `$${invoice.total.toFixed(2)}`
  notePreview.innerHTML = renderCustomerNote(note)
})
