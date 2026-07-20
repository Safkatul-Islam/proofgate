import { cp, mkdir, rm, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { runCommandOrThrow } from './command.ts'
import {
  assertDemoRepositoryPath,
  DEMO_BASE_REF,
  DEMO_CHANGED_FILES,
  DEMO_MANIFEST_PATH,
  DEMO_PR_REF,
  DEMO_REPOSITORY_ROOT,
  FIXTURE_BASE_ROOT,
  FIXTURE_PATCH_PATH,
  PROJECT_NAME,
  RUNTIME_ROOT,
  type DemoManifest,
  WORKSPACE_ROOT,
} from './project-config.ts'

const COMMAND_TIMEOUT_MS = 15_000
const FIXED_GIT_DATE = '2026-07-19T12:00:00-07:00'
const gitEnvironment: NodeJS.ProcessEnv = {
  ...process.env,
  GIT_AUTHOR_DATE: FIXED_GIT_DATE,
  GIT_COMMITTER_DATE: FIXED_GIT_DATE,
}

async function git(args: readonly string[]): Promise<string> {
  const result = await runCommandOrThrow('git', args, {
    cwd: DEMO_REPOSITORY_ROOT,
    env: gitEnvironment,
    timeoutMs: COMMAND_TIMEOUT_MS,
  })

  return result.stdout.trim()
}

export async function seedDemoRepository(): Promise<DemoManifest> {
  const demoRepository = assertDemoRepositoryPath(DEMO_REPOSITORY_ROOT)

  await mkdir(RUNTIME_ROOT, { recursive: true })
  await rm(demoRepository, { force: true, recursive: true })
  await cp(FIXTURE_BASE_ROOT, demoRepository, {
    recursive: true,
    filter: (source) => {
      const sourceRelativePath = relative(FIXTURE_BASE_ROOT, source)
      return !sourceRelativePath
        .split(/[\\/]/)
        .some((segment) => segment === 'node_modules' || segment === 'dist')
    },
  })

  await git(['init', '--object-format=sha1', '-b', 'main'])
  await git(['config', 'user.name', 'Proofgate Fixture'])
  await git(['config', 'user.email', 'fixture@proofgate.local'])
  await git(['config', 'core.autocrlf', 'false'])
  await git(['add', '--all'])
  await git([
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--no-verify',
    '-m',
    'Seed invoice app',
  ])
  const baseSha = await git(['rev-parse', DEMO_BASE_REF])

  await git(['switch', '-c', 'demo/pr'])
  await git(['apply', '--whitespace=error-all', FIXTURE_PATCH_PATH])
  await git(['add', '--all'])
  await git([
    '-c',
    'commit.gpgsign=false',
    'commit',
    '--no-verify',
    '-m',
    'Revise invoice flow',
  ])
  const prSha = await git(['rev-parse', DEMO_PR_REF])

  const manifest: DemoManifest = {
    schemaVersion: 1,
    projectName: PROJECT_NAME,
    repositoryPath: relative(WORKSPACE_ROOT, demoRepository).replaceAll('\\', '/'),
    baseRef: DEMO_BASE_REF,
    prRef: DEMO_PR_REF,
    baseSha,
    prSha,
    changedFiles: DEMO_CHANGED_FILES,
  }

  await writeFile(DEMO_MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
  return manifest
}

const entryPath = process.argv[1]
if (entryPath && import.meta.url === pathToFileURL(entryPath).href) {
  const manifest = await seedDemoRepository()
  process.stdout.write(`${JSON.stringify(manifest, null, 2)}\n`)
}
