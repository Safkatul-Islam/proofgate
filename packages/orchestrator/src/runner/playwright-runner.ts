import { spawn, type ChildProcess } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { relative, resolve } from 'node:path'
import {
  ExecutionResultSchema,
  type ExecutionResult,
  type RevisionRole,
  type ValidatedReproduction,
} from '@proofgate/contracts'
import type { Browser, Page } from 'playwright'
import { assertContainedPath } from '../runtime/path-policy.ts'

const MAX_SERVER_OUTPUT = 16 * 1024

// One-time Vite startup (process spawn plus first ready response) is bounded
// separately from the reproduction's flow timeout so cold boots never consume
// the budget reserved for the actual browser assertions.
const SERVER_BOOT_TIMEOUT_MS = 20_000

// Upper bound on how long we wait for a killed Vite process to release its
// stdio and file handles before escalating to a forced kill.
const PROCESS_TERMINATION_TIMEOUT_MS = 3_000

class FlowAssertionError extends Error {}

async function terminateViteProcess(vite: ChildProcess): Promise<void> {
  if (vite.exitCode !== null || vite.signalCode !== null) {
    return
  }
  await new Promise<void>((resolveExit) => {
    const finish = () => {
      clearTimeout(forceTimer)
      resolveExit()
    }
    const forceTimer = setTimeout(() => {
      try {
        vite.kill('SIGKILL')
      } catch {
        // The process already exited between our check and the escalation.
      }
      resolveExit()
    }, PROCESS_TERMINATION_TIMEOUT_MS)
    // 'close' fires after stdio streams drain, which is when Windows releases
    // the worktree directory handles the runner's caller needs to delete.
    vite.once('close', finish)
    try {
      vite.kill()
    } catch {
      finish()
    }
  })
}

function minimalEnvironment(browsersPath: string): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    CI: 'true',
    FORCE_COLOR: '0',
    NO_COLOR: '1',
    PLAYWRIGHT_BROWSERS_PATH: browsersPath,
  }
  for (const key of ['ComSpec', 'PATH', 'PATHEXT', 'SystemRoot', 'TEMP', 'TMP', 'WINDIR']) {
    const value = process.env[key]
    if (value !== undefined) {
      environment[key] = value
    }
  }
  return environment
}

async function reservePort(): Promise<number> {
  return await new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Unable to reserve a loopback port')))
        return
      }
      server.close((error) => error ? reject(error) : resolvePort(address.port))
    })
  })
}

function appendBounded(current: string, chunk: Buffer): string {
  if (current.length >= MAX_SERVER_OUTPUT) {
    return current
  }
  return `${current}${chunk.toString('utf8')}`.slice(0, MAX_SERVER_OUTPUT)
}

async function waitForServer(url: string, deadline: number, exited: () => boolean): Promise<void> {
  while (Date.now() < deadline) {
    if (exited()) {
      throw new Error('Vite exited before the browser flow started')
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(500) })
      if (response.ok) {
        return
      }
    } catch {
      // The server is still starting.
    }
    await new Promise((complete) => setTimeout(complete, 50))
  }
  const error = new Error('Timed out waiting for the fixture server')
  error.name = 'TimeoutError'
  throw error
}

export class PlaywrightReproductionRunner {
  constructor(private readonly options: {
    readonly viteCliPath: string
    readonly evidenceRoot: string
    readonly browsersPath: string
  }) {}

  async runReproduction(
    reproduction: ValidatedReproduction,
    revision: RevisionRole,
    worktreeRoot: string,
  ): Promise<ExecutionResult> {
    if (reproduction.spec.runner !== 'playwright') {
      throw new Error('Playwright runner received a non-browser reproduction')
    }

    const startedAtDate = new Date()
    const bootDeadline = startedAtDate.getTime() + SERVER_BOOT_TIMEOUT_MS
    const reportDirectory = assertContainedPath(
      this.options.evidenceRoot,
      resolve(this.options.evidenceRoot, reproduction.hash),
    )
    await mkdir(reportDirectory, { recursive: true })
    const screenshotPath = assertContainedPath(
      reportDirectory,
      resolve(reportDirectory, `${revision}.png`),
    )
    const port = await reservePort()
    const url = `http://127.0.0.1:${port}/`
    const vite = spawn(process.execPath, [
      this.options.viteCliPath,
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
      '--strictPort',
    ], {
      cwd: worktreeRoot,
      env: minimalEnvironment(this.options.browsersPath),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let serverStdout = ''
    let serverStderr = ''
    vite.stdout.on('data', (chunk: Buffer) => { serverStdout = appendBounded(serverStdout, chunk) })
    vite.stderr.on('data', (chunk: Buffer) => { serverStderr = appendBounded(serverStderr, chunk) })

    let browser: Browser | undefined
    let page: Page | undefined
    let status: ExecutionResult['status']
    let stderr = ''
    let reportPath: string | null = null
    let failedTests: number | null = null
    try {
      await waitForServer(url, bootDeadline, () => vite.exitCode !== null)
      // Server startup and cold Vite dependency optimization are complete; the
      // reproduction timeout now governs only the browser flow itself.
      const flowDeadline = Date.now() + reproduction.spec.timeoutMs
      process.env.PLAYWRIGHT_BROWSERS_PATH = this.options.browsersPath
      const { chromium } = await import('playwright')
      const remaining = Math.max(1, flowDeadline - Date.now())
      browser = await chromium.launch({ headless: true, timeout: remaining })
      page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
      page.setDefaultTimeout(Math.max(1, flowDeadline - Date.now()))
      const response = await page.goto(url, {
        waitUntil: 'networkidle',
        timeout: Math.max(1, flowDeadline - Date.now()),
      })
      if (!response?.ok()) {
        throw new Error(`Fixture server returned ${response?.status() ?? 'no response'}`)
      }

      for (const step of reproduction.spec.steps) {
        page.setDefaultTimeout(Math.max(1, flowDeadline - Date.now()))
        const locator = page.locator(`#${step.locator.value}`)
        if (step.action === 'submit') {
          await locator.evaluate((element) => {
            if (!(element instanceof HTMLFormElement)) {
              throw new Error('Browser flow submit target is not a form')
            }
            element.requestSubmit()
          })
          continue
        }
        const actual = (await locator.textContent())?.trim() ?? ''
        const matches = step.operator === 'equal' ? actual === step.value : actual !== step.value
        if (!matches) {
          throw new FlowAssertionError(
            `Expected #${step.locator.value} text to ${step.operator === 'equal' ? 'equal' : 'differ from'} ${JSON.stringify(step.value)}, received ${JSON.stringify(actual)}`,
          )
        }
      }
      status = 'pass'
      failedTests = 0
    } catch (error) {
      if (error instanceof FlowAssertionError) {
        status = 'fail'
        failedTests = 1
      } else if (error instanceof Error && error.name === 'TimeoutError') {
        status = 'timeout'
      } else {
        status = 'error'
      }
      stderr = error instanceof Error ? error.message : 'Unknown browser reproduction error'
    } finally {
      if (page) {
        try {
          await page.screenshot({ path: screenshotPath, fullPage: true, timeout: 2_000 })
          reportPath = relative(this.options.evidenceRoot, screenshotPath).replaceAll('\\', '/')
        } catch (error) {
          stderr = `${stderr}\nUnable to capture screenshot: ${error instanceof Error ? error.message : 'unknown error'}`.trim()
        }
      }
      await browser?.close().catch(() => undefined)
      await terminateViteProcess(vite)
    }

    const finishedAtDate = new Date()
    return ExecutionResultSchema.parse({
      reproductionHash: reproduction.hash,
      revision,
      status,
      exitCode: status === 'pass' ? 0 : status === 'fail' ? 1 : null,
      durationMs: finishedAtDate.getTime() - startedAtDate.getTime(),
      startedAt: startedAtDate.toISOString(),
      finishedAt: finishedAtDate.toISOString(),
      stdout: serverStdout,
      stderr: `${serverStderr}\n${stderr}`.trim(),
      reportPath,
      totalTests: status === 'pass' || status === 'fail' ? 1 : null,
      failedTests,
    })
  }
}
