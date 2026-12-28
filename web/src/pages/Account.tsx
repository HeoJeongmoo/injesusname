import { useState, type FormEvent, type ReactNode } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { api, itemText, ORDER_STATUS, type Order, errorText } from '../lib/api'
import { useGet } from '../lib/hooks'
import { fmtDate, won } from '../lib/format'
import OrderSummary from '../components/OrderSummary'
import { ReviewForm, Stars, type MyReview, type Writable } from '../components/Reviews'

type Tab = 'orders' | 'points' | 'reviews' | 'inquiries' | 'profile'
const TABS: [Tab, string][] = [
  ['orders', '주문 내역'],
  ['points', '포인트'],
  ['reviews', '후기'],
  ['inquiries', '1:1 문의'],
  ['profile', '내 정보'],
]

export default function Account() {
  const { user, loaded, logout } = useAuth()
  const [sp, setSp] = useSearchParams()
  const tab = (TABS.find(([k]) => k === sp.get('tab'))?.[0] ?? 'orders') as Tab

  if (!loaded) return <Shell tab={tab} onTab={() => {}}>{<p className="text-ash">확인 중…</p>}</Shell>
  if (!user) return <Navigate to="/login?next=/account" replace />

  return (
    <Shell tab={tab} onTab={(t) => setSp(t === 'orders' ? {} : { tab: t }, { replace: true })} name={user.name} onLogout={logout}>
      {tab === 'orders' && <OrdersTab />}
      {tab === 'points' && <PointsTab />}
      {tab === 'reviews' && <ReviewsTab />}
      {tab === 'inquiries' && <InquiriesTab />}
      {tab === 'profile' && <ProfileTab />}
    </Shell>
  )
}

function Shell({ tab, onTab, name, onLogout, children }: { tab: Tab; onTab: (t: Tab) => void; name?: string; onLogout?: () => void; children: ReactNode }) {
  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-16 md:pt-24 pb-6 border-b border-line">
        <p className="micro text-ash">My account{name ? ` · ${name}` : ''}</p>
        <h1 className="mt-3 text-7xl md:text-[9vw] leading-[0.85]">ACCOUNT</h1>
        <nav className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3">
          {TABS.map(([k, label]) => (
            <button key={k} onClick={() => onTab(k)} className={`micro link-line ${tab === k ? 'active text-bone' : 'text-ash hover:text-bone'}`}>
              {label}
            </button>
          ))}
          {onLogout && (
            <button onClick={onLogout} className="micro text-ash hover:text-bone ml-auto">
              로그아웃
            </button>
          )}
        </nav>
      </div>
      <div className="px-5 md:px-8 py-10">{children}</div>
    </section>
  )
}

/* ───────────── 주문 내역 ───────────── */
function OrdersTab() {
  const { data, loading, reload } = useGet<{ orders: Order[] }>('/orders')
  const [open, setOpen] = useState<string | null>(null)
  const orders = data?.orders ?? []

  const cancel = async (no: string) => {
    if (!confirm('결제 전 주문을 취소할까요? 잡아 둔 재고도 풀려요.')) return
    try {
      await api(`/orders/${no}/cancel`, { method: 'POST' })
      reload()
    } catch (e) {
      alert(errorText(e))
    }
  }

  if (loading && !data) return <p className="text-ash">불러오는 중…</p>
  if (!orders.length)
    return (
      <div className="space-y-6">
        <p className="text-ash">아직 주문 내역이 없어요.</p>
        <Link to="/shop" className="btn btn-ghost">
          Shop
        </Link>
      </div>
    )

  return (
    <>
      <ul className="divide-y divide-line border-y border-line">
        {orders.map((o) => (
          <li key={o.orderNo}>
            <button onClick={() => setOpen(open === o.orderNo ? null : o.orderNo)} className="w-full text-left py-6 grid md:grid-cols-[220px_1fr_auto] gap-4 md:gap-8">
              <div>
                <p className="micro">{o.orderNo}</p>
                <p className="micro text-ash mt-1">{fmtDate(o.createdAt)}</p>
                <p className={`micro mt-3 ${['cancelled', 'expired', 'failed'].includes(o.status) ? 'text-ash' : o.status === 'pending' ? 'text-amber-300' : 'text-signal'}`}>
                  ● {ORDER_STATUS[o.status] ?? o.status}
                </p>
                {o.trackingNo && (
                  <p className="micro text-ash mt-1">
                    {o.trackingCompany} {o.trackingNo}
                  </p>
                )}
              </div>
              <ul className="space-y-3">
                {o.items.map((i) => (
                  <li key={i.id} className="flex items-center gap-3">
                    <div className="w-12 aspect-[4/5] bg-ink-2 shrink-0">{i.image && <img src={i.image} alt="" className="w-full h-full object-contain p-1" />}</div>
                    <div className="min-w-0">
                      <p className="font-display text-lg uppercase leading-tight truncate">{i.name}</p>
                      <p className="micro text-ash">
                        {i.color ? `${i.color} · ` : ''}
                        {i.size} · {i.qty}개
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="font-display text-2xl md:text-right">{won(o.total)}</p>
            </button>
            {open === o.orderNo && (
              <div className="pb-8 max-w-3xl space-y-4">
                <OrderSummary o={o} />
                {o.cancelReason && <p className="text-sm text-ash">사유: {o.cancelReason}</p>}
                <div className="flex flex-wrap gap-3">
                  {o.status === 'pending' && (
                    <button onClick={() => cancel(o.orderNo)} className="btn btn-ghost h-10!">
                      주문 취소
                    </button>
                  )}
                  <Link to={`/support?order=${o.orderNo}`} className="btn btn-ghost h-10!">
                    이 주문 문의하기
                  </Link>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="text-[13px] text-ash mt-10 leading-relaxed">
        결제 후 취소·교환·반품은 <Link to="/support" className="underline">1:1 문의</Link>로 남겨 주세요. 기준은{' '}
        <Link to="/returns" className="underline">배송·교환·반품 안내</Link>에 있어요.
      </p>
    </>
  )
}

/* ───────────── 포인트 ───────────── */
const REASON: Record<string, string> = { earn: '구매 적립', use: '사용', refund: '사용 취소', revoke: '적립 회수', review: '후기 적립', admin: '지급·차감' }

function PointsTab() {
  const { data, loading } = useGet<{
    balance: number
    settings: { enabled: boolean; rate: number; reviewText: number; reviewPhoto: number; minUse: number }
    history: { change: number; reason: string; memo: string; orderNo: string; createdAt: string }[]
  }>('/me/points')
  if (loading && !data) return <p className="text-ash">불러오는 중…</p>
  if (!data) return null
  const s = data.settings
  return (
    <div className="max-w-3xl space-y-10">
      <div className="border border-line p-6 flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="micro text-ash">보유 포인트</p>
          <p className="font-display text-6xl mt-2 leading-none">{data.balance.toLocaleString('ko-KR')}P</p>
        </div>
        {s.enabled && (
          <ul className="text-[13px] text-ash space-y-1">
            {s.rate > 0 && <li>구매 적립 {s.rate}% (배송완료 후, 배송비 제외)</li>}
            {(s.reviewText > 0 || s.reviewPhoto > 0) && (
              <li>
                후기 적립 글 {s.reviewText.toLocaleString('ko-KR')}P · 사진 {s.reviewPhoto.toLocaleString('ko-KR')}P
              </li>
            )}
            <li>결제할 때 {s.minUse.toLocaleString('ko-KR')}P부터 1P = 1원으로 사용</li>
          </ul>
        )}
      </div>
      {data.history.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {data.history.map((h, i) => (
            <li key={i} className="py-4 flex items-center gap-4 text-sm">
              <span className="micro text-ash w-24 shrink-0">{fmtDate(h.createdAt).slice(0, 13)}</span>
              <span className="flex-1 min-w-0 truncate">
                {REASON[h.reason] ?? h.reason}
                {h.memo && <span className="text-ash"> · {h.memo}</span>}
                {h.orderNo && <span className="text-ash"> · {h.orderNo}</span>}
              </span>
              <span className={`tabular-nums ${h.change > 0 ? 'text-bone' : 'text-signal'}`}>
                {h.change > 0 ? '+' : ''}
                {h.change.toLocaleString('ko-KR')}P
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ash">아직 포인트 내역이 없어요.</p>
      )}
    </div>
  )
}

/* ───────────── 후기 ───────────── */
function ReviewsTab() {
  const { data, loading, reload } = useGet<{ writable: Writable[]; written: MyReview[] }>('/reviews/mine')
  const [writing, setWriting] = useState<number | null>(null)
  const [editing, setEditing] = useState<number | null>(null)

  if (loading && !data) return <p className="text-ash">불러오는 중…</p>
  const { writable = [], written = [] } = data ?? {}

  const remove = async (id: number) => {
    if (!confirm('이 후기를 지울까요?')) return
    await api(`/reviews/${id}`, { method: 'DELETE' }).catch((e) => alert(errorText(e)))
    reload()
  }

  return (
    <div className="grid lg:grid-cols-2 gap-12">
      <div>
        <h2 className="micro text-bone mb-4">쓸 수 있는 후기 {writable.length}</h2>
        {writable.length ? (
          <ul className="divide-y divide-line border-y border-line">
            {writable.map((w) => (
              <li key={w.orderItemId} className="py-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 aspect-[4/5] bg-ink-2 shrink-0">{w.image && <img src={w.image} alt="" className="w-full h-full object-contain p-1" />}</div>
                  <p className="flex-1 min-w-0 text-sm truncate">{itemText(w)}</p>
                  <button onClick={() => setWriting(writing === w.orderItemId ? null : w.orderItemId)} className="btn btn-ghost h-9! px-4!">
                    {writing === w.orderItemId ? '닫기' : '후기 쓰기'}
                  </button>
                </div>
                {writing === w.orderItemId && (
                  <ReviewForm
                    orderItemId={w.orderItemId}
                    onDone={() => {
                      setWriting(null)
                      reload()
                    }}
                  />
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ash">배송이 끝난 상품이 생기면 여기에 나와요.</p>
        )}
      </div>
      <div>
        <h2 className="micro text-bone mb-4">내가 쓴 후기 {written.length}</h2>
        {written.length ? (
          <ul className="divide-y divide-line border-y border-line">
            {written.map((r) => (
              <li key={r.id} className="py-4 space-y-2">
                <div className="flex items-center gap-3">
                  <Link to={`/product/${r.productId}`} className="flex-1 min-w-0 text-sm truncate hover:underline">
                    {r.productName.toUpperCase()} · {r.size}
                  </Link>
                  <Stars value={r.rating} />
                </div>
                {editing === r.id ? (
                  <ReviewForm
                    edit={r}
                    onDone={() => {
                      setEditing(null)
                      reload()
                    }}
                  />
                ) : (
                  <>
                    <p className="text-sm text-bone/80 whitespace-pre-line">{r.body}</p>
                    {r.status === 'hidden' && <p className="text-[12px] text-amber-300">관리자가 숨긴 후기예요.</p>}
                    {r.reply && <p className="text-[13px] text-ash border-l border-line pl-3">INJESUSNAME · {r.reply}</p>}
                    <div className="flex gap-4">
                      <button onClick={() => setEditing(r.id)} className="micro text-ash hover:text-bone">
                        고치기
                      </button>
                      <button onClick={() => remove(r.id)} className="micro text-ash hover:text-signal">
                        지우기
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ash">아직 쓴 후기가 없어요.</p>
        )}
      </div>
    </div>
  )
}

/* ───────────── 1:1 문의 ───────────── */
export interface Inquiry {
  id: number
  userName: string
  productId: number | null
  productName: string
  orderNo: string
  category: string
  title: string
  body: string
  status: 'open' | 'answered' | 'closed'
  reply: string
  repliedAt: string | null
  createdAt: string
}
// eslint-disable-next-line react-refresh/only-export-components
export const INQ_STATUS: Record<string, string> = { open: '답변 대기', answered: '답변 완료', closed: '종료' }

function InquiriesTab() {
  const { data, loading } = useGet<{ inquiries: Inquiry[] }>('/inquiries')
  const [open, setOpen] = useState<number | null>(null)
  if (loading && !data) return <p className="text-ash">불러오는 중…</p>
  const list = data?.inquiries ?? []
  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between mb-4">
        <h2 className="micro text-bone">내 문의 {list.length}</h2>
        <Link to="/support" className="btn btn-solid h-10! px-5!">
          문의하기
        </Link>
      </div>
      {list.length ? (
        <ul className="divide-y divide-line border-y border-line">
          {list.map((q) => (
            <li key={q.id}>
              <button onClick={() => setOpen(open === q.id ? null : q.id)} className="w-full text-left py-4 flex items-center gap-4">
                <span className="micro text-ash w-20 shrink-0">{q.category}</span>
                <span className="flex-1 min-w-0 text-sm truncate">{q.title}</span>
                <span className={`micro shrink-0 ${q.status === 'answered' ? 'text-bone' : 'text-amber-300'}`}>{INQ_STATUS[q.status]}</span>
              </button>
              {open === q.id && (
                <div className="pb-5 space-y-3 text-sm">
                  <p className="micro text-ash">
                    {fmtDate(q.createdAt)}
                    {q.productName && ` · ${q.productName.toUpperCase()}`}
                    {q.orderNo && ` · ${q.orderNo}`}
                  </p>
                  <p className="whitespace-pre-line text-bone/80">{q.body}</p>
                  {q.reply ? (
                    <div className="border-l-2 border-bone pl-4">
                      <p className="micro text-ash mb-1">INJESUSNAME 답변 · {q.repliedAt && fmtDate(q.repliedAt)}</p>
                      <p className="whitespace-pre-line">{q.reply}</p>
                    </div>
                  ) : (
                    <p className="text-ash">답변을 준비하고 있어요. 영업일 기준 1~2일 안에 답변드려요.</p>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ash">남긴 문의가 없어요.</p>
      )}
    </div>
  )
}

/* ───────────── 내 정보 ───────────── */
function ProfileTab() {
  const { user, refresh } = useAuth()
  const [name, setName] = useState(user!.name)
  const [phone, setPhone] = useState(user!.phone)
  const [msg, setMsg] = useState<string | null>(null)
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' })
  const [pwMsg, setPwMsg] = useState<string | null>(null)

  const save = async (e: FormEvent) => {
    e.preventDefault()
    try {
      await api('/me', { method: 'PUT', body: { name, phone } })
      await refresh()
      setMsg('저장했어요.')
    } catch (err) {
      setMsg(errorText(err))
    }
  }
  const changePw = async (e: FormEvent) => {
    e.preventDefault()
    if (pw.next !== pw.confirm) return setPwMsg('새 비밀번호가 일치하지 않아요.')
    try {
      await api('/me/password', { method: 'PUT', body: { current: pw.current, next: pw.next } })
      setPw({ current: '', next: '', confirm: '' })
      setPwMsg('비밀번호를 바꿨어요. 다른 기기의 로그인은 풀렸어요.')
    } catch (err) {
      setPwMsg(errorText(err))
    }
  }

  return (
    <div className="grid lg:grid-cols-2 gap-12 max-w-4xl">
      <form onSubmit={save} className="flex flex-col gap-2">
        <h2 className="micro text-bone mb-2">기본 정보</h2>
        <p className="text-sm text-ash">
          {user!.provider === 'local' ? `아이디 ${user!.loginId}` : `${user!.provider === 'kakao' ? '카카오' : user!.provider === 'google' ? 'Google' : '테스트'} 로그인`}
          {user!.email && ` · ${user!.email}`}
        </p>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="이름" maxLength={40} className="field" />
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="연락처 (주문할 때 자동으로 채워져요)" inputMode="tel" className="field" />
        <button className="btn btn-solid mt-6">저장</button>
        {msg && <p className="micro text-ash mt-2">{msg}</p>}
        <details className="mt-8 text-[12px] text-ash">
          <summary className="cursor-pointer">관리자 지정용 계정 ID</summary>
          <code className="block mt-2 text-bone select-all">{user!.accountId}</code>
        </details>
      </form>
      {user!.provider === 'local' && (
        <form onSubmit={changePw} className="flex flex-col gap-2">
          <h2 className="micro text-bone mb-2">비밀번호 바꾸기</h2>
          <input type="password" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} placeholder="현재 비밀번호" autoComplete="current-password" className="field" />
          <input type="password" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} placeholder="새 비밀번호 (영문+숫자 8자 이상)" autoComplete="new-password" className="field" />
          <input type="password" value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} placeholder="새 비밀번호 확인" autoComplete="new-password" className="field" />
          <button className="btn btn-ghost mt-6">비밀번호 바꾸기</button>
          {pwMsg && <p className="micro text-ash mt-2">{pwMsg}</p>}
        </form>
      )}
    </div>
  )
}
