import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { resolve } from 'node:path'
import { SafeRelativePathSchema } from '@proofgate/contracts'
import { runGit } from '../git/git-client.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'

const MAX_FILE_BYTES = 32 * 1024
const MAX_DIFF_BYTES = 64 * 1024

export interface RepositoryFileContext {
  readonly path: string
  readonly sha256: string
  readonly content: string
}

export interface PullRequestContext {
  readonly baseSha: string
  readonly prSha: string
  readonly changedFiles: readonly string[]
  readonly supportFiles: readonly string[]
  readonly diff: string
  readonly files: readonly RepositoryFileContext[]
}

function byteLength(value: string): number {
  return Buffer.byteLength(value, 'utf8')
}

function comparablePath(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export async function readBoundedRepositoryFile(
  worktreeRoot: string,
  relativePath: string,
  allowedPaths: ReadonlySet<string>,
): Promise<RepositoryFileContext> {
  const safePath = SafeRelativePathSchema.parse(relativePath)
  if (!allowedPaths.has(safePath)) {
    throw new Error(`Repository file is outside the agent allowlist: ${safePath}`)
  }

  const absolutePath = assertContainedPath(worktreeRoot, resolve(worktreeRoot, safePath))
  const stats = await lstat(absolutePath)
  if (!stats.isFile() || stats.isSymbolicLink()) {
    throw new Error(`Repository context must be a regular file: ${safePath}`)
  }
  const canonicalRoot = await realpath(worktreeRoot)
  const canonicalPath = assertContainedPath(canonicalRoot, await realpath(absolutePath))
  if (comparablePath(canonicalPath) !== comparablePath(absolutePath)) {
    throw new Error(`Repository context may not traverse links: ${safePath}`)
  }
  if (stats.size > MAX_FILE_BYTES) {
    throw new Error(`Repository context file exceeds ${MAX_FILE_BYTES} bytes: ${safePath}`)
  }

  const content = await readFile(absolutePath, 'utf8')
  return Object.freeze({
    path: safePath,
    sha256: createHash('sha256').update(content).digest('hex'),
    content,
  })
}

export async function buildPullRequestContext(options: {
  readonly repositoryRoot: string
  readonly prWorktreeRoot: string
  readonly baseSha: string
  readonly prSha: string
  readonly changedFiles: readonly string[]
  readonly supportFiles?: readonly string[]
}): Promise<PullRequestContext> {
  const changedFiles = options.changedFiles.map((path) => SafeRelativePathSchema.parse(path))
  const supportFiles = (options.supportFiles ?? []).map((path) =>
    SafeRelativePathSchema.parse(path),
  )
  const contextPaths = [...changedFiles, ...supportFiles]
  if (new Set(contextPaths).size !== contextPaths.length) {
    throw new Error('Repository context paths must be unique')
  }
  const allowedPaths = new Set(contextPaths)
  const diff = await runGit(options.repositoryRoot, [
    'diff',
    '--no-ext-diff',
    '--unified=40',
    options.baseSha,
    options.prSha,
    '--',
    ...changedFiles,
  ])
  if (byteLength(diff) > MAX_DIFF_BYTES) {
    throw new Error(`Pull-request diff exceeds ${MAX_DIFF_BYTES} bytes`)
  }

  const files = await Promise.all(
    contextPaths.map((path) =>
      readBoundedRepositoryFile(options.prWorktreeRoot, path, allowedPaths),
    ),
  )

  return Object.freeze({
    baseSha: options.baseSha,
    prSha: options.prSha,
    changedFiles: Object.freeze([...changedFiles]),
    supportFiles: Object.freeze([...supportFiles]),
    diff,
    files: Object.freeze(files),
  })
}
