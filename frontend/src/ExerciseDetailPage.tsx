import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, getExercise } from './api'
import type { Exercise } from './api'
import { AppShell } from './AppShell'
import { ExerciseAnswerPanel } from './ExerciseAnswerPanel'
import { ExerciseMaterialPanel } from './ExerciseMaterialPanel'
import { ExerciseProgressPanel } from './ExerciseProgressPanel'
import { ExerciseTimerPanel } from './ExerciseTimerPanel'
import { RouteProblemPage } from './RouteProblemPage'

type DetailProps = { subjectId: number; topicId: number; exerciseId: number }

export function ExerciseDetailPage({ subjectId, topicId, exerciseId }: DetailProps) {
  const [exercise, setExercise] = useState<Exercise | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const readController = useRef<AbortController | null>(null)
  const topicHref = '#asignaturas/' + subjectId + '/temas/' + topicId

  const reloadExercise = useCallback(async () => {
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setLoading(true)
    setLoadError(false)
    try {
      const loaded = await getExercise(subjectId, topicId, exerciseId, controller.signal)
      if (!controller.signal.aborted) setExercise(loaded)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.kind === 'not-found') setNotFound(true)
      else setLoadError(true)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [subjectId, topicId, exerciseId])

  useEffect(() => {
    heading.current?.focus()
    void reloadExercise()
    return () => readController.current?.abort()
  }, [reloadExercise])

  useEffect(() => {
    if (!notFound) document.title = exercise ? exercise.titulo + ' · DuoStudy' : 'Ejercicio · DuoStudy'
  }, [exercise, notFound])

  if (notFound) return <RouteProblemPage kind="missing-exercise" backHref={topicHref} backLabel="Volver a ejercicios" />

  return <AppShell>
    <main id="ejercicio" className="topics-page">
      <a className="back-link" href={topicHref}>← Volver a ejercicios</a>
      <header className="page-heading">
        <h1 ref={heading} tabIndex={-1}>{exercise?.titulo ?? 'Ejercicio'}</h1>
      </header>
      {loading && <div className="loading-state" role="status"><span className="spinner" />Cargando el ejercicio…</div>}
      {loadError && <div className="error-banner" role="alert">
        <span className="alert-icon" aria-hidden="true">!</span>
        <div>
          <strong>No hemos podido cargar el ejercicio</strong>
          <p>Comprueba que DuoStudy está conectado y vuelve a intentarlo.</p>
          <button className="text-button" onClick={() => void reloadExercise()}>Reintentar conexión</button>
        </div>
      </div>}
      {exercise && <>
        <section className="create-panel" aria-labelledby="statement-heading">
          <h2 id="statement-heading">Enunciado</h2>
          <p className="exercise-statement">{exercise.enunciado}</p>
        </section>
        <ExerciseMaterialPanel subjectId={subjectId} topicId={topicId} exerciseId={exerciseId} />
        <ExerciseProgressPanel subjectId={subjectId} topicId={topicId} exerciseId={exerciseId} />
        <ExerciseTimerPanel subjectId={subjectId} topicId={topicId} exerciseId={exerciseId} />
        <ExerciseAnswerPanel subjectId={subjectId} topicId={topicId} exerciseId={exerciseId} />
      </>}
    </main>
  </AppShell>
}
