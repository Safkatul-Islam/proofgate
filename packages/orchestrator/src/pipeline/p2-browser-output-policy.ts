import {
  BrowserInvestigatorResultSchema,
  BrowserSignalSchema,
  type BrowserInvestigatorResult,
  type BrowserSignal,
} from '@proofgate/contracts'

export function assertValidP2BrowserResult(
  signal: BrowserSignal,
  result: BrowserInvestigatorResult,
): void {
  BrowserSignalSchema.parse(signal)
  BrowserInvestigatorResultSchema.parse(result)
  if (result.signalId !== signal.id) {
    throw new Error(`Browser QA Investigator ${signal.id} returned output for ${result.signalId}`)
  }
  for (const affectedFile of signal.affectedFiles) {
    if (!result.reproduction.affectedFiles.includes(affectedFile)) {
      throw new Error(`Browser reproduction must affect ${affectedFile}`)
    }
  }
  if (result.reproduction.steps.length !== 2) {
    throw new Error('Seeded browser reproduction must contain exactly two bounded steps')
  }
  const [submit, assertion] = result.reproduction.steps
  if (
    submit?.action !== 'submit' ||
    submit.locator.by !== 'id' ||
    submit.locator.value !== 'invoice-form'
  ) {
    throw new Error('Seeded browser reproduction must submit #invoice-form')
  }
  if (
    assertion?.action !== 'expect_text' ||
    assertion.locator.by !== 'id' ||
    assertion.locator.value !== 'invoice-total' ||
    assertion.operator !== 'not_equal' ||
    assertion.value !== '$0.00'
  ) {
    throw new Error('Seeded browser reproduction must prove #invoice-total changes from $0.00')
  }
}
