import type {
  AgentUsage,
  BrowserInvestigatorResult,
  BrowserSignal,
  ChangeMap,
  ExecutionStatus,
  FindingEvidence,
  InvestigationTask,
  InvestigatorResult,
  PatchProposal,
  SecuritySignal,
  ValidatedReproduction,
  VerificationAssessment,
} from '@proofgate/contracts'
import type { PullRequestContext, RepositoryFileContext } from '../context/repository-context.ts'
import type { InvestigatorPreviousAttempt } from './investigator-context.ts'

export interface AgentCallResult<T> {
  readonly output: T
  readonly model: string
  readonly promptVersion: string
  readonly inputDigest: string
  readonly usage: AgentUsage
  readonly retryCount: number
  readonly startedAt: string
  readonly finishedAt: string
}

export interface VerificationToolEvidence {
  readonly findingId: string
  readonly baseStatus: ExecutionStatus
  readonly prStatus: ExecutionStatus
  readonly patchedStatus: ExecutionStatus
  readonly regressionSuiteStatus: ExecutionStatus
}

export interface AgentGateway {
  withWorkflowTrace<T>(runId: string, operation: () => Promise<T>): Promise<T>
  mapChanges(input: {
    readonly runId: string
    readonly context: PullRequestContext
    readonly prWorktreeRoot: string
  }): Promise<AgentCallResult<ChangeMap>>
  investigate(input: {
    readonly runId: string
    readonly task: InvestigationTask
    readonly context: PullRequestContext
    readonly prWorktreeRoot: string
    readonly previousAttempt?: InvestigatorPreviousAttempt
  }): Promise<AgentCallResult<InvestigatorResult>>
  investigateSecurity(input: {
    readonly runId: string
    readonly signal: SecuritySignal
    readonly context: PullRequestContext
    readonly prWorktreeRoot: string
  }): Promise<AgentCallResult<InvestigatorResult>>
  investigateBrowser(input: {
    readonly runId: string
    readonly signal: BrowserSignal
    readonly context: PullRequestContext
    readonly prWorktreeRoot: string
  }): Promise<AgentCallResult<BrowserInvestigatorResult>>
  proposePatch(input: {
    readonly runId: string
    readonly findings: readonly FindingEvidence[]
    readonly affectedFilesByFinding: Readonly<Record<string, readonly string[]>>
    readonly files: readonly RepositoryFileContext[]
    readonly patchedWorktreeRoot: string
  }): Promise<AgentCallResult<PatchProposal>>
  verify(input: {
    readonly runId: string
    readonly findingId: string
    readonly reproduction: ValidatedReproduction
    readonly executeVerification: () => Promise<VerificationToolEvidence>
  }): Promise<AgentCallResult<VerificationAssessment>>
}
