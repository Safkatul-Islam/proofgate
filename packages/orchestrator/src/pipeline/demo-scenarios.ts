import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { validateReproductionSpec, type ValidatedReproduction } from '@proofgate/contracts'
import { FIXTURE_REPRODUCTIONS_ROOT } from '../../../../project.config.ts'

interface ScenarioDefinition {
  readonly id: string
  readonly sourceFile: string
  readonly claim: string
  readonly affectedFiles: readonly string[]
}

const SCENARIOS: readonly ScenarioDefinition[] = [
  {
    id: 'discount-rounding',
    sourceFile: 'discount-rounding.test.ts',
    claim: 'The pull request rounds fractional discounts down instead of to the nearest cent.',
    affectedFiles: ['src/invoice.ts'],
  },
  {
    id: 'late-fee-zero-balance',
    sourceFile: 'late-fee-zero-balance.test.ts',
    claim: 'Settled invoices can receive a minimum late fee.',
    affectedFiles: ['src/invoice.ts'],
  },
  {
    id: 'safe-note-rendering',
    sourceFile: 'safe-note-rendering.test.ts',
    claim: 'Customer notes reach an HTML sink without escaping.',
    affectedFiles: ['src/main.ts', 'src/sanitize.ts'],
  },
]

export async function loadDemoReproductions(): Promise<readonly ValidatedReproduction[]> {
  return await Promise.all(
    SCENARIOS.map(async (scenario) => {
      const artifactPath = `.proofgate-reproductions/${scenario.sourceFile}`
      const content = await readFile(
        resolve(FIXTURE_REPRODUCTIONS_ROOT, scenario.sourceFile),
        'utf8',
      )

      return validateReproductionSpec({
        id: scenario.id,
        claim: scenario.claim,
        category: 'correctness',
        affectedFiles: scenario.affectedFiles,
        runner: 'vitest',
        args: ['run', artifactPath],
        cwd: '.',
        files: [{ path: artifactPath, content }],
        expectedOutcome: 'pass',
        timeoutMs: 10_000,
        env: { CI: 'true', NO_COLOR: '1', TZ: 'UTC' },
      })
    }),
  )
}
