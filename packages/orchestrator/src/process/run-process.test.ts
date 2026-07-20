import { describe, expect, it } from 'vitest'
import { runProcess } from './run-process.ts'

describe('process runner', () => {
  it('captures exit status and bounded output', async () => {
    const result = await runProcess(
      process.execPath,
      ['-e', "process.stdout.write('x'.repeat(1000))"],
      { cwd: process.cwd(), timeoutMs: 2_000, maxOutputBytes: 32 },
    )

    expect(result.exitCode).toBe(0)
    expect(result.stdout).toContain('[output truncated]')
    expect(result.stdout.length).toBeLessThan(80)
  })

  it('terminates a timed-out process', async () => {
    const result = await runProcess(
      process.execPath,
      ['-e', 'setInterval(() => undefined, 1000)'],
      { cwd: process.cwd(), timeoutMs: 250 },
    )

    expect(result.timedOut).toBe(true)
    expect(result.durationMs).toBeLessThan(2_000)
  })
})
