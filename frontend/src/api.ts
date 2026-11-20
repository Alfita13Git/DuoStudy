export interface Subject { id: number; nombre: string }
export interface Topic { id: number; asignatura_id: number; nombre: string }

export class ApiError extends Error {
  constructor(message: string, readonly kind: 'field' | 'connection' | 'server' | 'not-found') {
    super(message)
  }
}

const isSubject = (value: unknown): value is Subject => {
  if (!value || typeof value !== 'object') return false
  const subject = value as Subject
  return Number.isInteger(subject.id) && typeof subject.nombre === 'string'
}

async function request(path: string, method: 'GET' | 'POST', body?: string, signal?: AbortSignal): Promise<unknown> {
  const timedSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
    : AbortSignal.timeout(12_000)
  let response: Response
  try {
    response = await fetch(`/api/asignaturas${path}`, {
      method, signal: timedSignal,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ApiError('No podemos conectar con tu espacio de estudio.', 'connection')
  }
  if (response.status === 422) {
    throw new ApiError('Revisa el nombre: debe contener texto válido y no estar vacío.', 'field')
  }
  if (response.status === 404) {
    throw new ApiError('Esta asignatura no existe o ya no está disponible.', 'not-found')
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
