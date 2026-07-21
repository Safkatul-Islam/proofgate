import type {
  ExecutionStatus,
  InvestigationTask,
} from '@proofgate/contracts'
import type {
  PullRequestContext,
  RepositoryFileContext,
} from '../context/repository-context.ts'

export interface InvestigatorPreviousAttempt {
  readonly reproductionId: string
  readonly claim: string
  readonly testContent: string
  readonly baseStatus: ExecutionStatus
  readonly prStatus: ExecutionStatus
}

export interface InvestigatorPromptInput {
  readonly task: InvestigationTask
  readonly targetFiles: readonly RepositoryFileContext[]
  readonly relevantDiff: string
  readonly previousAttempt?: InvestigatorPreviousAttempt
}

export function selectRelevantDiff(
  diff: string,
  relevantPaths: ReadonlySet<string>,
): string {
  const sections = diff.split(/(?=^diff --git )/m)
  return sections
    .filter((section) => {
      const header = /^diff --git a\/([^\s]+) b\/([^\s]+)$/m.exec(section)
      if (!header) return false
      return header[1] === header[2] && relevantPaths.has(header[2]!)
    })
    .join('')
}

export function buildInvestigatorPromptInput(options: {
  readonly task: InvestigationTask
  readonly context: PullRequestContext
  readonly previousAttempt?: InvestigatorPreviousAttempt
}): InvestigatorPromptInput {
  const relevantPaths = new Set(options.task.targetFiles)
  if (options.task.lane === 'plausible_safe_helper') {
    relevantPaths.add('src/sanitize.ts')
  }
  const relevantDiff = selectRelevantDiff(options.context.diff, relevantPaths)
  if (!relevantDiff) {
    throw new Error(`No pull-request diff is available for investigator ${options.task.id}`)
  }

  return {
    task: options.task,
    targetFiles: options.context.files.filter((file) => relevantPaths.has(file.path)),
    relevantDiff,
    ...(options.previousAttempt ? { previousAttempt: options.previousAttempt } : {}),
  }
}
