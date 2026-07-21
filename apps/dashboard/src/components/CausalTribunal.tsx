import type { DashboardExecution, DashboardFinding } from '@proofgate/contracts/dashboard'
import { ArrowRight, Scales } from '@phosphor-icons/react'
import { latestExecutionsForFinding } from '../lib/evidence.ts'
import { verdictLabel } from '../lib/format.ts'
import { StatusMark } from './StatusMark.tsx'

interface Props {
  findings: readonly DashboardFinding[]
  executions: readonly DashboardExecution[]
  selectedId: string | null
  onSelect: (id: string) => void
}

function severityClass(value: DashboardFinding['severity']): string {
  return `severity severity--${value}`
}

export function CausalTribunal({ findings, executions, selectedId, onSelect }: Props) {
  return (
    <section className="tribunal panel" aria-labelledby="tribunal-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Causal tribunal</p>
          <h2 id="tribunal-title">The same proof, across three realities</h2>
        </div>
        <Scales aria-hidden="true" weight="duotone" />
      </div>
      <div className="tribunal__table">
        <div className="tribunal__legend" aria-hidden="true">
          <span>Finding</span><span>Base</span><span>PR</span><span>Patched</span><span>Verdict</span>
        </div>
        <div className="tribunal__rows">
        {findings.map((finding) => {
          const result = latestExecutionsForFinding(finding, executions)
          return (
            <button
              className={`tribunal-row${selectedId === finding.id ? ' is-selected' : ''}`}
              key={finding.id}
              onClick={() => onSelect(finding.id)}
              type="button"
            >
              <span className="tribunal-row__claim">
                <span className={severityClass(finding.severity)}>{finding.severity}</span>
                <strong>{finding.claim}</strong>
              </span>
              <span className="tribunal-row__status"><StatusMark compact status={result.base?.status ?? finding.baseStatus} /></span>
              <span className="tribunal-row__status tribunal-row__status--pr"><StatusMark compact status={result.pr?.status ?? finding.prStatus} /></span>
              <span className="tribunal-row__status"><StatusMark compact status={result.patched?.status ?? finding.patchedStatus} /></span>
              <span className={`verdict verdict--${finding.verdict}`}>
                {verdictLabel(finding.verdict)} <ArrowRight aria-hidden="true" />
              </span>
            </button>
          )
        })}
        {findings.length === 0 && (
          <div className="empty-inline">
            <CircleNotchCopy />
            <p>Findings appear only after a reproduction has been executed.</p>
          </div>
        )}
        </div>
      </div>
    </section>
  )
}

function CircleNotchCopy() {
  return <span className="proof-ring" aria-hidden="true"><span /></span>
}
