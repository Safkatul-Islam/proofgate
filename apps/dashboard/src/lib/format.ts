import type {
  AgentRole,
  CausalVerdict,
  ExecutionStatus,
  HumanReviewDecision,
  ReleaseRecommendation,
} from '@proofgate/contracts/dashboard'

export function shortSha(value: string | null): string {
  return value ? value.slice(0, 7) : 'pending'
}

export function formatDuration(durationMs: number): string {
  if (durationMs < 1_000) {
    return `${durationMs} ms`
  }
  const seconds = Math.round(durationMs / 100) / 10
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)}m ${Math.round(seconds % 60)}s`
}

export function formatTimestamp(value: string): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value))
}

export function agentRoleLabel(role: AgentRole): string {
  switch (role) {
    case 'change_mapper': return 'Change Mapper'
    case 'correctness_investigator': return 'Correctness Investigator'
    case 'security_investigator': return 'Security Investigator'
    case 'browser_qa_investigator': return 'Browser QA Investigator'
    case 'patch_agent': return 'Patch Agent'
    case 'independent_verifier': return 'Independent Verifier'
  }
}

export function statusLabel(status: ExecutionStatus): string {
  return status.replaceAll('_', ' ')
}

export function verdictLabel(verdict: CausalVerdict): string {
  return verdict.replaceAll('_', ' ')
}

export function recommendationLabel(value: ReleaseRecommendation): string {
  switch (value) {
    case 'safe_to_merge': return 'Safe to merge'
    case 'merge_with_acknowledged_risk': return 'Merge with acknowledged risk'
    case 'blocked': return 'Blocked'
  }
}

export function reviewLabel(value: HumanReviewDecision): string {
  switch (value) {
    case 'approve_candidate': return 'Candidate approved'
    case 'reject_candidate': return 'Candidate rejected'
    case 'acknowledge_risk': return 'Risk acknowledged'
  }
}
