import { describe, expect, it } from 'vitest'
import {
  assertDemoRepositoryPath,
  assertDescendantPath,
  DEMO_REPOSITORY_ROOT,
  RUNTIME_ROOT,
  WORKSPACE_ROOT,
} from './project-config.ts'

describe('runtime path containment', () => {
  it('accepts the configured demo repository', () => {
    expect(assertDemoRepositoryPath(DEMO_REPOSITORY_ROOT)).toBe(DEMO_REPOSITORY_ROOT)
  })

  it('rejects the runtime root itself', () => {
    expect(() => assertDescendantPath(RUNTIME_ROOT, RUNTIME_ROOT)).toThrow(
      'outside the approved runtime boundary',
    )
  })

  it('rejects paths outside the runtime root', () => {
    expect(() => assertDescendantPath(RUNTIME_ROOT, WORKSPACE_ROOT)).toThrow(
      'outside the approved runtime boundary',
    )
  })
})
