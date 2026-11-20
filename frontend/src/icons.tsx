export function BookIcon({ className = '' }: { className?: string }) {
  return <svg className={className} viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 7c5-2 8-1 12 1 4-2 7-3 12-1v20c-5-2-8-1-12 1-4-2-7-3-12-1V7Z" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round"/><path d="M16 8v20M8 12l4 1M20 13l4-1" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/></svg>
}

export function SproutBook() {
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
