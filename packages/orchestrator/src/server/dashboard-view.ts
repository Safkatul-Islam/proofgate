import {
  DashboardEventSchema,
  DashboardRunReportSchema,
  DashboardRunSummarySchema,
  type DashboardEvent,
  type DashboardRunReport,
  type DashboardRunSummary,
} from '@proofgate/contracts'
import type { StoredRunReport } from '../store/evidence-store.ts'

const LOG_EXCERPT_LIMIT = 4_000

function redactLog(value: string): string {
  const redacted = value
    .replaceAll(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED_OPENAI_KEY]')
    .replaceAll(/(OPENAI_API_KEY\s*[=:]\s*)\S+/gi, '$1[REDACTED]')
  if (redacted.length <= LOG_EXCERPT_LIMIT) {
    return redacted
  }
  return `${redacted.slice(0, LOG_EXCERPT_LIMIT - 24)}\n[output truncated]`
}

function dashboardEvents(report: StoredRunReport): readonly DashboardEvent[] {
  return report.events.flatMap((event) => {
    const parsed = DashboardEventSchema.safeParse(event)
    return parsed.success ? [parsed.data] : []
  })
}

export function toDashboardRunReport(report: StoredRunReport): DashboardRunReport {
  const reproductions = new Map(report.reproductions.map((entry) => [entry.hash, entry.spec]))
  return DashboardRunReportSchema.parse({
    run: report.run,
    findings: report.findings.map((finding) => {
      const reproduction = reproductions.get(finding.reproductionHash)
      if (!reproduction) {
        throw new Error(`Reproduction missing for finding: ${finding.id}`)
      }
      return {
        ...finding,
        affectedFiles: reproduction.affectedFiles,
        reproductionId: reproduction.id,
        runner: reproduction.runner,
        timeoutMs: reproduction.timeoutMs,
      }
    }),
    executions: report.executions.map((execution) => ({
      reproductionHash: execution.reproductionHash,
      revision: execution.revision,
      status: execution.status,
      exitCode: execution.exitCode,
      durationMs: execution.durationMs,
      startedAt: execution.startedAt,
      finishedAt: execution.finishedAt,
      stdoutExcerpt: redactLog(execution.stdout),
      stderrExcerpt: redactLog(execution.stderr),
      totalTests: execution.totalTests,
      failedTests: execution.failedTests,
      screenshotUrl:
        reproductions.get(execution.reproductionHash)?.runner === 'playwright' &&
        execution.reportPath !== null &&
        /^[0-9a-f]{64}\/(base|pr|patched)\.png$/.test(execution.reportPath)
          ? `/api/runs/${report.run.id}/artifacts/${execution.reportPath}`
          : null,
    })),
    events: dashboardEvents(report),
    agentRuns: report.agentRuns.map((agentRun) => ({
      id: agentRun.id,
      role: agentRun.role,
      taskId: agentRun.taskId,
      status: agentRun.status,
      model: agentRun.model,
      retryCount: agentRun.retryCount,
      error: agentRun.error?.slice(0, 500) ?? null,
      startedAt: agentRun.startedAt,
      finishedAt: agentRun.finishedAt,
    })),
    releaseDecision: report.releaseDecision,
    humanReview: report.humanReview,
  })
}

export function toDashboardRunSummary(report: StoredRunReport): DashboardRunSummary {
  return DashboardRunSummarySchema.parse({
    run: report.run,
    findingCount: report.findings.length,
    recommendation: report.releaseDecision?.recommendation ?? null,
    humanReview: report.humanReview,
  })
}
