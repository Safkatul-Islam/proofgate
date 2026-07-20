import { createHash } from 'node:crypto'
import { z } from 'zod'

export const REPRODUCTION_ROOT = '.proofgate-reproductions'

const SAFE_PATH_PATTERN = /^[A-Za-z0-9._/-]+$/

function isSafeRelativePath(value: string): boolean {
  if (value === '.' || value.startsWith('/') || value.includes('\\')) {
    return value === '.'
  }

  if (!SAFE_PATH_PATTERN.test(value)) {
    return false
  }

  const segments = value.split('/')
  return segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..')
}

export const SafeRelativePathSchema = z
  .string()
  .min(1)
  .max(240)
  .refine(isSafeRelativePath, 'Path must be a canonical repository-relative path')

export const ReproductionArtifactPathSchema = SafeRelativePathSchema.refine(
  (value) => value.startsWith(`${REPRODUCTION_ROOT}/`) && value.endsWith('.test.ts'),
  `Reproduction artifacts must be TypeScript tests under ${REPRODUCTION_ROOT}`,
)

export const ReproductionFileSchema = z
  .strictObject({
    path: ReproductionArtifactPathSchema,
    content: z.string().min(1).max(64 * 1024),
  })
  .readonly()

const EnvironmentKeySchema = z.enum(['CI', 'NO_COLOR', 'TZ'])

export const ReproductionSpecSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z][a-z0-9-]{2,63}$/),
    claim: z.string().min(1).max(500),
    category: z.enum(['correctness', 'runtime', 'security']),
    affectedFiles: z.array(SafeRelativePathSchema).min(1).max(20),
    runner: z.literal('vitest'),
    args: z.tuple([z.literal('run'), ReproductionArtifactPathSchema]),
    cwd: z.literal('.'),
    files: z.array(ReproductionFileSchema).min(1).max(4),
    expectedOutcome: z.literal('pass'),
    timeoutMs: z.number().int().min(250).max(30_000),
    env: z.partialRecord(EnvironmentKeySchema, z.string().max(200)),
  })
  .superRefine((spec, context) => {
    const runnablePath = spec.args[1]
    if (!spec.files.some((file) => file.path === runnablePath)) {
      context.addIssue({
        code: 'custom',
        message: 'The runnable test path must be present in files',
        path: ['args', 1],
      })
    }

    if (new Set(spec.files.map((file) => file.path)).size !== spec.files.length) {
      context.addIssue({
        code: 'custom',
        message: 'Reproduction artifact paths must be unique',
        path: ['files'],
      })
    }
  })
  .readonly()

export type ReproductionSpec = z.infer<typeof ReproductionSpecSchema>

export interface ValidatedReproduction {
  readonly spec: ReproductionSpec
  readonly hash: string
}

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalize)
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalize(entry)]),
    )
  }

  return value
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
    if (!Object.isFrozen(value)) {
      Object.freeze(value)
    }
  }

  return value
}

export function hashReproductionSpec(spec: ReproductionSpec): string {
  const canonicalJson = JSON.stringify(canonicalize(spec))
  return createHash('sha256').update(canonicalJson).digest('hex')
}

export function validateReproductionSpec(input: unknown): ValidatedReproduction {
  const spec = deepFreeze(ReproductionSpecSchema.parse(input))
  return Object.freeze({
    spec,
    hash: hashReproductionSpec(spec),
  })
}
