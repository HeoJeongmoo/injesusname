import { useState } from 'react'
import { api, qs } from '../../lib/api'
import { useGet } from '../../lib/hooks'
import { fmtDate, won } from '../../lib/format'
import { CrudTab, period, type Field } from './Crud'
import { errMsg, input } from './utils'

const on = (active: unknown) => (active ? <span className="micro text-signal">● 켜짐</span> : <span className="micro text-ash">○ 꺼짐</span>)
const DATES: Field[] = [
  { key: 'startsAt', label: '시작 (비우면 바로)', type: 'datetime' },
  { key: 'endsAt', label: '종료 (비우면 계속)', type: 'datetime' },
]

/* ───────────── 쿠폰 ───────────── */
interface Coupon {
  id: number
  code: string
  name: string
  kind: 'percent' | 'amount'
  value: number
  minOrder: number
  maxDiscount: number | null
  startsAt: string | null
  endsAt: string | null
  usageLimit: number | null
  perUser: number
  active: boolean
  used: number
  [k: string]: unknown
}

export function CouponsTab() {
  return (
    <CrudTab<Coupon>
      path="coupons"
      listKey="coupons"
      addLabel="쿠폰 만들기"
      hint="손님이 결제 화면에서 코드를 입력해 써요. 인스타그램·알림 메일로 코드를 알려 주세요."
      confirmDelete="이 쿠폰을 지울까요? 이미 쓰인 쿠폰은 지우지 않고 '사용 안 함'으로 바뀌어요."
      blank={{ code: '', name: '', kind: 'percent', value: 10, minOrder: 0, maxDiscount: '', usageLimit: '', perUser: 1, active: true }}
      fields={[
        { key: 'code', label: '코드 (영문·숫자)', type: 'text', placeholder: 'WELCOME10' },
        { key: 'name', label: '이름 (손님에게 보여요)', type: 'text', placeholder: '첫 구매 10% 할인' },
        { key: 'kind', label: '할인 방식', type: 'select', options: [['percent', '% 할인'], ['amount', '원 할인']] },
        { key: 'value', label: '할인 값 (% 또는 원)', type: 'number' },
        { key: 'minOrder', label: '최소 상품 금액 (원)', type: 'number', placeholder: '0' },
        { key: 'maxDiscount', label: '최대 할인 (원, % 쿠폰)', type: 'number', placeholder: '제한 없음' },
        { key: 'usageLimit', label: '선착순 수량', type: 'number', placeholder: '무제한' },
        { key: 'perUser', label: '1인당 사용 횟수', type: 'number', placeholder: '1' },
        ...DATES,
        { key: 'active', label: '사용', type: 'check' },
      ]}
      row={(c) => (
        <div className="grid grid-cols-[1fr_auto] md:grid-cols-[150px_1fr_160px_150px_70px] gap-x-4 gap-y-1 items-center text-sm">
          <span className="font-mono text-bone">{c.code}</span>
          <span className="truncate">
            {c.name} <span className="text-ash">· {c.kind === 'percent' ? `${c.value}%` : won(c.value)}
            {c.minOrder ? ` · ${won(c.minOrder)} 이상` : ''}</span>
          </span>
          <span className="micro text-ash">{period(c)}</span>
          <span className="micro text-ash">
            사용 {c.used}
            {c.usageLimit ? ` / ${c.usageLimit}` : ''}
          </span>
          {on(c.active)}
        </div>
      )}
    />
  )
}

/* ───────────── 포인트 ───────────── */
const REASON: Record<string, string> = { earn: '구매 적립', use: '사용', refund: '사용 취소', revoke: '적립 회수', review: '후기 적립', admin: '관리자' }

export function PointsTab() {
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const { data, loading, reload } = useGet<{
    users: { id: number; name: string; email: string; account: string; balance: number }[]
    recent: { id: number; userName: string; change: number; reason: string; memo: string; orderNo: string; createdBy: string; createdAt: string }[]
  }>('/admin/points' + qs({ q: search }))
  const [pick, setPick] = useState<{ id: number; name: string } | null>(null)
  const [amount, setAmount] = useState('')
  const [memo, setMemo] = useState('')
  const [msg, setMsg] = useState<string | null>(null)

  const adjust = async (sign: 1 | -1) => {
    if (!pick) return
    setMsg(null)
    try {
      const r = await api<{ balance: number }>('/admin/points/adjust', { method: 'POST', body: { userId: pick.id, change: sign * Number(amount), memo } })
      setMsg(`${pick.name}님 잔액 ${r.balance.toLocaleString('ko-KR')}P`)
      setAmount('')
      setMemo('')
      reload()
    } catch (e) {
      setMsg(errMsg(e))
    }
  }

  return (
    <div className="grid lg:grid-cols-[1fr_1.2fr] gap-10 max-w-6xl">
      <div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setSearch(q.trim())
          }}
          className="flex gap-2 mb-4"
        >
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름 · 아이디 · 이메일 · 연락처" className={`${input} flex-1`} />
          <button className="btn btn-ghost h-9! px-4!">검색</button>
        </form>
        {loading && !data ? (
          <p className="text-ash text-sm">불러오는 중…</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line max-h-[420px] overflow-y-auto">
            {data?.users.map((u) => (
              <li key={u.id}>
                <button onClick={() => (setPick({ id: u.id, name: u.name || u.account }), setMsg(null))} className={`w-full text-left py-3 px-2 flex items-center gap-3 text-sm ${pick?.id === u.id ? 'bg-ink-2' : ''}`}>
                  <span className="flex-1 min-w-0 truncate">
                    {u.name || '-'} <span className="text-ash">· {u.account}</span>
                  </span>
                  <span className="tabular-nums">{u.balance.toLocaleString('ko-KR')}P</span>
                </button>
              </li>
            ))}
            {!data?.users.length && <li className="py-6 text-ash text-sm">회원이 없어요.</li>}
          </ul>
        )}
        <div className="border border-line p-4 mt-4 space-y-3">
          <p className="micro text-bone">{pick ? `${pick.name}님 포인트 지급·차감` : '왼쪽 목록에서 회원을 고르세요'}</p>
          <div className="flex flex-wrap gap-2">
            <input inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d]/g, ''))} placeholder="포인트" className={`${input} w-28`} disabled={!pick} />
            <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="사유 (손님에게 보여요)" className={`${input} flex-1 min-w-[160px]`} disabled={!pick} />
          </div>
          <div className="flex gap-2">
            <button onClick={() => adjust(1)} disabled={!pick || !Number(amount) || !memo.trim()} className="btn btn-solid h-9! px-4!">
              + 지급
            </button>
            <button onClick={() => adjust(-1)} disabled={!pick || !Number(amount) || !memo.trim()} className="btn btn-ghost h-9! px-4!">
              − 차감
            </button>
          </div>
          {msg && <p className="text-[12px] text-ash">{msg}</p>}
        </div>
      </div>
      <div>
        <p className="micro text-bone mb-3">최근 포인트 내역</p>
        <ul className="divide-y divide-line border-y border-line text-[13px] max-h-[640px] overflow-y-auto">
          {data?.recent.map((l) => (
            <li key={l.id} className="py-2.5 flex items-center gap-3">
              <span className="micro text-ash w-28 shrink-0">{fmtDate(l.createdAt).slice(0, 13)}</span>
              <span className="flex-1 min-w-0 truncate">
                {l.userName} <span className="text-ash">· {REASON[l.reason] ?? l.reason}{l.memo && ` · ${l.memo}`}{l.orderNo && ` · ${l.orderNo}`}</span>
              </span>
              <span className={`tabular-nums ${l.change > 0 ? 'text-emerald-300' : 'text-signal'}`}>
                {l.change > 0 ? '+' : ''}
                {l.change.toLocaleString('ko-KR')}
              </span>
            </li>
          ))}
          {!data?.recent.length && <li className="py-6 text-ash">아직 내역이 없어요.</li>}
        </ul>
        <p className="text-[12px] text-ash mt-4 leading-relaxed">적립률·후기 적립·최소 사용 포인트는 설정 메뉴에서 바꿔요. 구매 적립은 주문을 ‘배송 완료’로 바꿀 때 한 번 들어가요.</p>
      </div>
    </div>
  )
}

/* ───────────── 이벤트 ───────────── */
export function EventsTab() {
  const STATE: Record<string, string> = { live: '● 진행중', upcoming: '○ 예정', ended: '종료' }
  return (
    <CrudTab<{ id: number; title: string; state: string; published: boolean; image: string; [k: string]: unknown }>
      path="events"
      addLabel="이벤트 만들기"
      hint="사이트의 /events 페이지에 보여요. 이미지는 가로형(4:3)이 잘 어울려요."
      blank={{ title: '', summary: '', body: '', image: '', link: '', published: true }}
      fields={[
        { key: 'title', label: '제목', type: 'text', wide: true },
        { key: 'summary', label: '한 줄 소개', type: 'text', wide: true },
        { key: 'image', label: '대표 이미지', type: 'image' },
        { key: 'link', label: '참여 링크 (선택)', type: 'link', placeholder: '/product/3' },
        ...DATES,
        { key: 'body', label: '내용', type: 'textarea', rows: 6 },
        { key: 'published', label: '사이트에 공개', type: 'check' },
      ]}
      row={(e) => (
        <div className="flex items-center gap-4 text-sm">
          <div className="w-14 h-10 bg-ink-2 shrink-0 overflow-hidden">{e.image && <img src={e.image} alt="" className="w-full h-full object-cover" />}</div>
          <span className="flex-1 min-w-0 truncate">{e.title}</span>
          <span className="micro text-ash hidden md:block">{period(e)}</span>
          <span className={`micro w-16 ${e.state === 'live' ? 'text-signal' : 'text-ash'}`}>{STATE[e.state]}</span>
          {!e.published && <span className="micro text-ash">비공개</span>}
        </div>
      )}
    />
  )
}

/* ───────────── 공지 ───────────── */
export function NoticesTab() {
  return (
    <CrudTab<{ id: number; title: string; pinned: boolean; published: boolean; createdAt: string; [k: string]: unknown }>
      path="notices"
      addLabel="공지 쓰기"
      hint="사이트의 /notice 페이지에 보여요. ‘중요’로 고정하면 맨 위에 올라가요."
      blank={{ title: '', body: '', pinned: false, published: true }}
      fields={[
        { key: 'title', label: '제목', type: 'text', wide: true },
        { key: 'pinned', label: '중요 (맨 위 고정)', type: 'check' },
        { key: 'published', label: '사이트에 공개', type: 'check' },
        { key: 'body', label: '내용', type: 'textarea', rows: 10 },
      ]}
      row={(n) => (
        <div className="flex items-center gap-4 text-sm">
          <span className={`micro w-12 ${n.pinned ? 'text-signal' : 'text-ash'}`}>{n.pinned ? '● 중요' : ''}</span>
          <span className="flex-1 min-w-0 truncate">{n.title}</span>
          {!n.published && <span className="micro text-ash">비공개</span>}
          <span className="micro text-ash">{fmtDate(n.createdAt).slice(0, 13)}</span>
        </div>
      )}
    />
  )
}

/* ───────────── 띠배너 ───────────── */
const TONE: Record<string, [string, string]> = {
  signal: ['빨강', 'bg-signal text-bone'],
  bone: ['흰색', 'bg-bone text-ink'],
  ink: ['검정', 'bg-ink-3 text-bone border border-line'],
}
export function BannersTab() {
  return (
    <CrudTab<{ id: number; text: string; tone: string; active: boolean; link: string; [k: string]: unknown }>
      path="banners"
      addLabel="띠배너 만들기"
      hint="사이트 맨 위 얇은 띠에 나와요. 여러 개 켜 두면 4초마다 바뀌어요. 손님이 닫으면 그 방문 동안 숨겨져요."
      blank={{ text: '', link: '', tone: 'signal', sort: 0, active: true }}
      fields={[
        { key: 'text', label: '문구', type: 'text', wide: true, placeholder: '첫 구매 10% 할인 — 코드 WELCOME10' },
        { key: 'link', label: '누르면 이동 (선택)', type: 'link', placeholder: '/shop' },
        { key: 'tone', label: '색', type: 'select', options: Object.entries(TONE).map(([k, [l]]) => [k, l]) },
        { key: 'sort', label: '순서 (작을수록 먼저)', type: 'number' },
        ...DATES,
        { key: 'active', label: '켜기', type: 'check' },
      ]}
      row={(b) => (
        <div className="flex items-center gap-4 text-sm">
          <span className={`flex-1 min-w-0 truncate text-[12px] text-center py-1.5 ${TONE[b.tone]?.[1] ?? ''}`}>{b.text}</span>
          <span className="micro text-ash hidden md:block w-40">{period(b)}</span>
          {on(b.active)}
        </div>
      )}
    />
  )
}

/* ───────────── 팝업 ───────────── */
export function PopupsTab() {
  return (
    <CrudTab<{ id: number; title: string; image: string; pages: string; active: boolean; [k: string]: unknown }>
      path="popups"
      addLabel="팝업 만들기"
      hint="동시에 최대 3개까지 나와요. 손님은 ‘오늘 하루 보지 않기’를 누를 수 있어요. 이미지는 세로형(4:5)이 잘 어울려요."
      blank={{ title: '', body: '', image: '', link: '', pages: 'home', sort: 0, active: true }}
      fields={[
        { key: 'title', label: '제목', type: 'text', wide: true },
        { key: 'pages', label: '보여 줄 곳', type: 'select', options: [['home', '홈 화면만'], ['all', '모든 페이지']] },
        { key: 'link', label: '누르면 이동 (선택)', type: 'link', placeholder: '/events/1' },
        { key: 'image', label: '이미지', type: 'image' },
        { key: 'sort', label: '순서', type: 'number' },
        ...DATES,
        { key: 'body', label: '내용 (이미지 아래에 나와요, 선택)', type: 'textarea', rows: 4 },
        { key: 'active', label: '켜기', type: 'check' },
      ]}
      row={(p) => (
        <div className="flex items-center gap-4 text-sm">
          <div className="w-10 h-12 bg-ink-2 shrink-0 overflow-hidden">{p.image && <img src={p.image} alt="" className="w-full h-full object-cover" />}</div>
          <span className="flex-1 min-w-0 truncate">{p.title}</span>
          <span className="micro text-ash">{p.pages === 'all' ? '모든 페이지' : '홈'}</span>
          <span className="micro text-ash hidden md:block w-40">{period(p)}</span>
          {on(p.active)}
        </div>
      )}
    />
  )
}
