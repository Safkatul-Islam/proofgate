import { BrowserSignalSchema, type BrowserSignal } from '@proofgate/contracts'
import { selectRelevantDiff } from '../agents/investigator-context.ts'
import type { PullRequestContext } from '../context/repository-context.ts'

const BROWSER_PATH = 'src/main.ts'

export function scanBrowserChanges(context: PullRequestContext): readonly BrowserSignal[] {
  if (!context.changedFiles.includes(BROWSER_PATH)) {
    return []
  }

  const relevantDiff = selectRelevantDiff(context.diff, new Set([BROWSER_PATH]))
  const removedSubmit = relevantDiff.split(/\r?\n/).some((line) =>
    line.startsWith('-') && !line.startsWith('---') && line.includes("addEventListener('submit'"),
  )
  const addedChange = relevantDiff.split(/\r?\n/).some((line) =>
    line.startsWith('+') && !line.startsWith('+++') && line.includes("addEventListener('change'"),
  )
  if (!removedSubmit || !addedChange) {
    return []
  }

  return Object.freeze([BrowserSignalSchema.parse({
    id: 'invoice-form-submit-handler',
    ruleId: 'form-submit-handler-replaced',
    title: 'Invoice form submit handler replaced',
    summary: 'The pull request replaces the invoice form submit listener with a change listener, leaving explicit submission behavior at risk.',
    affectedFiles: [BROWSER_PATH],
    severity: 'high',
    removedEvent: 'submit',
    addedEvent: 'change',
  })])
}
