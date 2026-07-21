import type { ExecutionStatus } from '@proofgate/contracts/dashboard'
import { Check, ClockCountdown, Minus, Warning, X } from '@phosphor-icons/react'
import { statusLabel } from '../lib/format.ts'

const icons = {
  pass: Check,
  fail: X,
  error: Warning,
  timeout: ClockCountdown,
  not_run: Minus,
} satisfies Record<ExecutionStatus, typeof Check>

export function StatusMark({ status, compact = false }: { status: ExecutionStatus, compact?: boolean }) {
  const Icon = icons[status]
  return (
    <span className={`status-mark status-mark--${status}`} title={statusLabel(status)}>
      <Icon aria-hidden="true" weight="bold" />
      <span className={compact ? 'sr-only' : undefined}>{statusLabel(status)}</span>
    </span>
  )
}
