import { isAbsolute, relative, resolve } from 'node:path'
import {
  DEMO_REPOSITORY_ROOT,
  RUNTIME_ROOT,
} from '../project.config.ts'

export * from '../project.config.ts'

export function assertDescendantPath(parent: string, candidate: string): string {
  const resolvedParent = resolve(parent)
  const resolvedCandidate = resolve(candidate)
  const relativePath = relative(resolvedParent, resolvedCandidate)

  if (
    relativePath === '' ||
    relativePath === '..' ||
    relativePath.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`Refusing path outside the approved runtime boundary: ${resolvedCandidate}`)
  }

  return resolvedCandidate
}

export function assertDemoRepositoryPath(candidate: string): string {
  const safePath = assertDescendantPath(RUNTIME_ROOT, candidate)

  if (safePath !== DEMO_REPOSITORY_ROOT) {
    throw new Error(`Refusing unexpected demo repository path: ${safePath}`)
  }

  return safePath
}
