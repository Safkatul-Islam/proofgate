import { spawn } from 'node:child_process'

export interface CommandOptions {
  cwd: string
  env?: NodeJS.ProcessEnv
  timeoutMs: number
}

export interface CommandResult {
  exitCode: number
  stdout: string
  stderr: string
}

export async function runCommand(
  executable: string,
  args: readonly string[],
  options: CommandOptions,
): Promise<CommandResult> {
  return await new Promise((resolvePromise, reject) => {
    const child = spawn(executable, args, {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })

    const timeout = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, options.timeoutMs)

    child.on('error', (error) => {
      clearTimeout(timeout)
      reject(error)
    })
    child.on('close', (exitCode) => {
      clearTimeout(timeout)

      if (timedOut) {
        reject(new Error(`Command timed out after ${options.timeoutMs}ms: ${executable}`))
        return
      }

      resolvePromise({
        exitCode: exitCode ?? -1,
        stdout,
        stderr,
      })
    })
  })
}

export async function runCommandOrThrow(
  executable: string,
  args: readonly string[],
  options: CommandOptions,
): Promise<CommandResult> {
  const result = await runCommand(executable, args, options)

  if (result.exitCode !== 0) {
    const details = result.stderr.trim() || result.stdout.trim() || 'No command output'
    throw new Error(`${executable} exited with ${result.exitCode}: ${details}`)
  }

  return result
}
