import { createHash } from 'node:crypto'
import {
  Agent,
  Runner,
  setDefaultOpenAIKey,
  setOpenAIAPI,
  tool,
  withTrace,
  type Tool,
} from '@openai/agents'
import {
  AgentUsageSchema,
  BrowserInvestigatorResultSchema,
  ChangeMapSchema,
  InvestigatorResultSchema,
  PatchProposalSchema,
  SafeRelativePathSchema,
  VerificationAssessmentSchema,
} from '@proofgate/contracts'
import { z } from 'zod'
import type { AgentRuntimeConfig } from '../config/agent-config.ts'
import { readBoundedRepositoryFile } from '../context/repository-context.ts'
import {
  assertValidP0CChangeMap,
  assertValidP0CInvestigatorResult,
  normalizeP0CInvestigatorResult,
} from '../pipeline/p0c-output-policy.ts'
import {
  assertValidP1SecurityResult,
  normalizeP1SecurityResult,
} from '../pipeline/p1-security-output-policy.ts'
import {
  assertValidP2BrowserResult,
  normalizeP2BrowserResult,
} from '../pipeline/p2-browser-output-policy.ts'
import {
  BROWSER_QA_INVESTIGATOR_INSTRUCTIONS,
  CHANGE_MAPPER_INSTRUCTIONS,
  INVESTIGATOR_INSTRUCTIONS,
  PATCH_AGENT_INSTRUCTIONS,
  PROMPT_VERSIONS,
  SECURITY_INVESTIGATOR_INSTRUCTIONS,
  VERIFIER_INSTRUCTIONS,
} from './prompts.ts'
import { createRepositoryTools } from './repository-tools.ts'
import type { AgentCallResult, AgentGateway } from './types.ts'
import { buildInvestigatorPromptInput } from './investigator-context.ts'

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export class OpenAIAgentGateway implements AgentGateway {
  private readonly runner: Runner

  constructor(private readonly config: AgentRuntimeConfig) {
    setDefaultOpenAIKey(config.apiKey)
    setOpenAIAPI('responses')
    this.runner = new Runner({
      model: config.model,
      modelSettings: {
        reasoning: { effort: config.reasoningEffort },
        text: { verbosity: 'low' },
        store: false,
      },
      tracingDisabled: !config.tracingEnabled,
      traceIncludeSensitiveData: false,
      workflowName: 'proofgate core agents',
      toolExecution: { maxFunctionToolConcurrency: 2 },
    })
  }

  async withWorkflowTrace<T>(runId: string, operation: () => Promise<T>): Promise<T> {
    if (!this.config.tracingEnabled) {
      return await operation()
    }
    return await withTrace('proofgate PR verification', async () => await operation(), {
      groupId: runId,
      metadata: { runId, fixture: 'demo-invoice', milestone: 'P2' },
    })
  }

  async mapChanges(input: Parameters<AgentGateway['mapChanges']>[0]) {
    const tools = createRepositoryTools({
      worktreeRoot: input.prWorktreeRoot,
      context: input.context,
    })
    return await this.runStructured({
      name: 'Change Mapper',
      instructions: CHANGE_MAPPER_INSTRUCTIONS,
      outputSchema: ChangeMapSchema,
      promptVersion: PROMPT_VERSIONS.changeMapper,
      input: {
        baseSha: input.context.baseSha,
        prSha: input.context.prSha,
        changedFiles: input.context.files
          .filter((file) => input.context.changedFiles.includes(file.path))
          .map(({ path, sha256 }) => ({ path, sha256 })),
        supportFiles: input.context.files
          .filter((file) => input.context.supportFiles.includes(file.path))
          .map(({ path, sha256 }) => ({ path, sha256 })),
        diff: input.context.diff,
      },
      tools: [...tools],
      validateOutput: (output) =>
        assertValidP0CChangeMap(output, new Set(input.context.changedFiles)),
    })
  }

  async investigate(input: Parameters<AgentGateway['investigate']>[0]) {
    const tools = createRepositoryTools({
      worktreeRoot: input.prWorktreeRoot,
      context: input.context,
    })
    const promptInput = buildInvestigatorPromptInput({
      task: input.task,
      context: input.context,
      ...(input.previousAttempt ? { previousAttempt: input.previousAttempt } : {}),
    })
    return await this.runStructured({
      name: `Correctness Investigator: ${input.task.id}`,
      instructions: INVESTIGATOR_INSTRUCTIONS,
      outputSchema: InvestigatorResultSchema,
      promptVersion: PROMPT_VERSIONS.investigator,
      input: promptInput,
      tools: [...tools],
      normalizeOutput: (output) => normalizeP0CInvestigatorResult(input.task, output),
      validateOutput: (output) => assertValidP0CInvestigatorResult(input.task, output),
    })
  }

  async investigateSecurity(input: Parameters<AgentGateway['investigateSecurity']>[0]) {
    const relevantDiff = input.context.diff
      .split(/(?=^diff --git )/m)
      .filter((section) => section.startsWith('diff --git a/src/security.ts b/src/security.ts'))
      .join('')
    const targetFiles = input.context.files.filter((file) =>
      input.signal.affectedFiles.includes(file.path),
    )
    return await this.runStructured({
      name: `Security Investigator: ${input.signal.id}`,
      instructions: SECURITY_INVESTIGATOR_INSTRUCTIONS,
      outputSchema: InvestigatorResultSchema,
      promptVersion: PROMPT_VERSIONS.securityInvestigator,
      input: {
        signal: input.signal,
        targetFiles,
        relevantDiff,
      },
      tools: [],
      normalizeOutput: (output) => normalizeP1SecurityResult(input.signal, output),
      validateOutput: (output) => assertValidP1SecurityResult(input.signal, output),
    })
  }

  async investigateBrowser(input: Parameters<AgentGateway['investigateBrowser']>[0]) {
    const relevantDiff = input.context.diff
      .split(/(?=^diff --git )/m)
      .filter((section) => section.startsWith('diff --git a/src/main.ts b/src/main.ts'))
      .join('')
    const allowedPaths = new Set([...input.signal.affectedFiles, 'index.html'])
    const targetFiles = input.context.files.filter((file) => allowedPaths.has(file.path))
    return await this.runStructured({
      name: `Browser QA Investigator: ${input.signal.id}`,
      instructions: BROWSER_QA_INVESTIGATOR_INSTRUCTIONS,
      outputSchema: BrowserInvestigatorResultSchema,
      promptVersion: PROMPT_VERSIONS.browserInvestigator,
      input: {
        signal: input.signal,
        targetFiles,
        relevantDiff,
      },
      tools: [],
      normalizeOutput: (output) => normalizeP2BrowserResult(input.signal, output),
      validateOutput: (output) => assertValidP2BrowserResult(input.signal, output),
    })
  }

  async proposePatch(input: Parameters<AgentGateway['proposePatch']>[0]) {
    const allowedPaths = new Set(input.files.map((file) => file.path))
    const readFileTool = tool({
      name: 'read_repository_file',
      description: 'Read one approved patch target and return its path, sha256, and complete text.',
      parameters: z.strictObject({ path: SafeRelativePathSchema }),
      timeoutMs: 5_000,
      timeoutBehavior: 'raise_exception',
      execute: async ({ path }) =>
        JSON.stringify(await readBoundedRepositoryFile(
          input.patchedWorktreeRoot,
          path,
          allowedPaths,
        )),
    })
    return await this.runStructured({
      name: 'Patch Agent',
      instructions: PATCH_AGENT_INSTRUCTIONS,
      outputSchema: PatchProposalSchema,
      promptVersion: PROMPT_VERSIONS.patchAgent,
      input: {
        findings: input.findings.map((finding) => ({
          id: finding.id,
          claim: finding.claim,
          affectedFiles: input.affectedFilesByFinding[finding.id] ?? [],
          baseStatus: finding.baseStatus,
          prStatus: finding.prStatus,
        })),
      },
      tools: [readFileTool],
    })
  }

  async verify(input: Parameters<AgentGateway['verify']>[0]) {
    let invocationCount = 0
    const verifyTool = tool({
      name: 'verify_reproduction',
      description: 'Run the immutable reproduction independently on base, PR, and patched revisions plus the patched regression suite.',
      parameters: z.strictObject({ findingId: z.literal(input.findingId) }),
      timeoutMs: 60_000,
      timeoutBehavior: 'raise_exception',
      execute: async () => {
        invocationCount += 1
        if (invocationCount > 1) {
          throw new Error('Verification tool may be called only once')
        }
        return JSON.stringify(await input.executeVerification())
      },
    })
    const result = await this.runStructured({
      name: 'Independent Verifier',
      instructions: VERIFIER_INSTRUCTIONS,
      outputSchema: VerificationAssessmentSchema,
      promptVersion: PROMPT_VERSIONS.verifier,
      input: {
        findingId: input.findingId,
        reproductionHash: input.reproduction.hash,
        reproduction: input.reproduction.spec,
      },
      tools: [verifyTool],
    })
    if (invocationCount !== 1) {
      throw new Error('Independent verifier did not execute the verification tool exactly once')
    }
    return result
  }

  private async runStructured<TSchema extends z.ZodObject>(options: {
    readonly name: string
    readonly instructions: string
    readonly outputSchema: TSchema
    readonly promptVersion: string
    readonly input: unknown
    readonly tools: Tool[]
    readonly normalizeOutput?: (output: z.infer<TSchema>) => z.infer<TSchema>
    readonly validateOutput?: (output: z.infer<TSchema>) => void
  }): Promise<AgentCallResult<z.infer<TSchema>>> {
    const startedAt = new Date().toISOString()
    // The digest identifies the request, so it is bound to the original input
    // and stays stable even when a retry appends corrective feedback.
    const inputDigest = digest(options.input)
    let lastError: unknown
    let repairFeedback: string | undefined

    for (let attempt = 0; attempt <= 1; attempt += 1) {
      const controller = new AbortController()
      const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs)
      try {
        const agent = new Agent({
          name: options.name,
          instructions: options.instructions,
          model: this.config.model,
          modelSettings: {},
          tools: options.tools,
          outputType: options.outputSchema,
        })
        const attemptInput = withRepairFeedback(options.input, repairFeedback)
        const result = await this.runner.run(agent, JSON.stringify(attemptInput), {
          maxTurns: 6,
          signal: controller.signal,
        })
        const parsed = options.outputSchema.parse(result.finalOutput)
        const output = options.normalizeOutput ? options.normalizeOutput(parsed) : parsed
        options.validateOutput?.(output)
        const usage = AgentUsageSchema.parse({
          requests: result.runContext.usage.requests,
          inputTokens: result.runContext.usage.inputTokens,
          outputTokens: result.runContext.usage.outputTokens,
          totalTokens: result.runContext.usage.totalTokens,
        })
        return Object.freeze({
          output,
          model: this.config.model,
          promptVersion: options.promptVersion,
          inputDigest,
          usage,
          retryCount: attempt,
          startedAt,
          finishedAt: new Date().toISOString(),
        })
      } catch (error) {
        lastError = error
        if (controller.signal.aborted) {
          break
        }
        // Feed the specific rejection reason back so the next attempt can
        // self-correct instead of blindly repeating the same malformed output.
        repairFeedback = error instanceof Error ? error.message : 'invalid output'
      } finally {
        clearTimeout(timeout)
      }
    }

    throw lastError instanceof Error ? lastError : new Error('Unknown agent execution error')
  }
}

// Attaches a corrective directive to a structured request before a retry. The
// original request shape is preserved; only an explicit feedback field is added
// so the model understands why its previous response was rejected.
function withRepairFeedback(input: unknown, feedback: string | undefined): unknown {
  if (feedback === undefined) {
    return input
  }
  const directive =
    `Your previous response was rejected: ${feedback}. ` +
    'Return a corrected response that satisfies every stated requirement.'
  if (typeof input === 'object' && input !== null && !Array.isArray(input)) {
    return { ...input, outputValidationError: directive }
  }
  return { request: input, outputValidationError: directive }
}
