import type {
  DashboardRunReport,
  DashboardRunSummary,
  DashboardSystemStatus,
  HumanReviewDecision,
} from '@proofgate/contracts/dashboard'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError,
  getRun,
  getRuns,
  getSystemStatus,
  recordReview,
  startDemoRun,
} from '../lib/api.ts'

type ConnectionState = 'idle' | 'connecting' | 'live' | 'reconnecting' | 'closed'

interface DashboardState {
  status: DashboardSystemStatus | null
  runs: readonly DashboardRunSummary[]
  report: DashboardRunReport | null
  selectedRunId: string | null
  connection: ConnectionState
  loading: boolean
  starting: boolean
  reviewing: boolean
  error: string | null
}

const initialState: DashboardState = {
  status: null,
  runs: [],
  report: null,
  selectedRunId: null,
  connection: 'idle',
  loading: true,
  starting: false,
  reviewing: false,
  error: null,
}

function messageFor(error: unknown): string {
  if (error instanceof ApiError || error instanceof Error) {
    return error.message
  }
  return 'The local dashboard encountered an unexpected error.'
}

export function useDashboard() {
  const [state, setState] = useState<DashboardState>(initialState)
  const sourceRef = useRef<EventSource | null>(null)
  const refreshTimerRef = useRef<number | null>(null)
  const selectedRunIdRef = useRef<string | null>(null)

  const closeStream = useCallback(() => {
    sourceRef.current?.close()
    sourceRef.current = null
  }, [])

  const refreshShell = useCallback(async () => {
    const [status, runs] = await Promise.all([getSystemStatus(), getRuns()])
    setState((current) => ({ ...current, status, runs }))
    return { status, runs }
  }, [])

  const refreshRun = useCallback(async (runId: string) => {
    try {
      const report = await getRun(runId)
      if (selectedRunIdRef.current !== runId) return null
      setState((current) => ({ ...current, report, error: null }))
      return report
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return null
      throw error
    }
  }, [])

  const scheduleRefresh = useCallback((runId: string) => {
    if (refreshTimerRef.current !== null) return
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null
      void refreshRun(runId).then((report) => {
        if (report?.run.status !== 'running') {
          closeStream()
          setState((current) => ({ ...current, connection: 'closed' }))
          void refreshShell()
        }
      }).catch((error: unknown) => {
        setState((current) => ({ ...current, error: messageFor(error) }))
      })
    }, 120)
  }, [closeStream, refreshRun, refreshShell])

  const connect = useCallback((runId: string) => {
    closeStream()
    setState((current) => ({ ...current, connection: 'connecting' }))
    const source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/stream`)
    sourceRef.current = source

    source.addEventListener('open', () => {
      setState((current) => ({ ...current, connection: 'live' }))
    })
    source.addEventListener('proofgate', () => scheduleRefresh(runId))
    source.addEventListener('error', () => {
      if (sourceRef.current === source) {
        setState((current) => ({ ...current, connection: 'reconnecting' }))
      }
    })
  }, [closeStream, scheduleRefresh])

  const selectRun = useCallback(async (runId: string) => {
    closeStream()
    selectedRunIdRef.current = runId
    setState((current) => ({
      ...current,
      selectedRunId: runId,
      report: null,
      loading: true,
      error: null,
      connection: 'idle',
    }))
    try {
      const report = await getRun(runId)
      if (selectedRunIdRef.current !== runId) return
      setState((current) => ({ ...current, report, loading: false }))
      if (report.run.status === 'running') connect(runId)
    } catch (error) {
      setState((current) => ({ ...current, loading: false, error: messageFor(error) }))
    }
  }, [closeStream, connect])

  useEffect(() => {
    let cancelled = false
    void refreshShell().then(({ status, runs }) => {
      if (cancelled) return
      const initialRunId = status.activeRunId ?? runs.at(0)?.run.id ?? null
      if (!initialRunId) {
        setState((current) => ({ ...current, loading: false }))
        return
      }
      void selectRun(initialRunId)
    }).catch((error: unknown) => {
      if (!cancelled) {
        setState((current) => ({ ...current, loading: false, error: messageFor(error) }))
      }
    })
    return () => {
      cancelled = true
      closeStream()
      if (refreshTimerRef.current !== null) window.clearTimeout(refreshTimerRef.current)
    }
  }, [closeStream, refreshShell, selectRun])

  const startRun = useCallback(async () => {
    setState((current) => ({ ...current, starting: true, error: null }))
    try {
      const { runId } = await startDemoRun()
      selectedRunIdRef.current = runId
      setState((current) => ({
        ...current,
        selectedRunId: runId,
        report: null,
        loading: true,
        starting: false,
      }))

      let report: DashboardRunReport | null = null
      for (let attempt = 0; attempt < 20 && !report; attempt += 1) {
        report = await refreshRun(runId)
        if (!report) await new Promise((resolve) => window.setTimeout(resolve, 250))
      }
      if (!report) throw new Error('The run started but did not publish its first evidence record.')
      setState((current) => ({ ...current, report, loading: false }))
      connect(runId)
      await refreshShell()
    } catch (error) {
      setState((current) => ({
        ...current,
        starting: false,
        loading: false,
        error: messageFor(error),
      }))
      await refreshShell().catch(() => undefined)
    }
  }, [connect, refreshRun, refreshShell])

  const submitReview = useCallback(async (
    decision: HumanReviewDecision,
    note: string,
  ) => {
    const runId = selectedRunIdRef.current
    if (!runId) return
    setState((current) => ({ ...current, reviewing: true, error: null }))
    try {
      await recordReview(runId, decision, note)
      await Promise.all([refreshRun(runId), refreshShell()])
      setState((current) => ({ ...current, reviewing: false }))
    } catch (error) {
      setState((current) => ({
        ...current,
        reviewing: false,
        error: messageFor(error),
      }))
    }
  }, [refreshRun, refreshShell])

  return { ...state, selectRun, startRun, submitReview }
}
