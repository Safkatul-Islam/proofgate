import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assertContainedPath, assertSafeIdentifier } from './path-policy.ts'

describe('path policy', () => {
  const parent = resolve('approved-runtime')

  it('accepts descendants', () => {
    expect(assertContainedPath(parent, resolve(parent, 'run-123'))).toBe(
      resolve(parent, 'run-123'),
    )
  })

  it('rejects the boundary root and paths outside it', () => {
    expect(() => assertContainedPath(parent, parent)).toThrow('escaped')
    expect(() => assertContainedPath(parent, resolve(parent, '..', 'outside'))).toThrow(
      'escaped',
    )
  })

  it('validates runtime identifiers', () => {
    expect(assertSafeIdentifier('run-123', 'Run ID')).toBe('run-123')
    expect(() => assertSafeIdentifier('../escape', 'Run ID')).toThrow()
  })
})
