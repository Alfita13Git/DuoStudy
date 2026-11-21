export interface Subject { id: number; nombre: string }
export interface Topic { id: number; asignatura_id: number; nombre: string }
export interface ExerciseSummary { id: number; tema_id: number; titulo: string }
export interface Exercise extends ExerciseSummary { enunciado: string }
export type ExerciseFields = Pick<Exercise, 'titulo' | 'enunciado'>
export interface ExerciseAnswer { borrador: string | null; confirmada: string | null; revision: number }
export interface ExerciseTimer { acumulado_ms: number; revision: number }
export type DomainRating = 'lo_domino' | 'aun_no_lo_domino'
export interface ExerciseProgress {
  completado: boolean
  dominio: DomainRating | null
  procedencia: 'autoevaluacion' | null
}
export type AnswerTarget = 'borrador' | 'confirmada'

export class ApiError extends Error {
  constructor(
    message: string,
    readonly kind: 'field' | 'connection' | 'server' | 'not-found' | 'conflict',
    readonly fields: string[] = [],
  ) {
    super(message)
  }
}

function invalidBodyFields(payload: unknown): string[] {
  if (!payload || typeof payload !== 'object' || !('detail' in payload) || !Array.isArray(payload.detail)) return []
  return payload.detail.flatMap(issue => {
    const location = issue?.loc
    return Array.isArray(location) && location[0] === 'body' && typeof location[1] === 'string'
      ? [location[1]]
      : []
  })
}

const isSubject = (value: unknown): value is Subject => {
  if (!value || typeof value !== 'object') return false
  const subject = value as Subject
  return Number.isInteger(subject.id) && typeof subject.nombre === 'string'
}

async function request(
  path: string,
  method: 'GET' | 'POST' | 'PUT',
  body?: string,
  signal?: AbortSignal,
  keepalive = false,
): Promise<unknown> {
  const timedSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
    : AbortSignal.timeout(12_000)
  let response: Response
  try {
    response = await fetch(`/api/asignaturas${path}`, {
      method, signal: timedSignal, keepalive,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError('No podemos conectar con tu espacio de estudio.', 'connection')
  }
  if (response.status === 422) {
    const payload: unknown = await response.json().catch(() => null)
    const message = method === 'PUT' ? 'La respuesta contiene texto no válido.' :
      'Revisa el nombre: debe contener texto válido y no estar vacío.'
    throw new ApiError(message, 'field', invalidBodyFields(payload))
  }
  if (response.status === 404) {
    throw new ApiError('Esta asignatura no existe o ya no está disponible.', 'not-found')
  }
  if (response.status === 409) {
    throw new ApiError('La respuesta cambió desde la última consulta.', 'conflict')
  }
  if (!response.ok) {
    throw new ApiError('No hemos podido completar la petición. Comprueba que el backend está arrancado.', 'server')
  }
  try { return await response.json() }
  catch { throw new ApiError('La respuesta no es válida. Vuelve a cargar el listado.', 'server') }
}

export async function listSubjects(signal: AbortSignal): Promise<Subject[]> {
  const value = await request('', 'GET', undefined, signal)
  if (!Array.isArray(value) || !value.every(isSubject)) {
    throw new ApiError('No hemos podido leer las asignaturas. Vuelve a intentarlo.', 'server')
  }
  return value
}

export async function createSubject(nombre: string): Promise<Subject> {
  const value = await request('', 'POST', JSON.stringify({ nombre }))
  if (!isSubject(value)) throw new ApiError('No hemos podido confirmar el guardado.', 'server')
  return value
}

export async function getSubject(id: number, signal: AbortSignal): Promise<Subject> {
  const value = await request(`/${id}`, 'GET', undefined, signal)
  if (!isSubject(value) || value.id !== id) {
    throw new ApiError('No hemos podido leer esta asignatura. Vuelve a intentarlo.', 'server')
  }
  return value
}

function isTopic(value: unknown, subjectId: number): value is Topic {
  if (!value || typeof value !== 'object') return false
  const topic = value as Topic
  return Number.isInteger(topic.id) && topic.id > 0 &&
    topic.asignatura_id === subjectId && typeof topic.nombre === 'string'
}

export async function listTopics(subjectId: number, signal: AbortSignal): Promise<Topic[]> {
  const value = await request(`/${subjectId}/temas`, 'GET', undefined, signal)
  if (!Array.isArray(value) || !value.every(item => isTopic(item, subjectId))) {
    throw new ApiError('No hemos podido leer los temas de esta asignatura. Vuelve a intentarlo.', 'server')
  }
  return value
}

export async function createTopic(subjectId: number, nombre: string): Promise<Topic> {
  const value = await request(`/${subjectId}/temas`, 'POST', JSON.stringify({ nombre }))
  if (!isTopic(value, subjectId)) throw new ApiError('No hemos podido confirmar el guardado del tema.', 'server')
  return value
}

export async function getTopic(subjectId: number, topicId: number, signal: AbortSignal): Promise<Topic> {
  const value = await request('/' + subjectId + '/temas/' + topicId, 'GET', undefined, signal)
  if (!isTopic(value, subjectId) || value.id !== topicId) {
    throw new ApiError('No hemos podido leer este tema. Vuelve a intentarlo.', 'server')
  }
  return value
}

function exercisePath(subjectId: number, topicId: number): string {
  return '/' + subjectId + '/temas/' + topicId + '/ejercicios'
}

function isExerciseSummary(value: unknown, topicId: number): value is ExerciseSummary {
  if (!value || typeof value !== 'object') return false
  const exercise = value as ExerciseSummary
  return Number.isSafeInteger(exercise.id) && exercise.id > 0 &&
    exercise.tema_id === topicId && typeof exercise.titulo === 'string'
}

function isExercise(value: unknown, topicId: number): value is Exercise {
  return isExerciseSummary(value, topicId) && 'enunciado' in value && typeof value.enunciado === 'string'
}

export async function listExercises(subjectId: number, topicId: number, signal: AbortSignal): Promise<ExerciseSummary[]> {
  const value = await request(exercisePath(subjectId, topicId), 'GET', undefined, signal)
  if (!Array.isArray(value) || !value.every(item => isExerciseSummary(item, topicId))) {
    throw new ApiError('No hemos podido leer los ejercicios de este tema. Vuelve a intentarlo.', 'server')
  }
  return value
}

export async function createExercise(subjectId: number, topicId: number, fields: ExerciseFields): Promise<Exercise> {
  const value = await request(exercisePath(subjectId, topicId), 'POST', JSON.stringify(fields))
  if (!isExercise(value, topicId)) throw new ApiError('No hemos podido confirmar el guardado del ejercicio.', 'server')
  return value
}

export async function getExercise(subjectId: number, topicId: number, exerciseId: number, signal: AbortSignal): Promise<Exercise> {
  const value = await request(exercisePath(subjectId, topicId) + '/' + exerciseId, 'GET', undefined, signal)
  if (!isExercise(value, topicId) || value.id !== exerciseId) {
    throw new ApiError('No hemos podido leer este ejercicio. Vuelve a intentarlo.', 'server')
  }
  return value
}

function exerciseAnswerPath(subjectId: number, topicId: number, exerciseId: number): string {
  return `${exercisePath(subjectId, topicId)}/${exerciseId}/respuesta`
}

function parseExerciseAnswer(value: unknown): ExerciseAnswer {
  if (value && typeof value === 'object') {
    const answer = value as ExerciseAnswer
    if ((answer.borrador === null || typeof answer.borrador === 'string') &&
        (answer.confirmada === null || typeof answer.confirmada === 'string') &&
        Number.isSafeInteger(answer.revision) && answer.revision >= 0) {
      return answer
    }
  }
  throw new ApiError('La respuesta recibida no se puede interpretar.', 'server')
}

export async function getExerciseAnswer(subjectId: number, topicId: number, exerciseId: number, signal: AbortSignal): Promise<ExerciseAnswer> {
  const value = await request(exerciseAnswerPath(subjectId, topicId, exerciseId), 'GET', undefined, signal)
  return parseExerciseAnswer(value)
}

export async function putExerciseAnswer(
  subjectId: number,
  topicId: number,
  exerciseId: number,
  target: AnswerTarget,
  texto: string,
  revision: number,
): Promise<ExerciseAnswer> {
  const path = `${exerciseAnswerPath(subjectId, topicId, exerciseId)}/${target}`
  const value = await request(path, 'PUT', JSON.stringify({ texto, revision }))
  return parseExerciseAnswer(value)
}

function timerPath(subjectId: number, topicId: number, exerciseId: number): string {
  return `${exercisePath(subjectId, topicId)}/${exerciseId}/cronometro`
}

function parseExerciseTimer(value: unknown): ExerciseTimer {
  if (value && typeof value === 'object') {
    const timer = value as ExerciseTimer
    if (Number.isSafeInteger(timer.acumulado_ms) && timer.acumulado_ms >= 0 &&
        Number.isSafeInteger(timer.revision) && timer.revision >= 0) {
      return timer
    }
  }
  throw new ApiError('No hemos podido leer el tiempo de la sesión.', 'server')
}

export async function getExerciseTimer(
  subjectId: number, topicId: number, exerciseId: number, signal: AbortSignal,
): Promise<ExerciseTimer> {
  return parseExerciseTimer(await request(timerPath(subjectId, topicId, exerciseId), 'GET', undefined, signal))
}

export async function putExerciseTimer(
  subjectId: number, topicId: number, exerciseId: number, snapshot: ExerciseTimer,
): Promise<ExerciseTimer> {
  const value = await request(timerPath(subjectId, topicId, exerciseId), 'PUT', JSON.stringify(snapshot), undefined, true)
  return parseExerciseTimer(value)
}

function progressPath(subjectId: number, topicId: number, exerciseId: number): string {
  return `${exercisePath(subjectId, topicId)}/${exerciseId}/progreso`
}

function parseExerciseProgress(value: unknown): ExerciseProgress {
  if (value && typeof value === 'object') {
    const progress = value as ExerciseProgress
    const validRating = progress.dominio === null
      ? progress.procedencia === null
      : (progress.dominio === 'lo_domino' || progress.dominio === 'aun_no_lo_domino') &&
        progress.procedencia === 'autoevaluacion'
    if (typeof progress.completado === 'boolean' && validRating) return progress
  }
  throw new ApiError('No hemos podido leer el progreso del ejercicio.', 'server')
}

export async function getExerciseProgress(
  subjectId: number, topicId: number, exerciseId: number, signal: AbortSignal,
): Promise<ExerciseProgress> {
  return parseExerciseProgress(await request(progressPath(subjectId, topicId, exerciseId), 'GET', undefined, signal))
}

export async function completeExercise(
  subjectId: number, topicId: number, exerciseId: number,
): Promise<ExerciseProgress> {
  return parseExerciseProgress(await request(progressPath(subjectId, topicId, exerciseId) + '/completado', 'PUT'))
}

export async function rateExercise(
  subjectId: number, topicId: number, exerciseId: number, dominio: DomainRating,
): Promise<ExerciseProgress> {
  const path = progressPath(subjectId, topicId, exerciseId) + '/autoevaluacion'
  return parseExerciseProgress(await request(path, 'PUT', JSON.stringify({ dominio })))
}
