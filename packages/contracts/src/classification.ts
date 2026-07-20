import type { CausalVerdict, ExecutionStatus } from './evidence.ts'

export interface ClassificationInput {
  readonly base: ExecutionStatus
  readonly pr: ExecutionStatus
  readonly patched?: ExecutionStatus
  readonly regressionSuite?: ExecutionStatus
}

function isInfrastructureFailure(status: ExecutionStatus): boolean {
  return status === 'error' || status === 'timeout'
}

function isConclusive(status: ExecutionStatus): boolean {
  return status === 'pass' || status === 'fail'
}

export function classifyCausalVerdict(input: ClassificationInput): CausalVerdict {
  const patched = input.patched ?? 'not_run'
  const regressionSuite = input.regressionSuite ?? 'not_run'

  if (
    isInfrastructureFailure(input.base) ||
    isInfrastructureFailure(input.pr) ||
    (patched !== 'not_run' && isInfrastructureFailure(patched))
  ) {
    return 'inconclusive'
  }

  if (!isConclusive(input.base) || !isConclusive(input.pr)) {
    return 'inconclusive'
  }

  if (input.pr === 'pass') {
    return 'rejected_unreproduced'
  }

  if (input.base === 'fail' && input.pr === 'fail') {
    return 'pre_existing_defect'
  }

  if (input.base === 'pass' && input.pr === 'fail') {
    if (patched === 'not_run') {
      return 'confirmed_regression'
    }

    if (patched === 'fail') {
      return 'patch_failed'
    }

    if (patched === 'pass') {
      if (isInfrastructureFailure(regressionSuite) || regressionSuite === 'not_run') {
        return 'inconclusive'
      }

      return regressionSuite === 'pass' ? 'resolved' : 'patch_failed'
    }
  }

  return 'inconclusive'
}
