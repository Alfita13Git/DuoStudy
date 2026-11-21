import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, getExerciseTimer, putExerciseTimer } from './api'
import type { ExerciseTimer } from './api'

type TimerPanelProps = { subjectId: number; topicId: number; exerciseId: number }
type ActiveSegment = { lastSample: number; lastCheckpoint: number }

const SAMPLE_MS = 250
const CHECKPOINT_MS = 2_000
// After suspension a document may still report focus. Do not count an unobserved gap.
const MAX_SAMPLE_GAP_MS = CHECKPOINT_MS
const writesByExercise = new Map<string, Promise<void>>()

function formatElapsed(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1_000)
  const parts = [Math.floor(seconds / 60) % 60, seconds % 60]
  if (seconds >= 3_600) parts.unshift(Math.floor(seconds / 3_600))
  return parts.map(value => String(value).padStart(2, '0')).join(':')
}

function isForeground(): boolean {
  return document.visibilityState === 'visible' && document.hasFocus()
}

export function ExerciseTimerPanel({ subjectId, topicId, exerciseId }: TimerPanelProps) {
  const [saved, setSaved] = useState<ExerciseTimer | null>(null)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [running, setRunning] = useState(false)
  const [reading, setReading] = useState(true)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const clock = useRef(0)
  const active = useRef<ActiveSegment | null>(null)
  const confirmed = useRef<ExerciseTimer | null>(null)
  const pending = useRef<number | null>(null)
  const readController = useRef<AbortController | null>(null)
  const key = `${subjectId}/${topicId}/${exerciseId}`

  const readTimer = useCallback(async () => {
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setReading(true)
    setError('')
    try {
      // A previous mount may still be saving the last point from this exercise.
      await writesByExercise.get(key)
      if (controller.signal.aborted) return
      const loaded = await getExerciseTimer(subjectId, topicId, exerciseId, controller.signal)
      if (controller.signal.aborted) return
      confirmed.current = loaded
      clock.current = loaded.acumulado_ms
      setSaved(loaded)
      setElapsedMs(loaded.acumulado_ms)
    } catch {
      if (!controller.signal.aborted) setError('No se pudo consultar el tiempo guardado.')
    } finally {
      if (!controller.signal.aborted) setReading(false)
    }
  }, [key, subjectId, topicId, exerciseId])

  const saveSnapshot = useCallback(() => {
    const elapsed = Math.floor(clock.current)
    if (!confirmed.current || elapsed <= confirmed.current.acumulado_ms) return
    pending.current = elapsed
    if (writesByExercise.has(key)) return

    async function drainWrites() {
      while (pending.current !== null && confirmed.current) {
        const elapsed = pending.current
        const current = confirmed.current
        pending.current = null
        if (elapsed <= current.acumulado_ms) continue
        try {
          const updated = await putExerciseTimer(subjectId, topicId, exerciseId, {
            acumulado_ms: elapsed,
            revision: current.revision,
          })
          confirmed.current = updated
          if (mounted.current) setSaved(updated)
        } catch (failure) {
          pending.current = null
          active.current = null
          if (mounted.current) {
            setRunning(false)
            setError(failure instanceof ApiError && failure.kind === 'conflict'
              ? 'El cronómetro cambió desde otra vista. Consulta el tiempo guardado.'
              : 'No se pudo comprobar el guardado del tiempo reciente. Consulta el tiempo guardado.')
          }
        }
      }
    }

    const task = drainWrites().finally(() => writesByExercise.delete(key))
    writesByExercise.set(key, task)
  }, [key, subjectId, topicId, exerciseId])

  const sample = useCallback((now: number) => {
    const segment = active.current
    if (!segment) return
    const gap = now - segment.lastSample
    if (gap >= 0 && gap <= MAX_SAMPLE_GAP_MS) {
      clock.current = Math.min(clock.current + gap, Number.MAX_SAFE_INTEGER)
      segment.lastSample = now
    }
    if (mounted.current) setElapsedMs(Math.floor(clock.current))
  }, [])

  const pause = useCallback((includeLastSample: boolean) => {
    if (!active.current) return
    if (includeLastSample) sample(performance.now())
    active.current = null
    if (mounted.current) setRunning(false)
    saveSnapshot()
  }, [sample, saveSnapshot])

  useEffect(() => {
    mounted.current = true
    void readTimer()
    const leave = () => pause(true)
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') leave()
    }
    window.addEventListener('blur', leave)
    window.addEventListener('hashchange', leave)
    window.addEventListener('pagehide', leave)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      mounted.current = false
      readController.current?.abort()
      window.removeEventListener('blur', leave)
      window.removeEventListener('hashchange', leave)
      window.removeEventListener('pagehide', leave)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      leave()
    }
  }, [pause, readTimer])

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      const segment = active.current
      if (!segment) return
      const now = performance.now()
      if (!isForeground() || now - segment.lastSample > MAX_SAMPLE_GAP_MS) {
        pause(false)
        return
      }
      sample(now)
      if (now - segment.lastCheckpoint >= CHECKPOINT_MS) {
        segment.lastCheckpoint = now
        saveSnapshot()
      }
    }, SAMPLE_MS)
    return () => window.clearInterval(id)
  }, [pause, running, sample, saveSnapshot])

  function toggleTimer() {
    if (active.current) {
      pause(true)
      return
    }
    if (!saved || reading || error || !isForeground()) return
    const now = performance.now()
    active.current = { lastSample: now, lastCheckpoint: now }
    setRunning(true)
  }

  return <section id="session-timer" className="create-panel session-timer" aria-labelledby="timer-heading">
    <h2 id="timer-heading">Cronómetro</h2>
    {saved && <>
      <p id="timer-elapsed" className="timer-reading" role="timer" aria-live="off" data-elapsed-ms={elapsedMs}>
        {formatElapsed(elapsedMs)}
      </p>
      <p id="timer-status" role="status">{running ? 'En marcha' : 'Pausado'}</p>
      <p id="timer-saved" className="field-hint" data-saved-ms={saved.acumulado_ms}>
        Tiempo guardado: {formatElapsed(saved.acumulado_ms)}
      </p>
    </>}
    {reading && <p className="form-description">Consultando el tiempo de la sesión…</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {saved && !error && <div className="timer-controls">
      <button id="timer-control" className="text-button" type="button" onClick={toggleTimer} disabled={reading}>
        {running ? 'Pausar' : elapsedMs > 0 ? 'Reanudar' : 'Iniciar'}
      </button>
    </div>}
    {error && <button type="button" className="text-button" onClick={() => void readTimer()}>
      Consultar tiempo guardado
    </button>}
  </section>
}
