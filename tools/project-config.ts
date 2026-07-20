import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROJECT_NAME = 'proofgate'

export const WORKSPACE_ROOT = fileURLToPath(new URL('..', import.meta.url))
export const FIXTURE_TEMPLATE_ROOT = resolve(
  WORKSPACE_ROOT,
  'fixtures',
  'demo-template',
)
export const FIXTURE_BASE_ROOT = resolve(FIXTURE_TEMPLATE_ROOT, 'base')
export const FIXTURE_PATCH_PATH = resolve(
  FIXTURE_TEMPLATE_ROOT,
  'patches',
  'demo-pr.patch',
)
export const RUNTIME_ROOT = resolve(WORKSPACE_ROOT, '.proofgate')
export const DEMO_REPOSITORY_ROOT = resolve(RUNTIME_ROOT, 'demo-repo')
export const DEMO_MANIFEST_PATH = resolve(RUNTIME_ROOT, 'demo-manifest.json')

export const DEMO_BASE_REF = 'refs/heads/main'
export const DEMO_PR_REF = 'refs/heads/demo/pr'
export const DEMO_CHANGED_FILES = [
  'src/invoice.ts',
  'src/main.ts',
  'src/security.ts',
] as const

export interface DemoManifest {
  schemaVersion: 1
  projectName: typeof PROJECT_NAME
  repositoryPath: string
  baseRef: typeof DEMO_BASE_REF
  prRef: typeof DEMO_PR_REF
  baseSha: string
  prSha: string
  changedFiles: readonly string[]
}

export function assertDescendantPath(parent: string, candidate: string): string {
  const resolvedParent = resolve(parent)
  const resolvedCandidate = resolve(candidate)
  const relativePath = relative(resolvedParent, resolvedCandidate)

  if (
    relativePath === '' ||
    relativePath === '..' ||
    relativePath.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`Refusing path outside the approved runtime boundary: ${resolvedCandidate}`)
  }

  return resolvedCandidate
}

export function assertDemoRepositoryPath(candidate: string): string {
  const safePath = assertDescendantPath(RUNTIME_ROOT, candidate)

  if (safePath !== DEMO_REPOSITORY_ROOT) {
    throw new Error(`Refusing unexpected demo repository path: ${safePath}`)
  }

  return safePath
}
