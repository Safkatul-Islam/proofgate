import {
  InvestigatorResultSchema,
  SecuritySignalSchema,
  type InvestigatorResult,
  type SecuritySignal,
} from '@proofgate/contracts'
import { assertSafeModelTest } from './reproduction-policy.ts'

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
