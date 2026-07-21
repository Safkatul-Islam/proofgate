import type { DashboardEvent } from '@proofgate/contracts/dashboard'
import { Check, Clock, Lightning, Warning } from '@phosphor-icons/react'
import { agentRoleLabel, formatDuration, formatTimestamp, recommendationLabel, verdictLabel } from '../lib/format.ts'

function describe(event: DashboardEvent): { title: string, detail: string } {
  switch (event.type) {
    case 'run.started': return { title: 'Run initialized', detail: `${event.payload.baseSha.slice(0, 7)} → ${event.payload.prSha.slice(0, 7)}` }
    case 'stage.started': return { title: event.payload.label, detail: 'Stage started' }
    case 'stage.completed': return { title: event.payload.label, detail: 'Stage completed' }
    case 'security.scan.completed': return { title: 'Local security scan complete', detail: `${event.payload.signalCount} bounded signal${event.payload.signalCount === 1 ? '' : 's'}` }
    case 'browser.scan.completed': return { title: 'Browser impact scan complete', detail: `${event.payload.signalCount} bounded signal${event.payload.signalCount === 1 ? '' : 's'}` }
    case 'agent.started': return { title: `${agentRoleLabel(event.payload.role)} started`, detail: event.payload.taskId ?? event.payload.label }
    case 'agent.completed': return { title: `${agentRoleLabel(event.payload.role)} completed`, detail: `${formatDuration(event.payload.durationMs)} · ${event.payload.retryCount} retries` }
    case 'agent.failed': return { title: `${agentRoleLabel(event.payload.role)} failed`, detail: event.payload.message }
    case 'execution.completed': return { title: `${event.payload.revision.toUpperCase()} reproduction ${event.payload.status}`, detail: `${formatDuration(event.payload.durationMs)} · ${event.payload.findingId}` }
    case 'finding.classified': return { title: verdictLabel(event.payload.verdict), detail: event.payload.findingId }
    case 'patch.applied': return { title: 'Candidate patch applied', detail: event.payload.patchCommit.slice(0, 7) }
    case 'finding.verified': return { title: `Verified: ${verdictLabel(event.payload.verdict)}`, detail: event.payload.findingId }
    case 'release.decided': return { title: recommendationLabel(event.payload.recommendation), detail: 'Release recommendation' }
    case 'run.completed': return { title: 'Evidence run complete', detail: 'All required stages finished' }
    case 'run.failed': return { title: 'Evidence run failed', detail: event.payload.message }
    case 'review.recorded': return { title: 'Human review recorded', detail: event.payload.decision.replaceAll('_', ' ') }
  }
}

function EventIcon({ event }: { event: DashboardEvent }) {
  if (event.type === 'run.failed' || event.type === 'agent.failed') return <Warning aria-hidden="true" />
  if (event.type === 'run.completed' || event.type === 'stage.completed' || event.type === 'agent.completed') return <Check aria-hidden="true" />
  if (event.type === 'security.scan.completed' || event.type === 'browser.scan.completed' || event.type === 'execution.completed' || event.type === 'finding.classified' || event.type === 'finding.verified') return <Lightning aria-hidden="true" />
  return <Clock aria-hidden="true" />
}

export function EvidenceTimeline({ events }: { events: readonly DashboardEvent[] }) {
  const ordered = [...events].reverse()
  return (
    <section className="timeline panel" aria-labelledby="timeline-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Immutable event stream</p>
          <h2 id="timeline-title">Evidence timeline</h2>
        </div>
        <span className="count-label">{events.length} events</span>
      </div>
      <ol className="timeline__list">
        {ordered.slice(0, 18).map((event) => {
          const description = describe(event)
          return (
            <li key={event.sequence}>
              <span className="timeline__icon"><EventIcon event={event} /></span>
              <span className="timeline__copy"><strong>{description.title}</strong><small>{description.detail}</small></span>
              <time dateTime={event.createdAt}>{formatTimestamp(event.createdAt)}</time>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
