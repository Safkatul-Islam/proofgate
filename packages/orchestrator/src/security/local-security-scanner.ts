import { SecuritySignalSchema, type SecuritySignal } from '@proofgate/contracts'
import { selectRelevantDiff } from '../agents/investigator-context.ts'
import type { PullRequestContext } from '../context/repository-context.ts'

const SECURITY_PATH = 'src/security.ts'

function deletedLines(diff: string): readonly string[] {
  return diff
    .split(/\r?\n/)
    .filter((line) => line.startsWith('-') && !line.startsWith('---'))
    .map((line) => line.slice(1).trim())
    .filter(Boolean)
}

export function scanSecurityChanges(context: PullRequestContext): readonly SecuritySignal[] {
  if (!context.changedFiles.includes(SECURITY_PATH)) {
    return []
  }

  const relevantDiff = selectRelevantDiff(context.diff, new Set([SECURITY_PATH]))
  const removed = deletedLines(relevantDiff)
  const removedOwnerMismatch = removed.includes('if (invoice.ownerId !== viewerId) {')
  const removedDenial = removed.includes('return null')

  if (!removedOwnerMismatch || !removedDenial) {
    return []
  }

  return Object.freeze([
    SecuritySignalSchema.parse({
      id: 'invoice-owner-guard-removed',
      ruleId: 'authorization-guard-removed',
      title: 'Invoice ownership guard removed',
      summary: 'The pull request deletes the branch that rejects a viewer whose ID does not match the invoice owner.',
      affectedFiles: [SECURITY_PATH],
      severity: 'high',
      removedLines: removed.filter((line) =>
        line === 'if (invoice.ownerId !== viewerId) {' ||
        line === 'return null' ||
        line === '}',
      ),
    }),
  ])
}
