import type { InvestigatorResult, SecuritySignal } from '@proofgate/contracts'
import { describe, expect, it } from 'vitest'
import {
  assertValidP1SecurityResult,
  normalizeP1SecurityResult,
} from './p1-security-output-policy.ts'

const signal: SecuritySignal = {
  id: 'invoice-owner-guard-removed',
  ruleId: 'authorization-guard-removed',
  title: 'Invoice ownership guard removed',
  summary: 'The owner mismatch branch was deleted.',
  affectedFiles: ['src/security.ts'],
  severity: 'high',
  removedLines: ['if (invoice.ownerId !== viewerId) {', 'return null', '}'],
}

const result: InvestigatorResult = {
  taskId: signal.id,
  severity: 'high',
  confidence: 98,
  reproduction: {
    id: 'cross-tenant-invoice-access',
    claim: 'A viewer can read an invoice owned by another user.',
    affectedFiles: ['src/security.ts'],
    testContent: `import { describe, expect, it } from 'vitest'
import { getInvoiceForUser } from '../src/security.ts'
describe('invoice authorization', () => {
  it('denies a non-owner', () => expect(getInvoiceForUser({ id: 'i', ownerId: 'owner', total: 10 }, 'attacker')).toBeNull())
})
`,
  },
  rationale: 'A non-owner request safely demonstrates the authorization boundary.',
}

describe('P1 security output policy', () => {
  it('accepts a safe reproduction bound to the scanner signal', () => {
    expect(() => assertValidP1SecurityResult(signal, result)).not.toThrow()
  })

  it('guarantees the scanner signal files when the model omits them', () => {
    const missingFile: InvestigatorResult = {
      ...result,
      reproduction: { ...result.reproduction, affectedFiles: ['src/other.ts'] },
    }
    const normalized = normalizeP1SecurityResult(signal, missingFile)
    expect(normalized.reproduction.affectedFiles).toContain('src/security.ts')
    // Original is untouched (immutable normalization).
    expect(missingFile.reproduction.affectedFiles).toEqual(['src/other.ts'])
    expect(() => assertValidP1SecurityResult(signal, normalized)).not.toThrow()
  })

  it('rejects a result that targets a different task or product import', () => {
    expect(() => assertValidP1SecurityResult(signal, { ...result, taskId: 'other-task' })).toThrow()
    expect(() => assertValidP1SecurityResult(signal, {
      ...result,
      reproduction: {
        ...result.reproduction,
        testContent: result.reproduction.testContent.replace('../src/security.ts', '../src/invoice.ts'),
      },
    })).toThrow()
  })
})
