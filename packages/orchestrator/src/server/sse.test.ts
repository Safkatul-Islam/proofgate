import { describe, expect, it } from 'vitest'
import { DashboardEventSchema } from '@proofgate/contracts'
import { formatSseEvent } from './sse.ts'

describe('SSE formatting', () => {
  it('uses the evidence sequence as the resumable event id', () => {
    const event = DashboardEventSchema.parse({
      sequence: 42,
      runId: 'run-test',
      type: 'run.completed',
      payload: {},
      createdAt: '2026-07-20T12:00:00.000Z',
    })

    expect(formatSseEvent(event)).toBe(
      `id: 42\nevent: proofgate\ndata: ${JSON.stringify(event)}\n\n`,
    )
  })
})
