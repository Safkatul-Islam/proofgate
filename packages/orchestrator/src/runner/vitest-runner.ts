import { lstat, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import {
  ExecutionResultSchema,
  REPRODUCTION_ROOT,
  type ExecutionResult,
  type RevisionRole,
  type ValidatedReproduction,
} from '@proofgate/contracts'
import { z } from 'zod'
import { runProcess } from '../process/run-process.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'

const REGRESSION_SUITE_HASH = '0'.repeat(64)
const REPRODUCTION_CONFIG_FILE = 'vitest.reproduction.config.mjs'
const REPRODUCTION_CONFIG = `export default {
  test: {
    environment: 'node',
    include: ['${REPRODUCTION_ROOT}/**/*.test.ts'],
    passWithNoTests: false,
  },
}\n`
const VitestJsonReportSchema = z.object({
  numTotalTests: z.number().int().nonnegative(),
  numFailedTests: z.number().int().nonnegative(),
  numFailedTestSuites: z.number().int().nonnegative(),
  success: z.boolean(),
})

function minimalEnvironment(overlay: Readonly<Record<string, string | undefined>>): NodeJS.ProcessEnv {
  const inheritedKeys = ['ComSpec', 'PATH', 'PATHEXT', 'SystemRoot', 'TEMP', 'TMP', 'WINDIR']
  const environment: NodeJS.ProcessEnv = {
    CI: 'true',
    FORCE_COLOR: '0',
    NO_COLOR: '1',
  }

  for (const key of inheritedKeys) {
    const value = process.env[key]
    if (value !== undefined) {
      environment[key] = value
    }
  }

  for (const [key, value] of Object.entries(overlay)) {
    if (value !== undefined) {
      environment[key] = value
    }
  }

  return environment
}

async function pathExists(path: string): Promise<boolean> {
  try {
    await lstat(path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false
    }
    throw error
  }
}

export class VitestReproductionRunner {
  constructor(
    private readonly vitestCliPath: string,
    private readonly evidenceRoot: string,
  ) {}

  async runReproduction(
    reproduction: ValidatedReproduction,
    revision: RevisionRole,
    worktreeRoot: string,
  ): Promise<ExecutionResult> {
    if (reproduction.spec.runner !== 'vitest') {
      throw new Error('Vitest runner received a non-Vitest reproduction')
    }
    const spec = reproduction.spec
    const artifactRoot = assertContainedPath(
      worktreeRoot,
      resolve(worktreeRoot, REPRODUCTION_ROOT),
    )
    if (await pathExists(artifactRoot)) {
      throw new Error(`Reproduction root already exists in worktree: ${artifactRoot}`)
    }

    await mkdir(artifactRoot, { recursive: false })
    try {
      const configPath = assertContainedPath(
        artifactRoot,
        resolve(artifactRoot, REPRODUCTION_CONFIG_FILE),
        { allowRoot: false },
      )
      await writeFile(configPath, REPRODUCTION_CONFIG, { encoding: 'utf8', flag: 'wx' })

      for (const file of spec.files) {
        const destination = assertContainedPath(worktreeRoot, resolve(worktreeRoot, file.path))
        assertContainedPath(artifactRoot, destination, { allowRoot: false })
        await mkdir(dirname(destination), { recursive: true })
        await writeFile(destination, file.content, { encoding: 'utf8', flag: 'wx' })
      }

      return await this.runVitest({
        reproductionHash: reproduction.hash,
        revision,
        worktreeRoot,
        timeoutMs: spec.timeoutMs,
        env: spec.env,
        testPath: spec.args[1],
        configPath,
      })
    } finally {
      await rm(artifactRoot, { force: true, recursive: true })
    }
  }

  async runRegressionSuite(
    revision: RevisionRole,
    worktreeRoot: string,
    timeoutMs: number,
  ): Promise<ExecutionResult> {
    return await this.runVitest({
      reproductionHash: REGRESSION_SUITE_HASH,
      revision,
      worktreeRoot,
      timeoutMs,
      env: {},
    })
  }

  private async runVitest(options: {
    readonly reproductionHash: string
    readonly revision: RevisionRole
    readonly worktreeRoot: string
    readonly timeoutMs: number
    readonly env: Readonly<Record<string, string | undefined>>
    readonly testPath?: string
    readonly configPath?: string
  }): Promise<ExecutionResult> {
    const startedAtDate = new Date()
    const reportDirectory = assertContainedPath(
      this.evidenceRoot,
      resolve(this.evidenceRoot, options.reproductionHash),
    )
    await mkdir(reportDirectory, { recursive: true })
    const reportPath = assertContainedPath(
      reportDirectory,
      resolve(reportDirectory, `${options.revision}.json`),
    )
    const args = [
      this.vitestCliPath,
      'run',
      ...(options.testPath ? [options.testPath] : []),
      ...(options.configPath ? [`--config=${options.configPath}`, `--root=${options.worktreeRoot}`] : []),
      '--reporter=json',
      `--outputFile=${reportPath}`,
    ]

    try {
      const processResult = await runProcess(process.execPath, args, {
        cwd: options.worktreeRoot,
        env: minimalEnvironment(options.env),
        timeoutMs: options.timeoutMs,
      })
      const finishedAtDate = new Date()

      if (processResult.timedOut) {
        return ExecutionResultSchema.parse({
          reproductionHash: options.reproductionHash,
          revision: options.revision,
          status: 'timeout',
          exitCode: processResult.exitCode,
          durationMs: processResult.durationMs,
          startedAt: startedAtDate.toISOString(),
          finishedAt: finishedAtDate.toISOString(),
          stdout: processResult.stdout,
          stderr: processResult.stderr,
          reportPath: null,
          totalTests: null,
          failedTests: null,
        })
      }

      let report: z.infer<typeof VitestJsonReportSchema>
      try {
        report = VitestJsonReportSchema.parse(JSON.parse(await readFile(reportPath, 'utf8')))
      } catch (error) {
        return ExecutionResultSchema.parse({
          reproductionHash: options.reproductionHash,
          revision: options.revision,
          status: 'error',
          exitCode: processResult.exitCode,
          durationMs: processResult.durationMs,
          startedAt: startedAtDate.toISOString(),
          finishedAt: finishedAtDate.toISOString(),
          stdout: processResult.stdout,
          stderr: `${processResult.stderr}\nInvalid or missing Vitest JSON report: ${error instanceof Error ? error.message : 'unknown error'}`.trim(),
          reportPath: null,
          totalTests: null,
          failedTests: null,
        })
      }

      const status = report.success && processResult.exitCode === 0
        ? 'pass'
        : report.numFailedTests > 0
          ? 'fail'
          : 'error'

      return ExecutionResultSchema.parse({
        reproductionHash: options.reproductionHash,
        revision: options.revision,
        status,
        exitCode: processResult.exitCode,
        durationMs: processResult.durationMs,
        startedAt: startedAtDate.toISOString(),
        finishedAt: finishedAtDate.toISOString(),
        stdout: processResult.stdout,
        stderr: processResult.stderr,
        reportPath: relative(this.evidenceRoot, reportPath).replaceAll('\\', '/'),
        totalTests: report.numTotalTests,
        failedTests: report.numFailedTests,
      })
    } catch (error) {
      const finishedAtDate = new Date()
      return ExecutionResultSchema.parse({
        reproductionHash: options.reproductionHash,
        revision: options.revision,
        status: 'error',
        exitCode: null,
        durationMs: finishedAtDate.getTime() - startedAtDate.getTime(),
        startedAt: startedAtDate.toISOString(),
        finishedAt: finishedAtDate.toISOString(),
        stdout: '',
        stderr: error instanceof Error ? error.message : 'Unknown runner error',
        reportPath: null,
        totalTests: null,
        failedTests: null,
      })
    }
  }
}
