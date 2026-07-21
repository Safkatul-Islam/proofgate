import { z } from 'zod'
import { AgentRoleSchema, AgentRunStatusSchema } from './agents.ts'
import {
  CausalVerdictSchema,
  ExecutionStatusSchema,
  FindingEvidenceSchema,
  RevisionRoleSchema,
  RunRecordSchema,
} from './evidence.ts'
import { ReleaseDecisionSchema, ReleaseRecommendationSchema } from './release.ts'
import { SafeRelativePathSchema } from './path.ts'
import { HumanReviewRecordSchema } from './review.ts'

export const DashboardStageSchema = z.enum([
  'setup',
  'context',
  'investigation',
  'tribunal',
  'patch',
  'verification',
  'release',
  'cleanup',
])
export type DashboardStage = z.infer<typeof DashboardStageSchema>

const EventBaseSchema = z.strictObject({
  sequence: z.number().int().positive(),
  runId: z.string().min(1).max(80),
  createdAt: z.string().datetime(),
})

const AgentEventPayloadSchema = z.strictObject({
  agentRunId: z.string().min(1).max(80),
  role: AgentRoleSchema,
  taskId: z.string().nullable(),
  label: z.string().min(1).max(160),
})

const ExecutionEventPayloadSchema = z.strictObject({
  findingId: z.string().min(1).max(200),
  reproductionHash: z.string().length(64),
  revision: RevisionRoleSchema,
  status: ExecutionStatusSchema,
  durationMs: z.number().int().nonnegative(),
  totalTests: z.number().int().nonnegative().nullable(),
  failedTests: z.number().int().nonnegative().nullable(),
})

export const DashboardEventSchema = z.discriminatedUnion('type', [
  EventBaseSchema.extend({
    type: z.literal('run.started'),
    payload: z.strictObject({
      baseSha: z.string().length(40),
      prSha: z.string().length(40),
      mode: z.literal('live-agents'),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('stage.started'),
    payload: z.strictObject({
      stage: DashboardStageSchema,
      label: z.string().min(1).max(160),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('stage.completed'),
    payload: z.strictObject({
      stage: DashboardStageSchema,
      label: z.string().min(1).max(160),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('security.scan.completed'),
    payload: z.strictObject({
      signalCount: z.number().int().nonnegative(),
      ruleIds: z.array(z.string().min(1).max(80)).max(20),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('browser.scan.completed'),
    payload: z.strictObject({
      signalCount: z.number().int().nonnegative(),
      ruleIds: z.array(z.string().min(1).max(80)).max(20),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('agent.started'),
    payload: AgentEventPayloadSchema,
  }),
  EventBaseSchema.extend({
    type: z.literal('agent.completed'),
    payload: AgentEventPayloadSchema.extend({
      durationMs: z.number().int().nonnegative(),
      retryCount: z.number().int().nonnegative().max(1),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('agent.failed'),
    payload: AgentEventPayloadSchema.extend({
      message: z.string().min(1).max(500),
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('execution.completed'),
    payload: ExecutionEventPayloadSchema,
  }),
  EventBaseSchema.extend({
    type: z.literal('finding.classified'),
    payload: z.strictObject({
      findingId: z.string().min(1).max(200),
      verdict: CausalVerdictSchema,
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('patch.applied'),
    payload: z.strictObject({ patchCommit: z.string().length(40) }),
  }),
  EventBaseSchema.extend({
    type: z.literal('finding.verified'),
    payload: z.strictObject({
      findingId: z.string().min(1).max(200),
      verdict: CausalVerdictSchema,
    }),
  }),
  EventBaseSchema.extend({
    type: z.literal('release.decided'),
    payload: z.strictObject({ recommendation: ReleaseRecommendationSchema }),
  }),
  EventBaseSchema.extend({
    type: z.literal('run.completed'),
    payload: z.strictObject({}),
  }),
  EventBaseSchema.extend({
    type: z.literal('run.failed'),
    payload: z.strictObject({ message: z.string().min(1).max(500) }),
  }),
  EventBaseSchema.extend({
    type: z.literal('review.recorded'),
    payload: z.strictObject({
      reviewId: z.string().uuid(),
      decision: z.enum(['approve_candidate', 'reject_candidate', 'acknowledge_risk']),
    }),
  }),
])
export type DashboardEvent = z.infer<typeof DashboardEventSchema>

export const DashboardExecutionSchema = z.strictObject({
  reproductionHash: z.string().length(64),
  revision: RevisionRoleSchema,
  status: ExecutionStatusSchema,
  exitCode: z.number().int().nullable(),
  durationMs: z.number().int().nonnegative(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime(),
  stdoutExcerpt: z.string().max(4_000),
  stderrExcerpt: z.string().max(4_000),
  totalTests: z.number().int().nonnegative().nullable(),
  failedTests: z.number().int().nonnegative().nullable(),
  screenshotUrl: z.string().regex(/^\/api\/runs\/[A-Za-z0-9-]+\/artifacts\/[0-9a-f]{64}\/(base|pr|patched)\.png$/).nullable(),
})
export type DashboardExecution = z.infer<typeof DashboardExecutionSchema>

export const DashboardFindingSchema = FindingEvidenceSchema.extend({
  affectedFiles: z.array(SafeRelativePathSchema).max(20),
  reproductionId: z.string().min(1).max(64),
  runner: z.enum(['vitest', 'playwright']),
  timeoutMs: z.number().int().min(250).max(30_000),
})
export type DashboardFinding = z.infer<typeof DashboardFindingSchema>

export const DashboardAgentRunSchema = z.strictObject({
  id: z.string().min(1).max(80),
  role: AgentRoleSchema,
  taskId: z.string().nullable(),
  status: AgentRunStatusSchema,
  model: z.string().min(1).max(100),
  retryCount: z.number().int().nonnegative().max(1),
  error: z.string().max(500).nullable(),
  startedAt: z.string().datetime(),
  finishedAt: z.string().datetime().nullable(),
})
export type DashboardAgentRun = z.infer<typeof DashboardAgentRunSchema>

export const DashboardRunSummarySchema = z.strictObject({
  run: RunRecordSchema,
  findingCount: z.number().int().nonnegative(),
  recommendation: ReleaseRecommendationSchema.nullable(),
  humanReview: HumanReviewRecordSchema.nullable(),
})
export type DashboardRunSummary = z.infer<typeof DashboardRunSummarySchema>
export const DashboardRunSummaryListSchema = z.array(DashboardRunSummarySchema)

export const DashboardRunReportSchema = z.strictObject({
  run: RunRecordSchema,
  findings: z.array(DashboardFindingSchema),
  executions: z.array(DashboardExecutionSchema),
  events: z.array(DashboardEventSchema),
  agentRuns: z.array(DashboardAgentRunSchema),
  releaseDecision: ReleaseDecisionSchema.nullable(),
  humanReview: HumanReviewRecordSchema.nullable(),
})
export type DashboardRunReport = z.infer<typeof DashboardRunReportSchema>

export const StartDemoRunResponseSchema = z.strictObject({
  runId: z.string().min(1).max(80),
})

export const DashboardSystemStatusSchema = z.strictObject({
  canStartRun: z.boolean(),
  activeRunId: z.string().min(1).max(80).nullable(),
  reason: z.string().min(1).max(500).nullable(),
})
export type DashboardSystemStatus = z.infer<typeof DashboardSystemStatusSchema>

export const DashboardApiErrorSchema = z.strictObject({
  error: z.string().min(1).max(500),
  code: z.string().min(1).max(80),
})
