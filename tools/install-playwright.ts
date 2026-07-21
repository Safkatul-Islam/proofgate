import { spawn } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import {
  PLAYWRIGHT_BROWSERS_PATH,
  WORKSPACE_ROOT,
} from '../project.config.ts'

const cliPath = resolve(
  WORKSPACE_ROOT,
  'packages',
  'orchestrator',
  'node_modules',
  'playwright',
  'cli.js',
)

await mkdir(PLAYWRIGHT_BROWSERS_PATH, { recursive: true })
process.stdout.write('Ensuring the Proofgate Chromium runtime is installed...\n')

const exitCode = await new Promise<number>((resolveExit, reject) => {
  const child = spawn(process.execPath, [cliPath, 'install', 'chromium'], {
    cwd: WORKSPACE_ROOT,
    env: {
      ...process.env,
      PLAYWRIGHT_BROWSERS_PATH,
    },
    shell: false,
    stdio: 'inherit',
    windowsHide: true,
  })
  child.once('error', reject)
  child.once('exit', (code) => resolveExit(code ?? 1))
})

if (exitCode !== 0) {
  throw new Error(`Playwright Chromium installation failed with exit code ${exitCode}`)
}
