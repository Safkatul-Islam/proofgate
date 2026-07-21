import Database from 'better-sqlite3'
import {
  AgentRunRecordSchema,
  EvidenceEventSchema,
  ExecutionResultSchema,
  FindingEvidenceSchema,
  HumanReviewRecordSchema,
  ReleaseDecisionSchema,
  ReproductionSpecSchema,
  RunRecordSchema,
  type AgentRunRecord,
  type EvidenceEvent,
  type ExecutionResult,
  type FindingEvidence,
  type HumanReviewRecord,
  type ReleaseDecision,
  type ReproductionSpec,
  type RunRecord,
  type RunStatus,
} from '@proofgate/contracts'
import { randomUUID } from 'node:crypto'

export interface StoredRunReport {
  readonly run: RunRecord
  readonly reproductions: readonly StoredReproduction[]
  readonly findings: readonly FindingEvidence[]
  readonly executions: readonly ExecutionResult[]
  readonly events: readonly EvidenceEvent[]
  readonly agentRuns: readonly AgentRunRecord[]
  readonly releaseDecision: ReleaseDecision | null
  readonly humanReview: HumanReviewRecord | null
}

export interface StoredReproduction {
  readonly hash: string
  readonly spec: ReproductionSpec
  readonly createdAt: string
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
  severity: string
  confidence: number
  reproduction_hash: string
  base_status: string
  pr_status: string
  patched_status: string
  regression_suite_status: string
  verdict: string
  patch_commit: string | null
  remaining_uncertainty: string
}

interface ReproductionRow {
  hash: string
  spec_json: string
  created_at: string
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

interface AgentRunRow {
  id: string
  run_id: string
  role: string
  task_id: string | null
  status: string
  model: string
  prompt_version: string
  input_digest: string
  output_json: string | null
  usage_json: string | null
  retry_count: number
  error: string | null
  started_at: string
  finished_at: string | null
}

interface ReleaseDecisionRow {
  run_id: string
  recommendation: string
  summary: string
  created_at: string
}

interface HumanReviewRow {
  id: string
  run_id: string
  decision: string
  note: string
  actor: string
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

  setPatchedSha(runId: string, patchedSha: string): void {
    const result = this.database
      .prepare("UPDATE runs SET patched_sha = ? WHERE id = ? AND status = 'running'")
      .run(patchedSha, runId)

    if (result.changes !== 1) {
      throw new Error(`Unable to update active run: ${runId}`)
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
          id, run_id, claim, category, severity, confidence, reproduction_hash, base_status, pr_status,
          patched_status, regression_suite_status, verdict, patch_commit,
          remaining_uncertainty
        ) VALUES (
          @id, @runId, @claim, @category, @severity, @confidence, @reproductionHash, @baseStatus, @prStatus,
          @patchedStatus, @regressionSuiteStatus, @verdict, @patchCommit,
          @remainingUncertainty
        )
        ON CONFLICT(id) DO UPDATE SET
          severity = excluded.severity,
          confidence = excluded.confidence,
          base_status = excluded.base_status,
          pr_status = excluded.pr_status,
          patched_status = excluded.patched_status,
          regression_suite_status = excluded.regression_suite_status,
          verdict = excluded.verdict,
          patch_commit = excluded.patch_commit,
          remaining_uncertainty = excluded.remaining_uncertainty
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

  recordAgentRun(agentRun: AgentRunRecord): void {
    const parsed = AgentRunRecordSchema.parse(agentRun)
    this.database
      .prepare(`
        INSERT INTO agent_runs (
          id, run_id, role, task_id, status, model, prompt_version, input_digest,
          output_json, usage_json, retry_count, error, started_at, finished_at
        ) VALUES (
          @id, @runId, @role, @taskId, @status, @model, @promptVersion, @inputDigest,
          @outputJson, @usageJson, @retryCount, @error, @startedAt, @finishedAt
        )
        ON CONFLICT(id) DO UPDATE SET
          status = excluded.status,
          model = excluded.model,
          prompt_version = excluded.prompt_version,
          input_digest = excluded.input_digest,
          output_json = excluded.output_json,
          usage_json = excluded.usage_json,
          retry_count = excluded.retry_count,
          error = excluded.error,
          finished_at = excluded.finished_at
      `)
      .run({
        ...parsed,
        outputJson: parsed.output === null ? null : JSON.stringify(parsed.output),
        usageJson: parsed.usage === null ? null : JSON.stringify(parsed.usage),
      })
  }

  recordReleaseDecision(decision: ReleaseDecision): void {
    const parsed = ReleaseDecisionSchema.parse(decision)
    this.database
      .prepare(`
        INSERT INTO release_decisions (run_id, recommendation, summary, created_at)
        VALUES (@runId, @recommendation, @summary, @createdAt)
      `)
      .run(parsed)
  }

  recordHumanReview(review: HumanReviewRecord): void {
    const parsed = HumanReviewRecordSchema.parse(review)
    this.database
      .prepare(`
        INSERT INTO human_reviews (id, run_id, decision, note, actor, created_at)
        VALUES (@id, @runId, @decision, @note, @actor, @createdAt)
      `)
      .run(parsed)
  }

  listRuns(limit = 10): readonly RunRecord[] {
    if (!Number.isInteger(limit) || limit < 1 || limit > 20) {
      throw new Error('Run list limit must be an integer from 1 to 20')
    }

    const rows = this.database
      .prepare('SELECT * FROM runs ORDER BY started_at DESC, id DESC LIMIT ?')
      .all(limit) as RunRow[]
    return rows.map((row) => this.parseRun(row))
  }

  getEventsAfter(runId: string, sequence: number, limit = 250): readonly EvidenceEvent[] {
    if (!Number.isInteger(sequence) || sequence < 0) {
      throw new Error('Event sequence must be a non-negative integer')
    }
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new Error('Event limit must be an integer from 1 to 500')
    }

    const rows = this.database
      .prepare(`
        SELECT * FROM events
        WHERE run_id = ? AND sequence > ?
        ORDER BY sequence
        LIMIT ?
      `)
      .all(runId, sequence, limit) as EventRow[]
    return rows.map((row) => this.parseEvent(row))
  }

  getLatestHumanReview(runId: string): HumanReviewRecord | null {
    const row = this.database
      .prepare(`
        SELECT * FROM human_reviews
        WHERE run_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT 1
      `)
      .get(runId) as HumanReviewRow | undefined
    return row ? this.parseHumanReview(row) : null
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
    const reproductionRows = this.database
      .prepare(`
        SELECT DISTINCT reproductions.*
        FROM reproductions
        INNER JOIN findings ON findings.reproduction_hash = reproductions.hash
        WHERE findings.run_id = ?
        ORDER BY reproductions.created_at, reproductions.hash
      `)
      .all(runId) as ReproductionRow[]
    const executionRows = this.database
      .prepare('SELECT * FROM executions WHERE run_id = ? ORDER BY started_at, id')
      .all(runId) as ExecutionRow[]
    const eventRows = this.database
      .prepare('SELECT * FROM events WHERE run_id = ? ORDER BY sequence')
      .all(runId) as EventRow[]
    const agentRunRows = this.database
      .prepare('SELECT * FROM agent_runs WHERE run_id = ? ORDER BY started_at, id')
      .all(runId) as AgentRunRow[]
    const releaseDecisionRow = this.database
      .prepare('SELECT * FROM release_decisions WHERE run_id = ?')
      .get(runId) as ReleaseDecisionRow | undefined
    const humanReview = this.getLatestHumanReview(runId)

    return {
      run: this.parseRun(runRow),
      reproductions: reproductionRows.map((row) => ({
        hash: row.hash,
        spec: ReproductionSpecSchema.parse(JSON.parse(row.spec_json)),
        createdAt: row.created_at,
      })),
      findings: findingRows.map((row) =>
        FindingEvidenceSchema.parse({
          id: row.id,
          runId: row.run_id,
          claim: row.claim,
          category: row.category,
          severity: row.severity,
          confidence: row.confidence,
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
      events: eventRows.map((row) => this.parseEvent(row)),
      agentRuns: agentRunRows.map((row) => AgentRunRecordSchema.parse({
        id: row.id,
        runId: row.run_id,
        role: row.role,
        taskId: row.task_id,
        status: row.status,
        model: row.model,
        promptVersion: row.prompt_version,
        inputDigest: row.input_digest,
        output: row.output_json === null ? null : JSON.parse(row.output_json),
        usage: row.usage_json === null ? null : JSON.parse(row.usage_json),
        retryCount: row.retry_count,
        error: row.error,
        startedAt: row.started_at,
        finishedAt: row.finished_at,
      })),
      releaseDecision: releaseDecisionRow
        ? ReleaseDecisionSchema.parse({
            runId: releaseDecisionRow.run_id,
            recommendation: releaseDecisionRow.recommendation,
            summary: releaseDecisionRow.summary,
            createdAt: releaseDecisionRow.created_at,
          })
        : null,
      humanReview,
    }
  }

  private parseRun(row: RunRow): RunRecord {
    return RunRecordSchema.parse({
      id: row.id,
      projectName: row.project_name,
      repositoryPath: row.repository_path,
      baseSha: row.base_sha,
      prSha: row.pr_sha,
      patchedSha: row.patched_sha,
      status: row.status,
      startedAt: row.started_at,
      finishedAt: row.finished_at,
    })
  }

  private parseEvent(row: EventRow): EvidenceEvent {
    return EvidenceEventSchema.parse({
      sequence: row.sequence,
      runId: row.run_id,
      type: row.type,
      payload: JSON.parse(row.payload_json),
      createdAt: row.created_at,
    })
  }

  private parseHumanReview(row: HumanReviewRow): HumanReviewRecord {
    return HumanReviewRecordSchema.parse({
      id: row.id,
      runId: row.run_id,
      decision: row.decision,
      note: row.note,
      actor: row.actor,
      createdAt: row.created_at,
    })
  }

  private migrate(): void {
    let version = this.database.pragma('user_version', { simple: true }) as number
    if (version > 3) {
      throw new Error(`Evidence database version ${version} is newer than supported version 3`)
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
            severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
            confidence INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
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

          CREATE TABLE agent_runs (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            task_id TEXT,
            status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
            model TEXT NOT NULL,
            prompt_version TEXT NOT NULL,
            input_digest TEXT NOT NULL,
            output_json TEXT,
            usage_json TEXT,
            retry_count INTEGER NOT NULL,
            error TEXT,
            started_at TEXT NOT NULL,
            finished_at TEXT
          );

          CREATE TABLE release_decisions (
            run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
            recommendation TEXT NOT NULL CHECK (
              recommendation IN ('safe_to_merge', 'merge_with_acknowledged_risk', 'blocked')
            ),
            summary TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE TABLE human_reviews (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            decision TEXT NOT NULL CHECK (
              decision IN ('approve_candidate', 'reject_candidate', 'acknowledge_risk')
            ),
            note TEXT NOT NULL CHECK (length(note) <= 1000),
            actor TEXT NOT NULL CHECK (actor = 'local_reviewer'),
            created_at TEXT NOT NULL
          );

          CREATE INDEX executions_run_idx ON executions(run_id);
          CREATE INDEX findings_run_idx ON findings(run_id);
          CREATE INDEX events_run_idx ON events(run_id, sequence);
          CREATE INDEX agent_runs_run_idx ON agent_runs(run_id, started_at);
          CREATE INDEX human_reviews_run_idx ON human_reviews(run_id, created_at);
        `)
        this.database.pragma('user_version = 3')
      })()
      version = 3
    }

    if (version === 1) {
      this.database.transaction(() => {
        this.database.exec(`
          ALTER TABLE findings ADD COLUMN severity TEXT NOT NULL DEFAULT 'medium'
            CHECK (severity IN ('low', 'medium', 'high', 'critical'));
          ALTER TABLE findings ADD COLUMN confidence INTEGER NOT NULL DEFAULT 100
            CHECK (confidence BETWEEN 0 AND 100);

          CREATE TABLE agent_runs (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            task_id TEXT,
            status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed')),
            model TEXT NOT NULL,
            prompt_version TEXT NOT NULL,
            input_digest TEXT NOT NULL,
            output_json TEXT,
            usage_json TEXT,
            retry_count INTEGER NOT NULL,
            error TEXT,
            started_at TEXT NOT NULL,
            finished_at TEXT
          );

          CREATE TABLE release_decisions (
            run_id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE,
            recommendation TEXT NOT NULL CHECK (
              recommendation IN ('safe_to_merge', 'merge_with_acknowledged_risk', 'blocked')
            ),
            summary TEXT NOT NULL,
            created_at TEXT NOT NULL
          );

          CREATE INDEX agent_runs_run_idx ON agent_runs(run_id, started_at);
        `)
        this.database.pragma('user_version = 2')
      })()
      version = 2
    }

    if (version === 2) {
      this.database.transaction(() => {
        this.database.exec(`
          CREATE TABLE human_reviews (
            id TEXT PRIMARY KEY,
            run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
            decision TEXT NOT NULL CHECK (
              decision IN ('approve_candidate', 'reject_candidate', 'acknowledge_risk')
            ),
            note TEXT NOT NULL CHECK (length(note) <= 1000),
            actor TEXT NOT NULL CHECK (actor = 'local_reviewer'),
            created_at TEXT NOT NULL
          );

          CREATE INDEX human_reviews_run_idx ON human_reviews(run_id, created_at);
        `)
        this.database.pragma('user_version = 3')
      })()
    }
  }
}
