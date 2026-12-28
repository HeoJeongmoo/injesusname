import { useState } from 'react'
import { api, qs } from '../../lib/api'
import { useGet } from '../../lib/hooks'
import { fmtDate } from '../../lib/format'
import { INQ_STATUS, type Inquiry } from '../Account'
import { errMsg, selectCls } from './utils'

export default function InquiriesTab() {
  const [status, setStatus] = useState('open')
  const { data, loading, reload } = useGet<{ inquiries: Inquiry[] }>('/admin/inquiries' + qs({ status }))
  const [open, setOpen] = useState<number | null>(null)
  const list = data?.inquiries ?? []

  return (
    <div className="max-w-4xl">
      <div className="flex items-center gap-3 mb-5">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
          <option value="open">답변 대기</option>
          <option value="answered">답변 완료</option>
          <option value="closed">종료</option>
          <option value="">전체</option>
        </select>
        <span className="micro text-ash">{loading ? '불러오는 중…' : `${list.length}건`}</span>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {list.map((q) => (
          <li key={q.id}>
            <button onClick={() => setOpen(open === q.id ? null : q.id)} className="w-full text-left py-4 grid grid-cols-[90px_1fr_auto] md:grid-cols-[90px_1fr_140px_90px] gap-4 items-center">
              <span className="micro text-ash">{q.category}</span>
              <span className="text-sm truncate">
                {q.title} <span className="text-ash">· {q.userName}</span>
              </span>
              <span className="micro text-ash hidden md:block">{fmtDate(q.createdAt)}</span>
              <span className={`micro ${q.status === 'open' ? 'text-signal' : 'text-ash'}`}>● {INQ_STATUS[q.status]}</span>
            </button>
            {open === q.id && <Detail q={q} onDone={reload} />}
          </li>
        ))}
        {!loading && !list.length && <li className="py-10 text-ash text-sm">문의가 없어요.</li>}
      </ul>
    </div>
  )
}

function Detail({ q, onDone }: { q: Inquiry; onDone: () => void }) {
  const [reply, setReply] = useState(q.reply)
  const [msg, setMsg] = useState<string | null>(null)
  const send = async () => {
    try {
      await api(`/admin/inquiries/${q.id}/reply`, { method: 'POST', body: { reply } })
      onDone()
    } catch (e) {
      setMsg(errMsg(e))
    }
  }
  const close = async (status: string) => {
    await api(`/admin/inquiries/${q.id}/status`, { method: 'PUT', body: { status } }).catch((e) => setMsg(errMsg(e)))
    onDone()
  }
  return (
    <div className="pb-6 space-y-4 text-sm">
      <p className="micro text-ash">
        {fmtDate(q.createdAt)}
        {q.productName && ` · 상품 ${q.productName.toUpperCase()}`}
        {q.orderNo && ` · 주문 ${q.orderNo}`}
      </p>
      <p className="whitespace-pre-line text-bone/85 leading-relaxed">{q.body}</p>
      <textarea
        value={reply}
        onChange={(e) => setReply(e.target.value)}
        rows={4}
        maxLength={3000}
        placeholder="답변 (손님 마이페이지에 보여요)"
        className="w-full bg-transparent border border-line p-3 outline-none focus:border-bone"
      />
      <div className="flex flex-wrap gap-3 items-center">
        <button onClick={send} disabled={!reply.trim()} className="btn btn-solid h-9! px-5!">
          {q.reply ? '답변 고치기' : '답변 보내기'}
        </button>
        {q.status !== 'closed' ? (
          <button onClick={() => close('closed')} className="micro text-ash hover:text-bone">
            종료로 표시
          </button>
        ) : (
          <button onClick={() => close('open')} className="micro text-ash hover:text-bone">
            다시 열기
          </button>
        )}
        {msg && <span className="text-[12px] text-signal">{msg}</span>}
      </div>
    </div>
  )
}
