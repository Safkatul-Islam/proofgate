import { describe, expect, it } from 'vitest'
import { validateReproductionSpec } from './reproduction.ts'

const validSpec = {
  id: 'discount-rounding',
  claim: 'The pull request rounds fractional discounts down.',
  category: 'correctness',
  affectedFiles: ['src/invoice.ts'],
  runner: 'vitest',
  args: ['run', '.proofgate-reproductions/discount.test.ts'],
  cwd: '.',
  files: [
    {
      path: '.proofgate-reproductions/discount.test.ts',
      content: "import { expect, it } from 'vitest'\nit('works', () => expect(1).toBe(1))\n",
    },
  ],
  expectedOutcome: 'pass',
  timeoutMs: 5_000,
  env: { CI: 'true' },
} as const

describe('reproduction validation', () => {
  it('returns an immutable spec with a stable content hash', () => {
    const first = validateReproductionSpec(validSpec)
    const second = validateReproductionSpec({ ...validSpec })

    expect(first.hash).toBe(second.hash)
    expect(Object.isFrozen(first.spec)).toBe(true)
    expect(first.spec.runner).toBe('vitest')
    if (first.spec.runner === 'vitest') {
      expect(Object.isFrozen(first.spec.files)).toBe(true)
    }
  })

  it.each([
    ['unknown runner', { ...validSpec, runner: 'shell' }],
    ['absolute working directory', { ...validSpec, cwd: 'C:/temp' }],
    [
      'product-code artifact',
      {
        ...validSpec,
        args: ['run', 'src/invoice.test.ts'],
        files: [{ path: 'src/invoice.test.ts', content: 'test' }],
      },
    ],
    ['path traversal', { ...validSpec, affectedFiles: ['../outside.ts'] }],
    ['unapproved environment key', { ...validSpec, env: { PATH: 'override' } }],
    ['raw extra field', { ...validSpec, command: 'rm -rf .' }],
  ])('rejects %s', (_label, candidate) => {
    expect(() => validateReproductionSpec(candidate)).toThrow()
  })

  it('accepts a bounded immutable Playwright flow and rejects executable browser input', () => {
    const browserSpec = {
      id: 'invoice-form-submit',
      claim: 'Submitting the invoice form no longer updates the total.',
      category: 'runtime',
      affectedFiles: ['src/main.ts'],
      runner: 'playwright',
      cwd: '.',
      steps: [
        { action: 'submit', locator: { by: 'id', value: 'invoice-form' } },
        { action: 'expect_text', locator: { by: 'id', value: 'invoice-total' }, operator: 'not_equal', value: '$0.00' },
      ],
      expectedOutcome: 'pass',
      timeoutMs: 10_000,
      env: { CI: 'true' },
    } as const

    const validated = validateReproductionSpec(browserSpec)
    expect(validated.spec.runner).toBe('playwright')
    expect(() => validateReproductionSpec({
      ...browserSpec,
      steps: [{ action: 'evaluate', script: 'process.exit(1)' }, ...browserSpec.steps],
    })).toThrow()
    expect(() => validateReproductionSpec({
      ...browserSpec,
      steps: [{ action: 'submit', locator: { by: 'css', value: 'body *' } }, browserSpec.steps[1]],
    })).toThrow()
  })
})
