import { relative } from 'node:path'
import { WORKSPACE_ROOT } from '../../../../project.config.ts'
import { OpenAIAgentGateway } from '../agents/openai-agent-gateway.ts'
import {
  loadLocalEnvironmentFile,
  parseAgentRuntimeConfig,
} from '../config/agent-config.ts'
import { runAgenticDemo } from '../pipeline/agentic-demo.ts'

loadLocalEnvironmentFile()
const config = parseAgentRuntimeConfig()
const result = await runAgenticDemo({
  gateway: new OpenAIAgentGateway(config),
  model: config.model,
  maxConcurrentInvestigators: config.maxConcurrentInvestigators,
})
const taskLabel = (taskId: string | null): string => taskId?.split('-').slice(-3).join('-') ?? '-'
const lines = [
  'proofgate agentic demo',
  '',
  'Agent                     Task                       Status     Retries',
  '------------------------  -------------------------  ---------  -------',
  ...result.report.agentRuns.map((agentRun) => [
    agentRun.role.padEnd(24),
    taskLabel(agentRun.taskId).padEnd(25),
    agentRun.status.padEnd(9),
    String(agentRun.retryCount),
  ].join('  ')),
  '',
  'Finding                 Base     PR       Patched  Verdict',
  '----------------------  -------  -------  -------  ----------------------',
  ...result.report.findings.map((finding) => [
    finding.id.split('-').slice(6).join('-').padEnd(22),
    finding.baseStatus.padEnd(7),
    finding.prStatus.padEnd(7),
    finding.patchedStatus.padEnd(7),
    finding.verdict,
  ].join('  ')),
  '',
  `Recommendation: ${result.report.releaseDecision?.recommendation ?? 'unavailable'}`,
  `Run:            ${result.report.run.id}`,
  `Report:         ${relative(WORKSPACE_ROOT, result.reportPath).replaceAll('\\', '/')}`,
  `Database:       ${relative(WORKSPACE_ROOT, result.databasePath).replaceAll('\\', '/')}`,
]

process.stdout.write(`${lines.join('\n')}\n`)
