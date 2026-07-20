import { describe, expect, it } from 'vitest'
import { parseAgentRuntimeConfig } from './agent-config.ts'

describe('agent runtime configuration', () => {
  it('uses the approved P0C defaults', () => {
    const config = parseAgentRuntimeConfig({ OPENAI_API_KEY: 'test-key' })
    expect(config).toMatchObject({
      model: 'gpt-5.6-sol',
      reasoningEffort: 'medium',
      timeoutMs: 90_000,
      maxConcurrentInvestigators: 3,
      tracingEnabled: true,
    })
  })

  it('requires a key and rejects broadened repository scope', () => {
    expect(() => parseAgentRuntimeConfig({})).toThrow(/OPENAI_API_KEY/)
    expect(() => parseAgentRuntimeConfig({
      OPENAI_API_KEY: 'test-key',
      PROOFGATE_TARGET_REPO: '../private-repository',
    })).toThrow()
  })
})
