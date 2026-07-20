import { mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RUNTIME_ROOT } from '../../../../project.config.ts'
import { readBoundedRepositoryFile } from './repository-context.ts'

describe('bounded repository context', () => {
  let root: string

  beforeEach(async () => {
    root = resolve(RUNTIME_ROOT, 'context-tests', randomUUID())
    await mkdir(resolve(root, 'src'), { recursive: true })
    await writeFile(resolve(root, 'src', 'safe.ts'), 'export const safe = true\n')
  })

  afterEach(async () => {
    await rm(root, { force: true, recursive: true })
  })

  it('reads only allowlisted regular files and returns a digest', async () => {
    const result = await readBoundedRepositoryFile(root, 'src/safe.ts', new Set(['src/safe.ts']))
    expect(result.content).toContain('safe = true')
    expect(result.sha256).toMatch(/^[0-9a-f]{64}$/)
    await expect(
      readBoundedRepositoryFile(root, 'src/other.ts', new Set(['src/safe.ts'])),
    ).rejects.toThrow(/allowlist/)
  })

  it('rejects ancestor links even when the resulting file is regular', async () => {
    const link = resolve(root, 'linked-src')
    await symlink(resolve(root, 'src'), link, 'junction')
    await expect(
      readBoundedRepositoryFile(root, 'linked-src/safe.ts', new Set(['linked-src/safe.ts'])),
    ).rejects.toThrow(/traverse links/)
  })
})
