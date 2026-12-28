import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

const DOCS = [
  ['/terms', '이용약관'],
  ['/privacy', '개인정보처리방침'],
  ['/returns', '배송·교환·반품'],
] as const

interface Heading {
  id: string
  text: string
}

/** 약관류 공용 레이아웃: 본문의 h2로 목차를 자동으로 만들고, 읽는 위치를 표시합니다 */
export default function LegalPage({
  title,
  updated,
  intro,
  children,
}: {
  title: string
  updated: string
  /** 제목 아래 요약 영역 (선택) */
  intro?: ReactNode
  children: ReactNode
}) {
  const { pathname } = useLocation()
  const articleRef = useRef<HTMLElement>(null)
  const [headings, setHeadings] = useState<Heading[]>([])
  const [active, setActive] = useState<string | null>(null)

  useEffect(() => {
    const el = articleRef.current
    if (!el) return
    const hs = [...el.querySelectorAll('h2')].map((h, i) => {
      h.id = h.id || `sec-${i + 1}`
      return { id: h.id, text: h.textContent ?? '' }
    })
    setHeadings(hs)

    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]) setActive(visible[0].target.id)
      },
      { rootMargin: '-80px 0px -65% 0px' },
    )
    el.querySelectorAll('h2').forEach((h) => io.observe(h))
    return () => io.disconnect()
  }, [pathname])

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-16 md:pt-24 pb-10 border-b border-line">
        <p className="micro text-ash">시행일 {updated}</p>
        <h1 className="mt-3 text-6xl md:text-8xl leading-[0.9]">{title}</h1>
        <nav className="mt-8 flex flex-wrap gap-2">
          {DOCS.map(([to, label]) => (
            <Link
              key={to}
              to={to}
              className={`px-4 py-2 rounded-full border text-[13px] transition-colors ${
                pathname === to ? 'border-bone bg-bone text-ink' : 'border-line text-ash hover:text-bone hover:border-bone/50'
              }`}
            >
              {label}
            </Link>
          ))}
        </nav>
      </div>

      {intro && <div className="px-5 md:px-8 pt-10">{intro}</div>}

      <div className="px-5 md:px-8 py-12 grid lg:grid-cols-[240px_minmax(0,760px)] gap-12">
        {/* 목차 */}
        <aside className="hidden lg:block">
          <div className="sticky top-head-gap">
            <p className="micro text-ash mb-4">목차</p>
            <ol className="space-y-1 border-l border-line">
              {headings.map((h) => (
                <li key={h.id}>
                  <a
                    href={`#${h.id}`}
                    onClick={(e) => {
                      e.preventDefault()
                      document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                    }}
                    className={`block -ml-px pl-4 py-1.5 text-[13px] leading-snug border-l transition-colors ${
                      active === h.id ? 'border-bone text-bone' : 'border-transparent text-ash hover:text-bone'
                    }`}
                  >
                    {h.text}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        </aside>

        <article ref={articleRef} className="legal">
          {children}
        </article>
      </div>
    </section>
  )
}
