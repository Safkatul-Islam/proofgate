import {
  ChangeMapSchema,
  InvestigatorResultSchema,
  type ChangeMap,
  type InvestigationLane,
  type InvestigationTask,
  type InvestigatorResult,
} from '@proofgate/contracts'
import { assertSafeModelTest } from './reproduction-policy.ts'

const LANE_TARGETS: Readonly<Record<InvestigationLane, string>> = {
  changed_behavior: 'src/invoice.ts',
  adjacent_invariant: 'src/invoice.ts',
  plausible_safe_helper: 'src/main.ts',
}

const LANE_IMPORTS: Readonly<Record<InvestigationLane, string>> = {
  changed_behavior: '../src/invoice.ts',
  adjacent_invariant: '../src/invoice.ts',
  plausible_safe_helper: '../src/sanitize.ts',
}

export function assertValidP0CChangeMap(
  changeMap: ChangeMap,
  changedFiles: ReadonlySet<string>,
): void {
  ChangeMapSchema.parse(changeMap)
  const taskIds = new Set(changeMap.investigationTasks.map((task) => task.id))
  if (taskIds.size !== changeMap.investigationTasks.length) {
    throw new Error('Change Mapper returned duplicate task IDs')
  }
  for (const component of changeMap.components) {
    if (!changedFiles.has(component.path)) {
      throw new Error(`Change Mapper referenced an unchanged component: ${component.path}`)
    }
  }
  for (const task of changeMap.investigationTasks) {
    const requiredTarget = LANE_TARGETS[task.lane]
    if (task.targetFiles.length !== 1 || task.targetFiles[0] !== requiredTarget) {
      throw new Error(`${task.lane} must target only ${requiredTarget}`)
    }
    if (!changedFiles.has(requiredTarget)) {
      throw new Error(`Required P0C lane target is outside the PR diff: ${requiredTarget}`)
    }
  }
}

export function assertValidP0CInvestigatorResult(
  task: InvestigationTask,
  result: InvestigatorResult,
): void {
  InvestigatorResultSchema.parse(result)
  if (result.taskId !== task.id) {
    throw new Error(`Investigator ${task.id} returned output for ${result.taskId}`)
  }
  const requiredTarget = LANE_TARGETS[task.lane]
  if (!result.reproduction.affectedFiles.includes(requiredTarget)) {
    throw new Error(`${task.lane} reproduction must affect ${requiredTarget}`)
  }
  if (
    task.lane === 'plausible_safe_helper' &&
    !result.reproduction.affectedFiles.includes('src/sanitize.ts')
  ) {
    throw new Error('plausible_safe_helper must include src/sanitize.ts')
  }
  assertSafeModelTest(result.reproduction.testContent, {
    requiredProductImport: LANE_IMPORTS[task.lane],
  })
}
