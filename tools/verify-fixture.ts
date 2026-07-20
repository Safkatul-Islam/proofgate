import { access, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { runCommandOrThrow } from './command.ts'
import {
  assertDemoRepositoryPath,
  DEMO_BASE_REF,
  DEMO_CHANGED_FILES,
  DEMO_MANIFEST_PATH,
  DEMO_PR_REF,
  DEMO_REPOSITORY_ROOT,
  PROJECT_NAME,
  type DemoManifest,
  WORKSPACE_ROOT,
} from './project-config.ts'

const COMMAND_TIMEOUT_MS = 30_000
const VITEST_CLI_PATH = resolve(WORKSPACE_ROOT, 'node_modules', 'vitest', 'vitest.mjs')

function isSha(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)
}

function parseManifest(value: unknown): DemoManifest {
  if (!value || typeof value !== 'object') {
    throw new Error('Demo manifest must be an object')
  }

  const candidate = value as Partial<DemoManifest>
  if (
    candidate.schemaVersion !== 1 ||
    candidate.projectName !== PROJECT_NAME ||
    candidate.repositoryPath !== '.proofgate/demo-repo' ||
    candidate.baseRef !== DEMO_BASE_REF ||
    candidate.prRef !== DEMO_PR_REF ||
    !isSha(candidate.baseSha) ||
    !isSha(candidate.prSha) ||
    !Array.isArray(candidate.changedFiles) ||
    candidate.changedFiles.some((file) => typeof file !== 'string')
  ) {
    throw new Error('Demo manifest failed validation')
  }

  return candidate as DemoManifest
}

async function git(args: readonly string[]): Promise<string> {
  const result = await runCommandOrThrow('git', args, {
    cwd: DEMO_REPOSITORY_ROOT,
    timeoutMs: COMMAND_TIMEOUT_MS,
  })

  return result.stdout.trim()
}

async function runFixtureTests(revision: string): Promise<void> {
  await git(['switch', '--detach', revision])
  await runCommandOrThrow(process.execPath, [VITEST_CLI_PATH, 'run', '--root', DEMO_REPOSITORY_ROOT], {
    cwd: WORKSPACE_ROOT,
    timeoutMs: COMMAND_TIMEOUT_MS,
  })
}

async function verifyFixture(): Promise<Record<string, unknown>> {
  const demoRepository = assertDemoRepositoryPath(DEMO_REPOSITORY_ROOT)
  await access(resolve(demoRepository, '.git'))
  await access(VITEST_CLI_PATH)

  const manifest = parseManifest(JSON.parse(await readFile(DEMO_MANIFEST_PATH, 'utf8')))
  const baseSha = await git(['rev-parse', manifest.baseRef])
  const prSha = await git(['rev-parse', manifest.prRef])

  if (baseSha !== manifest.baseSha || prSha !== manifest.prSha) {
    throw new Error('Fixture refs do not match the recorded manifest SHAs')
  }

  const changedFiles = (await git(['diff', '--name-only', `${manifest.baseRef}...${manifest.prRef}`]))
    .split(/\r?\n/)
    .filter(Boolean)
    .sort()
  const expectedChangedFiles = [...DEMO_CHANGED_FILES].sort()

  if (JSON.stringify(changedFiles) !== JSON.stringify(expectedChangedFiles)) {
    throw new Error(`Unexpected fixture diff: ${changedFiles.join(', ')}`)
  }

  try {
    await runFixtureTests(manifest.baseRef)
    await runFixtureTests(manifest.prRef)
  } finally {
    await git(['switch', 'demo/pr'])
  }

  const status = await git(['status', '--porcelain'])
  if (status !== '') {
    throw new Error(`Fixture repository is dirty after verification: ${status}`)
  }

  return {
    repositoryPath: manifest.repositoryPath,
    baseRef: manifest.baseRef,
    baseSha,
    prRef: manifest.prRef,
    prSha,
    changedFiles,
    testedRevisions: [manifest.baseRef, manifest.prRef],
  }
}

process.stdout.write(`${JSON.stringify(await verifyFixture(), null, 2)}\n`)
