import type { InvestigationTask } from '@proofgate/contracts'
import { describe, expect, it } from 'vitest'
import type { PullRequestContext } from '../context/repository-context.ts'
import { buildInvestigatorPromptInput } from './investigator-context.ts'

const task: InvestigationTask = {
  id: 'discount-rounding',
  lane: 'changed_behavior',
  title: 'Discount rounding',
  hypothesis: 'Check the changed currency behavior.',
  targetFiles: ['src/invoice.ts'],
  priority: 'high',
}

const context: PullRequestContext = {
  baseSha: 'a'.repeat(40),
  prSha: 'b'.repeat(40),
  changedFiles: ['src/invoice.ts', 'src/main.ts'],
  supportFiles: [],
  diff: `diff --git a/src/invoice.ts b/src/invoice.ts
--- a/src/invoice.ts
+++ b/src/invoice.ts
@@ -1 +1 @@
-return roundCurrency(value)
+return Math.floor(value * 100) / 100
diff --git a/src/main.ts b/src/main.ts
--- a/src/main.ts
+++ b/src/main.ts
@@ -1 +1 @@
-submit
+change
`,
  files: [
    { path: 'src/invoice.ts', sha256: 'c'.repeat(64), content: 'invoice source' },
    { path: 'src/main.ts', sha256: 'd'.repeat(64), content: 'main source' },
  ],
}

describe('investigator prompt context', () => {
  it('preserves the task-relevant removed and added diff without unrelated files', () => {
    const input = buildInvestigatorPromptInput({ task, context })

    expect(input.relevantDiff).toContain('-return roundCurrency(value)')
    expect(input.relevantDiff).toContain('+return Math.floor(value * 100) / 100')
    expect(input.relevantDiff).not.toContain('src/main.ts')
    expect(input.targetFiles.map((file) => file.path)).toEqual(['src/invoice.ts'])
  })
})
