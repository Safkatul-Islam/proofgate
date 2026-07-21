import {
  DashboardApiErrorSchema,
  DashboardRunReportSchema,
  DashboardRunSummaryListSchema,
  DashboardSystemStatusSchema,
  HumanReviewRecordSchema,
  StartDemoRunResponseSchema,
  type DashboardRunReport,
  type DashboardRunSummary,
  type DashboardSystemStatus,
  type HumanReviewDecision,
  type HumanReviewRecord,
} from '@proofgate/contracts/dashboard'

interface Parser<T> {
  parse(value: unknown): T
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message)
  }
}

async function fetchJson<T>(
  input: string,
  schema: Parser<T>,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(input, {
    ...init,
    headers: {
      Accept: 'application/json',
      ...init?.headers,
    },
  })
  const body: unknown = await response.json()
  if (!response.ok) {
    const error = DashboardApiErrorSchema.safeParse(body)
    throw new ApiError(
      error.success ? error.data.error : 'The local server returned an unexpected response.',
      response.status,
      error.success ? error.data.code : 'unexpected_response',
    )
  }
  return schema.parse(body)
}

export function getSystemStatus(): Promise<DashboardSystemStatus> {
  return fetchJson('/api/status', DashboardSystemStatusSchema)
}

export function getRuns(): Promise<readonly DashboardRunSummary[]> {
  return fetchJson('/api/runs', DashboardRunSummaryListSchema)
}

export function getRun(runId: string): Promise<DashboardRunReport> {
  return fetchJson(`/api/runs/${encodeURIComponent(runId)}`, DashboardRunReportSchema)
}

export function startDemoRun(): Promise<{ runId: string }> {
  return fetchJson('/api/demo-runs', StartDemoRunResponseSchema, { method: 'POST' })
}

export function recordReview(
  runId: string,
  decision: HumanReviewDecision,
  note: string,
): Promise<HumanReviewRecord> {
  return fetchJson(
    `/api/runs/${encodeURIComponent(runId)}/reviews`,
    HumanReviewRecordSchema,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, note }),
    },
  )
}
