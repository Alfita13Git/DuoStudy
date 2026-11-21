import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, createTopic, getSubject, listTopics } from './api'
import type { Subject, Topic } from './api'
import { AppShell } from './AppShell'
import { BookIcon } from './icons'
import { RouteProblemPage } from './RouteProblemPage'

export function TopicsPage({ subjectId }: { subjectId: number }) {
  const [subject, setSubject] = useState<Subject | null>(null)
  const [topics, setTopics] = useState<Topic[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [name, setName] = useState('')
  const [fieldError, setFieldError] = useState('')
  const [createError, setCreateError] = useState('')
  const [saving, setSaving] = useState(false)
  const [mustRefresh, setMustRefresh] = useState(false)
  const [notice, setNotice] = useState('')
  const pendingPost = useRef(false)
  const alive = useRef(true)
  const readController = useRef<AbortController | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)

  const reloadTopics = useCallback(async () => {
    if (pendingPost.current) return
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setLoading(true)
    setLoadError('')
    try {
      const [loadedSubject, loadedTopics] = await Promise.all([
        getSubject(subjectId, controller.signal),
        listTopics(subjectId, controller.signal),
      ])
      if (controller.signal.aborted || !alive.current) return
      setSubject(loadedSubject)
      setTopics(loadedTopics)
      setNotFound(false)
      setMustRefresh(false)
      setCreateError('')
    } catch (error) {
      if (controller.signal.aborted || !alive.current) return
      setLoadError(error instanceof Error ? error.message : 'No hemos podido cargar los temas.')
      if (error instanceof ApiError && error.kind === 'not-found') {
        setSubject(null)
        setTopics([])
        setNotFound(true)
      }
    } finally {
      if (!controller.signal.aborted && alive.current) setLoading(false)
    }
  }, [subjectId])

  useEffect(() => {
    alive.current = true
    heading.current?.focus()
    void reloadTopics()
    return () => {
      alive.current = false
      readController.current?.abort()
    }
  }, [reloadTopics])

  useEffect(() => {
    if (!notFound) document.title = subject ? `${subject.nombre} · Temas · DuoStudy` : 'Temas · DuoStudy'
  }, [subject, notFound])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pendingPost.current || loading || mustRefresh || loadError || !subject) return
    const normalized = name.trim()
    setNotice('')
    if (!normalized || normalized.includes('\0')) {
      setFieldError(!normalized ? 'Escribe un nombre para el tema.' : 'El nombre contiene un carácter no válido.')
      nameInput.current?.focus()
      return
    }
    pendingPost.current = true
    setSaving(true)
    setFieldError('')
    setCreateError('')
    try {
      // The subject is captured by this mounted page, never read from the URL
      // after awaiting. A late response cannot populate a different subject.
      const created = await createTopic(subjectId, normalized)
      if (!alive.current) return
      setTopics(current => [...current, created].sort((a, b) => a.id - b.id))
      setName('')
      setNotice(`«${created.nombre}» se ha añadido a ${subject.nombre}.`)
    } catch (error) {
      if (!alive.current) return
      if (error instanceof ApiError && error.kind === 'not-found') {
        setSubject(null)
        setTopics([])
        setNotFound(true)
      } else if (error instanceof ApiError && error.kind === 'field') {
        setFieldError(error.message)
      } else {
        setCreateError('No hemos podido confirmar el guardado. Comprueba la conexión y actualiza el listado antes de volver a enviarlo.')
        setMustRefresh(true)
      }
    } finally {
      pendingPost.current = false
      if (alive.current) setSaving(false)
    }
  }

  if (notFound) return <RouteProblemPage kind="missing-subject" />

  return <AppShell>
    <main id="temas" className="topics-page">
      <a className="back-link" href="#asignaturas">← Volver a asignaturas</a>
      <header className="page-heading">
        <div className="topic-heading-copy">
          <h1 ref={heading} tabIndex={-1}>{subject?.nombre ?? 'Temas de la asignatura'}</h1>
        </div>
      </header>

      <div className="workspace-grid">
        <section className="catalog" aria-labelledby="topics-title" aria-busy={loading}>
          <div className="section-heading">
            <h2 id="topics-title">Tus temas <span className="count">{topics.length}</span></h2>
            <button className="collection-add" disabled={saving || !subject} onClick={() => nameInput.current?.focus()}>+ Añadir tema</button>
            <button className="text-button" disabled={loading || saving} onClick={() => void reloadTopics()}><span aria-hidden="true">↻</span> Actualizar temas</button>
          </div>
          {loadError && <div className="error-banner" role="alert">
            <span className="alert-icon" aria-hidden="true">!</span>
            <div><strong>No hemos podido cargar los temas</strong>
              <p>{loadError}{topics.length > 0 && ' La lista visible es la última que pudimos consultar.'}</p>
              <button className="text-button" onClick={() => void reloadTopics()} disabled={loading}>Reintentar conexión</button>
            </div>
          </div>}
          {loading ? <div className="loading-state" role="status"><span className="spinner" />Cargando los temas…</div> : <>
            {topics.length === 0 && !loadError && <div className="empty-state">
              <div className="empty-symbol"><BookIcon /><span aria-hidden="true">+</span></div>
              <h3>Tu primer tema empieza aquí</h3>
              <p>Añade un nombre para empezar a organizar esta asignatura.</p>
              <button className="empty-link" onClick={() => nameInput.current?.focus()}>Añadir el primer tema</button>
            </div>}
            {topics.length > 0 && <ul className="topic-list">{topics.map((topic, index) => <li key={topic.id}>
              <span className="topic-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <div>
                <h3>{topic.nombre}</h3>
                <a
                  className="text-button"
                  href={'#asignaturas/' + subjectId + '/temas/' + topic.id}
                  aria-label={'Abrir ejercicios de ' + topic.nombre}
                >Abrir ejercicios</a>
              </div>
            </li>)}</ul>}
          </>}
        </section>

        <section className="create-panel" aria-labelledby="create-topic-title">
          <h2 id="create-topic-title">Añadir tema</h2>
          <p className="form-description">Un nombre claro para encontrarlo fácilmente.</p>
          <form onSubmit={submit} noValidate>
            <label htmlFor="topic-name">Nombre del tema</label>
            <input id="topic-name" ref={nameInput} value={name} onChange={event => { setName(event.target.value); setFieldError('') }} placeholder="Por ejemplo, Espacios vectoriales" autoComplete="off" disabled={saving || !subject} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? 'topic-name-error' : 'topic-name-hint'} />
            <p id={fieldError ? 'topic-name-error' : 'topic-name-hint'} className={fieldError ? 'field-error' : 'field-hint'} role={fieldError ? 'alert' : undefined}>{fieldError || 'Se guardará solo en esta asignatura.'}</p>
            <button className="primary-button" type="submit" disabled={saving || loading || mustRefresh || Boolean(loadError) || !subject}>{saving ? <><span className="spinner" />Añadiendo…</> : <><span aria-hidden="true">+</span> Añadir tema</>}</button>
          </form>
          {loadError && <p className="field-hint">Actualiza el listado antes de añadir un tema.</p>}
          {createError && <div className="create-error" role="alert"><p>{createError}</p><button className="text-button" onClick={() => void reloadTopics()} disabled={loading}>Comprobar listado</button></div>}
          <div className={notice ? 'success-message has-notice' : 'success-message'} role="status">{notice && <><span aria-hidden="true">✓</span><p>{notice}</p></>}</div>
          <div className="form-footer"><p>Tus temas se guardan <strong>en este ordenador.</strong></p></div>
        </section>
      </div>
    </main>
  </AppShell>
}
