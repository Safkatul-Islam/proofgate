import { access } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'
import { DEMO_MANIFEST_PATH, WORKSPACE_ROOT } from './project-config.ts'
import { seedDemoRepository } from './seed-demo.ts'

try {
  await access(DEMO_MANIFEST_PATH)
} catch {
  process.stdout.write('Seeding the local demonstration repository…\n')
  await seedDemoRepository()
}

process.stdout.write('Building the evidence dashboard…\n')
await build({
  configFile: resolve(WORKSPACE_ROOT, 'apps', 'dashboard', 'vite.config.ts'),
  root: resolve(WORKSPACE_ROOT, 'apps', 'dashboard'),
})

await import('../packages/orchestrator/src/cli/serve-dashboard.ts')
