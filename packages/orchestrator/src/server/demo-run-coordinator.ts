import { randomUUID } from 'node:crypto'
import {
  DashboardSystemStatusSchema,
  type DashboardSystemStatus,
} from '@proofgate/contracts'

export class DemoRunConflictError extends Error {}
export class DemoRunUnavailableError extends Error {}

export class DemoRunCoordinator {
  private activeRunId: string | null = null
  private activeOperation: Promise<void> | null = null

  constructor(
    private readonly operation: ((runId: string) => Promise<void>) | null,
    private readonly unavailableReason: string | null = null,
  ) {}

  status(): DashboardSystemStatus {
    return DashboardSystemStatusSchema.parse({
      canStartRun: this.operation !== null && this.activeOperation === null,
      activeRunId: this.activeRunId,
      reason: this.operation === null ? this.unavailableReason ?? 'Live analysis is unavailable.' : null,
    })
  }

  startRun(): string {
    if (!this.operation) {
      throw new DemoRunUnavailableError(
        this.unavailableReason ?? 'Live analysis is unavailable.',
      )
    }
    if (this.activeOperation) {
      throw new DemoRunConflictError(`Run ${this.activeRunId ?? ''} is already active.`)
    }

    const runId = `run-${randomUUID()}`
    this.activeRunId = runId
    const operation = this.operation
    this.activeOperation = Promise.resolve()
      .then(async () => operation(runId))
      .catch(() => undefined)
      .finally(() => {
        this.activeRunId = null
        this.activeOperation = null
      })
    return runId
  }
}
