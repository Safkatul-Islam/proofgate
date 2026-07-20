import { z } from 'zod'

export const ExecutionStatusSchema = z.enum([
  'pass',
  'fail',
  'error',
  'timeout',
  'not_run',
])
export type ExecutionStatus = z.infer<typeof ExecutionStatusSchema>

export const CausalVerdictSchema = z.enum([
  'confirmed_regression',
  'pre_existing_defect',
  'rejected_unreproduced',
  'resolved',
  'patch_failed',
  'inconclusive',
])
export type CausalVerdict = z.infer<typeof CausalVerdictSchema>

export const RevisionRoleSchema = z.enum(['base', 'pr', 'patched'])
export type RevisionRole = z.infer<typeof RevisionRoleSchema>

export const SeveritySchema = z.enum(['low', 'medium', 'high', 'critical'])
export type Severity = z.infer<typeof SeveritySchema>

export const ExecutionResultSchema = z.strictObject({
  reproductionHash: z.string().length(64),
  revision: RevisionRoleSchema,
  status: ExecutionStatusSchema,
  exitCode: z.number().int().nullable(),
  durationMs: z.number().int().nonnegative(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime(),
  stdout: z.string(),
  stderr: z.string(),
  reportPath: z.string().nullable(),
  totalTests: z.number().int().nonnegative().nullable(),
  failedTests: z.number().int().nonnegative().nullable(),
})
export type ExecutionResult = z.infer<typeof ExecutionResultSchema>

export const FindingEvidenceSchema = z.strictObject({
  id: z.string().min(1),
  runId: z.string().min(1),
  claim: z.string().min(1),
  category: z.enum(['correctness', 'runtime', 'security']),
  severity: SeveritySchema,
  confidence: z.number().int().min(0).max(100),
  reproductionHash: z.string().length(64),
  baseStatus: ExecutionStatusSchema,
  prStatus: ExecutionStatusSchema,
  patchedStatus: ExecutionStatusSchema,
  regressionSuiteStatus: ExecutionStatusSchema,
  verdict: CausalVerdictSchema,
  patchCommit: z.string().nullable(),
  remainingUncertainty: z.string(),
})
export type FindingEvidence = z.infer<typeof FindingEvidenceSchema>

export const RunStatusSchema = z.enum(['running', 'completed', 'failed'])
export type RunStatus = z.infer<typeof RunStatusSchema>

export const RunRecordSchema = z.strictObject({
  id: z.string().min(1),
  projectName: z.string().min(1),
  repositoryPath: z.string().min(1),
  baseSha: z.string().length(40),
  prSha: z.string().length(40),
  patchedSha: z.string().length(40).nullable(),
  status: RunStatusSchema,
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
})
export type RunRecord = z.infer<typeof RunRecordSchema>

export const EvidenceEventSchema = z.strictObject({
  sequence: z.number().int().positive(),
  runId: z.string().min(1),
  type: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  createdAt: z.string().datetime(),
})
export type EvidenceEvent = z.infer<typeof EvidenceEventSchema>
