import { useEffect, useRef } from 'react'
import { AppShell } from './AppShell'
import { SproutBook } from './icons'

export function RouteProblemPage({ kind }: { kind: 'invalid-address' | 'missing-subject' }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const title = kind === 'invalid-address' ? 'Dirección inválida' : 'Asignatura no encontrada'

  useEffect(() => {
    document.title = `${title} · DuoStudy`
    heading.current?.focus()
  }, [title])

  return <AppShell>
    <main className="topics-page">
      <p className="eyebrow">NO PODEMOS ABRIR ESTA PÁGINA</p>
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      <div className="empty-state route-problem-card">
        <SproutBook />
        <p>{kind === 'invalid-address'
          ? 'Esta dirección no corresponde a una asignatura válida. Vuelve a tu colección para elegir una.'
          : 'No existe una asignatura en esta dirección. Puedes volver a tu colección y abrir otra.'}</p>
        <a className="primary-button" href="#asignaturas">Volver a asignaturas</a>
      </div>
    </main>
  </AppShell>
}
