import { loadEnvFile } from 'node:process'
import { z } from 'zod'
import {
  DEFAULT_AGENT_TIMEOUT_MS,
  DEFAULT_MAX_CONCURRENT_INVESTIGATORS,
  DEFAULT_OPENAI_MODEL,
  DEFAULT_OPENAI_REASONING_EFFORT,
  ENVIRONMENT_FILE_PATH,
} from '../../../../project.config.ts'

const AgentEnvironmentSchema = z.strictObject({
  OPENAI_API_KEY: z.string().min(1, 'OPENAI_API_KEY is required for live-agent runs'),
  OPENAI_MODEL: z.string().min(1).default(DEFAULT_OPENAI_MODEL),
  OPENAI_REASONING_EFFORT: z
    .enum(['none', 'low', 'medium', 'high', 'xhigh', 'max'])
    .default(DEFAULT_OPENAI_REASONING_EFFORT),
  OPENAI_AGENT_TIMEOUT_MS: z.coerce.number().int().min(5_000).max(300_000)
    .default(DEFAULT_AGENT_TIMEOUT_MS),
  MAX_CONCURRENT_INVESTIGATORS: z.coerce.number().int().min(1).max(3)
    .default(DEFAULT_MAX_CONCURRENT_INVESTIGATORS),
  OPENAI_TRACING_ENABLED: z.enum(['true', 'false']).default('true'),
  PROOFGATE_TARGET_REPO: z.literal('.proofgate/demo-repo').default('.proofgate/demo-repo'),
  PROOFGATE_PR_REF: z.literal('refs/heads/demo/pr').default('refs/heads/demo/pr'),
  PROOFGATE_WORKTREE_ROOT: z.literal('.proofgate').default('.proofgate'),
  PROOFGATE_SQLITE_PATH: z.literal('.proofgate/evidence.sqlite')
    .default('.proofgate/evidence.sqlite'),
})

export interface AgentRuntimeConfig {
  readonly apiKey: string
  readonly model: string
  readonly reasoningEffort: 'none' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'
  readonly timeoutMs: number
  readonly maxConcurrentInvestigators: number
  readonly tracingEnabled: boolean
}

export function loadLocalEnvironmentFile(): void {
  try {
    loadEnvFile(ENVIRONMENT_FILE_PATH)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error
    }
  }
}

export function parseAgentRuntimeConfig(
  environment: NodeJS.ProcessEnv = process.env,
): AgentRuntimeConfig {
  const parsed = AgentEnvironmentSchema.parse({
    OPENAI_API_KEY: environment.OPENAI_API_KEY,
    OPENAI_MODEL: environment.OPENAI_MODEL,
    OPENAI_REASONING_EFFORT: environment.OPENAI_REASONING_EFFORT,
    OPENAI_AGENT_TIMEOUT_MS: environment.OPENAI_AGENT_TIMEOUT_MS,
    MAX_CONCURRENT_INVESTIGATORS: environment.MAX_CONCURRENT_INVESTIGATORS,
    OPENAI_TRACING_ENABLED: environment.OPENAI_TRACING_ENABLED,
    PROOFGATE_TARGET_REPO: environment.PROOFGATE_TARGET_REPO,
    PROOFGATE_PR_REF: environment.PROOFGATE_PR_REF,
    PROOFGATE_WORKTREE_ROOT: environment.PROOFGATE_WORKTREE_ROOT,
    PROOFGATE_SQLITE_PATH: environment.PROOFGATE_SQLITE_PATH,
  })

  return Object.freeze({
    apiKey: parsed.OPENAI_API_KEY,
    model: parsed.OPENAI_MODEL,
    reasoningEffort: parsed.OPENAI_REASONING_EFFORT,
    timeoutMs: parsed.OPENAI_AGENT_TIMEOUT_MS,
    maxConcurrentInvestigators: parsed.MAX_CONCURRENT_INVESTIGATORS,
    tracingEnabled: parsed.OPENAI_TRACING_ENABLED === 'true',
  })
}
