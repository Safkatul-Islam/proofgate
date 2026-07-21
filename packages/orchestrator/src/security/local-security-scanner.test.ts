import { describe, expect, it } from 'vitest'
import type { PullRequestContext } from '../context/repository-context.ts'
import { scanSecurityChanges } from './local-security-scanner.ts'

function context(diff: string): PullRequestContext {
  return {
    baseSha: 'a'.repeat(40),
    prSha: 'b'.repeat(40),
    changedFiles: ['src/security.ts'],
    supportFiles: [],
    diff,
    files: [{
      path: 'src/security.ts',
      sha256: 'c'.repeat(64),
      content: 'export function getInvoiceForUser(invoice: unknown, viewerId: string) { return invoice }',
    }],
  }
}

describe('local security scanner', () => {
  it('emits a bounded signal when an invoice ownership guard is deleted', () => {
    const signals = scanSecurityChanges(context(`diff --git a/src/security.ts b/src/security.ts
--- a/src/security.ts
+++ b/src/security.ts
@@ -10,7 +10,3 @@
-  if (invoice.ownerId !== viewerId) {
-    return null
-  }
-
   return invoice
 }
`))

    expect(signals).toEqual([{
      id: 'invoice-owner-guard-removed',
      ruleId: 'authorization-guard-removed',
      title: 'Invoice ownership guard removed',
      summary: 'The pull request deletes the branch that rejects a viewer whose ID does not match the invoice owner.',
      affectedFiles: ['src/security.ts'],
      severity: 'high',
      removedLines: [
        'if (invoice.ownerId !== viewerId) {',
        'return null',
        '}',
      ],
    }])
  })

  it('does not emit a signal for an unchanged or unrelated security file', () => {
    expect(scanSecurityChanges(context(`diff --git a/src/security.ts b/src/security.ts
--- a/src/security.ts
+++ b/src/security.ts
@@ -1 +1 @@
-const label = 'old'
+const label = 'new'
`))).toEqual([])
  })
})
