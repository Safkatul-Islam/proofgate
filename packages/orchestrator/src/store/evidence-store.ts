import Database from 'better-sqlite3'
import {
  EvidenceEventSchema,
  ExecutionResultSchema,
  FindingEvidenceSchema,
  RunRecordSchema,
  type EvidenceEvent,
  type ExecutionResult,
  type FindingEvidence,
  type ReproductionSpec,
  type RunRecord,
  type RunStatus,
} from '@proofgate/contracts'
import { randomUUID } from 'node:crypto'

export interface StoredRunReport {
  readonly run: RunRecord
  readonly findings: readonly FindingEvidence[]
  readonly executions: readonly ExecutionResult[]
  readonly events: readonly EvidenceEvent[]
}

interface RunRow {
  id: string
  project_name: string
  repository_path: string
  base_sha: string
  pr_sha: string
  patched_sha: string | null
  status: string
  started_at: string
  finished_at: string | null
}

interface FindingRow {
  id: string
  run_id: string
  claim: string
  category: string
  reproduction_hash: string
  base_status: string
  pr_status: string
  patched_status: string
  regression_suite_status: string
  verdict: string
  patch_commit: string | null
  remaining_uncertainty: string
}

interface ExecutionRow {
  reproduction_hash: string
  revision: string
  status: string
  exit_code: number | null
  duration_ms: number
  started_at: string
  finished_at: string
  stdout: string
  stderr: string
  report_path: string | null
  total_tests: number | null
  failed_tests: number | null
}

interface EventRow {
  sequence: number
  run_id: string
  type: string
  payload_json: string
  created_at: string
}

export class EvidenceStore {
  private readonly database: Database.Database

  constructor(databasePath: string) {
    this.database = new Database(databasePath)
    this.database.pragma('foreign_keys = ON')
    this.database.pragma('busy_timeout = 5000')
    this.database.pragma('journal_mode = WAL')
    this.migrate()
  }

  close(): void {
    this.database.close()
  }

  createRun(run: RunRecord): void {
    const parsed = RunRecordSchema.parse(run)
    this.database
      .prepare(`
        INSERT INTO runs (
          id, project_name, repository_path, base_sha, pr_sha, patched_sha,
          status, started_at, finished_at
        ) VALUES (
          @id, @projectName, @repositoryPath, @baseSha, @prSha, @patchedSha,
          @status, @startedAt, @finishedAt
        )
      `)
      .run(parsed)
  }

  finishRun(runId: string, status: Exclude<RunStatus, 'running'>, finishedAt: string): void {
    const result = this.database
      .prepare(`
        UPDATE runs
        SET status = ?, finished_at = ?
        WHERE id = ? AND status = 'running'
      `)
      .run(status, finishedAt, runId)

    if (result.changes !== 1) {
      throw new Error(`Unable to finish active run: ${runId}`)
    }
  }

  recordReproduction(hash: string, spec: ReproductionSpec, createdAt: string): void {
    this.database
      .prepare(`
        INSERT OR IGNORE INTO reproductions (hash, spec_json, created_at)
        VALUES (?, ?, ?)
      `)
      .run(hash, JSON.stringify(spec), createdAt)
  }

  recordExecution(runId: string, execution: ExecutionResult): void {
    const parsed = ExecutionResultSchema.parse(execution)
    this.database
      .prepare(`
        INSERT INTO executions (
          id, run_id, reproduction_hash, revision, status, exit_code, duration_ms,
          started_at, finished_at, stdout, stderr, report_path, total_tests, failed_tests
        ) VALUES (
          @id, @runId, @reproductionHash, @revision, @status, @exitCode, @durationMs,
          @startedAt, @finishedAt, @stdout, @stderr, @reportPath, @totalTests, @failedTests
        )
      `)
      .run({ id: randomUUID(), runId, ...parsed })
  }

  recordFinding(finding: FindingEvidence): void {
    const parsed = FindingEvidenceSchema.parse(finding)
    this.database
      .prepare(`
        INSERT INTO findings (
          id, run_id, claim, category, reproduction_hash, base_status, pr_status,
          patched_status, regression_suite_status, verdict, patch_commit,
          remaining_uncertainty
        ) VALUES (
          @id, @runId, @claim, @category, @reproductionHash, @baseStatus, @prStatus,
          @patchedStatus, @regressionSuiteStatus, @verdict, @patchCommit,
          @remainingUncertainty
        )
      `)
      .run(parsed)
  }

  appendEvent(runId: string, type: string, payload: Readonly<Record<string, unknown>>): number {
    const createdAt = new Date().toISOString()
    const result = this.database
      .prepare(`
        INSERT INTO events (run_id, type, payload_json, created_at)
        VALUES (?, ?, ?, ?)
      `)
      .run(runId, type, JSON.stringify(payload), createdAt)

    return Number(result.lastInsertRowid)
  }

  getRunReport(runId: string): StoredRunReport {
    const runRow = this.database.prepare('SELECT * FROM runs WHERE id = ?').get(runId) as
      | RunRow
      | undefined
    if (!runRow) {
      throw new Error(`Run not found: ${runId}`)
    }

    const findingRows = this.database
      .prepare('SELECT * FROM findings WHERE run_id = ? ORDER BY id')
      .all(runId) as FindingRow[]
    const executionRows = this.database
      .prepare('SELECT * FROM executions WHERE run_id = ? ORDER BY started_at, id')
      .all(runId) as ExecutionRow[]
    const eventRows = this.database
      .prepare('SELECT * FROM events WHERE run_id = ? ORDER BY sequence')
      .all(runId) as EventRow[]

    return {
      run: RunRecordSchema.parse({
        id: runRow.id,
        projectName: runRow.project_name,
        repositoryPath: runRow.repository_path,
        baseSha: runRow.base_sha,
        prSha: runRow.pr_sha,
        patchedSha: runRow.patched_sha,
        status: runRow.status,
        startedAt: runRow.started_at,
        finishedAt: runRow.finished_at,
      }),
      findings: findingRows.map((row) =>
        FindingEvidenceSchema.parse({
          id: row.id,
          runId: row.run_id,
          claim: row.claim,
          category: row.category,
          reproductionHash: row.reproduction_hash,
          baseStatus: row.base_status,
          prStatus: row.pr_status,
          patchedStatus: row.patched_status,
          regressionSuiteStatus: row.regression_suite_status,
          verdict: row.verdict,
          patchCommit: row.patch_commit,
          remainingUncertainty: row.remaining_uncertainty,
        }),
      ),
      executions: executionRows.map((row) =>
        ExecutionResultSchema.parse({
          reproductionHash: row.reproduction_hash,
          revision: row.revision,
          status: row.status,
          exitCode: row.exit_code,
          durationMs: row.duration_ms,
          startedAt: row.started_at,
          finishedAt: row.finished_at,
          stdout: row.stdout,
          stderr: row.stderr,
          reportPath: row.report_path,
          totalTests: row.total_tests,
          failedTests: row.failed_tests,
        }),
      ),
      events: eventRows.map((row) =>
        EvidenceEventSchema.parse({
          sequence: row.sequence,
          runId: row.run_id,
          type: row.type,
          payload: JSON.parse(row.payload_json),
          createdAt: row.created_at,
        }),
      ),
    }
  }

  private migrate(): void {
    const version = this.database.pragma('user_version', { simple: true }) as number
    if (version > 1) {
      throw new Error(`Evidence database version ${version} is newer than supported version 1`)
    }

    if (version === 0) {
      this.database.transaction(() => {
        this.database.exec(`
          CREATE TABLE runs (
            id TEXT PRIMARY KEY,
            project_name TEXT NOT NULL,
            repository_path TEXT NOT NULL,
            base_sha TEXT NOT NULL,
            pr_sha TEXT NOT NULL,
            patched_sha TEXT,
            status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
            started_at TEXT NOT NULL,
            finished_at TEXT
          );

          CREATE TABLE reproductions (
            hash TEXT PRIMARY KEY,
            spec_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE TABLE executions (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            reproduction_hash TEXT NOT NULL,
            revision TEXT NOT NULL CHECK (revision IN ('base', 'pr', 'patched')),
            status TEXT NOT NULL CHECK (status IN ('pass', 'fail', 'error', 'timeout', 'not_run')),
            exit_code INTEGER,
            duration_ms INTEGER NOT NULL,
            started_at TEXT NOT NULL,
            finished_at TEXT NOT NULL,
            stdout TEXT NOT NULL,
            stderr TEXT NOT NULL,
            report_path TEXT,
            total_tests INTEGER,
            failed_tests INTEGER
          );

          CREATE TABLE findings (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            claim TEXT NOT NULL,
            category TEXT NOT NULL,
            reproduction_hash TEXT NOT NULL REFERENCES reproductions(hash),
            base_status TEXT NOT NULL,
            pr_status TEXT NOT NULL,
            patched_status TEXT NOT NULL,
            regression_suite_status TEXT NOT NULL,
            verdict TEXT NOT NULL,
            patch_commit TEXT,
            remaining_uncertainty TEXT NOT NULL
          );

          CREATE TABLE events (
            sequence INTEGER PRIMARY KEY AUTOINCREMENT,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            type TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE INDEX executions_run_idx ON executions(run_id);
          CREATE INDEX findings_run_idx ON findings(run_id);
          CREATE INDEX events_run_idx ON events(run_id, sequence);
        `)
        this.database.pragma('user_version = 1')
      })()
    }
  }
}
