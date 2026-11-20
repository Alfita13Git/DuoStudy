import type { ReactNode } from 'react'
import { BookIcon } from './icons'

export function AppShell({ children }: { children: ReactNode }) {
  return <div className="app-shell">
    <header className="topbar">
      <div className="topbar-inner">
      <a className="brand" href="#asignaturas" aria-label="DuoStudy, mis asignaturas"><span className="brand-symbol"><BookIcon /></span><span>duostudy<span className="brand-dot">.</span></span></a>
      <div className="topbar-actions"><nav aria-label="Navegación principal"><a className="nav-item" href="#asignaturas" aria-label="Mis asignaturas">Mis asignaturas</a></nav></div>
      </div>
    </header>
    {children}
  </div>
}
