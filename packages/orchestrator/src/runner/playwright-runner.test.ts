import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { validateReproductionSpec } from '@proofgate/contracts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  PLAYWRIGHT_BROWSERS_PATH,
  RUNTIME_ROOT,
  VITE_CLI_PATH,
} from '../../../../project.config.ts'
import { PlaywrightReproductionRunner } from './playwright-runner.ts'

describe('Playwright reproduction runner', () => {
  let testRoot: string
  let appRoot: string
  let runner: PlaywrightReproductionRunner

  beforeEach(async () => {
    testRoot = resolve(RUNTIME_ROOT, 'playwright-runner-tests', randomUUID())
    appRoot = resolve(testRoot, 'app')
    await mkdir(appRoot, { recursive: true })
    await writeFile(resolve(appRoot, 'index.html'), `<!doctype html>
<form id="invoice-form"><button type="submit">Calculate</button></form>
<output id="invoice-total">$0.00</output>
<script type="module" src="/main.js"></script>
`, 'utf8')
    runner = new PlaywrightReproductionRunner({
      viteCliPath: VITE_CLI_PATH,
      evidenceRoot: resolve(testRoot, 'evidence'),
      browsersPath: PLAYWRIGHT_BROWSERS_PATH,
    })
  })

  afterEach(async () => {
    await rm(testRoot, { force: true, recursive: true })
  })

  function reproduction(timeoutMs = 5_000) {
    return validateReproductionSpec({
      id: 'invoice-form-submit',
      claim: 'Submitting the invoice form updates its total.',
      category: 'runtime',
      affectedFiles: ['src/main.ts'],
      runner: 'playwright',
      cwd: '.',
      steps: [
        { action: 'submit', locator: { by: 'id', value: 'invoice-form' } },
        { action: 'expect_text', locator: { by: 'id', value: 'invoice-total' }, operator: 'not_equal', value: '$0.00' },
      ],
      expectedOutcome: 'pass',
      timeoutMs,
      env: { CI: 'true' },
    })
  }

  it('distinguishes passing and failing flows and captures revision screenshots', async () => {
    await writeFile(resolve(appRoot, 'main.js'), `document.querySelector('#invoice-form').addEventListener('submit', (event) => {
  event.preventDefault()
  document.querySelector('#invoice-total').value = '$16.99'
})
`, 'utf8')
    const pass = await runner.runReproduction(reproduction(), 'base', appRoot)
    expect(pass.status, JSON.stringify(pass, null, 2)).toBe('pass')
    expect(pass.reportPath).toMatch(/^[0-9a-f]{64}\/base\.png$/)
    await access(resolve(testRoot, 'evidence', pass.reportPath!))

    await writeFile(resolve(appRoot, 'main.js'), "document.querySelector('#invoice-form').addEventListener('change', () => undefined)\n", 'utf8')
    const fail = await runner.runReproduction(reproduction(), 'pr', appRoot)
    expect(fail.status).toBe('fail')
    expect(await readFile(resolve(testRoot, 'evidence', fail.reportPath!))).not.toHaveLength(0)
  }, 20_000)

  it('returns timeout when a required browser target never appears', async () => {
    await writeFile(resolve(appRoot, 'main.js'), '', 'utf8')
    const valid = reproduction(1_000)
    if (valid.spec.runner !== 'playwright') {
      throw new Error('Test browser reproduction was not parsed as Playwright')
    }
    const missingTarget = validateReproductionSpec({
      ...valid.spec,
      steps: [
        { action: 'submit', locator: { by: 'id', value: 'missing-form' } },
        valid.spec.steps[1],
      ],
    })
    const result = await runner.runReproduction(missingTarget, 'pr', appRoot)
    expect(result.status).toBe('timeout')
  }, 10_000)
})
