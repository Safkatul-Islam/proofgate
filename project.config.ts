import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PROJECT_NAME = 'proofgate'
export const WORKSPACE_ROOT = fileURLToPath(new URL('.', import.meta.url))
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
export const FIXTURE_FIX_PATCH_PATH = resolve(
  FIXTURE_TEMPLATE_ROOT,
  'patches',
  'demo-fix.patch',
)
export const FIXTURE_REPRODUCTIONS_ROOT = resolve(
  FIXTURE_TEMPLATE_ROOT,
  'reproductions',
)
export const RUNTIME_ROOT = resolve(WORKSPACE_ROOT, '.proofgate')
export const DEMO_REPOSITORY_ROOT = resolve(RUNTIME_ROOT, 'demo-repo')
export const DEMO_MANIFEST_PATH = resolve(RUNTIME_ROOT, 'demo-manifest.json')
export const EVIDENCE_DATABASE_PATH = resolve(RUNTIME_ROOT, 'evidence.sqlite')
export const DASHBOARD_DIST_ROOT = resolve(WORKSPACE_ROOT, 'apps', 'dashboard', 'dist')
export const ENVIRONMENT_FILE_PATH = resolve(WORKSPACE_ROOT, '.env')
export const VITEST_CLI_PATH = resolve(WORKSPACE_ROOT, 'node_modules', 'vitest', 'vitest.mjs')
export const VITE_CLI_PATH = resolve(WORKSPACE_ROOT, 'node_modules', 'vite', 'bin', 'vite.js')
export const PLAYWRIGHT_BROWSERS_PATH = resolve(RUNTIME_ROOT, 'playwright')

export const DEFAULT_OPENAI_MODEL = 'gpt-5.6-sol'
export const DEFAULT_OPENAI_REASONING_EFFORT = 'medium'
export const DEFAULT_AGENT_TIMEOUT_MS = 90_000
export const DEFAULT_MAX_CONCURRENT_INVESTIGATORS = 3
export const DEFAULT_DASHBOARD_HOST = '127.0.0.1'
export const DEFAULT_DASHBOARD_PORT = 4317
export const P0C_SUPPORT_FILES = ['src/sanitize.ts'] as const
export const P2_BROWSER_SUPPORT_FILES = ['index.html'] as const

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
