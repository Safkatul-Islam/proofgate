import type {
  DashboardExecution,
  DashboardFinding,
  RevisionRole,
} from '@proofgate/contracts/dashboard'

export function latestExecutionsForFinding(
  finding: DashboardFinding,
  executions: readonly DashboardExecution[],
): Readonly<Record<RevisionRole, DashboardExecution | null>> {
  const result: Record<RevisionRole, DashboardExecution | null> = {
    base: null,
    pr: null,
    patched: null,
  }
  for (const execution of executions) {
    if (execution.reproductionHash !== finding.reproductionHash) {
      continue
    }
    const current = result[execution.revision]
    if (!current || Date.parse(execution.finishedAt) >= Date.parse(current.finishedAt)) {
      result[execution.revision] = execution
    }
  }
  return result
}

export function verdictExplanation(finding: DashboardFinding): string {
  switch (finding.verdict) {
    case 'confirmed_regression':
      return 'The same reproduction passes on Base and fails on the PR. The change introduced the failure.'
    case 'pre_existing_defect':
      return 'The reproduction fails on both Base and PR. This defect predates the pull request.'
    case 'rejected_unreproduced':
      return 'The reproduction passes on the PR. Proofgate rejects the unsupported finding.'
    case 'resolved':
      return 'The reproduction passes on Base, fails on the PR, and passes after the candidate patch. The patched regression suite is also green.'
    case 'patch_failed':
      return 'The PR regression is reproducible, but the candidate patch or regression suite still fails.'
    case 'inconclusive':
      return 'A required execution errored, timed out, or did not run. Proofgate cannot make a causal claim.'
  }
}
