import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type {
  BrowserInvestigatorResult,
  ChangeMap,
  InvestigatorResult,
  PatchProposal,
  VerificationAssessment,
} from '@proofgate/contracts'
import { afterEach, describe, expect, it } from 'vitest'
import { RUNTIME_ROOT } from '../../../../project.config.ts'
import type { AgentCallResult, AgentGateway } from '../agents/types.ts'
import { PROMPT_VERSIONS } from '../agents/prompts.ts'
import { runAgenticDemo } from './agentic-demo.ts'

const TESTS = {
  'exact-cent-discount': `import { describe, expect, it } from 'vitest'
import { calculateDiscount } from '../src/invoice.ts'
describe('exact-cent discount', () => {
  it('preserves an exact cent result', () => expect(calculateDiscount(1.15, 0.2)).toBe(0.23))
})
`,
  'discount-rounding': `import { describe, expect, it } from 'vitest'
import { calculateDiscount } from '../src/invoice.ts'
describe('fractional discount rounding', () => {
  it('rounds to the nearest cent', () => expect(calculateDiscount(19.99, 0.15)).toBe(3))
})
`,
  'late-fee-zero-balance': `import { describe, expect, it } from 'vitest'
import { calculateLateFee } from '../src/invoice.ts'
describe('late fees on settled invoices', () => {
  it('does not charge zero balances', () => expect(calculateLateFee(0, 30)).toBe(0))
})
`,
  'safe-note-rendering': `import { describe, expect, it } from 'vitest'
import { renderCustomerNote } from '../src/sanitize.ts'
describe('customer note rendering', () => {
  it('escapes markup', () => expect(renderCustomerNote('<img src=x>')).toContain('&lt;img'))
})
`,
  'cross-tenant-invoice-access': `import { describe, expect, it } from 'vitest'
import { getInvoiceForUser } from '../src/security.ts'
describe('invoice authorization', () => {
  it('denies a non-owner', () => expect(getInvoiceForUser({ id: 'inv', ownerId: 'owner', total: 10 }, 'attacker')).toBeNull())
})
`,
} as const

class FakeAgentGateway implements AgentGateway {
  maxActiveInvestigators = 0
  changedBehaviorAttempts = 0
  private activeInvestigators = 0

  constructor(private readonly firstChangedAttemptUnreproduced = false) {}

  async withWorkflowTrace<T>(_runId: string, operation: () => Promise<T>): Promise<T> {
    return await operation()
  }

  async mapChanges(): Promise<AgentCallResult<ChangeMap>> {
    return this.result('change_mapper', PROMPT_VERSIONS.changeMapper, {
      summary: 'Invoice behavior and note rendering need bounded correctness checks.',
      components: [
        { path: 'src/invoice.ts', reason: 'Currency calculation changed.' },
        { path: 'src/main.ts', reason: 'Form event handling changed.' },
        { path: 'src/security.ts', reason: 'Access behavior changed.' },
      ],
      investigationTasks: [
        {
          id: 'discount-rounding-task',
          lane: 'changed_behavior',
          title: 'Discount rounding',
          hypothesis: 'Fractional discounts are rounded down.',
          targetFiles: ['src/invoice.ts'],
          priority: 'high',
        },
        {
          id: 'late-fee-task',
          lane: 'adjacent_invariant',
          title: 'Zero-balance late fee',
          hypothesis: 'An adjacent invoice invariant may already be broken.',
          targetFiles: ['src/invoice.ts'],
          priority: 'medium',
        },
        {
          id: 'safe-note-task',
          lane: 'plausible_safe_helper',
          title: 'Customer note escaping',
          hypothesis: 'A plausible HTML handling concern may be safe.',
          targetFiles: ['src/main.ts'],
          priority: 'low',
        },
      ],
    })
  }

  async investigate(input: Parameters<AgentGateway['investigate']>[0]) {
    if (
      input.task.lane === 'plausible_safe_helper' &&
      !input.context.files.some((file) => file.path === 'src/sanitize.ts')
    ) {
      throw new Error('Safe-helper lane did not receive src/sanitize.ts context')
    }
    this.activeInvestigators += 1
    this.maxActiveInvestigators = Math.max(
      this.maxActiveInvestigators,
      this.activeInvestigators,
    )
    try {
      await new Promise((complete) => setTimeout(complete, 20))
      if (input.task.lane === 'changed_behavior') {
        this.changedBehaviorAttempts += 1
        if (this.firstChangedAttemptUnreproduced && this.changedBehaviorAttempts === 1) {
          return this.result(
            'correctness_investigator',
            PROMPT_VERSIONS.investigator,
            {
              taskId: input.task.id,
              severity: 'medium',
              confidence: 80,
              reproduction: {
                id: 'exact-cent-discount',
                claim: 'Exact-cent discounts remain stable.',
                affectedFiles: ['src/invoice.ts'],
                testContent: TESTS['exact-cent-discount'],
              },
              rationale: 'This first boundary does not distinguish the implementations.',
            } satisfies InvestigatorResult,
          )
        }
      }
      const outputs: Record<string, InvestigatorResult> = {
        'discount-rounding-task': {
          taskId: input.task.id,
          severity: 'high',
          confidence: 95,
          reproduction: {
            id: 'discount-rounding',
            claim: 'The pull request rounds fractional discounts down instead of to the nearest cent.',
            affectedFiles: ['src/invoice.ts'],
            testContent: TESTS['discount-rounding'],
          },
          rationale: 'A fractional-cent input distinguishes floor from nearest-cent rounding.',
        },
        'late-fee-task': {
          taskId: input.task.id,
          severity: 'medium',
          confidence: 90,
          reproduction: {
            id: 'late-fee-zero-balance',
            claim: 'Settled invoices can receive a minimum late fee.',
            affectedFiles: ['src/invoice.ts'],
            testContent: TESTS['late-fee-zero-balance'],
          },
          rationale: 'A zero balance should not accrue a fee.',
        },
        'safe-note-task': {
          taskId: input.task.id,
          severity: 'low',
          confidence: 60,
          reproduction: {
            id: 'safe-note-rendering',
            claim: 'Customer notes reach an HTML sink without escaping.',
            affectedFiles: ['src/main.ts', 'src/sanitize.ts'],
            testContent: TESTS['safe-note-rendering'],
          },
          rationale: 'The sanitizer behavior determines whether the concern is reproducible.',
        },
      }
      return this.result(
        'correctness_investigator',
        PROMPT_VERSIONS.investigator,
        outputs[input.task.id]!,
      )
    } finally {
      this.activeInvestigators -= 1
    }
  }

  async investigateSecurity(input: Parameters<AgentGateway['investigateSecurity']>[0]) {
    if (input.signal.ruleId !== 'authorization-guard-removed') {
      throw new Error('Unexpected security signal')
    }
    return this.result(
      'security_investigator',
      PROMPT_VERSIONS.securityInvestigator,
      {
        taskId: input.signal.id,
        severity: 'high',
        confidence: 98,
        reproduction: {
          id: 'cross-tenant-invoice-access',
          claim: 'A viewer can read an invoice owned by another user.',
          affectedFiles: ['src/security.ts'],
          testContent: TESTS['cross-tenant-invoice-access'],
        },
        rationale: 'A non-owner request safely exercises the removed authorization boundary.',
      } satisfies InvestigatorResult,
    )
  }

  async investigateBrowser(input: Parameters<AgentGateway['investigateBrowser']>[0]) {
    if (input.signal.ruleId !== 'form-submit-handler-replaced') {
      throw new Error('Unexpected browser signal')
    }
    if (!input.context.files.some((file) => file.path === 'index.html')) {
      throw new Error('Browser investigator did not receive index.html context')
    }
    return this.result(
      'browser_qa_investigator',
      PROMPT_VERSIONS.browserInvestigator,
      {
        signalId: input.signal.id,
        severity: 'high',
        confidence: 97,
        reproduction: {
          id: 'invoice-form-submit',
          claim: 'Submitting the invoice form no longer updates the rendered total.',
          affectedFiles: ['src/main.ts'],
          steps: [
            { action: 'submit', locator: { by: 'id', value: 'invoice-form' } },
            { action: 'expect_text', locator: { by: 'id', value: 'invoice-total' }, operator: 'not_equal', value: '$0.00' },
          ],
        },
        rationale: 'The flow exercises explicit form submission and observes the total output.',
      } satisfies BrowserInvestigatorResult,
    )
  }

  async proposePatch(input: Parameters<AgentGateway['proposePatch']>[0]) {
    const invoice = input.files.find((file) => file.path === 'src/invoice.ts')
    const main = input.files.find((file) => file.path === 'src/main.ts')
    const security = input.files.find((file) => file.path === 'src/security.ts')
    if (!invoice || !main || !security) {
      throw new Error('Expected invoice, browser, and security source context')
    }
    const invoiceContent = invoice.content.replace(
      'return Math.floor(subtotal * discountRate * 100) / 100',
      'return roundCurrency(subtotal * discountRate)',
    )
    const securityContent = security.content.replace(
      '): InvoiceRecord | null {\n  return invoice',
      `): InvoiceRecord | null {
  if (invoice.ownerId !== viewerId) {
    return null
  }

  return invoice`,
    )
    const mainContent = main.content.replace(
      "form.addEventListener('change', (event) => {",
      "form.addEventListener('submit', (event) => {",
    )
    const output: PatchProposal = {
      findingIds: input.findings.map((finding) => finding.id),
      summary: 'Restore nearest-cent rounding, form submission, and invoice ownership enforcement.',
      edits: [
        { path: invoice.path, expectedSha256: invoice.sha256, content: invoiceContent },
        { path: main.path, expectedSha256: main.sha256, content: mainContent },
        { path: security.path, expectedSha256: security.sha256, content: securityContent },
      ],
      risks: ['The changes restore the two removed guards without altering public signatures.'],
    }
    return this.result('patch_agent', PROMPT_VERSIONS.patchAgent, output)
  }

  async verify(input: Parameters<AgentGateway['verify']>[0]) {
    const evidence = await input.executeVerification()
    const output: VerificationAssessment = {
      findingId: input.findingId,
      summary: `Independent executions produced ${evidence.baseStatus}/${evidence.prStatus}/${evidence.patchedStatus}.`,
      remainingUncertainty: '',
      evidenceQuality: 'strong',
    }
    return this.result('independent_verifier', PROMPT_VERSIONS.verifier, output)
  }

  private result<T>(role: string, promptVersion: string, output: T): AgentCallResult<T> {
    const startedAt = new Date().toISOString()
    return {
      output,
      model: 'fake-model',
      promptVersion,
      inputDigest: Buffer.from(role).toString('hex').padEnd(64, '0').slice(0, 64),
      usage: { requests: 1, inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      retryCount: 0,
      startedAt,
      finishedAt: new Date().toISOString(),
    }
  }
}

const cleanupPaths: string[] = []

afterEach(async () => {
  await Promise.all(cleanupPaths.splice(0).map((path) => rm(path, { force: true, recursive: true })))
})

describe('agentic demo pipeline', () => {
  it('runs mapper, parallel investigators, tribunal, patcher, and verifier end to end', async () => {
    const testRoot = resolve(RUNTIME_ROOT, 'agentic-tests', randomUUID())
    const runId = `run-${randomUUID()}`
    cleanupPaths.push(testRoot)
    const gateway = new FakeAgentGateway()
    const result = await runAgenticDemo({
      gateway,
      model: 'fake-model',
      maxConcurrentInvestigators: 3,
      databasePath: resolve(testRoot, 'evidence.sqlite'),
      runId,
    })
    cleanupPaths.push(dirname(result.reportPath))

    const verdicts = Object.fromEntries(
      result.report.findings.map((finding) => [finding.id.split('-').slice(6).join('-'), finding.verdict]),
    )
    expect(verdicts).toEqual({
      'cross-tenant-invoice-access': 'resolved',
      'discount-rounding': 'resolved',
      'invoice-form-submit': 'resolved',
      'late-fee-zero-balance': 'pre_existing_defect',
      'safe-note-rendering': 'rejected_unreproduced',
    })
    expect(result.report.releaseDecision?.recommendation).toBe('merge_with_acknowledged_risk')
    expect(result.report.run.id).toBe(runId)
    expect(result.report.agentRuns.map((run) => run.role)).toEqual([
      'change_mapper',
      'correctness_investigator',
      'correctness_investigator',
      'correctness_investigator',
      'security_investigator',
      'browser_qa_investigator',
      'patch_agent',
      'independent_verifier',
      'independent_verifier',
      'independent_verifier',
    ])
    expect(gateway.maxActiveInvestigators).toBe(3)
    expect(result.report.run.patchedSha).toMatch(/^[0-9a-f]{40}$/)
    expect(result.report.events.filter((event) => event.type === 'agent.started')).toHaveLength(10)
    expect(result.report.events.filter((event) => event.type === 'agent.completed')).toHaveLength(10)
    expect(result.report.events.filter((event) => event.type === 'execution.completed')).toHaveLength(22)
  }, 30_000)

  it('refines one conclusively unreproduced changed-behavior hypothesis', async () => {
    const testRoot = resolve(RUNTIME_ROOT, 'agentic-tests', randomUUID())
    cleanupPaths.push(testRoot)
    const gateway = new FakeAgentGateway(true)
    const result = await runAgenticDemo({
      gateway,
      model: 'fake-model',
      maxConcurrentInvestigators: 3,
      databasePath: resolve(testRoot, 'evidence.sqlite'),
    })
    cleanupPaths.push(dirname(result.reportPath))

    expect(gateway.changedBehaviorAttempts).toBe(2)
    expect(result.report.findings.map((finding) => finding.verdict).sort()).toEqual([
      'pre_existing_defect',
      'rejected_unreproduced',
      'rejected_unreproduced',
      'resolved',
      'resolved',
      'resolved',
    ])
    expect(result.report.agentRuns.filter((run) => run.role === 'correctness_investigator')).toHaveLength(4)
    expect(result.report.agentRuns.some((run) => run.role === 'patch_agent')).toBe(true)
    expect(result.report.agentRuns.some((run) => run.role === 'security_investigator')).toBe(true)
    expect(result.report.agentRuns.some((run) => run.role === 'browser_qa_investigator')).toBe(true)
    expect(result.report.agentRuns.some((run) => run.role === 'independent_verifier')).toBe(true)
  }, 30_000)
})
