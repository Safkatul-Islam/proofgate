import { resolve } from 'node:path'
import { runGit } from './git-client.ts'

const FIXED_PATCH_DATE = '2026-07-19T12:30:00-07:00'

export async function applyTrustedFixturePatch(options: {
  readonly worktreeRoot: string
  readonly patchPath: string
  readonly allowedFiles: readonly string[]
}): Promise<string> {
  await runGit(options.worktreeRoot, [
    'apply',
    '--whitespace=error-all',
    resolve(options.patchPath),
  ])
  const changedFiles = (await runGit(options.worktreeRoot, ['diff', '--name-only']))
    .split(/\r?\n/)
    .filter(Boolean)
    .sort()
  const allowedFiles = [...options.allowedFiles].sort()

  if (JSON.stringify(changedFiles) !== JSON.stringify(allowedFiles)) {
    throw new Error(`Fixture patch changed unexpected files: ${changedFiles.join(', ')}`)
  }

  await runGit(options.worktreeRoot, ['diff', '--check'])
  await runGit(options.worktreeRoot, ['add', '--all'])
  await runGit(
    options.worktreeRoot,
    [
      '-c',
      'user.name=Proofgate Patch',
      '-c',
      'user.email=patch@proofgate.local',
      '-c',
      'commit.gpgsign=false',
      'commit',
      '--no-verify',
      '-m',
      'Fix discount rounding',
    ],
    {
      env: {
        GIT_AUTHOR_DATE: FIXED_PATCH_DATE,
        GIT_COMMITTER_DATE: FIXED_PATCH_DATE,
      },
    },
  )

  return await runGit(options.worktreeRoot, ['rev-parse', 'HEAD'])
}
