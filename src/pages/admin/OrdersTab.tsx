import { useCallback, useEffect, useMemo, useState } from 'react'
import { ORDER_STATUS } from '../../lib/api'
import { fmtDate, won } from '../../lib/format'
import type { OrderRow } from '../Orders'
import { db, downloadCsv, input, rpcError, selectCls, today } from './utils'

const FILTERS: Record<string, { label: string; in?: string[] }> = {
  toship: { label: '출고 대기 (결제완료·준비중)', in: ['paid', 'preparing'] },
  active: { label: '진행중 (결제완료·준비중·배송중)', in: ['paid', 'preparing', 'shipped'] },
  all: { label: '전체' },
}

const COURIERS = ['CJ대한통운', '우체국택배', '한진택배', '롯데택배', '로젠택배', '편의점택배']

/** 상태를 바꿀 때 같이 기록할 시각 */
function stamp(status: string): Partial<OrderRow> {
  const now = new Date().toISOString()
  if (status === 'shipped') return { status, shipped_at: now }
  if (status === 'delivered') return { status, delivered_at: now }
  return { status }
}

const itemsText = (o: OrderRow) => o.order_items.map((i) => `${i.name.toUpperCase()} ${i.color ?? ''} ${i.size} x${i.qty}`.replace(/\s+/g, ' ')).join(' / ')

export default function OrdersTab({ initialFilter = 'active' }: { initialFilter?: string }) {
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [filter, setFilter] = useState(initialFilter)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState('preparing')
  const [showTracking, setShowTracking] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    let query = db().from('orders').select('*, order_items(*)').order('created_at', { ascending: false }).limit(500)
    const f = FILTERS[filter]
    if (f?.in) query = query.in('status', f.in)
    else if (!f) query = query.eq('status', filter)
    if (from) query = query.gte('created_at', new Date(`${from}T00:00:00+09:00`).toISOString())
    if (to) query = query.lt('created_at', new Date(new Date(`${to}T00:00:00+09:00`).getTime() + 86400e3).toISOString())
    const { data, error } = await query
    if (error) alert(error.message)
    setOrders((data as OrderRow[]) ?? [])
    setSel(new Set())
    setLoading(false)
  }, [filter, from, to])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase().replace(/-/g, '')
    if (!k) return orders
    return orders.filter((o) =>
      [o.order_no, o.recipient, o.phone, o.email ?? '', o.tracking_no ?? ''].some((v) => v.toLowerCase().replace(/-/g, '').includes(k)),
    )
  }, [orders, q])

  const picked = shown.filter((o) => sel.has(o.id))
  const allOn = shown.length > 0 && picked.length === shown.length
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const update = async (ids: string[], patch: Partial<OrderRow>) => {
    const { error } = await db().from('orders').update(patch).in('id', ids)
    if (error) alert(rpcError(error.message))
    else load()
  }

  const applyBulk = () => {
    if (!picked.length) return
    if (!confirm(`${picked.length}건을 '${ORDER_STATUS[bulk]}'(으)로 바꿀까요?`)) return
    update(
      picked.map((o) => o.id),
      stamp(bulk),
    )
  }

  /** 택배사 대량등록용 CSV (대부분의 택배사 엑셀 양식에 맞춰 붙여넣기 쉬운 컬럼 순서) */
  const exportCourier = () => {
    const list = picked.length ? picked : shown
    downloadCsv(`injesusname-출고-${today()}.csv`, [
      ['주문번호', '받는분', '연락처', '우편번호', '주소', '상세주소', '품목', '수량', '배송메모'],
      ...list.map((o) => [
        o.order_no,
        o.recipient,
        o.phone,
        o.zipcode,
        o.address1,
        o.address2,
        itemsText(o),
        o.order_items.reduce((n, i) => n + i.qty, 0),
        o.memo,
      ]),
    ])
  }

  const exportAll = () => {
    const list = picked.length ? picked : shown
    downloadCsv(`injesusname-주문-${today()}.csv`, [
      ['주문번호', '주문일시', '상태', '받는분', '연락처', '이메일', '상품', '상품금액', '배송비', '결제금액', '택배사', '송장번호', '관리자메모'],
      ...list.map((o) => [
        o.order_no,
        fmtDate(o.created_at),
        ORDER_STATUS[o.status],
        o.recipient,
        o.phone,
        o.email,
        itemsText(o),
        o.items_total,
        o.shipping_fee,
        o.total,
        o.courier,
        o.tracking_no,
        o.admin_memo,
      ]),
    ])
  }

  const printSlips = () => {
    const list = picked.length ? picked : shown
    if (!list.length) return
    const esc = (s: string | null | undefined) => (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>패킹 리스트</title><style>
      body{font-family:-apple-system,'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif;color:#111;margin:0}
      .slip{padding:28px 32px;page-break-after:always;border-bottom:1px dashed #bbb}
      h1{font-size:13px;letter-spacing:.2em;margin:0 0 4px} .no{font-size:22px;font-weight:700;margin:0 0 16px}
      .to{font-size:14px;line-height:1.6;margin-bottom:16px} table{width:100%;border-collapse:collapse;font-size:13px}
      th,td{border:1px solid #333;padding:8px;text-align:left} th{background:#eee} td.c{text-align:center;width:60px}
      .memo{margin-top:12px;font-size:13px} .chk{width:28px}
    </style></head><body>${list
      .map(
        (o) => `<div class="slip"><h1>INJESUSNAME · PACKING LIST</h1><p class="no">${esc(o.order_no)}</p>
        <div class="to"><b>${esc(o.recipient)}</b> · ${esc(o.phone)}<br>(${esc(o.zipcode)}) ${esc(o.address1)} ${esc(o.address2)}</div>
        <table><thead><tr><th class="chk">✓</th><th>상품</th><th>색상</th><th class="c">사이즈</th><th class="c">수량</th></tr></thead><tbody>
        ${o.order_items.map((i) => `<tr><td class="chk"></td><td>${esc(i.name.toUpperCase())}</td><td>${esc(i.color)}</td><td class="c">${esc(i.size)}</td><td class="c">${i.qty}</td></tr>`).join('')}
        </tbody></table>${o.memo ? `<p class="memo">배송메모: ${esc(o.memo)}</p>` : ''}</div>`,
      )
      .join('')}<script>onload=()=>print()</script></body></html>`
    const w = window.open('', '_blank')
    if (!w) return alert('팝업이 차단됐어요. 이 사이트의 팝업을 허용해 주세요.')
    w.document.write(html)
    w.document.close()
  }

  const counts = useMemo(() => {
    const m: Record<string, number> = {}
    shown.forEach((o) => (m[o.status] = (m[o.status] ?? 0) + 1))
    return m
  }, [shown])
  const sales = shown.filter((o) => !['pending', 'cancelled', 'refunded'].includes(o.status)).reduce((s, o) => s + o.total, 0)

  return (
    <div>
      {/* 조회 조건 */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className={selectCls}>
          {Object.entries(FILTERS).map(([k, v]) => (
            <option key={k} value={k}>
              {v.label}
            </option>
          ))}
          <optgroup label="상태별">
            {Object.entries(ORDER_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </optgroup>
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${input} [color-scheme:dark]`} />
        <span className="text-ash">~</span>
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${input} [color-scheme:dark]`} />
        {(from || to) && (
          <button onClick={() => (setFrom(''), setTo(''))} className="micro text-ash hover:text-bone px-1">
            기간 해제
          </button>
        )}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="주문번호 · 이름 · 연락처 · 송장 검색" className={`${input} flex-1 min-w-[220px]`} />
      </div>
      <p className="micro text-ash mb-5">
        {loading ? '불러오는 중…' : `${shown.length}건 · 매출 ${won(sales)}`}
        {Object.entries(counts).map(([k, n]) => (
          <span key={k} className="ml-3">
            {ORDER_STATUS[k]} {n}
          </span>
        ))}
      </p>

      {/* 일괄 작업 */}
      <div className="sticky top-16 z-10 bg-ink/95 backdrop-blur border border-line px-3 py-2.5 mb-4 flex flex-wrap items-center gap-2">
        <span className="micro text-bone mr-1">{picked.length ? `${picked.length}건 선택` : '선택 없음 = 목록 전체'}</span>
        <select value={bulk} onChange={(e) => setBulk(e.target.value)} className={selectCls} disabled={!picked.length}>
          {Object.entries(ORDER_STATUS)
            .filter(([k]) => k !== 'pending')
            .map(([k, v]) => (
              <option key={k} value={k}>
                → {v}
              </option>
            ))}
        </select>
        <button onClick={applyBulk} disabled={!picked.length} className="btn btn-solid h-9! px-4! disabled:opacity-40">
          상태 변경
        </button>
        <span className="w-px h-6 bg-line mx-1" />
        <button onClick={exportCourier} className="btn btn-ghost h-9! px-4!">
          택배 CSV
        </button>
        <button onClick={printSlips} className="btn btn-ghost h-9! px-4!">
          패킹리스트 인쇄
        </button>
        <button onClick={() => setShowTracking((v) => !v)} className="btn btn-ghost h-9! px-4!">
          송장 일괄입력
        </button>
        <button onClick={exportAll} className="micro text-ash hover:text-bone ml-auto">
          주문 내역 CSV
        </button>
      </div>

      {showTracking && <TrackingImport orders={orders} onDone={load} />}

      <ul className="divide-y divide-line border-y border-line">
        <li className="py-2 hidden md:grid grid-cols-[28px_170px_180px_1fr_100px_110px] gap-4 items-center micro text-ash">
          <input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(shown.map((o) => o.id)))} aria-label="전체 선택" />
          <span>주문번호</span>
          <span>주문일시</span>
          <span>받는분 · 상품</span>
          <span>금액</span>
          <span>상태</span>
        </li>
        {shown.map((o) => (
          <li key={o.id} className={sel.has(o.id) ? 'bg-ink-2' : ''}>
            <div className="grid grid-cols-[28px_1fr] md:grid-cols-[28px_170px_180px_1fr_100px_110px] gap-x-4 gap-y-1 items-center py-3.5">
              <input type="checkbox" checked={sel.has(o.id)} onChange={() => toggle(o.id)} aria-label={`${o.order_no} 선택`} />
              <button onClick={() => setOpen(open === o.id ? null : o.id)} className="contents text-left">
                <span className="micro">{o.order_no}</span>
                <span className="micro text-ash max-md:col-start-2 whitespace-nowrap">{fmtDate(o.created_at)}</span>
                <span className="text-sm truncate max-md:col-start-2">
                  {o.recipient} · {o.order_items.map((i) => `${i.name.toUpperCase()}(${i.size})×${i.qty}`).join(', ')}
                  {o.admin_memo && <span className="ml-2 text-amber-300">● 메모</span>}
                </span>
                <span className="micro max-md:col-start-2">{won(o.total)}</span>
                <span className={`micro max-md:col-start-2 ${o.status === 'paid' ? 'text-signal' : o.status === 'preparing' ? 'text-amber-300' : 'text-ash'}`}>
                  ● {ORDER_STATUS[o.status]}
                </span>
              </button>
            </div>
            {open === o.id && <OrderDetail o={o} onSave={(p) => update([o.id], p)} onReload={load} />}
          </li>
        ))}
        {!loading && !shown.length && <li className="py-10 text-ash text-sm">해당하는 주문이 없어요.</li>}
      </ul>
    </div>
  )
}

/** "주문번호,송장번호" 줄 단위로 붙여넣으면 송장 등록 + 배송중 처리 */
function TrackingImport({ orders, onDone }: { orders: OrderRow[]; onDone: () => void }) {
  const [courier, setCourier] = useState(COURIERS[0])
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.split(/[,\t]/).map((x) => x.trim()))
    .filter((p) => p[0] && p[1])
  const byNo = new Map(orders.map((o) => [o.order_no, o]))
  const unknown = lines.filter(([no]) => !byNo.has(no)).map(([no]) => no)

  const run = async () => {
    setBusy(true)
    setMsg(null)
    let ok = 0
    const now = new Date().toISOString()
    for (const [no, tracking] of lines) {
      const o = byNo.get(no)
      if (!o) continue
      const { error } = await db()
        .from('orders')
        .update({ courier, tracking_no: tracking, status: 'shipped', shipped_at: o.shipped_at ?? now })
        .eq('id', o.id)
      if (!error) ok++
    }
    setBusy(false)
    setMsg(`${ok}건 등록 완료${unknown.length ? ` · 목록에 없는 주문번호 ${unknown.length}건 건너뜀` : ''}`)
    setText('')
    onDone()
  }

  return (
    <div className="border border-line p-4 mb-4 space-y-3">
      <p className="text-sm text-bone/80">
        택배사에서 받은 송장 파일의 <b>주문번호, 송장번호</b> 두 칸을 복사해 붙여넣으세요. (엑셀에서 두 열을 복사하면 그대로 붙어요) 등록하면 ‘배송중’으로 바뀝니다.
      </p>
      <div className="flex flex-wrap gap-2 items-start">
        <select value={courier} onChange={(e) => setCourier(e.target.value)} className={selectCls}>
          {COURIERS.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder={'IJN-20261201-AB12\t123456789012\nIJN-20261201-CD34\t123456789013'}
          className="flex-1 min-w-[260px] bg-transparent border border-line p-2.5 text-sm font-mono outline-none focus:border-bone"
        />
        <button onClick={run} disabled={!lines.length || busy} className="btn btn-solid h-9! px-4! disabled:opacity-40">
          {busy ? '등록 중…' : `${lines.length - unknown.length}건 등록`}
        </button>
      </div>
      {unknown.length > 0 && <p className="text-[12px] text-amber-300">현재 목록에 없는 주문번호: {unknown.slice(0, 5).join(', ')}{unknown.length > 5 && ' …'} (필터를 ‘전체’로 바꾸면 찾을 수 있어요)</p>}
      {msg && <p className="micro text-ash">{msg}</p>}
    </div>
  )
}

function OrderDetail({ o, onSave, onReload }: { o: OrderRow; onSave: (p: Partial<OrderRow>) => void; onReload: () => void }) {
  const [status, setStatus] = useState(o.status)
  const [courier, setCourier] = useState(o.courier ?? '')
  const [tracking, setTracking] = useState(o.tracking_no ?? '')
  const [memo, setMemo] = useState(o.admin_memo ?? '')
  const [busy, setBusy] = useState(false)

  const save = () => {
    const patch: Partial<OrderRow> = { courier: courier || null, tracking_no: tracking || null, admin_memo: memo || null }
    onSave(status !== o.status ? { ...patch, ...stamp(status) } : patch)
  }

  const restore = async () => {
    if (!confirm('이 주문의 상품 수량만큼 재고를 다시 더할까요? (한 번만 가능)')) return
    setBusy(true)
    const { error } = await db().rpc('restore_stock', { p_order: o.id })
    setBusy(false)
    if (error) alert(rpcError(error.message))
    else onReload()
  }

  const cancelled = o.status === 'cancelled' || o.status === 'refunded'

  return (
    <div className="pb-6 pl-[44px] grid lg:grid-cols-[1fr_1.2fr] gap-8 text-sm">
      <div className="space-y-4">
        <dl className="grid grid-cols-[72px_1fr] gap-y-1.5 text-bone/85">
          <dt className="text-ash">받는분</dt>
          <dd>
            {o.recipient} · {o.phone}
          </dd>
          <dt className="text-ash">주소</dt>
          <dd>
            ({o.zipcode}) {o.address1} {o.address2}
          </dd>
          {o.memo && (
            <>
              <dt className="text-ash">배송메모</dt>
              <dd>{o.memo}</dd>
            </>
          )}
          <dt className="text-ash">이메일</dt>
          <dd>{o.email ?? '-'}</dd>
          <dt className="text-ash">결제</dt>
          <dd>
            상품 {won(o.items_total)} + 배송비 {won(o.shipping_fee)} = <b>{won(o.total)}</b>
          </dd>
          {o.shipped_at && (
            <>
              <dt className="text-ash">출고</dt>
              <dd>{fmtDate(o.shipped_at)}</dd>
            </>
          )}
          {o.delivered_at && (
            <>
              <dt className="text-ash">배송완료</dt>
              <dd>{fmtDate(o.delivered_at)}</dd>
            </>
          )}
        </dl>
        <table className="w-full text-[13px] border-t border-line">
          <tbody>
            {o.order_items.map((i) => (
              <tr key={i.id} className="border-b border-line/60">
                <td className="py-1.5">{i.name.toUpperCase()}</td>
                <td className="text-ash">{i.color}</td>
                <td className="text-center">{i.size}</td>
                <td className="text-center">×{i.qty}</td>
                <td className="text-right">{won(i.price * i.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
            {Object.entries(ORDER_STATUS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="택배사" list="couriers" className={`${input} w-32`} />
          <datalist id="couriers">
            {COURIERS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <input value={tracking} onChange={(e) => setTracking(e.target.value)} placeholder="송장번호" className={`${input} w-40`} />
        </div>
        <textarea
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          rows={2}
          placeholder="관리자 메모 (교환 요청, 사이즈 문의, CS 내용 등)"
          className="w-full bg-transparent border border-line p-2.5 text-sm outline-none focus:border-bone"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={save} className="btn btn-solid h-9! px-5!">
            저장
          </button>
          {cancelled && !o.stock_restored && (
            <button onClick={restore} disabled={busy} className="btn btn-ghost h-9! px-4!">
              {busy ? '복원 중…' : '재고 복원'}
            </button>
          )}
          {o.stock_restored && <span className="micro text-ash">재고 복원됨</span>}
        </div>
        {(status === 'cancelled' || status === 'refunded') && (
          <p className="text-[12px] text-signal leading-relaxed">
            상태만 바뀝니다. 실제 결제 취소·환불은 토스페이먼츠 상점관리자에서 처리하고, 상품이 창고로 돌아오면 ‘재고 복원’을 눌러 주세요.
          </p>
        )}
      </div>
    </div>
  )
}
