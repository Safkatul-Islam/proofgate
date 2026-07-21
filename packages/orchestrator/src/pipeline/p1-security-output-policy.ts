import {
  InvestigatorResultSchema,
  SecuritySignalSchema,
  type InvestigatorResult,
  type SecuritySignal,
} from '@proofgate/contracts'
import { assertSafeModelTest } from './reproduction-policy.ts'

// The signal's affected files are deterministic scanner output, so guarantee
// they are present rather than aborting the run when the model omits one. The
// authorization test content is still independently validated below.
export function normalizeP1SecurityResult(
  signal: SecuritySignal,
  result: InvestigatorResult,
): InvestigatorResult {
  const affectedFiles = Array.from(
    new Set([...result.reproduction.affectedFiles, ...signal.affectedFiles]),
  )
  return {
    ...result,
    reproduction: { ...result.reproduction, affectedFiles },
  }
}

export function assertValidP1SecurityResult(
  signal: SecuritySignal,
  result: InvestigatorResult,
): void {
  SecuritySignalSchema.parse(signal)
  InvestigatorResultSchema.parse(result)
  if (result.taskId !== signal.id) {
    throw new Error(`Security Investigator ${signal.id} returned output for ${result.taskId}`)
  }
  for (const affectedFile of signal.affectedFiles) {
    if (!result.reproduction.affectedFiles.includes(affectedFile)) {
      throw new Error(`Security reproduction must affect ${affectedFile}`)
    }
  }
  assertSafeModelTest(result.reproduction.testContent, {
    requiredProductImport: '../src/security.ts',
  })
}
