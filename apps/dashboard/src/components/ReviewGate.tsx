import type { DashboardRunReport, HumanReviewDecision } from '@proofgate/contracts/dashboard'
import { CheckCircle, Gavel, HandPalm, WarningCircle } from '@phosphor-icons/react'
import { useState } from 'react'
import { formatTimestamp, recommendationLabel, reviewLabel } from '../lib/format.ts'

export function ReviewGate({
  report,
  reviewing,
  onSubmit,
}: {
  report: DashboardRunReport
  reviewing: boolean
  onSubmit: (decision: HumanReviewDecision, note: string) => Promise<void>
}) {
  const [note, setNote] = useState('')
  const complete = report.run.status === 'completed' && report.releaseDecision
  const review = report.humanReview

  return (
    <section className="review-gate panel" aria-labelledby="review-title">
      <div className="section-heading">
        <div><p className="eyebrow">Human gate</p><h2 id="review-title">Release disposition</h2></div>
        <Gavel aria-hidden="true" weight="duotone" />
      </div>
      {report.releaseDecision ? (
        <div className={`recommendation recommendation--${report.releaseDecision.recommendation}`}>
          <span><WarningCircle aria-hidden="true" weight="fill" /></span>
          <div>
            <small>System recommendation</small>
            <strong>{recommendationLabel(report.releaseDecision.recommendation)}</strong>
            <p>{report.releaseDecision.summary}</p>
          </div>
        </div>
      ) : (
        <p className="pending-copy">The release recommendation appears after independent verification finishes.</p>
      )}

      {review && (
        <div className="review-record">
          <CheckCircle aria-hidden="true" weight="fill" />
          <div><strong>{reviewLabel(review.decision)}</strong><small>{formatTimestamp(review.createdAt)} · local reviewer</small>{review.note && <p>{review.note}</p>}</div>
        </div>
      )}

      <form onSubmit={(event) => event.preventDefault()}>
        <label htmlFor="review-note">Review note <span>optional</span></label>
        <textarea
          id="review-note"
          maxLength={1_000}
          onChange={(event) => setNote(event.target.value)}
          placeholder="State the reason for this decision…"
          rows={3}
          value={note}
        />
        <div className="review-actions">
          <button disabled={!complete || reviewing} onClick={() => void onSubmit('approve_candidate', note)} type="button"><CheckCircle aria-hidden="true" /> Approve candidate</button>
          <button disabled={!complete || reviewing} onClick={() => void onSubmit('acknowledge_risk', note)} type="button"><WarningCircle aria-hidden="true" /> Acknowledge risk</button>
          <button className="button-danger" disabled={!complete || reviewing} onClick={() => void onSubmit('reject_candidate', note)} type="button"><HandPalm aria-hidden="true" /> Reject</button>
        </div>
      </form>
      <p className="gate-footnote">Local record only. No branch is modified and nothing is pushed.</p>
    </section>
  )
}
