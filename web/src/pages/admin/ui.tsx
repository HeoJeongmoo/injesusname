import type { ReactNode } from 'react'

export function Stat({ label, value, sub, tone }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'warn' | 'bad' }) {
  return (
    <div className="bg-ink p-5 h-full">
      <p className="micro text-ash">{label}</p>
      <p className={`font-display text-4xl md:text-5xl mt-3 leading-none ${tone === 'bad' ? 'text-signal' : tone === 'warn' ? 'text-amber-300' : ''}`}>{value}</p>
      {sub && <p className="text-[12px] text-ash mt-2">{sub}</p>}
    </div>
  )
}

export function Panel({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border border-line">
      <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-line">
        <h3 className="micro text-bone">{title}</h3>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  )
}
