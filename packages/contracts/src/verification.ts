import { z } from 'zod'

export const VerificationAssessmentSchema = z.strictObject({
  findingId: z.string().min(1),
  summary: z.string().min(1).max(800),
  remainingUncertainty: z.string().max(500),
  evidenceQuality: z.enum(['strong', 'adequate', 'weak']),
})
export type VerificationAssessment = z.infer<typeof VerificationAssessmentSchema>
