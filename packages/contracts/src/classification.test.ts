import { describe, expect, it } from 'vitest'
import { classifyCausalVerdict } from './classification.ts'

describe('causal verdict classification', () => {
  it.each([
    [{ base: 'pass', pr: 'fail' }, 'confirmed_regression'],
    [{ base: 'fail', pr: 'fail' }, 'pre_existing_defect'],
    [{ base: 'pass', pr: 'pass' }, 'rejected_unreproduced'],
    [{ base: 'fail', pr: 'pass' }, 'rejected_unreproduced'],
    [
      { base: 'pass', pr: 'fail', patched: 'pass', regressionSuite: 'pass' },
      'resolved',
    ],
    [
      { base: 'pass', pr: 'fail', patched: 'fail', regressionSuite: 'pass' },
      'patch_failed',
    ],
    [
      { base: 'pass', pr: 'fail', patched: 'pass', regressionSuite: 'fail' },
      'patch_failed',
    ],
    [{ base: 'error', pr: 'fail' }, 'inconclusive'],
    [{ base: 'pass', pr: 'timeout' }, 'inconclusive'],
    [{ base: 'pass', pr: 'fail', patched: 'timeout' }, 'inconclusive'],
    [{ base: 'pass', pr: 'fail', patched: 'pass' }, 'inconclusive'],
    [
      { base: 'pass', pr: 'fail', patched: 'pass', regressionSuite: 'error' },
      'inconclusive',
    ],
    [{ base: 'not_run', pr: 'fail' }, 'inconclusive'],
  ] as const)('classifies %j as %s', (input, expected) => {
    expect(classifyCausalVerdict(input)).toBe(expected)
  })
})
