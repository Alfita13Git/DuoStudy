import { useEffect, useRef } from 'react'
import { AppShell } from './AppShell'
import { SproutBook } from './icons'

type ProblemKind = 'invalid-address' | 'missing-subject' | 'missing-topic' | 'missing-exercise'

const problems: Record<ProblemKind, { title: string; description: string }> = {
  'invalid-address': {
    title: 'Dirección inválida',
    description: 'Esta dirección no corresponde a una página de DuoStudy. Vuelve a tu colección para elegir una asignatura.',
  },
  'missing-subject': {
    title: 'Asignatura no encontrada',
    description: 'No existe una asignatura en esta dirección. Puedes volver a tu colección y abrir otra.',
  },
  'missing-topic': {
    title: 'Tema no encontrado',
    description: 'Este tema no está disponible en la asignatura indicada.',
  },
  'missing-exercise': {
    title: 'Ejercicio no encontrado',
    description: 'Este ejercicio no está disponible en el tema indicado.',
  },
}

export function RouteProblemPage({
  kind,
  backHref = '#asignaturas',
  backLabel = 'Volver a asignaturas',
}: { kind: ProblemKind; backHref?: string; backLabel?: string }) {
  const heading = useRef<HTMLHeadingElement>(null)
  const { title, description } = problems[kind]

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
        <p>{description}</p>
        <a className="primary-button" href={backHref}>{backLabel}</a>
      </div>
    </main>
  </AppShell>
}
