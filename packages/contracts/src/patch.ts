import { z } from 'zod'
import { SafeRelativePathSchema } from './reproduction.ts'

export const FileReplacementSchema = z.strictObject({
  path: SafeRelativePathSchema,
  expectedSha256: z.string().regex(/^[0-9a-f]{64}$/),
  content: z.string().min(1).max(64 * 1024),
})
export type FileReplacement = z.infer<typeof FileReplacementSchema>

export const PatchProposalSchema = z.strictObject({
  findingIds: z.array(z.string().min(1)).min(1).max(4),
  summary: z.string().min(1).max(500),
  edits: z.array(FileReplacementSchema).min(1).max(3),
  risks: z.array(z.string().min(1).max(300)).max(6),
})
export type PatchProposal = z.infer<typeof PatchProposalSchema>
