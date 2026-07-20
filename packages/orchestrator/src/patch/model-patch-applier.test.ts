import { createHash, randomUUID } from 'node:crypto'
import { mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RUNTIME_ROOT } from '../../../../project.config.ts'
import { validateModelPatch } from './model-patch-applier.ts'

describe('model patch validation', () => {
  let root: string
  const original = 'export const value = 1\n'

  beforeEach(async () => {
    root = resolve(RUNTIME_ROOT, 'patch-tests', randomUUID())
    await mkdir(resolve(root, 'src'), { recursive: true })
    await mkdir(resolve(root, 'tests'), { recursive: true })
    await writeFile(resolve(root, 'src', 'value.ts'), original)
    await writeFile(resolve(root, 'tests', 'value.test.ts'), 'test')
  })

  afterEach(async () => {
    await rm(root, { force: true, recursive: true })
  })

  it('accepts a hash-bound edit to an allowlisted source file', async () => {
    const edits = await validateModelPatch({
      worktreeRoot: root,
      allowedFiles: new Set(['src/value.ts']),
      proposal: {
        findingIds: ['finding'],
        summary: 'Update value',
        edits: [{
          path: 'src/value.ts',
          expectedSha256: createHash('sha256').update(original).digest('hex'),
          content: 'export const value = 2\n',
        }],
        risks: [],
      },
    })
    expect(edits).toHaveLength(1)
  })

  it('rejects test edits and stale source hashes', async () => {
    await expect(validateModelPatch({
      worktreeRoot: root,
      allowedFiles: new Set(['tests/value.test.ts']),
      proposal: {
        findingIds: ['finding'],
        summary: 'Cheat',
        edits: [{
          path: 'tests/value.test.ts',
          expectedSha256: createHash('sha256').update('test').digest('hex'),
          content: 'skip',
        }],
        risks: [],
      },
    })).rejects.toThrow(/product source/)

    await expect(validateModelPatch({
      worktreeRoot: root,
      allowedFiles: new Set(['src/value.ts']),
      proposal: {
        findingIds: ['finding'],
        summary: 'Stale',
        edits: [{ path: 'src/value.ts', expectedSha256: '0'.repeat(64), content: 'x' }],
        risks: [],
      },
    })).rejects.toThrow(/changed after agent inspection/)
  })

  it('rejects patch targets reached through a directory link', async () => {
    await mkdir(resolve(root, 'linked-target'))
    await writeFile(resolve(root, 'linked-target', 'value.ts'), original)
    await symlink(resolve(root, 'linked-target'), resolve(root, 'src', 'linked'), 'junction')

    await expect(validateModelPatch({
      worktreeRoot: root,
      allowedFiles: new Set(['src/linked/value.ts']),
      proposal: {
        findingIds: ['finding'],
        summary: 'Redirected',
        edits: [{
          path: 'src/linked/value.ts',
          expectedSha256: createHash('sha256').update(original).digest('hex'),
          content: 'export const value = 3\n',
        }],
        risks: [],
      },
    })).rejects.toThrow(/traverse links/)
  })
})
