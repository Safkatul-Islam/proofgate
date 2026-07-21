import type { DashboardAgentRun, DashboardEvent, DashboardRunReport } from '@proofgate/contracts/dashboard'
import { Browser as BrowserIcon, Check, CircleNotch, GitDiff, Hammer, MagnifyingGlass, ShieldCheck, ShieldWarning, X } from '@phosphor-icons/react'
import { agentRoleLabel, formatDuration } from '../lib/format.ts'

const roleIcon = {
  change_mapper: GitDiff,
  correctness_investigator: MagnifyingGlass,
  security_investigator: ShieldWarning,
  browser_qa_investigator: BrowserIcon,
  patch_agent: Hammer,
  independent_verifier: ShieldCheck,
}

function elapsed(agent: DashboardAgentRun): string | null {
  if (!agent.finishedAt) return null
  return formatDuration(Date.parse(agent.finishedAt) - Date.parse(agent.startedAt))
}

function laneLabel(agent: DashboardAgentRun, index: number): string {
  if (agent.role !== 'correctness_investigator') return agentRoleLabel(agent.role)
  return `Investigator ${index + 1}`
}

function currentStage(events: readonly DashboardEvent[]): string {
  const event = events.findLast((candidate) => candidate.type === 'stage.started')
  return event?.type === 'stage.started' ? event.payload.label : 'Preparing evidence'
}

export function AgentRail({ report }: { report: DashboardRunReport }) {
  const agents = report.agentRuns
  const running = agents.filter((agent) => agent.status === 'running').length
  return (
    <section className="agent-rail" aria-labelledby="agent-rail-title">
      <div className="section-heading section-heading--rail">
        <div>
          <p className="eyebrow">Pipeline stage</p>
          <h2 id="agent-rail-title">{report.run.status === 'running' ? currentStage(report.events) : 'Run trace'}</h2>
        </div>
        <span className={`live-state live-state--${report.run.status}`}>
          <span aria-hidden="true" />
          {report.run.status === 'running' ? `${running || 1} active` : report.run.status}
        </span>
      </div>
      <ol className="agent-lanes">
        {agents.length === 0 && (
          <li className="agent-lane agent-lane--waiting">
            <CircleNotch aria-hidden="true" />
            <span>Orchestrator is preparing isolated worktrees</span>
          </li>
        )}
        {agents.map((agent) => {
          const Icon = roleIcon[agent.role]
          const roleIndex = agents.filter((item) => item.role === agent.role).indexOf(agent)
          return (
            <li className={`agent-lane agent-lane--${agent.status}`} key={agent.id}>
              <span className="agent-lane__icon"><Icon aria-hidden="true" weight="duotone" /></span>
              <span className="agent-lane__body">
                <strong>{laneLabel(agent, roleIndex)}</strong>
                <small>{agent.taskId ?? (agent.status === 'running' ? 'Working' : 'Complete')}</small>
              </span>
              <span className="agent-lane__result">
                {agent.status === 'running' && <CircleNotch className="spin" aria-label="Running" />}
                {agent.status === 'completed' && <Check aria-label="Completed" weight="bold" />}
                {agent.status === 'failed' && <X aria-label="Failed" weight="bold" />}
                {elapsed(agent) && <small>{elapsed(agent)}</small>}
              </span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
