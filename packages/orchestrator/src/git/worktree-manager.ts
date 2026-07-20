import { access, lstat, mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { runGit } from './git-client.ts'
import { assertContainedPath, assertSafeIdentifier } from '../runtime/path-policy.ts'

export interface WorktreeSet {
  readonly runRoot: string
  readonly base: string
  readonly pr: string
  readonly patched: string
  readonly baseSha: string
  readonly prSha: string
}

export interface WorktreeRequest {
  readonly repositoryRoot: string
  readonly runtimeRoot: string
  readonly runId: string
  readonly baseRef: string
  readonly prRef: string
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false
    }
    throw error
  }
}

export class WorktreeManager {
  async create(request: WorktreeRequest): Promise<WorktreeSet> {
    assertSafeIdentifier(request.runId, 'Run ID')
    await access(resolve(request.repositoryRoot, '.git'))

    const runRoot = assertContainedPath(
      request.runtimeRoot,
      resolve(request.runtimeRoot, 'runs', request.runId),
    )
    if (await pathExists(runRoot)) {
      throw new Error(`Run root already exists: ${runRoot}`)
    }

    const worktreeRoot = resolve(runRoot, 'worktrees')
    const base = assertContainedPath(runRoot, resolve(worktreeRoot, 'base'))
    const pr = assertContainedPath(runRoot, resolve(worktreeRoot, 'pr'))
    const patched = assertContainedPath(runRoot, resolve(worktreeRoot, 'patched'))
    const baseSha = await runGit(request.repositoryRoot, [
      'rev-parse',
      '--verify',
      `${request.baseRef}^{commit}`,
    ])
    const prSha = await runGit(request.repositoryRoot, [
      'rev-parse',
      '--verify',
      `${request.prRef}^{commit}`,
    ])

    await mkdir(worktreeRoot, { recursive: true })
    const added: string[] = []
    try {
      for (const [path, revision] of [
        [base, baseSha],
        [pr, prSha],
        [patched, prSha],
      ] as const) {
        await runGit(request.repositoryRoot, ['worktree', 'add', '--detach', path, revision])
        added.push(path)
      }
    } catch (error) {
      for (const path of added.reverse()) {
        await runGit(request.repositoryRoot, ['worktree', 'remove', '--force', path]).catch(
          () => undefined,
        )
      }
      await rm(runRoot, { force: true, recursive: true })
      throw error
    }

    return { runRoot, base, pr, patched, baseSha, prSha }
  }

  async dispose(repositoryRoot: string, worktrees: WorktreeSet): Promise<void> {
    for (const path of [worktrees.patched, worktrees.pr, worktrees.base]) {
      if (await pathExists(path)) {
        await runGit(repositoryRoot, ['worktree', 'remove', '--force', path])
      }
    }
    await runGit(repositoryRoot, ['worktree', 'prune'])
  }
}
