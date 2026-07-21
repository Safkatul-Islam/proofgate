import { z } from 'zod'

const SAFE_PATH_PATTERN = /^[A-Za-z0-9._/-]+$/

function isSafeRelativePath(value: string): boolean {
  if (value === '.' || value.startsWith('/') || value.includes('\\')) return value === '.'
  if (!SAFE_PATH_PATTERN.test(value)) return false
  return value.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

export const SafeRelativePathSchema = z
  .string()
  .min(1)
  .max(240)
  .refine(isSafeRelativePath, 'Path must be a canonical repository-relative path')
