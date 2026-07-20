import { isAbsolute, relative, resolve } from 'node:path'

export function assertContainedPath(
  parent: string,
  candidate: string,
  options: { readonly allowRoot?: boolean } = {},
): string {
  const resolvedParent = resolve(parent)
  const resolvedCandidate = resolve(candidate)
  const relativePath = relative(resolvedParent, resolvedCandidate)

  if (
    (!options.allowRoot && relativePath === '') ||
    relativePath === '..' ||
    relativePath.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`) ||
    isAbsolute(relativePath)
  ) {
    throw new Error(`Path escaped its approved boundary: ${resolvedCandidate}`)
  }

  return resolvedCandidate
}

export function assertSafeIdentifier(value: string, label: string): string {
  if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(value)) {
    throw new Error(`${label} must contain only lowercase letters, digits, and hyphens`)
  }

  return value
}
