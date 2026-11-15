export interface Subject { id: number; nombre: string }

export class ApiError extends Error {
  constructor(message: string, readonly kind: 'field' | 'connection' | 'server') {
    super(message)
  }
}

const isSubject = (value: unknown): value is Subject => {
  if (!value || typeof value !== 'object') return false
  const subject = value as Subject
  return Number.isInteger(subject.id) && typeof subject.nombre === 'string'
}

async function request(method: 'GET' | 'POST', body?: string, signal?: AbortSignal): Promise<unknown> {
  const timedSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(12_000)])
    : AbortSignal.timeout(12_000)
  let response: Response
  try {
    response = await fetch('/api/asignaturas', {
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
  if (!response.ok) {
    throw new ApiError('No hemos podido completar la petición. Comprueba que el backend está arrancado.', 'server')
  }
  try { return await response.json() }
  catch { throw new ApiError('La respuesta no es válida. Vuelve a cargar tus asignaturas.', 'server') }
}

export async function listSubjects(signal: AbortSignal): Promise<Subject[]> {
  const value = await request('GET', undefined, signal)
  if (!Array.isArray(value) || !value.every(isSubject)) {
    throw new ApiError('No hemos podido leer las asignaturas. Vuelve a intentarlo.', 'server')
  }
  return value
}

export async function createSubject(nombre: string): Promise<Subject> {
  const value = await request('POST', JSON.stringify({ nombre }))
  if (!isSubject(value)) throw new ApiError('No hemos podido confirmar el guardado.', 'server')
  return value
}
