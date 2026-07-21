import { tool } from '@openai/agents'
import { SafeRelativePathSchema } from '@proofgate/contracts'
import { z } from 'zod'
import type { PullRequestContext } from '../context/repository-context.ts'
import { readBoundedRepositoryFile } from '../context/repository-context.ts'

export function createRepositoryTools(options: {
  readonly worktreeRoot: string
  readonly context: PullRequestContext
}) {
  const allowedPaths = new Set(options.context.files.map((file) => file.path))
  const readFileTool = tool({
    name: 'read_repository_file',
    description: 'Read one allowlisted changed repository file and return its path, sha256, and text.',
    parameters: z.strictObject({ path: SafeRelativePathSchema }),
    timeoutMs: 5_000,
    timeoutBehavior: 'raise_exception',
    execute: async ({ path }) =>
      JSON.stringify(await readBoundedRepositoryFile(options.worktreeRoot, path, allowedPaths)),
  })

  const readDiffTool = tool({
    name: 'get_pr_diff',
    description: 'Return the bounded unified diff between the base and pull-request revisions.',
    parameters: z.strictObject({}),
    timeoutMs: 5_000,
    timeoutBehavior: 'raise_exception',
    execute: () => options.context.diff,
  })

  return [readDiffTool, readFileTool] as const
}
