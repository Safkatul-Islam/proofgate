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
    expect(Object.isFrozen(first.spec.files)).toBe(true)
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
})
