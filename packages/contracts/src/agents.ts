import { z } from 'zod'
import { SafeRelativePathSchema } from './reproduction.ts'

export const AgentRoleSchema = z.enum([
  'change_mapper',
  'correctness_investigator',
  'patch_agent',
  'independent_verifier',
])
export type AgentRole = z.infer<typeof AgentRoleSchema>

export const AgentRunStatusSchema = z.enum(['running', 'completed', 'failed'])
export type AgentRunStatus = z.infer<typeof AgentRunStatusSchema>

export const SeveritySchema = z.enum(['low', 'medium', 'high', 'critical'])
export type Severity = z.infer<typeof SeveritySchema>

export const ChangedComponentSchema = z.strictObject({
  path: SafeRelativePathSchema,
  reason: z.string().min(1).max(500),
})

export const InvestigationTaskSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{2,63}$/),
  title: z.string().min(1).max(160),
  hypothesis: z.string().min(1).max(500),
  targetFiles: z.array(SafeRelativePathSchema).min(1).max(4),
  priority: z.enum(['high', 'medium', 'low']),
})
export type InvestigationTask = z.infer<typeof InvestigationTaskSchema>

export const ChangeMapSchema = z.strictObject({
  summary: z.string().min(1).max(1_000),
  components: z.array(ChangedComponentSchema).min(1).max(12),
  investigationTasks: z.array(InvestigationTaskSchema).length(3),
})
export type ChangeMap = z.infer<typeof ChangeMapSchema>

export const ReproductionProposalSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]{2,63}$/),
  claim: z.string().min(1).max(500),
  affectedFiles: z.array(SafeRelativePathSchema).min(1).max(4),
  testContent: z.string().min(1).max(64 * 1024),
})
export type ReproductionProposal = z.infer<typeof ReproductionProposalSchema>

export const InvestigatorResultSchema = z.strictObject({
  taskId: z.string().regex(/^[a-z][a-z0-9-]{2,63}$/),
  severity: SeveritySchema,
  confidence: z.number().int().min(0).max(100),
  reproduction: ReproductionProposalSchema,
  rationale: z.string().min(1).max(1_000),
})
export type InvestigatorResult = z.infer<typeof InvestigatorResultSchema>

export const AgentUsageSchema = z.strictObject({
  requests: z.number().int().nonnegative(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  totalTokens: z.number().int().nonnegative(),
})
export type AgentUsage = z.infer<typeof AgentUsageSchema>

export const AgentRunRecordSchema = z.strictObject({
  id: z.string().min(1),
  runId: z.string().min(1),
  role: AgentRoleSchema,
  taskId: z.string().nullable(),
  status: AgentRunStatusSchema,
  model: z.string().min(1),
  promptVersion: z.string().min(1),
  inputDigest: z.string().regex(/^[0-9a-f]{64}$/),
  output: z.unknown().nullable(),
  usage: AgentUsageSchema.nullable(),
  retryCount: z.number().int().nonnegative().max(1),
  error: z.string().nullable(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
})
export type AgentRunRecord = z.infer<typeof AgentRunRecordSchema>
