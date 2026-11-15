import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, createSubject, listSubjects } from './api'
import type { Subject } from './api'

function BookIcon({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 7c5-2 8-1 12 1 4-2 7-3 12-1v20c-5-2-8-1-12 1-4-2-7-3-12-1V7Z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/><path d="M16 8v20M8 12l4 1M20 13l4-1" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/></svg>
}

function SproutBook() {
  return <svg className="sprout-book" viewBox="0 0 200 150" fill="none" aria-hidden="true">
    <ellipse cx="103" cy="134" rx="71" ry="9" fill="#d7e9b1"/>
    <path d="M101 52C85 36 87 20 65 18c-1 23 12 34 36 34Z" fill="#74b632"/>
    <path d="M101 48c1-27 15-37 31-36 1 21-12 34-31 36Z" fill="#a8d65b"/>
    <path d="M101 40v30" stroke="#528f20" strokeWidth="6" strokeLinecap="round"/>
    <path d="M34 64c22-8 44-5 67 5 23-10 45-13 67-5v64c-22-8-44-5-67 5-23-10-45-13-67-5V64Z" fill="#4c9122"/>
    <path d="M29 54c24-9 48-5 72 6 24-11 48-15 72-6v64c-24-9-48-5-72 6-24-11-48-15-72-6V54Z" fill="#fff" stroke="#d6e4b7" strokeWidth="3" strokeLinejoin="round"/>
    <path d="M101 60v62" stroke="#d6e4b7" strokeWidth="3"/>
    <rect x="64" y="79" width="6" height="12" rx="3" fill="#345929"/>
    <rect x="132" y="79" width="6" height="12" rx="3" fill="#345929"/>
    <path d="M88 98c8 8 18 8 26 0" stroke="#345929" strokeWidth="4" strokeLinecap="round"/>
    <circle cx="54" cy="97" r="5" fill="#ffe1aa"/><circle cx="148" cy="97" r="5" fill="#ffe1aa"/>
    <path d="m23 26 3 7 7 3-7 3-3 7-3-7-7-3 7-3 3-7Zm151 7 2 5 5 2-5 2-2 5-2-5-5-2 5-2 2-5Z" fill="#a6cb57"/>
  </svg>
}

export default function App() {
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

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#asignaturas" aria-label="DuoStudy, mis asignaturas"><span className="brand-symbol"><BookIcon /></span><span>duostudy<span className="brand-dot">.</span></span></a>
      <div className="sidebar-label">TU ESPACIO</div>
      <nav aria-label="Navegación principal"><a className="nav-item" href="#asignaturas" aria-current="page" aria-label="Mis asignaturas"><BookIcon /><span>Mis asignaturas</span><span className="nav-arrow" aria-hidden="true">›</span></a></nav>
      <div className="sidebar-bottom"><div className="local-profile"><span className="avatar" aria-hidden="true">TÚ</span><div><strong>Tu espacio personal</strong><span>Perfil local</span></div></div></div>
    </aside>

    <main id="asignaturas">
      <header className="page-heading"><div><p className="eyebrow">APRENDE A TU RITMO</p><h1>Mis asignaturas</h1><p className="subtitle">Un lugar para todo lo que quieres aprender.</p></div><span className="local-badge"><span aria-hidden="true" />Tu espacio local</span></header>

      <section className={`welcome ${subjects.length ? "welcome-compact" : ""}`} aria-label="Bienvenida"><div className="welcome-copy"><span className="welcome-tag">CADA PASO CUENTA</span><h2>{subjects.length ? "Tu próximo paso empieza aquí." : <>Haz sitio a lo que<br />quieres aprender.</>}</h2><p>{subjects.length ? "Elige una asignatura de tu colección." : "Organiza tus asignaturas y aprende a tu ritmo."}</p></div><SproutBook /></section>

      <div className="workspace-grid">
        <section className="catalog" aria-labelledby="catalog-title" aria-busy={loading}>
          <div className="section-heading"><h2 id="catalog-title">Tu colección <span className="count">{subjects.length}</span></h2><button className="collection-add" disabled={saving} onClick={() => nameInput.current?.focus()}>+ Añadir asignatura</button><button className="text-button" disabled={loading || saving} onClick={() => void reloadSubjects()}><span aria-hidden="true">↻</span> Actualizar</button></div>
          {loadError && <div className="error-banner" role="alert"><span className="alert-icon" aria-hidden="true">!</span><div><strong>No hemos podido cargar tus asignaturas</strong><p>{loadError}{subjects.length > 0 && ' La lista visible es la última que pudimos consultar.'}</p><button className="text-button" onClick={() => void reloadSubjects()} disabled={loading}>Reintentar conexión</button></div></div>}
          {loading ? <div className="loading-state" role="status"><span className="spinner" />Cargando tus asignaturas…</div> : <>
            {subjects.length === 0 && !loadError && <div className="empty-state"><div className="empty-symbol"><BookIcon /><span aria-hidden="true">+</span></div><h3>Tu primera asignatura te espera</h3><p>¿Álgebra, Historia, Programación…?<br />Empieza por lo que te apetezca aprender.</p><button className="empty-link" onClick={() => nameInput.current?.focus()}>Añadir una asignatura <span aria-hidden="true">→</span></button></div>}
            {subjects.length > 0 && <ul className="subject-grid">{subjects.map((subject, index) => <li key={subject.id}><button className={`subject-card tone-${index % 4} ${selectedId === subject.id ? 'is-selected' : ''}`} onClick={() => setSelectedId(subject.id)} aria-pressed={selectedId === subject.id} aria-label={`Seleccionar ${subject.nombre}`}><div className="card-top"><span className="subject-icon"><BookIcon /></span><span className="select-indicator" aria-hidden="true">{selectedId === subject.id ? '✓' : ''}</span></div><h3>{subject.nombre}</h3><span className="card-caption">{selectedId === subject.id ? 'Seleccionada' : 'Elegir asignatura'}<span aria-hidden="true">{selectedId === subject.id ? '✓' : ''}</span></span></button></li>)}</ul>}
          </>}
          <div className="sr-only" role="status">{selected ? `Asignatura seleccionada: ${selected.nombre}` : ""}</div>
        </section>

        <section className="create-panel" aria-labelledby="create-title"><div className="form-icon" aria-hidden="true">+</div><h2 id="create-title">Añadir asignatura</h2><p className="form-description">Dale nombre a tu próxima asignatura.</p><form onSubmit={submit} noValidate><label htmlFor="subject-name">Nombre de la asignatura</label><input id="subject-name" ref={nameInput} value={name} onChange={event => { setName(event.target.value); setFieldError('') }} placeholder="Por ejemplo, Álgebra" autoComplete="off" disabled={saving} aria-invalid={Boolean(fieldError)} aria-describedby={fieldError ? 'name-error' : 'name-hint'} /><p id={fieldError ? 'name-error' : 'name-hint'} className={fieldError ? 'field-error' : 'field-hint'} role={fieldError ? 'alert' : undefined}>{fieldError || 'Un nombre que te resulte fácil reconocer.'}</p><button className="primary-button" type="submit" disabled={saving || loading || mustRefresh || Boolean(loadError)}>{saving ? <><span className="spinner" />Añadiendo…</> : <><span aria-hidden="true">+</span> Añadir asignatura</>}</button></form>
          {loadError && <p className="field-hint">Recupera la conexión con «Reintentar conexión» antes de añadir una asignatura.</p>}
          {createError && <div className="create-error" role="alert"><p>{createError}</p><button className="text-button" onClick={() => void reloadSubjects()} disabled={loading}>Comprobar listado</button></div>}
          <div className={notice ? "success-message has-notice" : "success-message"} role="status">{notice && <><span aria-hidden="true">✓</span><p>{notice}</p></>}</div>
          <div className="form-footer"><span aria-hidden="true">◇</span><p>Tus asignaturas se guardan<br /><strong>en este ordenador.</strong></p></div>
        </section>
      </div>

    </main>
  </div>
}
