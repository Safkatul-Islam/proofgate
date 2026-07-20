import { z } from 'zod'
import { CausalVerdictSchema, type CausalVerdict } from './evidence.ts'

export const ReleaseRecommendationSchema = z.enum([
  'safe_to_merge',
  'merge_with_acknowledged_risk',
  'blocked',
])
export type ReleaseRecommendation = z.infer<typeof ReleaseRecommendationSchema>

export const ReleaseDecisionSchema = z.strictObject({
  runId: z.string().min(1),
  recommendation: ReleaseRecommendationSchema,
  summary: z.string().min(1).max(1_000),
  createdAt: z.string().datetime(),
})
export type ReleaseDecision = z.infer<typeof ReleaseDecisionSchema>

export function recommendRelease(
  verdicts: readonly CausalVerdict[],
): ReleaseRecommendation {
  const parsed = z.array(CausalVerdictSchema).parse(verdicts)
  if (
    parsed.some((verdict) =>
      ['confirmed_regression', 'patch_failed', 'inconclusive'].includes(verdict),
    )
  ) {
    return 'blocked'
  }
  if (parsed.includes('pre_existing_defect')) {
    return 'merge_with_acknowledged_risk'
  }
  return 'safe_to_merge'
}
