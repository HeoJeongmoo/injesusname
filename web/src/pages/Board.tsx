import type { ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { errorText } from '../lib/api'
import { useGet } from '../lib/hooks'
import NotFound from './NotFound'

const day = (s: string) => new Date(s).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' })

function Shell({ eyebrow, title, children }: { eyebrow: string; title: string; children: ReactNode }) {
  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-16 md:pt-24 pb-10 border-b border-line">
        <p className="micro text-ash">{eyebrow}</p>
        <h1 className="mt-3 text-7xl md:text-[9vw] leading-[0.85]">{title}</h1>
      </div>
      <div className="px-5 md:px-8 py-10">{children}</div>
    </section>
  )
}

/* ───────────── 공지사항 ───────────── */
interface Notice {
  id: number
  title: string
  pinned: boolean
  createdAt: string
  body?: string
}

export function NoticeList() {
  const { data, loading, error } = useGet<{ notices: Notice[] }>('/notices')
  const list = data?.notices ?? []
  return (
    <Shell eyebrow="Notice" title="NOTICE">
      {loading && !data ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : error ? (
        <p className="text-signal text-sm">{errorText(error)}</p>
      ) : !list.length ? (
        <p className="text-ash text-sm">등록된 공지가 없어요.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line max-w-4xl">
          {list.map((n) => (
            <li key={n.id}>
              <Link to={`/notice/${n.id}`} className="py-5 flex items-center gap-4 group">
                {n.pinned ? <span className="micro text-signal w-12 shrink-0">● 중요</span> : <span className="micro text-ash w-12 shrink-0">{String(n.id).padStart(3, '0')}</span>}
                <span className="flex-1 min-w-0 truncate group-hover:underline">{n.title}</span>
                <span className="micro text-ash shrink-0">{day(n.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  )
}

export function NoticeDetail() {
  const { id } = useParams()
  const { data, loading, error } = useGet<{ notice: Notice }>(`/notices/${Number(id)}`)
  if (error) return <NotFound />
  const n = data?.notice
  return (
    <Shell eyebrow="Notice" title="NOTICE">
      {loading || !n ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : (
        <article className="max-w-3xl">
          <p className="micro text-ash">{day(n.createdAt)}</p>
          <h2 className="text-3xl md:text-4xl mt-3 leading-tight normal-case">{n.title}</h2>
          <div className="mt-8 pt-8 border-t border-line text-bone/85 leading-[1.9] whitespace-pre-line">{n.body}</div>
          <Link to="/notice" className="btn btn-ghost mt-12">
            목록으로
          </Link>
        </article>
      )}
    </Shell>
  )
}

/* ───────────── 이벤트 ───────────── */
interface Ev {
  id: number
  title: string
  summary: string
  image: string
  link: string
  startsAt: string | null
  endsAt: string | null
  state: 'upcoming' | 'live' | 'ended'
  body?: string
}
const STATE: Record<Ev['state'], [string, string]> = {
  live: ['진행중', 'text-signal'],
  upcoming: ['오픈 예정', 'text-amber-300'],
  ended: ['종료', 'text-ash'],
}
const period = (e: Ev) => (e.startsAt || e.endsAt ? `${e.startsAt ? day(e.startsAt) : ''} – ${e.endsAt ? day(e.endsAt) : '상시'}` : '상시')

export function EventList() {
  const { data, loading, error } = useGet<{ events: Ev[] }>('/events')
  const list = data?.events ?? []
  return (
    <Shell eyebrow="Events" title="EVENTS">
      {loading && !data ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : error ? (
        <p className="text-signal text-sm">{errorText(error)}</p>
      ) : !list.length ? (
        <p className="text-ash text-sm">진행 중인 이벤트가 없어요.</p>
      ) : (
        <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-px bg-line border border-line">
          {list.map((e) => (
            <li key={e.id} className={`bg-ink ${e.state === 'ended' ? 'opacity-50' : ''}`}>
              <Link to={`/events/${e.id}`} className="block group">
                <div className="aspect-[4/3] bg-ink-2 overflow-hidden">
                  {e.image ? (
                    <img src={e.image} alt="" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center font-display text-4xl text-outline">EVENT</div>
                  )}
                </div>
                <div className="p-5">
                  <p className={`micro ${STATE[e.state][1]}`}>● {STATE[e.state][0]}</p>
                  <p className="font-display text-2xl uppercase mt-2 leading-tight">{e.title}</p>
                  {e.summary && <p className="text-sm text-bone/75 mt-2">{e.summary}</p>}
                  <p className="micro text-ash mt-4">{period(e)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  )
}

export function EventDetail() {
  const { id } = useParams()
  const { data, loading, error } = useGet<{ event: Ev }>(`/events/${Number(id)}`)
  if (error) return <NotFound />
  const e = data?.event
  return (
    <Shell eyebrow="Events" title="EVENTS">
      {loading || !e ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : (
        <article className="max-w-3xl">
          <p className={`micro ${STATE[e.state][1]}`}>
            ● {STATE[e.state][0]} <span className="text-ash ml-2">{period(e)}</span>
          </p>
          <h2 className="text-4xl md:text-5xl mt-3 leading-tight">{e.title}</h2>
          {e.summary && <p className="text-bone/80 mt-3">{e.summary}</p>}
          {e.image && <img src={e.image} alt="" className="w-full mt-8" />}
          {e.body && <div className="mt-8 text-bone/85 leading-[1.9] whitespace-pre-line">{e.body}</div>}
          <div className="flex flex-wrap gap-3 mt-12">
            {e.link && e.state !== 'ended' &&
              (e.link.startsWith('/') ? (
                <Link to={e.link} className="btn btn-solid">
                  이벤트 참여하기
                </Link>
              ) : (
                <a href={e.link} target="_blank" rel="noreferrer" className="btn btn-solid">
                  이벤트 참여하기
                </a>
              ))}
            <Link to="/events" className="btn btn-ghost">
              목록으로
            </Link>
          </div>
        </article>
      )}
    </Shell>
  )
}
