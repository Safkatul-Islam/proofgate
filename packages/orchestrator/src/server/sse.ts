import {
  DashboardEventSchema,
  type DashboardEvent,
  type EvidenceEvent,
} from '@proofgate/contracts'

export function toDashboardEvent(event: EvidenceEvent): DashboardEvent | null {
  const parsed = DashboardEventSchema.safeParse(event)
  return parsed.success ? parsed.data : null
}

export function formatSseEvent(event: DashboardEvent): string {
  return `id: ${event.sequence}\nevent: proofgate\ndata: ${JSON.stringify(event)}\n\n`
}
