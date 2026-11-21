import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, createSubject, listSubjects } from './api'
import type { Subject } from './api'
import { BookIcon } from './icons'
import { AppShell } from './AppShell'
import { TopicsPage } from './TopicsPage'
import { RouteProblemPage } from './RouteProblemPage'
import { ExercisesPage } from './ExercisesPage'
import { ExerciseDetailPage } from './ExerciseDetailPage'

function CatalogPage() {
  const [subjects, setSubjects] = useState<Subject[]>([])
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [name, setName] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)
  const [mustRefresh, setMustRefresh] = useState(false)
  const [notice, setNotice] = useState('')
  const pendingPost = useRef(false)
  const readController = useRef<AbortController | null>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

  const reloadSubjects = useCallback(async () => {
    if (pendingPost.current) return
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setLoading(true)
    setLoadError('')
    try {
      const data = await listSubjects(controller.signal)
      if (controller.signal.aborted) return
      setSubjects(data)
      setSelectedId(current => data.some(item => item.id === current) ? current : null)
      setMustRefresh(false)
      setCreateError('')
    } catch (error) {
      if (!controller.signal.aborted) {
        setLoadError(error instanceof Error ? error.message : 'No hemos podido cargar las asignaturas.')
      }
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    heading.current?.focus()
    document.title = "Mis asignaturas · DuoStudy"
    void reloadSubjects()
    return () => readController.current?.abort()
  }, [reloadSubjects])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pendingPost.current || loading || mustRefresh || loadError) return
    const normalized = name.trim()
    setNotice('')
    if (!normalized || normalized.includes('\0')) {
      setFieldError(!normalized ? 'Escribe un nombre para tu asignatura.' : 'El nombre contiene un carácter no válido.')
      nameInput.current?.focus()
      return
    }
    pendingPost.current = true
    setSaving(true)
    setFieldError('')
    setCreateError('')
    try {
      const created = await createSubject(normalized)
      setSubjects(current => [...current, created].sort((a, b) => a.id - b.id))
      setName('')
      setNotice(`«${created.nombre}» se ha añadido a tus asignaturas.`)
      setLoadError('')
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'field') {
        setFieldError(error.message)
      } else {
        setCreateError('No hemos podido confirmar el guardado. Comprueba la conexión y actualiza el listado antes de volver a enviarla.')
        setMustRefresh(true)
      }
    } finally {
      pendingPost.current = false
      setSaving(false)
    }
  }

  const selected = subjects.find(subject => subject.id === selectedId)

  return <AppShell>
    <main id="asignaturas">
      <header className="page-heading"><h1 ref={heading} tabIndex={-1}>Asignaturas</h1></header>

      <div className="workspace-grid">
        <section className="catalog" aria-labelledby="catalog-title" aria-busy={loading}>
          <div className="section-heading"><h2 id="catalog-title">Tu colección <span className="count">{subjects.length}</span></h2><button className="collection-add" disabled={saving} onClick={() => nameInput.current?.focus()}>+ Añadir asignatura</button><button className="text-button" disabled={loading || saving} onClick={() => void reloadSubjects()}><span aria-hidden="true">↻</span> Actualizar</button></div>
          {loadError && <div className="error-banner" role="alert"><span className="alert-icon" aria-hidden="true">!</span><div><strong>No hemos podido cargar tus asignaturas</strong><p>{loadError}{subjects.length > 0 && ' La lista visible es la última que pudimos consultar.'}</p><button className="text-button" onClick={() => void reloadSubjects()} disabled={loading}>Reintentar conexión</button></div></div>}
          {loading ? <div className="loading-state" role="status"><span className="spinner" />Cargando tus asignaturas…</div> : <>
            {subjects.length === 0 && !loadError && <div className="empty-state"><div className="empty-symbol"><BookIcon /><span aria-hidden="true">+</span></div><h3>Tu primera asignatura te espera</h3><p>¿Álgebra, Historia, Programación…?<br />Empieza por lo que te apetezca aprender.</p><button className="empty-link" onClick={() => nameInput.current?.focus()}>Añadir una asignatura <span aria-hidden="true">→</span></button></div>}
            {subjects.length > 0 && <ul className="subject-grid">{subjects.map((subject, index) => <li key={subject.id}><button className={`subject-card tone-${index % 4} ${selectedId === subject.id ? 'is-selected' : ''}`} onClick={() => setSelectedId(subject.id)} aria-pressed={selectedId === subject.id} aria-label={`Seleccionar ${subject.nombre}`}><div className="card-top"><span className="select-indicator" aria-hidden="true">{selectedId === subject.id ? '✓' : ''}</span></div><h3>{subject.nombre}</h3><span className="card-caption">Elegir asignatura</span></button><a className="open-subject" href={`#asignaturas/${subject.id}`} aria-label={`Abrir temas de ${subject.nombre}`}>Abrir temas <span aria-hidden="true">→</span></a></li>)}</ul>}
          </>}
          <div className="sr-only" role="status">{selected ? `Asignatura seleccionada: ${selected.nombre}` : ""}</div>
        </section>

        <section className="create-panel" aria-labelledby="create-title"><h2 id="create-title">Añadir asignatura</h2><p className="form-description">Dale nombre a tu próxima asignatura.</p><form onSubmit={submit} noValidate><label htmlFor="subject-name">Nombre de la asignatura</label><input id="subject-name" ref={nameInput} value={name} onChange={event => { setName(event.target.value); setFieldError('') }} placeholder="Por ejemplo, Álgebra" autoComplete="off" disabled={saving} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? 'name-error' : 'name-hint'} /><p id={fieldError ? 'name-error' : 'name-hint'} className={fieldError ? 'field-error' : 'field-hint'} role={fieldError ? 'alert' : undefined}>{fieldError || 'Un nombre que te resulte fácil reconocer.'}</p><button className="primary-button" type="submit" disabled={saving || loading || mustRefresh || Boolean(loadError)}>{saving ? <><span className="spinner" />Añadiendo…</> : <><span aria-hidden="true">+</span> Añadir asignatura</>}</button></form>
          {loadError && <p className="field-hint">Recupera la conexión con «Reintentar conexión» antes de añadir una asignatura.</p>}
          {createError && <div className="create-error" role="alert"><p>{createError}</p><button className="text-button" onClick={() => void reloadSubjects()} disabled={loading}>Comprobar listado</button></div>}
          <div className={notice ? "success-message has-notice" : "success-message"} role="status">{notice && <><span aria-hidden="true">✓</span><p>{notice}</p></>}</div>
          <div className="form-footer"><p>Tus asignaturas se guardan <strong>en este ordenador.</strong></p></div>
        </section>
      </div>

    </main>
  </AppShell>
}

type Route =
  | { kind: 'catalog' }
  | { kind: 'subject'; subjectId: number }
  | { kind: 'topic'; subjectId: number; topicId: number }
  | { kind: 'exercise'; subjectId: number; topicId: number; exerciseId: number }
  | { kind: 'invalid'; hash: string }

function routeFromHash(): Route {
  const hash = window.location.hash
  if (!hash || hash === '#asignaturas') return { kind: 'catalog' }
  const match = /^#asignaturas\/([1-9]\d*)(?:\/temas\/([1-9]\d*)(?:\/ejercicios\/([1-9]\d*))?)?$/.exec(hash)
  if (!match) return { kind: 'invalid', hash }

  const ids = match.slice(1).filter(Boolean).map(Number)
  if (!ids.every(Number.isSafeInteger)) return { kind: 'invalid', hash }
  const [subjectId, topicId, exerciseId] = ids
  if (exerciseId !== undefined) return { kind: 'exercise', subjectId, topicId, exerciseId }
  if (topicId !== undefined) return { kind: 'topic', subjectId, topicId }
  return { kind: 'subject', subjectId }
}

export default function App() {
  const [route, setRoute] = useState(routeFromHash)
  useEffect(() => {
    const onHashChange = () => setRoute(routeFromHash())
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])
  switch (route.kind) {
    case 'invalid':
      return <RouteProblemPage key={route.hash} kind="invalid-address" />
    case 'catalog':
      return <CatalogPage />
    case 'subject':
      return <TopicsPage key={route.subjectId} subjectId={route.subjectId} />
    case 'topic':
      return <ExercisesPage key={[route.subjectId, route.topicId].join('/')} subjectId={route.subjectId} topicId={route.topicId} />
    case 'exercise':
      return <ExerciseDetailPage
        key={[route.subjectId, route.topicId, route.exerciseId].join('/')}
        subjectId={route.subjectId}
        topicId={route.topicId}
        exerciseId={route.exerciseId}
      />
  }
}
