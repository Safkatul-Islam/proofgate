import { describe, expect, it } from 'vitest'
import { scanBrowserChanges } from './local-browser-scanner.ts'

const context = {
  baseSha: 'a'.repeat(40),
  prSha: 'b'.repeat(40),
  changedFiles: ['src/main.ts'],
  supportFiles: ['index.html'],
  files: [],
  diff: `diff --git a/src/main.ts b/src/main.ts
--- a/src/main.ts
+++ b/src/main.ts
@@ -14,2 +14,2 @@
-form.addEventListener('submit', (event) => {
+form.addEventListener('change', (event) => {
`,
} as const

describe('local browser scanner', () => {
  it('emits one bounded signal when submit handling is replaced with change handling', () => {
    expect(scanBrowserChanges(context)).toEqual([{
      id: 'invoice-form-submit-handler',
      ruleId: 'form-submit-handler-replaced',
      title: 'Invoice form submit handler replaced',
      summary: 'The pull request replaces the invoice form submit listener with a change listener, leaving explicit submission behavior at risk.',
      affectedFiles: ['src/main.ts'],
      severity: 'high',
      removedEvent: 'submit',
      addedEvent: 'change',
    }])
  })

  it('does not signal unrelated event changes', () => {
    expect(scanBrowserChanges({
      ...context,
      diff: context.diff.replace("'change'", "'input'"),
    })).toEqual([])
  })
})
