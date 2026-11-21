import { useCallback, useEffect, useRef, useState } from 'react'
import { completeExercise, getExerciseProgress, rateExercise } from './api'
import type { DomainRating, ExerciseProgress } from './api'

type ProgressPanelProps = { subjectId: number; topicId: number; exerciseId: number }
type Phase = 'loading' | 'ready' | 'saving' | 'error'

const ratings: { value: DomainRating; label: string }[] = [
  { value: 'lo_domino', label: 'Lo domino' },
  { value: 'aun_no_lo_domino', label: 'Aún no lo domino' },
]

// A return to the detail view waits for a write started before leaving it.
const writesByExercise = new Map<string, Promise<ExerciseProgress>>()

export function ExerciseProgressPanel({ subjectId, topicId, exerciseId }: ProgressPanelProps) {
  const [progress, setProgress] = useState<ExerciseProgress | null>(null)
  const [phase, setPhase] = useState<Phase>('loading')
  const [error, setError] = useState('')
  const [announcement, setAnnouncement] = useState('')
  const mounted = useRef(false)
  const readController = useRef<AbortController | null>(null)
  const key = `${subjectId}/${topicId}/${exerciseId}`

  const loadProgress = useCallback(async () => {
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setPhase('loading')
    setError('')
    setAnnouncement('')
    try {
      await writesByExercise.get(key)?.catch(() => undefined)
      if (controller.signal.aborted) return
      const loaded = await getExerciseProgress(subjectId, topicId, exerciseId, controller.signal)
      if (controller.signal.aborted) return
      setProgress(loaded)
      setPhase('ready')
    } catch {
      if (controller.signal.aborted) return
      setError('No se pudo consultar el progreso guardado.')
      setPhase('error')
    }
  }, [key, subjectId, topicId, exerciseId])

  useEffect(() => {
    mounted.current = true
    void loadProgress()
    return () => {
      mounted.current = false
      readController.current?.abort()
    }
  }, [loadProgress])

  async function saveProgress(write: () => Promise<ExerciseProgress>, successMessage: string) {
    if (phase !== 'ready' || writesByExercise.has(key)) return
    setPhase('saving')
    setAnnouncement('')
    const task = write()
    writesByExercise.set(key, task)
    try {
      const updated = await task
      if (!mounted.current) return
      setProgress(updated)
      setAnnouncement(successMessage)
      setPhase('ready')
    } catch {
      if (!mounted.current) return
      setError('No se pudo confirmar el cambio. Consulta el progreso guardado.')
      setPhase('error')
    } finally {
      writesByExercise.delete(key)
    }
  }

  const rating = ratings.find(option => option.value === progress?.dominio)

  return <section id="exercise-progress" className="create-panel exercise-progress" aria-labelledby="progress-heading">
    <h2 id="progress-heading">Progreso del ejercicio</h2>
    {progress && <>
      <div className="completion-controls">
        <p id="completion-status">{progress.completado ? 'Completado' : 'Sin completar'}</p>
        {!progress.completado && <button
          id="complete-exercise"
          type="button"
          className="text-button"
          aria-disabled={phase !== 'ready'}
          onClick={() => void saveProgress(
            () => completeExercise(subjectId, topicId, exerciseId),
            'Ejercicio completado.',
          )}
        >Marcar como completado</button>}
      </div>
      <fieldset className="rating-options">
        <legend>Dominio</legend>
        <p className="field-hint">
          <span id="rating-status">{rating?.label ?? 'Sin valorar'}</span>
          {progress.procedencia === 'autoevaluacion' && <> · <span id="rating-origin">Autoevaluación</span></>}
        </p>
        {ratings.map(option => <label key={option.value}>
          <input
            type="radio"
            name="exercise-domain"
            value={option.value}
            checked={progress.dominio === option.value}
            aria-disabled={phase !== 'ready'}
            onChange={() => void saveProgress(
              () => rateExercise(subjectId, topicId, exerciseId, option.value),
              'Autoevaluación guardada.',
            )}
          />
          {option.label}
        </label>)}
      </fieldset>
    </>}
    {phase === 'loading' && <p className="form-description">Consultando el progreso…</p>}
    {error && <p className="field-error" role="alert">{error}</p>}
    {phase === 'error' && <button type="button" className="text-button" onClick={() => void loadProgress()}>
      Consultar progreso guardado
    </button>}
    <p className={phase === 'saving' ? 'field-hint' : 'sr-only'} role="status">
      {phase === 'saving' ? 'Guardando progreso…' : announcement}
    </p>
  </section>
}
