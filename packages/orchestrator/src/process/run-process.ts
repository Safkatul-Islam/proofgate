import { spawn } from 'node:child_process'

const DEFAULT_MAX_OUTPUT_BYTES = 64 * 1024

export interface ProcessOptions {
  readonly cwd: string
  readonly env?: NodeJS.ProcessEnv
  readonly timeoutMs: number
  readonly maxOutputBytes?: number
}

export interface ProcessResult {
  readonly exitCode: number | null
  readonly signal: NodeJS.Signals | null
  readonly stdout: string
  readonly stderr: string
  readonly timedOut: boolean
  readonly durationMs: number
}

interface CapturedOutput {
  readonly text: string
  readonly truncated: boolean
}

function captureStream(
  stream: NodeJS.ReadableStream,
  maxBytes: number,
): { readonly finish: () => CapturedOutput } {
  const chunks: Buffer[] = []
  let capturedBytes = 0
  let truncated = false

  stream.on('data', (chunk: Buffer | string) => {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    const remaining = maxBytes - capturedBytes
    if (remaining <= 0) {
      truncated = true
      return
    }

    const captured = buffer.subarray(0, remaining)
    chunks.push(captured)
    capturedBytes += captured.length
    if (captured.length < buffer.length) {
      truncated = true
    }
  })

  return {
    finish: () => ({
      text: `${Buffer.concat(chunks).toString('utf8')}${truncated ? '\n[output truncated]' : ''}`,
      truncated,
    }),
  }
}

export async function runProcess(
  executable: string,
  args: readonly string[],
  options: ProcessOptions,
): Promise<ProcessResult> {
  const startedAt = performance.now()
  const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES

  return await new Promise((resolvePromise, reject) => {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const stdout = captureStream(child.stdout, maxOutputBytes)
    const stderr = captureStream(child.stderr, maxOutputBytes)
    let timedOut = false
    let settled = false
    let forceKillTimer: NodeJS.Timeout | undefined

    const timeout = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
      forceKillTimer = setTimeout(() => child.kill('SIGKILL'), 1_000)
    }, options.timeoutMs)

    child.once('error', (error) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timeout)
      if (forceKillTimer) {
        clearTimeout(forceKillTimer)
      }
      reject(error)
    })

    child.once('close', (exitCode, signal) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timeout)
      if (forceKillTimer) {
        clearTimeout(forceKillTimer)
      }

      resolvePromise({
        exitCode,
        signal,
        stdout: stdout.finish().text,
        stderr: stderr.finish().text,
        timedOut,
        durationMs: Math.round(performance.now() - startedAt),
      })
    })
  })
}
