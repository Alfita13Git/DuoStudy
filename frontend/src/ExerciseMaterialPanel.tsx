import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  ApiError, MAX_MATERIAL_BYTES, attachExerciseMaterial, getExerciseMaterial, getExerciseMaterialFile, subscribeToMaterialSession,
} from './api'
import type { ExerciseMaterial } from './api'

type MaterialProps = { subjectId: number; topicId: number; exerciseId: number }

function isAuthorizationError(error: unknown): boolean {
  return error instanceof ApiError && error.kind === 'authorization'
}

export function ExerciseMaterialPanel({ subjectId, topicId, exerciseId }: MaterialProps) {
  const [material, setMaterial] = useState<ExerciseMaterial | null>()
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | ApiError>('')
  const [invalidField, setInvalidField] = useState<'file' | 'reference' | null>(null)
  const lifetime = useRef<AbortController | null>(null)
  const readController = useRef<AbortController | null>(null)
  const sessionVersion = useRef(0)
  const savingNow = useRef(false)
  const downloadButton = useRef<HTMLButtonElement>(null)
  const focusDownload = useRef(false)

  const load = useCallback(async (signal: AbortSignal) => {
    if (signal.aborted) return
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    const readSignal = AbortSignal.any([signal, controller.signal])
    setLoadState('loading')
    try {
      const loaded = await getExerciseMaterial(subjectId, topicId, exerciseId, readSignal)
      if (readSignal.aborted) return
      setMaterial(loaded)
      setError(previous => isAuthorizationError(previous) ? '' : previous)
      setLoadState('ready')
    } catch (failure) {
      if (readSignal.aborted) return
      setLoadError(failure instanceof ApiError ? failure.message : 'No hemos podido consultar el material.')
      setLoadState('error')
    }
  }, [subjectId, topicId, exerciseId])

  useEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    const unsubscribe = subscribeToMaterialSession(() => {
      sessionVersion.current++
      if (!savingNow.current) void load(controller.signal)
    })
    void load(controller.signal)
    return () => {
      unsubscribe()
      controller.abort()
    }
  }, [load])

  useEffect(() => {
    if (material && focusDownload.current) {
      focusDownload.current = false
      downloadButton.current?.focus()
    }
  }, [material])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const signal = lifetime.current?.signal
    if (loadState !== 'ready' || !signal || signal.aborted || savingNow.current) return
    const form = event.currentTarget
    const fields = new FormData(form)
    const file = fields.get('archivo')
    const reference = String(fields.get('referencia') ?? '').trim()
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_MATERIAL_BYTES) {
      setInvalidField('file')
      setError(file instanceof File && file.size > MAX_MATERIAL_BYTES
        ? 'El archivo supera el límite de 10 MiB.' : 'El archivo está vacío.')
      form.querySelector<HTMLInputElement>('#material-file')?.focus()
      return
    }
    if (!reference) {
      setInvalidField('reference')
      setError('La referencia debe contener texto.')
      form.querySelector<HTMLInputElement>('#material-reference')?.focus()
      return
    }

    const requestSession = sessionVersion.current
    savingNow.current = true
    setSaving(true)
    setError('')
    setInvalidField(null)
    try {
      const saved = await attachExerciseMaterial(subjectId, topicId, exerciseId, file, reference, signal)
      if (signal.aborted) return
      focusDownload.current = true
      setMaterial(saved)
    } catch (failure) {
      if (signal.aborted || (isAuthorizationError(failure) && requestSession !== sessionVersion.current)) return
      setError(failure instanceof ApiError ? failure : 'No hemos podido confirmar el adjunto.')
      if (failure instanceof ApiError && failure.kind === 'conflict') await load(signal)
    } finally {
      savingNow.current = false
      if (!signal.aborted) {
        setSaving(false)
        if (requestSession !== sessionVersion.current) void load(signal)
      }
    }
  }

  async function download() {
    const signal = lifetime.current?.signal
    if (!material || !signal || signal.aborted || downloading) return
    const requestSession = sessionVersion.current
    setDownloading(true)
    setError('')
    try {
      const file = await getExerciseMaterialFile(subjectId, topicId, exerciseId, signal)
      if (signal.aborted) return
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = material.nombre
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (failure) {
      if (signal.aborted || (isAuthorizationError(failure) && requestSession !== sessionVersion.current)) return
      setError(failure instanceof ApiError ? failure : 'La descarga se ha interrumpido.')
    } finally {
      if (!signal.aborted) setDownloading(false)
    }
  }

  function clearFieldError(field: 'file' | 'reference') {
    if (invalidField === field) {
      setInvalidField(null)
      setError('')
    }
  }

  const formDisabled = saving || loadState !== 'ready'

  return <section className="create-panel exercise-material" id="exercise-material" aria-labelledby="material-heading">
    <h2 id="material-heading">Material adjunto</h2>
    <div role="status" className="form-description">
      {loadState === 'loading' ? 'Cargando el material…' : saving && 'Guardando el adjunto…'}
    </div>
    {loadState === 'error' && <div className="create-error">
      <p role="alert">{loadError}</p>
      <button type="button" className="text-button" onClick={() => {
        if (lifetime.current) void load(lifetime.current.signal)
      }}>Reintentar consulta</button>
    </div>}
    {loadState === 'ready' && material && <>
      <dl className="material-details">
        <dt>Archivo</dt>
        <dd id="material-name">{material.nombre}</dd>
        <dt>Referencia</dt>
        <dd id="material-saved-reference">{material.referencia}</dd>
      </dl>
      <button type="button" id="download-material" className="text-button" ref={downloadButton}
        aria-disabled={downloading} onClick={() => void download()}>
        {downloading ? 'Descargando…' : 'Descargar archivo'}
      </button>
    </>}
    {material === null && <form aria-labelledby="material-heading" hidden={loadState === 'error'} onSubmit={submit}>
      <label htmlFor="material-file">Archivo</label>
      <input id="material-file" name="archivo" type="file" required disabled={formDisabled}
        aria-invalid={invalidField === 'file' || undefined}
        aria-describedby={invalidField === 'file' ? 'material-hint material-error' : 'material-hint'}
        onChange={() => clearFieldError('file')} />
      <p className="field-hint" id="material-hint">Hasta 10 MiB.</p>
      <label htmlFor="material-reference">Referencia descriptiva</label>
      <input id="material-reference" name="referencia" type="text" required disabled={formDisabled}
        aria-invalid={invalidField === 'reference' || undefined}
        aria-describedby={invalidField === 'reference' ? 'material-error' : undefined}
        onChange={() => clearFieldError('reference')} />
      <button id="attach-material" type="submit" className="primary-button" disabled={formDisabled}>Adjuntar archivo</button>
    </form>}
    <div id="material-error" role="alert" className={error ? 'create-error' : undefined}>{error instanceof ApiError ? error.message : error}</div>
  </section>
}
