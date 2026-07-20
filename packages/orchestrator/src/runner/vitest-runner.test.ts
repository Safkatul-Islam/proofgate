import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import { validateReproductionSpec } from '@proofgate/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RUNTIME_ROOT, VITEST_CLI_PATH } from '../../../../project.config.ts'
import { VitestReproductionRunner } from './vitest-runner.ts'

describe('Vitest reproduction runner', () => {
  let testRoot: string
  let runner: VitestReproductionRunner

  beforeEach(async () => {
    testRoot = resolve(RUNTIME_ROOT, 'runner-tests', randomUUID())
    await mkdir(testRoot, { recursive: true })
    runner = new VitestReproductionRunner(VITEST_CLI_PATH, resolve(testRoot, 'evidence'))
  })

  afterEach(async () => {
    await rm(testRoot, { force: true, recursive: true })
  })

  function reproduction(content: string, timeoutMs = 5_000) {
    return validateReproductionSpec({
      id: 'runner-behavior',
      claim: 'The reproduction runner reports a structured status.',
      category: 'runtime',
      affectedFiles: ['src/example.ts'],
      runner: 'vitest',
      args: ['run', '.proofgate-reproductions/runner.test.ts'],
      cwd: '.',
      files: [{ path: '.proofgate-reproductions/runner.test.ts', content }],
      expectedOutcome: 'pass',
      timeoutMs,
      env: { CI: 'true' },
    })
  }

  it('distinguishes pass, assertion failure, and infrastructure error', async () => {
    const passResult = await runner.runReproduction(
      reproduction("import { expect, it } from 'vitest'\nit('passes', () => expect(2 + 2).toBe(4))\n"),
      'base',
      testRoot,
    )
    const failResult = await runner.runReproduction(
      reproduction("import { expect, it } from 'vitest'\nit('fails', () => expect(2 + 2).toBe(5))\n"),
      'pr',
      testRoot,
    )
    const errorResult = await runner.runReproduction(
      reproduction("import './missing-product-module.ts'\n"),
      'patched',
      testRoot,
    )

    expect(passResult.status, JSON.stringify(passResult, null, 2)).toBe('pass')
    expect(passResult.totalTests).toBe(1)
    expect(failResult.status).toBe('fail')
    expect(failResult.failedTests).toBe(1)
    expect(errorResult.status).toBe('error')
  }, 15_000)

  it('returns timeout when the reproduction exceeds its limit', async () => {
    const result = await runner.runReproduction(
      reproduction(
        "import { it } from 'vitest'\nit('waits', async () => await new Promise((resolve) => setTimeout(resolve, 5000)))\n",
        250,
      ),
      'pr',
      testRoot,
    )

    expect(result.status).toBe('timeout')
    expect(result.durationMs).toBeLessThan(2_000)
  }, 5_000)
})
