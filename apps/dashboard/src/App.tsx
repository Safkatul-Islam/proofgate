import type { DashboardFinding } from '@proofgate/contracts/dashboard'
import { ArrowClockwise, GitBranch, Play, ShieldCheck, WifiHigh, WifiSlash } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { AgentRail } from './components/AgentRail.tsx'
import { CausalTribunal } from './components/CausalTribunal.tsx'
import { EvidenceTimeline } from './components/EvidenceTimeline.tsx'
import { FindingInspector } from './components/FindingInspector.tsx'
import { ReviewGate } from './components/ReviewGate.tsx'
import { useDashboard } from './hooks/useDashboard.ts'
import { formatTimestamp, shortSha } from './lib/format.ts'

export function App() {
  const dashboard = useDashboard()
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null)

  useEffect(() => {
    const first = dashboard.report?.findings.at(0)?.id ?? null
    if (!dashboard.report?.findings.some((finding) => finding.id === selectedFindingId)) {
      setSelectedFindingId(first)
    }
  }, [dashboard.report, selectedFindingId])

  const selectedFinding = useMemo<DashboardFinding | null>(() => (
    dashboard.report?.findings.find((finding) => finding.id === selectedFindingId) ?? null
  ), [dashboard.report, selectedFindingId])

  const runDisabled = dashboard.starting || dashboard.status?.canStartRun !== true
  return (
    <div className="app-shell">
      <header className="app-header">
        <a className="wordmark" href="#main" aria-label="Proofgate dashboard home">
          <span className="wordmark__mark"><ShieldCheck aria-hidden="true" weight="fill" /></span>
          <span><strong>proofgate</strong><small>local release review</small></span>
        </a>
        <div className="run-context">
          {dashboard.report ? (
            <>
              <span>{dashboard.report.run.projectName}</span>
              <span className="sha"><GitBranch aria-hidden="true" /> {shortSha(dashboard.report.run.baseSha)} → {shortSha(dashboard.report.run.prSha)}</span>
            </>
          ) : <span>Seeded invoice pull request</span>}
        </div>
        <div className="header-actions">
          {dashboard.runs.length > 0 && (
            <label className="run-picker">
              <span className="sr-only">Previous run</span>
              <select
                aria-label="Select evidence run"
                onChange={(event) => void dashboard.selectRun(event.target.value)}
                value={dashboard.selectedRunId ?? ''}
              >
                {dashboard.runs.map((summary) => (
                  <option key={summary.run.id} value={summary.run.id}>
                    {formatTimestamp(summary.run.startedAt)} · {summary.run.status}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button className="run-button" disabled={runDisabled} onClick={() => void dashboard.startRun()} type="button">
            {dashboard.starting ? <ArrowClockwise className="spin" aria-hidden="true" /> : <Play aria-hidden="true" weight="fill" />}
            {dashboard.starting ? 'Starting…' : 'Run proof gate'}
          </button>
        </div>
      </header>

      {(dashboard.error || dashboard.status?.reason) && (
        <div className={`system-banner${dashboard.error ? ' system-banner--error' : ''}`} role="status">
          {dashboard.error ? <WifiSlash aria-hidden="true" /> : <WifiHigh aria-hidden="true" />}
          <span>{dashboard.error ?? dashboard.status?.reason}</span>
        </div>
      )}

      <main id="main">
        {dashboard.loading && !dashboard.report && <LoadingState />}
        {!dashboard.loading && !dashboard.report && (
          <EmptyState canStart={dashboard.status?.canStartRun === true} onStart={() => void dashboard.startRun()} />
        )}
        {dashboard.report && (
          <>
            <div className="run-strip">
              <div><span className={`run-state run-state--${dashboard.report.run.status}`}>{dashboard.report.run.status}</span><span>Run {dashboard.report.run.id.slice(0, 8)}</span></div>
              {dashboard.report.run.status === 'running' && (
                <span className={`connection connection--${dashboard.connection}`}>
                  {dashboard.connection === 'live' ? <WifiHigh aria-hidden="true" /> : <ArrowClockwise className={dashboard.connection !== 'closed' ? 'spin' : ''} aria-hidden="true" />}
                  {dashboard.connection === 'live' ? 'Live evidence' : dashboard.connection}
                </span>
              )}
            </div>
            <AgentRail report={dashboard.report} />
            <div className="workspace-grid">
              <div className="workspace-main">
                <CausalTribunal
                  executions={dashboard.report.executions}
                  findings={dashboard.report.findings}
                  onSelect={setSelectedFindingId}
                  selectedId={selectedFindingId}
                />
                <EvidenceTimeline events={dashboard.report.events} />
              </div>
              <aside className="workspace-aside">
                <FindingInspector executions={dashboard.report.executions} finding={selectedFinding} />
                <ReviewGate report={dashboard.report} reviewing={dashboard.reviewing} onSubmit={dashboard.submitReview} />
              </aside>
            </div>
          </>
        )}
      </main>
      <footer><span>proof-carrying pull requests</span><span>Local · deterministic orchestration · human gated</span></footer>
    </div>
  )
}

function LoadingState() {
  return <div className="loading-state" role="status"><span className="proof-ring"><span /></span><p>Loading the evidence ledger…</p></div>
}

function EmptyState({ canStart, onStart }: { canStart: boolean, onStart: () => void }) {
  return (
    <section className="empty-state">
      <div className="empty-state__seal"><ShieldCheck aria-hidden="true" weight="duotone" /></div>
      <p className="eyebrow">No unproven claims</p>
      <h1>No verdict without evidence.</h1>
      <p>Run the seeded pull request through specialized agents, isolated worktrees, and independent three-way verification.</p>
      <button className="run-button run-button--large" disabled={!canStart} onClick={onStart} type="button"><Play aria-hidden="true" weight="fill" /> Run proof gate</button>
      <ol className="empty-state__steps"><li>Investigate</li><li>Reproduce</li><li>Patch</li><li>Verify</li></ol>
    </section>
  )
}
