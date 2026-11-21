import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, createExercise, getTopic, listExercises } from './api'
import type { ExerciseFields, ExerciseSummary, Topic } from './api'
import { AppShell } from './AppShell'
import { RouteProblemPage } from './RouteProblemPage'

type FieldErrors = Partial<ExerciseFields>

const invalidText = /[\0\uD800-\uDFFF]/u
const invalidTitle = 'Escribe un título con texto válido.'
const invalidStatement = 'Escribe un enunciado con texto válido.'

export function ExercisesPage({ subjectId, topicId }: { subjectId: number; topicId: number }) {
  const [topic, setTopic] = useState<Topic | null>(null)
  const [exercises, setExercises] = useState<ExerciseSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [title, setTitle] = useState('')
  const [statement, setStatement] = useState('')
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)
  const [mustRefresh, setMustRefresh] = useState(false)
  const [notice, setNotice] = useState('')
  const pendingPost = useRef(false)
  const alive = useRef(true)
  const readController = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const statementInput = useRef<HTMLTextAreaElement>(null)
  const focusFieldError = useRef(false)
  const subjectHref = '#asignaturas/' + subjectId
  const exercisesHref = subjectHref + '/temas/' + topicId + '/ejercicios'

  const reloadExercises = useCallback(async () => {
    if (pendingPost.current) return
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setLoading(true)
    setLoadError('')
    try {
      const [loadedTopic, loadedExercises] = await Promise.all([
        getTopic(subjectId, topicId, controller.signal),
        listExercises(subjectId, topicId, controller.signal),
      ])
      if (controller.signal.aborted) return
      setTopic(loadedTopic)
      setExercises(loadedExercises)
      setCreateError('')
      setMustRefresh(false)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.kind === 'not-found') setNotFound(true)
      else setLoadError('Comprueba que DuoStudy está conectado y vuelve a intentarlo.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [subjectId, topicId])

  useEffect(() => {
    alive.current = true
    heading.current?.focus()
    void reloadExercises()
    return () => {
      alive.current = false
      readController.current?.abort()
    }
  }, [reloadExercises])

  useEffect(() => {
    if (!notFound) document.title = topic ? topic.nombre + ' · Ejercicios · DuoStudy' : 'Ejercicios · DuoStudy'
  }, [topic, notFound])

  useEffect(() => {
    if (!focusFieldError.current) return
    focusFieldError.current = false
    if (fieldErrors.titulo) titleInput.current?.focus()
    else if (fieldErrors.enunciado) statementInput.current?.focus()
  }, [fieldErrors])

  function showFieldErrors(errors: FieldErrors) {
    focusFieldError.current = true
    setFieldErrors(errors)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pendingPost.current || loading || mustRefresh || loadError || !topic) return
    const cleanTitle = title.trim()
    const errors: FieldErrors = {
      titulo: !cleanTitle || invalidText.test(cleanTitle) ? invalidTitle : undefined,
      enunciado: !statement.trim() || invalidText.test(statement) ? invalidStatement : undefined,
    }
    setNotice('')
    setCreateError('')
    if (errors.titulo || errors.enunciado) {
      showFieldErrors(errors)
      return
    }
    pendingPost.current = true
    setSaving(true)
    setFieldErrors({})
    try {
      const created = await createExercise(subjectId, topicId, { titulo: cleanTitle, enunciado: statement })
      if (!alive.current) return
      const { id, tema_id, titulo } = created
      setExercises(current => [...current, { id, tema_id, titulo }].sort((a, b) => a.id - b.id))
      setTitle('')
      setStatement('')
      setNotice('«' + titulo + '» se ha añadido a ' + topic.nombre + '.')
    } catch (error) {
      if (!alive.current) return
      if (error instanceof ApiError && error.kind === 'not-found') {
        setNotFound(true)
      } else if (error instanceof ApiError && error.kind === 'field') {
        const knownFields = error.fields.includes('titulo') || error.fields.includes('enunciado')
        showFieldErrors({
          titulo: !knownFields || error.fields.includes('titulo') ? invalidTitle : undefined,
          enunciado: !knownFields || error.fields.includes('enunciado') ? invalidStatement : undefined,
        })
      } else {
        setCreateError('No hemos podido confirmar el guardado. Comprueba si el ejercicio aparece en el listado antes de volver a enviarlo.')
        setMustRefresh(true)
      }
    } finally {
      pendingPost.current = false
      if (alive.current) setSaving(false)
    }
  }

  if (notFound) return <RouteProblemPage kind="missing-topic" backHref={subjectHref} backLabel="Volver a temas" />

  return <AppShell>
    <main id="ejercicios" className="topics-page">
      <a className="back-link" href={subjectHref}>← Volver a temas</a>
      <header className="page-heading">
        <h1 ref={heading} tabIndex={-1}>{topic?.nombre ?? 'Ejercicios del tema'}</h1>
      </header>

      <div className="workspace-grid">
        <section className="catalog" aria-labelledby="exercises-title" aria-busy={loading}>
          <div className="section-heading">
            <h2 id="exercises-title">Tus ejercicios <span className="count">{exercises.length}</span></h2>
            <button className="collection-add" disabled={saving || !topic} onClick={() => titleInput.current?.focus()}>+ Añadir ejercicio</button>
            <button className="text-button" disabled={loading || saving} onClick={() => void reloadExercises()}><span aria-hidden="true">↻</span> Actualizar ejercicios</button>
          </div>
          {loadError && <div className="error-banner" role="alert">
            <span className="alert-icon" aria-hidden="true">!</span>
            <div>
              <strong>No hemos podido cargar los ejercicios</strong>
              <p>{loadError}{exercises.length > 0 && ' La lista visible es la última que pudimos consultar.'}</p>
              <button className="text-button" onClick={() => void reloadExercises()}>Reintentar conexión</button>
            </div>
          </div>}
          {loading && <div className="loading-state" role="status"><span className="spinner" />Cargando los ejercicios…</div>}
          {!loading && !loadError && exercises.length === 0 && <div className="empty-state">
            <h3>Este tema aún no tiene ejercicios</h3>
            <button className="empty-link" onClick={() => titleInput.current?.focus()}>Añadir el primer ejercicio</button>
          </div>}
          {exercises.length > 0 && <ul className="topic-list exercise-list">
            {exercises.map(exercise => <li key={exercise.id}>
              <div>
                <h3>{exercise.titulo}</h3>
                <a
                  className="text-button"
                  href={exercisesHref + '/' + exercise.id}
                  aria-label={'Abrir ejercicio ' + exercise.titulo}
                >Abrir ejercicio</a>
              </div>
            </li>)}
          </ul>}
        </section>

        <section className="create-panel" aria-labelledby="create-exercise-title">
          <h2 id="create-exercise-title">Añadir ejercicio</h2>
          <p className="form-description">Los dos campos son obligatorios.</p>
          <form onSubmit={submit} noValidate>
            <label htmlFor="exercise-title">Título</label>
            <input
              id="exercise-title"
              ref={titleInput}
              required
              autoComplete="off"
              value={title}
              onChange={event => {
                setTitle(event.target.value)
                setFieldErrors(current => ({ ...current, titulo: undefined }))
              }}
              disabled={saving || !topic}
              aria-invalid={Boolean(fieldErrors.titulo)}
              aria-describedby={fieldErrors.titulo ? 'exercise-title-error' : undefined}
            />
            {fieldErrors.titulo && <p id="exercise-title-error" className="field-error">{fieldErrors.titulo}</p>}
            <label className="exercise-statement-label" htmlFor="exercise-statement">Enunciado</label>
            <textarea
              id="exercise-statement"
              ref={statementInput}
              required
              rows={6}
              value={statement}
              onChange={event => {
                setStatement(event.target.value)
                setFieldErrors(current => ({ ...current, enunciado: undefined }))
              }}
              disabled={saving || !topic}
              aria-invalid={Boolean(fieldErrors.enunciado)}
              aria-describedby={fieldErrors.enunciado ? 'exercise-statement-error' : undefined}
            />
            {fieldErrors.enunciado && <p id="exercise-statement-error" className="field-error">{fieldErrors.enunciado}</p>}
            <button className="primary-button" type="submit" disabled={saving || loading || mustRefresh || Boolean(loadError) || !topic}>
              {saving ? <><span className="spinner" />Añadiendo…</> : <><span aria-hidden="true">+</span> Añadir ejercicio</>}
            </button>
          </form>
          {createError && <div className="create-error" role="alert">
            <p>{createError}</p>
            <button className="text-button" onClick={() => void reloadExercises()} disabled={loading}>Comprobar listado</button>
          </div>}
          <div className={notice ? 'success-message has-notice' : 'success-message'} role="status">{notice}</div>
        </section>
      </div>
    </main>
  </AppShell>
}
