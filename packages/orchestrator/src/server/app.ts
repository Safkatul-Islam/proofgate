import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import type { ServerResponse } from 'node:http'
import { dirname, resolve } from 'node:path'
import fastifyStatic from '@fastify/static'
import {
  DashboardApiErrorSchema,
  HumanReviewInputSchema,
  HumanReviewRecordSchema,
} from '@proofgate/contracts'
import fastify, { type FastifyInstance, type FastifyRequest } from 'fastify'
import { z } from 'zod'
import { EvidenceStore, type StoredRunReport } from '../store/evidence-store.ts'
import { assertContainedPath } from '../runtime/path-policy.ts'
import {
  DemoRunConflictError,
  DemoRunUnavailableError,
} from './demo-run-coordinator.ts'
import type { DemoRunCoordinator } from './demo-run-coordinator.ts'
import { toDashboardRunReport, toDashboardRunSummary } from './dashboard-view.ts'
import { formatSseEvent, toDashboardEvent } from './sse.ts'

const RunParamsSchema = z.strictObject({
  runId: z.string().min(1).max(80).regex(/^[A-Za-z0-9-]+$/),
})
const EventQuerySchema = z.strictObject({
  after: z.coerce.number().int().nonnegative().default(0),
})
const ArtifactParamsSchema = z.strictObject({
  runId: z.string().min(1).max(80).regex(/^[A-Za-z0-9-]+$/),
  '*': z.string().regex(/^[0-9a-f]{64}\/(base|pr|patched)\.png$/),
})

export interface DashboardServerOptions {
  readonly databasePath: string
  readonly coordinator: DemoRunCoordinator
  readonly staticRoot?: string
  readonly runtimeRoot?: string
}

function apiError(error: string, code: string): { error: string; code: string } {
  return DashboardApiErrorSchema.parse({ error, code })
}

function isLoopbackHost(value: string | undefined): boolean {
  if (!value) {
    return false
  }
  return /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(value)
}

function isSameLoopbackOrigin(request: FastifyRequest): boolean {
  const origin = request.headers.origin
  const host = request.headers.host
  if (!origin || !host || !isLoopbackHost(host)) {
    return false
  }
  try {
    const url = new URL(origin)
    return url.protocol === 'http:' && url.host === host && isLoopbackHost(url.host)
  } catch {
    return false
  }
}

function withStore<T>(databasePath: string, operation: (store: EvidenceStore) => T): T {
  const store = new EvidenceStore(databasePath)
  try {
    return operation(store)
  } finally {
    store.close()
  }
}

function findRun(databasePath: string, runId: string): StoredRunReport | null {
  return withStore(databasePath, (store) => {
    try {
      return store.getRunReport(runId)
    } catch (error) {
      if (error instanceof Error && error.message === `Run not found: ${runId}`) {
        return null
      }
      throw error
    }
  })
}

function parseLastEventId(request: FastifyRequest, fallback: number): number {
  const header = request.headers['last-event-id']
  if (typeof header !== 'string' || !/^\d+$/.test(header)) {
    return fallback
  }
  return Math.max(fallback, Number(header))
}

function startSse(
  response: ServerResponse,
  databasePath: string,
  runId: string,
  initialSequence: number,
): void {
  response.writeHead(200, {
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'Content-Type': 'text/event-stream; charset=utf-8',
    'X-Accel-Buffering': 'no',
  })
  response.write('retry: 1000\n\n')
  const store = new EvidenceStore(databasePath)
  let cursor = initialSequence
  let closed = false

  const cleanup = (): void => {
    if (closed) {
      return
    }
    closed = true
    clearInterval(eventTimer)
    clearInterval(heartbeatTimer)
    store.close()
  }

  const sendEvents = (): void => {
    if (closed) {
      return
    }
    try {
      for (const event of store.getEventsAfter(runId, cursor)) {
        cursor = event.sequence
        const dashboardEvent = toDashboardEvent(event)
        if (dashboardEvent) {
          response.write(formatSseEvent(dashboardEvent))
        }
      }
    } catch {
      response.write('event: stream-error\ndata: {"error":"Evidence stream interrupted."}\n\n')
      response.end()
      cleanup()
    }
  }

  const eventTimer = setInterval(sendEvents, 300)
  const heartbeatTimer = setInterval(() => {
    if (!closed) {
      response.write(': heartbeat\n\n')
    }
  }, 15_000)
  response.on('close', cleanup)
  response.on('error', cleanup)
  sendEvents()
}

export async function createDashboardServer(
  options: DashboardServerOptions,
): Promise<FastifyInstance> {
  const app = fastify({
    bodyLimit: 16 * 1024,
    connectionTimeout: 10_000,
    requestTimeout: 30_000,
    logger: false,
  })

  app.addHook('onRequest', async (request, reply) => {
    if (!isLoopbackHost(request.headers.host)) {
      return reply.code(403).send(apiError('Only loopback requests are accepted.', 'loopback_required'))
    }
    if (request.method === 'POST' && !isSameLoopbackOrigin(request)) {
      return reply.code(403).send(apiError('The request origin is not allowed.', 'origin_rejected'))
    }
  })

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('Content-Security-Policy', [
      "default-src 'self'",
      "base-uri 'self'",
      "connect-src 'self'",
      "font-src 'self'",
      "frame-ancestors 'none'",
      "img-src 'self' data:",
      "object-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
    ].join('; '))
    reply.header('Referrer-Policy', 'no-referrer')
    reply.header('X-Content-Type-Options', 'nosniff')
    reply.header('X-Frame-Options', 'DENY')
    return payload
  })

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof z.ZodError) {
      return reply.code(400).send(apiError('The request was not valid.', 'invalid_request'))
    }
    return reply.code(500).send(apiError('The local server could not complete the request.', 'server_error'))
  })

  app.get('/api/status', async () => options.coordinator.status())

  app.get('/api/runs', async () => withStore(options.databasePath, (store) =>
    store.listRuns().map((run) => toDashboardRunSummary(store.getRunReport(run.id))),
  ))

  app.get('/api/runs/:runId', async (request, reply) => {
    const { runId } = RunParamsSchema.parse(request.params)
    const report = findRun(options.databasePath, runId)
    if (!report) {
      return reply.code(404).send(apiError('Run not found.', 'run_not_found'))
    }
    return toDashboardRunReport(report)
  })

  app.get('/api/runs/:runId/events', async (request, reply) => {
    const { runId } = RunParamsSchema.parse(request.params)
    const { after } = EventQuerySchema.parse(request.query)
    if (!findRun(options.databasePath, runId)) {
      return reply.code(404).send(apiError('Run not found.', 'run_not_found'))
    }
    return withStore(options.databasePath, (store) =>
      store.getEventsAfter(runId, after).flatMap((event) => {
        const dashboardEvent = toDashboardEvent(event)
        return dashboardEvent ? [dashboardEvent] : []
      }),
    )
  })

  app.get('/api/runs/:runId/artifacts/*', async (request, reply) => {
    const { runId, '*': artifactPath } = ArtifactParamsSchema.parse(request.params)
    const report = findRun(options.databasePath, runId)
    if (!report) {
      return reply.code(404).send(apiError('Run not found.', 'run_not_found'))
    }
    const reproductions = new Map(report.reproductions.map((entry) => [entry.hash, entry.spec]))
    const authorized = report.executions.some((execution) =>
      execution.reportPath === artifactPath &&
      reproductions.get(execution.reproductionHash)?.runner === 'playwright',
    )
    if (!authorized) {
      return reply.code(404).send(apiError('Evidence artifact not found.', 'artifact_not_found'))
    }

    const runtimeRoot = options.runtimeRoot ?? dirname(options.databasePath)
    const evidenceRoot = assertContainedPath(
      runtimeRoot,
      resolve(runtimeRoot, 'runs', runId, 'evidence'),
    )
    const absolutePath = assertContainedPath(evidenceRoot, resolve(evidenceRoot, artifactPath), {
      allowRoot: false,
    })
    try {
      const stats = await lstat(absolutePath)
      if (!stats.isFile() || stats.isSymbolicLink()) {
        return reply.code(404).send(apiError('Evidence artifact not found.', 'artifact_not_found'))
      }
      const canonicalRoot = await realpath(evidenceRoot)
      const canonicalPath = assertContainedPath(canonicalRoot, await realpath(absolutePath), {
        allowRoot: false,
      })
      if (canonicalPath.toLowerCase() !== absolutePath.toLowerCase()) {
        return reply.code(404).send(apiError('Evidence artifact not found.', 'artifact_not_found'))
      }
      return reply
        .header('Cache-Control', 'private, no-store')
        .type('image/png')
        .send(await readFile(absolutePath))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return reply.code(404).send(apiError('Evidence artifact not found.', 'artifact_not_found'))
      }
      throw error
    }
  })

  app.get('/api/runs/:runId/stream', async (request, reply) => {
    const { runId } = RunParamsSchema.parse(request.params)
    const { after } = EventQuerySchema.parse(request.query)
    if (!findRun(options.databasePath, runId)) {
      return reply.code(404).send(apiError('Run not found.', 'run_not_found'))
    }
    const cursor = parseLastEventId(request, after)
    reply.hijack()
    startSse(reply.raw, options.databasePath, runId, cursor)
  })

  app.post('/api/demo-runs', async (_request, reply) => {
    try {
      return reply.code(202).send({ runId: options.coordinator.startRun() })
    } catch (error) {
      if (error instanceof DemoRunConflictError) {
        return reply.code(409).send(apiError('A live analysis is already running.', 'run_active'))
      }
      if (error instanceof DemoRunUnavailableError) {
        return reply.code(503).send(apiError(error.message, 'run_unavailable'))
      }
      throw error
    }
  })

  app.post('/api/runs/:runId/reviews', async (request, reply) => {
    const { runId } = RunParamsSchema.parse(request.params)
    const input = HumanReviewInputSchema.parse(request.body)
    const report = findRun(options.databasePath, runId)
    if (!report) {
      return reply.code(404).send(apiError('Run not found.', 'run_not_found'))
    }
    if (report.run.status !== 'completed' || !report.releaseDecision) {
      return reply.code(409).send(apiError(
        'Wait for the release recommendation before recording a review.',
        'review_not_ready',
      ))
    }
    const review = HumanReviewRecordSchema.parse({
      id: randomUUID(),
      runId,
      decision: input.decision,
      note: input.note,
      actor: 'local_reviewer',
      createdAt: new Date().toISOString(),
    })
    withStore(options.databasePath, (store) => {
      store.recordHumanReview(review)
      store.appendEvent(runId, 'review.recorded', {
        reviewId: review.id,
        decision: review.decision,
      })
    })
    return reply.code(201).send(review)
  })

  if (options.staticRoot && existsSync(options.staticRoot)) {
    await app.register(fastifyStatic, {
      root: options.staticRoot,
      index: false,
      immutable: true,
      maxAge: '30d',
      serveDotFiles: false,
      wildcard: false,
    })
    app.get('/', async (_request, reply) => reply
      .header('Cache-Control', 'no-cache')
      .sendFile('index.html', { immutable: false, maxAge: 0 }))
  }

  return app
}
