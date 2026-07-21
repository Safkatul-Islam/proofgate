import { z } from 'zod'
import {
  DASHBOARD_DIST_ROOT,
  DEFAULT_DASHBOARD_HOST,
  DEFAULT_DASHBOARD_PORT,
  EVIDENCE_DATABASE_PATH,
} from '../../../../project.config.ts'
import { OpenAIAgentGateway } from '../agents/openai-agent-gateway.ts'
import {
  loadLocalEnvironmentFile,
  parseAgentRuntimeConfig,
  type AgentRuntimeConfig,
} from '../config/agent-config.ts'
import { runAgenticDemo } from '../pipeline/agentic-demo.ts'
import { createDashboardServer } from '../server/app.ts'
import { DemoRunCoordinator } from '../server/demo-run-coordinator.ts'

loadLocalEnvironmentFile()

let config: AgentRuntimeConfig | null = null
try {
  config = parseAgentRuntimeConfig()
} catch {
  config = null
}

const coordinator = config
  ? new DemoRunCoordinator(async (runId) => {
      await runAgenticDemo({
        gateway: new OpenAIAgentGateway(config!),
        model: config!.model,
        maxConcurrentInvestigators: config!.maxConcurrentInvestigators,
        runId,
      })
    })
  : new DemoRunCoordinator(
      null,
      'OPENAI_API_KEY is not configured. Add it to .env to run live analysis.',
    )

const port = z.coerce.number().int().min(1_024).max(65_535)
  .parse(process.env.PROOFGATE_PORT ?? DEFAULT_DASHBOARD_PORT)
const app = await createDashboardServer({
  databasePath: EVIDENCE_DATABASE_PATH,
  coordinator,
  staticRoot: DASHBOARD_DIST_ROOT,
})

await app.listen({ host: DEFAULT_DASHBOARD_HOST, port })
process.stdout.write(`Proofgate dashboard: http://${DEFAULT_DASHBOARD_HOST}:${port}\n`)

const close = async (): Promise<void> => {
  await app.close()
  process.exitCode = 0
}
process.once('SIGINT', close)
process.once('SIGTERM', close)
