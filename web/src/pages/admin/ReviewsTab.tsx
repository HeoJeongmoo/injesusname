import { useState } from 'react'
import { api, qs } from '../../lib/api'
import { useGet } from '../../lib/hooks'
import { fmtDate } from '../../lib/format'
import { Stars, type Review } from '../../components/Reviews'
import { errMsg, selectCls } from './utils'

interface AdminReview extends Review {
  fullName: string
  status: 'visible' | 'hidden'
  productId: number
  productName: string
  orderNo: string
}

export default function ReviewsTab() {
  const [f, setF] = useState({ status: '', unreplied: '', rating: '' })
  const { data, loading, reload } = useGet<{ reviews: AdminReview[] }>('/admin/reviews' + qs(f))
  const list = data?.reviews ?? []

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} className={selectCls}>
          <option value="">보이는 후기 + 숨긴 후기</option>
          <option value="visible">보이는 후기</option>
          <option value="hidden">숨긴 후기</option>
        </select>
        <select value={f.rating} onChange={(e) => setF({ ...f, rating: e.target.value })} className={selectCls}>
          <option value="">별점 전체</option>
          {[5, 4, 3, 2, 1].map((n) => (
            <option key={n} value={n}>
              {n}점
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-ash">
          <input type="checkbox" checked={f.unreplied === '1'} onChange={(e) => setF({ ...f, unreplied: e.target.checked ? '1' : '' })} /> 답글 없는 것만
        </label>
        <span className="micro text-ash">{loading ? '불러오는 중…' : `${list.length}개`}</span>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {list.map((r) => (
          <Item key={r.id} r={r} onDone={reload} />
        ))}
        {!loading && !list.length && <li className="py-10 text-ash text-sm">후기가 없어요.</li>}
      </ul>
    </div>
  )
}

function Item({ r, onDone }: { r: AdminReview; onDone: () => void }) {
  const [reply, setReply] = useState(r.reply)
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn()
      onDone()
    } catch (e) {
      setMsg(errMsg(e))
    }
  }
  return (
    <li className={`py-5 grid md:grid-cols-[220px_1fr] gap-4 ${r.status === 'hidden' ? 'opacity-55' : ''}`}>
      <div className="space-y-1.5 text-[12px] text-ash">
        <Stars value={r.rating} />
        <p className="text-bone text-sm">{r.productName.toUpperCase()}</p>
        <p>
          {r.fullName} · 구매 {r.size}
        </p>
        <p>{fmtDate(r.createdAt)}</p>
        {r.orderNo && <p>{r.orderNo}</p>}
      </div>
      <div className="space-y-3">
        <p className="text-sm whitespace-pre-line leading-relaxed">{r.body}</p>
        {r.photos.length > 0 && (
          <div className="flex gap-2">
            {r.photos.map((u) => (
              <a key={u} href={u} target="_blank" rel="noreferrer" className="w-16 h-16 bg-ink-2 block">
                <img src={u} alt="" className="w-full h-full object-cover" />
              </a>
            ))}
          </div>
        )}
        {r.reply && !open && <p className="text-[13px] text-ash border-l border-line pl-3">답글 · {r.reply}</p>}
        {open && (
          <div className="flex gap-2">
            <textarea
              value={reply}
              onChange={(e) => setReply(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="가게 답글 (비우고 저장하면 지워져요)"
              className="flex-1 bg-transparent border border-line p-2.5 text-sm outline-none focus:border-bone"
            />
            <button onClick={() => run(() => api(`/admin/reviews/${r.id}/reply`, { method: 'POST', body: { reply } }))} className="btn btn-solid h-9! px-4! self-end">
              저장
            </button>
          </div>
        )}
        <div className="flex gap-4 micro text-ash">
          <button onClick={() => setOpen((v) => !v)} className="hover:text-bone">
            {open ? '닫기' : r.reply ? '답글 고치기' : '답글 달기'}
          </button>
          <button onClick={() => run(() => api(`/admin/reviews/${r.id}/status`, { method: 'PUT', body: { status: r.status === 'visible' ? 'hidden' : 'visible' } }))} className="hover:text-bone">
            {r.status === 'visible' ? '숨기기' : '다시 보이기'}
          </button>
          <button onClick={() => confirm('이 후기를 완전히 지울까요? 숨기기로도 충분할 수 있어요.') && run(() => api(`/admin/reviews/${r.id}`, { method: 'DELETE' }))} className="hover:text-signal">
            삭제
          </button>
          {msg && <span className="text-signal normal-case">{msg}</span>}
        </div>
      </div>
    </li>
  )
}
