import type { DashboardExecution, DashboardFinding } from '@proofgate/contracts/dashboard'
import { ArrowSquareOut, BracketsCurly, FileCode, Fingerprint, ImageSquare, Timer } from '@phosphor-icons/react'
import { latestExecutionsForFinding, verdictExplanation } from '../lib/evidence.ts'
import { formatDuration, shortSha, verdictLabel } from '../lib/format.ts'
import { StatusMark } from './StatusMark.tsx'

export function FindingInspector({
  finding,
  executions,
}: {
  finding: DashboardFinding | null
  executions: readonly DashboardExecution[]
}) {
  if (!finding) {
    return (
      <section className="inspector panel inspector--empty">
        <Fingerprint aria-hidden="true" weight="duotone" />
        <h2>Evidence inspector</h2>
        <p>Select a classified finding to inspect its immutable reproduction and three-way results.</p>
      </section>
    )
  }

  const results = latestExecutionsForFinding(finding, executions)
  const inspected = results.patched ?? results.pr ?? results.base
  const screenshots = (['base', 'pr', 'patched'] as const).flatMap((revision) => {
    const execution = results[revision]
    return execution?.screenshotUrl ? [{ revision, execution }] : []
  })
  return (
    <section className="inspector panel" aria-labelledby="inspector-title">
      <div className="inspector__topline">
        <span className={`severity severity--${finding.severity}`}>{finding.severity}</span>
        <span>{finding.confidence}% confidence</span>
      </div>
      <h2 id="inspector-title">{finding.claim}</h2>
      <p className={`inspector__verdict verdict--${finding.verdict}`}>{verdictLabel(finding.verdict)}</p>
      <p className="inspector__explanation">{verdictExplanation(finding)}</p>

      <div className="proof-triptych" aria-label="Three-way execution result">
        {(['base', 'pr', 'patched'] as const).map((revision) => (
          <div key={revision}>
            <small>{revision}</small>
            <StatusMark status={results[revision]?.status ?? finding[`${revision}Status`]} />
            <span>{results[revision] ? formatDuration(results[revision]!.durationMs) : '—'}</span>
          </div>
        ))}
      </div>

      <dl className="evidence-facts">
        <div><dt><Fingerprint aria-hidden="true" /> Reproduction</dt><dd title={finding.reproductionId}>{finding.reproductionId}</dd></div>
        <div><dt><BracketsCurly aria-hidden="true" /> Runner</dt><dd>{finding.runner}</dd></div>
        <div><dt><Timer aria-hidden="true" /> Timeout</dt><dd>{formatDuration(finding.timeoutMs)}</dd></div>
        {finding.patchCommit && <div><dt><ArrowSquareOut aria-hidden="true" /> Patch commit</dt><dd>{shortSha(finding.patchCommit)}</dd></div>}
      </dl>

      <div className="affected-files">
        <h3><FileCode aria-hidden="true" /> Affected files</h3>
        {finding.affectedFiles.map((file) => <code key={file} title={file}>{file}</code>)}
      </div>

      {screenshots.length > 0 && (
        <section className="browser-evidence" aria-labelledby="browser-evidence-title">
          <h3 id="browser-evidence-title"><ImageSquare aria-hidden="true" /> Browser evidence</h3>
          <div className="browser-evidence__strip">
            {screenshots.map(({ revision, execution }) => (
              <a
                href={execution.screenshotUrl!}
                key={revision}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${revision} browser evidence screenshot`}
              >
                <img src={execution.screenshotUrl!} alt={`${revision} revision after the immutable browser flow`} />
                <span>{revision} · {execution.status}</span>
              </a>
            ))}
          </div>
        </section>
      )}

      {inspected && (inspected.stdoutExcerpt || inspected.stderrExcerpt) && (
        <details className="execution-log">
          <summary>Execution excerpt</summary>
          <pre>{inspected.stderrExcerpt || inspected.stdoutExcerpt}</pre>
        </details>
      )}
      {finding.remainingUncertainty && (
        <div className="uncertainty"><strong>Remaining uncertainty</strong><p>{finding.remainingUncertainty}</p></div>
      )}
    </section>
  )
}
