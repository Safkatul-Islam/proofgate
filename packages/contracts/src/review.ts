import { z } from 'zod'

export const HumanReviewDecisionSchema = z.enum([
  'approve_candidate',
  'reject_candidate',
  'acknowledge_risk',
])
export type HumanReviewDecision = z.infer<typeof HumanReviewDecisionSchema>

export const HumanReviewInputSchema = z.strictObject({
  decision: HumanReviewDecisionSchema,
  note: z.string().trim().max(1_000).default(''),
})
export type HumanReviewInput = z.infer<typeof HumanReviewInputSchema>

export const HumanReviewRecordSchema = z.strictObject({
  id: z.string().uuid(),
  runId: z.string().min(1).max(80),
  decision: HumanReviewDecisionSchema,
  note: z.string().max(1_000),
  actor: z.literal('local_reviewer'),
  createdAt: z.string().datetime(),
})
export type HumanReviewRecord = z.infer<typeof HumanReviewRecordSchema>
