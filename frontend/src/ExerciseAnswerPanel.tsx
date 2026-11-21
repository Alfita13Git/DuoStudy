import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError, getExerciseAnswer, putExerciseAnswer } from './api'
import type { AnswerTarget, ExerciseAnswer } from './api'

type AnswerPanelProps = { subjectId: number; topicId: number; exerciseId: number }
type Write = { target: AnswerTarget; text: string }
type Phase = 'idle' | 'drafting' | 'confirming' | 'checking' | 'error' | 'review'

// An editor revisited while its predecessor drains waits for the durable copy.
const writesByExercise = new Map<string, Promise<void>>()

function draftStatusText(phase: Phase, answer: ExerciseAnswer): string {
  switch (phase) {
    case 'drafting': return 'Actualizando la copia del borrador…'
    case 'confirming': return 'Confirmando respuesta…'
    case 'checking': return 'Consultando el estado guardado…'
    case 'error': return 'Tu edición permanece en este editor.'
    case 'review': return 'Puedes guardar tu edición como borrador o confirmar la respuesta.'
    case 'idle': return answer.borrador === null ? 'El borrador se actualiza al editar.' : 'Borrador recuperable.'
  }
}

export function ExerciseAnswerPanel({ subjectId, topicId, exerciseId }: AnswerPanelProps) {
  const [answer, setAnswer] = useState<ExerciseAnswer | null>(null)
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<Phase>('checking')
  const [errorMessage, setErrorMessage] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const currentAnswer = useRef<ExerciseAnswer | null>(null)
  const nextWrite = useRef<Write | null>(null)
  const confirming = useRef(false)
  const mounted = useRef(false)
  const readController = useRef<AbortController | null>(null)
  const key = `${subjectId}/${topicId}/${exerciseId}`

  const readAnswer = useCallback(async (localText?: string) => {
    readController.current?.abort()
    const controller = new AbortController()
    readController.current = controller
    setPhase('checking')
    setErrorMessage('')
    try {
      await writesByExercise.get(key)
      if (controller.signal.aborted) return
      const loaded = await getExerciseAnswer(subjectId, topicId, exerciseId, controller.signal)
      if (controller.signal.aborted) return
      currentAnswer.current = loaded
      setAnswer(loaded)
      const recovered = loaded.borrador ?? loaded.confirmada ?? ''
      setText(localText ?? recovered)
      setPhase(localText !== undefined && localText !== recovered ? 'review' : 'idle')
    } catch {
      if (controller.signal.aborted) return
      setErrorMessage('No se pudo consultar el estado guardado.')
      setPhase('error')
    }
  }, [key, subjectId, topicId, exerciseId])

  useEffect(() => {
    mounted.current = true
    void readAnswer()
    return () => {
      mounted.current = false
      readController.current?.abort()
    }
  }, [readAnswer])

  async function drainWrites() {
    while (nextWrite.current && currentAnswer.current) {
      const write = nextWrite.current
      nextWrite.current = null
      try {
        const updated = await putExerciseAnswer(
          subjectId, topicId, exerciseId, write.target, write.text, currentAnswer.current.revision,
        )
        currentAnswer.current = updated
        if (mounted.current) {
          setAnswer(updated)
          if (write.target === 'confirmada') setConfirmation('Respuesta confirmada.')
        }
      } catch (error) {
        nextWrite.current = null
        confirming.current = false
        if (mounted.current) {
          setErrorMessage(error instanceof ApiError && error.kind === 'conflict'
            ? 'La respuesta cambió desde la última consulta. Revisa el estado guardado.'
            : 'No se pudo confirmar el resultado del guardado. Consulta el estado guardado.')
          setPhase('error')
        }
        return
      }
    }
    confirming.current = false
    if (mounted.current) setPhase('idle')
  }

  function enqueueWrite(target: AnswerTarget, value: string) {
    nextWrite.current = { target, text: value }
    setErrorMessage('')
    setPhase(target === 'confirmada' ? 'confirming' : 'drafting')
    if (writesByExercise.has(key)) return
    const task = drainWrites()
    writesByExercise.set(key, task)
    void task.finally(() => writesByExercise.delete(key))
  }

  function changeText(value: string) {
    if (confirming.current || phase === 'checking') return
    setText(value)
    setConfirmation('')
    if (phase === 'error' || phase === 'review') return
    enqueueWrite('borrador', value)
  }

  const canSave = answer !== null && phase !== 'confirming' && phase !== 'checking' &&
    phase !== 'error' && (text !== (answer.confirmada ?? '') || answer.borrador !== null || phase === 'drafting')

  function confirmAnswer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSave || confirming.current) return
    confirming.current = true
    enqueueWrite('confirmada', text)
  }

  return <>
    {answer?.confirmada != null && <section className="create-panel confirmed-answer-panel" aria-labelledby="confirmed-answer-heading">
      <h2 id="confirmed-answer-heading">Respuesta confirmada</h2>
      <p id="confirmed-answer" className="exercise-statement">{answer.confirmada}</p>
    </section>}
    <section className="create-panel draft-panel" aria-labelledby="draft-heading">
      <h2 id="draft-heading">Borrador de respuesta</h2>
      {answer && <>
        <p id="answer-draft-help" className="form-description">La copia del borrador se guarda automáticamente. Pulsa Guardar para confirmar la respuesta.</p>
        <form onSubmit={confirmAnswer}>
          <label htmlFor="answer-draft">Tu respuesta</label>
          <textarea
            id="answer-draft"
            rows={6}
            autoComplete="off"
            aria-describedby="answer-draft-help draft-status"
            value={text}
            readOnly={phase === 'confirming' || phase === 'checking'}
            onChange={event => changeText(event.target.value)}
          />
          <p id="draft-status" className="field-hint">{draftStatusText(phase, answer)}</p>
          <button id="save-answer" type="submit" className="primary-button" disabled={!canSave}>Guardar</button>
          {phase === 'review' && <button type="button" className="text-button" onClick={() => enqueueWrite('borrador', text)}>
            Guardar copia del borrador
          </button>}
        </form>
      </>}
      {!answer && phase === 'checking' && <p className="form-description">Cargando la respuesta…</p>}
      {errorMessage && <p className="field-error" role="alert">{errorMessage}</p>}
      {phase === 'error' && <button type="button" className="text-button" onClick={() => void readAnswer(answer ? text : undefined)}>
        Consultar estado guardado
      </button>}
      <p className="sr-only" role="status">{confirmation}</p>
    </section>
  </>
}
