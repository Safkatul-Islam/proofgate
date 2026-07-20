import { createHash } from 'node:crypto'
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises'
import { extname, resolve } from 'node:path'
import { PatchProposalSchema, type PatchProposal } from '@proofgate/contracts'
import { runGit } from '../git/git-client.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'

const FIXED_PATCH_DATE = '2026-07-20T09:00:00-07:00'

interface ValidatedEdit {
  readonly path: string
  readonly absolutePath: string
  readonly originalContent: string
  readonly content: string
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function comparablePath(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

export async function validateModelPatch(options: {
  readonly worktreeRoot: string
  readonly proposal: PatchProposal
  readonly allowedFiles: ReadonlySet<string>
}): Promise<readonly ValidatedEdit[]> {
  const proposal = PatchProposalSchema.parse(options.proposal)
  const seen = new Set<string>()
  const edits: ValidatedEdit[] = []

  for (const edit of proposal.edits) {
    if (seen.has(edit.path)) {
      throw new Error(`Patch proposal repeats a file: ${edit.path}`)
    }
    seen.add(edit.path)

    if (!options.allowedFiles.has(edit.path)) {
      throw new Error(`Patch proposal targets an unconfirmed file: ${edit.path}`)
    }
    if (!edit.path.startsWith('src/') || extname(edit.path) !== '.ts') {
      throw new Error(`Patch proposal may change only TypeScript product source: ${edit.path}`)
    }

    const absolutePath = assertContainedPath(
      options.worktreeRoot,
      resolve(options.worktreeRoot, edit.path),
    )
    const stats = await lstat(absolutePath)
    if (!stats.isFile() || stats.isSymbolicLink()) {
      throw new Error(`Patch target must be a regular file: ${edit.path}`)
    }
    const canonicalRoot = await realpath(options.worktreeRoot)
    const canonicalPath = assertContainedPath(canonicalRoot, await realpath(absolutePath))
    if (comparablePath(canonicalPath) !== comparablePath(absolutePath)) {
      throw new Error(`Patch target may not traverse links: ${edit.path}`)
    }
    const originalContent = await readFile(absolutePath, 'utf8')
    if (sha256(originalContent) !== edit.expectedSha256) {
      throw new Error(`Patch target changed after agent inspection: ${edit.path}`)
    }
    if (edit.content === originalContent) {
      throw new Error(`Patch proposal does not change file content: ${edit.path}`)
    }

    edits.push({ path: edit.path, absolutePath, originalContent, content: edit.content })
  }

  return Object.freeze(edits)
}

export async function applyModelPatch(options: {
  readonly worktreeRoot: string
  readonly proposal: PatchProposal
  readonly allowedFiles: ReadonlySet<string>
}): Promise<string> {
  const edits = await validateModelPatch(options)
  try {
    for (const edit of edits) {
      await writeFile(edit.absolutePath, edit.content, 'utf8')
    }

    const changedFiles = (await runGit(options.worktreeRoot, ['diff', '--name-only']))
      .split(/\r?\n/)
      .filter(Boolean)
      .sort()
    const proposedFiles = edits.map((edit) => edit.path).sort()
    if (JSON.stringify(changedFiles) !== JSON.stringify(proposedFiles)) {
      throw new Error(`Model patch changed unexpected files: ${changedFiles.join(', ')}`)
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
        'Apply verified agent patch',
      ],
      {
        env: {
          GIT_AUTHOR_DATE: FIXED_PATCH_DATE,
          GIT_COMMITTER_DATE: FIXED_PATCH_DATE,
        },
      },
    )
    return await runGit(options.worktreeRoot, ['rev-parse', 'HEAD'])
  } catch (error) {
    for (const edit of edits) {
      await writeFile(edit.absolutePath, edit.originalContent, 'utf8').catch(() => undefined)
    }
    throw error
  }
}
