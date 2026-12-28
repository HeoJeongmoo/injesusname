import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { api } from '../lib/api'

export interface Banner {
  id: number
  text: string
  link: string
  tone: 'signal' | 'bone' | 'ink'
}
export interface Popup {
  id: number
  title: string
  body: string
  image: string
  link: string
  pages: 'home' | 'all'
}

 
export const BAR_H = 32
const TONE: Record<Banner['tone'], string> = {
  signal: 'bg-signal text-bone',
  bone: 'bg-bone text-ink',
  ink: 'bg-ink-3 text-bone border-b border-line',
}

/** 관리자 > 띠배너·팝업 에서 켠 것들을 한 번 불러와요 */
// eslint-disable-next-line react-refresh/only-export-components
export function useSiteChrome() {
  const [data, setData] = useState<{ banners: Banner[]; popups: Popup[] }>({ banners: [], popups: [] })
  useEffect(() => {
    api<{ banners: Banner[]; popups: Popup[] }>('/site')
      .then(setData)
      .catch(() => {})
  }, [])
  return data
}

const Wrap = ({ link, className, children }: { link: string; className?: string; children: React.ReactNode }) =>
  !link ? (
    <span className={className}>{children}</span>
  ) : link.startsWith('/') ? (
    <Link to={link} className={className}>
      {children}
    </Link>
  ) : (
    <a href={link} target="_blank" rel="noreferrer" className={className}>
      {children}
    </a>
  )

/** 맨 위 띠배너 — 여러 개면 4초마다 바뀌어요. 닫으면 이번 방문 동안 숨겨요. */
export function TopBanner({ banners, onClose }: { banners: Banner[]; onClose: () => void }) {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (banners.length < 2) return
    const t = setInterval(() => setI((x) => (x + 1) % banners.length), 4000)
    return () => clearInterval(t)
  }, [banners.length])
  const b = banners[i % banners.length]
  if (!b) return null
  return (
    <div className={`fixed inset-x-0 top-0 z-[55] flex items-center justify-center px-10 ${TONE[b.tone]}`} style={{ height: BAR_H }}>
      <AnimatePresence mode="wait">
        <motion.div key={b.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
          <Wrap link={b.link} className="text-[12px] tracking-wide truncate block hover:opacity-80">
            {b.text}
            {b.link && <span className="ml-2">→</span>}
          </Wrap>
        </motion.div>
      </AnimatePresence>
      <button onClick={onClose} aria-label="띠배너 닫기" className="absolute right-3 top-1/2 -translate-y-1/2 text-[14px] opacity-70 hover:opacity-100 px-1">
        ×
      </button>
    </div>
  )
}

const HIDE_KEY = 'ijn_popup_hide'
const todayKey = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
function hiddenToday(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(HIDE_KEY) || '{}')
  } catch {
    return {}
  }
}

/** 팝업 — 홈(또는 모든 페이지)에서 보여 주고 "오늘 하루 보지 않기"를 지원해요 */
export function Popups({ popups }: { popups: Popup[] }) {
  const { pathname } = useLocation()
  const [closed, setClosed] = useState<number[]>([])
  const [hidden, setHidden] = useState(hiddenToday)
  const [ready, setReady] = useState(false)

  // 첫 화면 인트로가 끝난 뒤에 띄워요
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 1800)
    return () => clearTimeout(t)
  }, [])

  const list = popups.filter((p) => (p.pages === 'all' || pathname === '/') && !closed.includes(p.id) && hidden[p.id] !== todayKey())
  if (!ready || !list.length || pathname.startsWith('/admin')) return null

  const hideToday = (id: number) => {
    const next = { ...hidden, [id]: todayKey() }
    setHidden(next)
    try {
      localStorage.setItem(HIDE_KEY, JSON.stringify(next))
    } catch {
      /* 저장 불가 */
    }
  }

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="flex flex-wrap justify-center gap-4">
        {list.map((p) => (
          <motion.div
            key={p.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-[min(92vw,380px)] bg-ink-2 border border-line flex flex-col"
          >
            <Wrap link={p.link} className="block">
              {p.image && <img src={p.image} alt={p.title} className="w-full aspect-[4/5] object-cover" />}
              {(p.body || !p.image) && (
                <div className="p-5">
                  <p className="font-display text-2xl uppercase leading-tight">{p.title}</p>
                  {p.body && <p className="text-sm text-bone/80 mt-3 whitespace-pre-line leading-relaxed">{p.body}</p>}
                </div>
              )}
            </Wrap>
            <div className="grid grid-cols-2 border-t border-line text-[12px]">
              <button onClick={() => hideToday(p.id)} className="h-11 text-ash hover:text-bone border-r border-line">
                오늘 하루 보지 않기
              </button>
              <button onClick={() => setClosed((c) => [...c, p.id])} className="h-11 hover:bg-ink-3">
                닫기
              </button>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  )
}
