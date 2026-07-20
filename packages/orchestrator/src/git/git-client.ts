import { runProcess } from '../process/run-process.ts'

const GIT_TIMEOUT_MS = 15_000

function gitEnvironment(overlay: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const inheritedKeys = [
    'ComSpec',
    'HOME',
    'LANG',
    'PATH',
    'PATHEXT',
    'SystemRoot',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'WINDIR',
  ]
  const environment: NodeJS.ProcessEnv = {}

  for (const key of inheritedKeys) {
    const value = process.env[key]
    if (value !== undefined) {
      environment[key] = value
    }
  }

  return { ...environment, ...overlay }
}

export async function runGit(
  repositoryRoot: string,
  args: readonly string[],
  options: { readonly env?: NodeJS.ProcessEnv; readonly timeoutMs?: number } = {},
): Promise<string> {
  const result = await runProcess('git', args, {
    cwd: repositoryRoot,
    env: gitEnvironment(options.env),
    timeoutMs: options.timeoutMs ?? GIT_TIMEOUT_MS,
  })

  if (result.timedOut) {
    throw new Error(`Git operation timed out: ${args[0] ?? 'unknown'}`)
  }

  if (result.exitCode !== 0) {
    const details = result.stderr.trim() || result.stdout.trim() || 'No Git output'
    throw new Error(`Git operation failed (${args[0] ?? 'unknown'}): ${details}`)
  }

  return result.stdout.trim()
}
