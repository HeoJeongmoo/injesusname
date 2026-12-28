import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, itemText, ORDER_STATUS, phoneText, qs } from '../../lib/api'
import { fmtDate, won } from '../../lib/format'
import type { AdminOrder } from './types'
import { downloadCsv, errMsg, input, selectCls, today } from './utils'

const FILTERS: Record<string, string> = {
  toship: '출고 대기 (결제완료·준비중)',
  active: '진행중 (결제완료·준비중·배송중)',
  all: '전체',
}
/** 관리자가 고를 수 있는 상태 (취소는 '주문 취소' 버튼으로) */
const FLOW = ['paid', 'preparing', 'shipping', 'delivered']

const COURIERS = ['CJ대한통운', '우체국택배', '한진택배', '롯데택배', '로젠택배', '편의점택배']

const itemsText = (o: AdminOrder) => o.items.map((i) => `${itemText(i)} x${i.qty}`).join(' / ')

export default function OrdersTab({ initialFilter = 'active' }: { initialFilter?: string }) {
  const [orders, setOrders] = useState<AdminOrder[]>([])
  const [filter, setFilter] = useState(initialFilter)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState('preparing')
  const [showTracking, setShowTracking] = useState(false)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setErr(null)
    try {
      const r = await api<{ orders: AdminOrder[] }>('/admin/orders' + qs({ status: filter, from, to, q: query }))
      setOrders(r.orders)
    } catch (e) {
      setErr(errMsg(e))
    }
    setSel(new Set())
    setLoading(false)
  }, [filter, from, to, query])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  // 검색어는 입력을 멈추고 0.3초 뒤에 서버에 물어봐요
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 300)
    return () => clearTimeout(t)
  }, [q])

  const shown = orders
  const picked = shown.filter((o) => sel.has(o.orderNo))
  const allOn = shown.length > 0 && picked.length === shown.length
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  const applyBulk = async () => {
    if (!picked.length) return
    if (!confirm(`${picked.length}건을 '${ORDER_STATUS[bulk]}'(으)로 바꿀까요?`)) return
    try {
      const r = await api<{ changed: number; skipped: number }>('/admin/orders/bulk-status', { method: 'POST', body: { status: bulk, orderNos: picked.map((o) => o.orderNo) } })
      if (r.skipped) alert(`${r.changed}건 변경 · ${r.skipped}건은 결제 완료 전이거나 취소된 주문이라 건너뛰었어요.`)
    } catch (e) {
      alert(errMsg(e))
    }
    load()
  }

  /** 택배사 대량등록용 CSV (대부분의 택배사 엑셀 양식에 맞춰 붙여넣기 쉬운 컬럼 순서) */
  const exportCourier = () => {
    const list = picked.length ? picked : shown
    downloadCsv(`injesusname-출고-${today()}.csv`, [
      ['주문번호', '받는분', '연락처', '우편번호', '주소', '상세주소', '품목', '수량', '배송메모'],
      ...list.map((o) => [o.orderNo, o.recipient, phoneText(o.phone), o.zip, o.addr1, o.addr2, itemsText(o), o.items.reduce((n, i) => n + i.qty, 0), o.memo]),
    ])
  }

  const exportAll = () => {
    const list = picked.length ? picked : shown
    downloadCsv(`injesusname-주문-${today()}.csv`, [
      ['주문번호', '주문일시', '결제일시', '상태', '받는분', '연락처', '회원', '상품', '상품금액', '배송비', '결제금액', '택배사', '송장번호', '관리자메모'],
      ...list.map((o) => [
        o.orderNo,
        fmtDate(o.createdAt),
        o.paidAt ? fmtDate(o.paidAt) : '',
        ORDER_STATUS[o.status],
        o.recipient,
        phoneText(o.phone),
        o.user.email || o.user.name,
        itemsText(o),
        o.itemsTotal,
        o.shippingFee,
        o.total,
        o.trackingCompany,
        o.trackingNo,
        o.adminMemo,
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
        (o) => `<div class="slip"><h1>INJESUSNAME · PACKING LIST</h1><p class="no">${esc(o.orderNo)}</p>
        <div class="to"><b>${esc(o.recipient)}</b> · ${esc(phoneText(o.phone))}<br>(${esc(o.zip)}) ${esc(o.addr1)} ${esc(o.addr2)}</div>
        <table><thead><tr><th class="chk">✓</th><th>상품</th><th>색상</th><th class="c">사이즈</th><th class="c">수량</th></tr></thead><tbody>
        ${o.items.map((i) => `<tr><td class="chk"></td><td>${esc(i.name.toUpperCase())}</td><td>${esc(i.color)}</td><td class="c">${esc(i.size)}</td><td class="c">${i.qty}</td></tr>`).join('')}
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
  const sales = shown.filter((o) => FLOW.includes(o.status)).reduce((s, o) => s + o.total, 0)

  return (
    <div>
      {/* 조회 조건 */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <select value={filter} onChange={(e) => setFilter(e.target.value)} className={selectCls}>
          {Object.entries(FILTERS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
          <optgroup label="상태별">
            {Object.entries(ORDER_STATUS)
              .filter(([k]) => k !== 'failed')
              .map(([k, v]) => (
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
      {err && <p className="text-sm text-signal mb-3">{err}</p>}
      <p className="micro text-ash mb-5">
        {loading ? '불러오는 중…' : `${shown.length}건 · 결제액 ${won(sales)}`}
        {Object.entries(counts).map(([k, n]) => (
          <span key={k} className="ml-3">
            {ORDER_STATUS[k]} {n}
          </span>
        ))}
      </p>

      {/* 일괄 작업 */}
      <div className="sticky top-head z-10 bg-ink/95 backdrop-blur border border-line px-3 py-2.5 mb-4 flex flex-wrap items-center gap-2">
        <span className="micro text-bone mr-1">{picked.length ? `${picked.length}건 선택` : '선택 없음 = 목록 전체'}</span>
        <select value={bulk} onChange={(e) => setBulk(e.target.value)} className={selectCls} disabled={!picked.length}>
          {FLOW.map((k) => (
            <option key={k} value={k}>
              → {ORDER_STATUS[k]}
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

      {showTracking && <TrackingImport onDone={load} />}

      <ul className="divide-y divide-line border-y border-line">
        <li className="py-2 hidden md:grid grid-cols-[28px_170px_180px_1fr_100px_110px] gap-4 items-center micro text-ash">
          <input type="checkbox" checked={allOn} onChange={() => setSel(allOn ? new Set() : new Set(shown.map((o) => o.orderNo)))} aria-label="전체 선택" />
          <span>주문번호</span>
          <span>주문일시</span>
          <span>받는분 · 상품</span>
          <span>금액</span>
          <span>상태</span>
        </li>
        {shown.map((o) => (
          <li key={o.orderNo} className={sel.has(o.orderNo) ? 'bg-ink-2' : ''}>
            <div className="grid grid-cols-[28px_1fr] md:grid-cols-[28px_170px_180px_1fr_100px_110px] gap-x-4 gap-y-1 items-center py-3.5">
              <input type="checkbox" checked={sel.has(o.orderNo)} onChange={() => toggle(o.orderNo)} aria-label={`${o.orderNo} 선택`} />
              <button onClick={() => setOpen(open === o.orderNo ? null : o.orderNo)} className="contents text-left">
                <span className="micro">{o.orderNo}</span>
                <span className="micro text-ash max-md:col-start-2 whitespace-nowrap">{fmtDate(o.createdAt)}</span>
                <span className="text-sm truncate max-md:col-start-2">
                  {o.recipient} · {o.items.map((i) => `${i.name.toUpperCase()}${i.color ? ` ${i.color}` : ''}(${i.size})×${i.qty}`).join(', ')}
                  {o.adminMemo && <span className="ml-2 text-amber-300">● 메모</span>}
                </span>
                <span className="micro max-md:col-start-2">{won(o.total)}</span>
                <span className={`micro max-md:col-start-2 ${o.status === 'paid' ? 'text-signal' : o.status === 'preparing' ? 'text-amber-300' : o.status === 'pending' ? 'text-ash/60' : 'text-ash'}`}>
                  ● {ORDER_STATUS[o.status]}
                </span>
              </button>
            </div>
            {open === o.orderNo && <OrderDetail o={o} onReload={load} />}
          </li>
        ))}
        {!loading && !shown.length && <li className="py-10 text-ash text-sm">해당하는 주문이 없어요.</li>}
      </ul>
    </div>
  )
}

/** "주문번호,송장번호" 줄 단위로 붙여넣으면 송장 등록 + 배송중 처리 */
function TrackingImport({ onDone }: { onDone: () => void }) {
  const [courier, setCourier] = useState(COURIERS[0])
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const rows = text
    .split(/\r?\n/)
    .map((l) => l.split(/[,\t]/).map((x) => x.trim()))
    .filter((p) => p[0] && p[1] && !/주문번호/.test(p[0]))
    .map(([orderNo, trackingNo]) => ({ orderNo, trackingNo }))

  const run = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await api<{ changed: number; missing: string[] }>('/admin/orders/tracking', { method: 'POST', body: { trackingCompany: courier, rows } })
      setMsg(`${r.changed}건 등록 완료${r.missing.length ? ` · 찾지 못했거나 결제 전인 주문 ${r.missing.length}건: ${r.missing.slice(0, 5).join(', ')}${r.missing.length > 5 ? ' …' : ''}` : ''}`)
      setText('')
      onDone()
    } catch (e) {
      setMsg(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="border border-line p-4 mb-4 space-y-3">
      <p className="text-sm text-bone/80">
        택배사에서 받은 송장 파일의 <b>주문번호, 송장번호</b> 두 칸을 복사해 붙여넣으세요. (엑셀에서 두 열을 복사하면 그대로 붙어요) 등록하면 ‘배송중’으로 바뀌어요.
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
          placeholder={'IJN202612011030001234\t123456789012\nIJN202612011045005678\t123456789013'}
          className="flex-1 min-w-[260px] bg-transparent border border-line p-2.5 text-sm font-mono outline-none focus:border-bone"
        />
        <button onClick={run} disabled={!rows.length || busy} className="btn btn-solid h-9! px-4! disabled:opacity-40">
          {busy ? '등록 중…' : `${rows.length}건 등록`}
        </button>
      </div>
      {msg && <p className="micro text-ash leading-relaxed">{msg}</p>}
    </div>
  )
}

function OrderDetail({ o, onReload }: { o: AdminOrder; onReload: () => void }) {
  const paidFlow = FLOW.includes(o.status)
  const [status, setStatus] = useState(paidFlow ? o.status : 'paid')
  const [courier, setCourier] = useState(o.trackingCompany)
  const [tracking, setTracking] = useState(o.trackingNo)
  const [memo, setMemo] = useState(o.adminMemo)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const save = async () => {
    setBusy(true)
    setMsg(null)
    try {
      if (paidFlow) await api(`/admin/orders/${o.orderNo}`, { method: 'PUT', body: { status, trackingCompany: courier, trackingNo: tracking, adminMemo: memo } })
      else await api(`/admin/orders/${o.orderNo}/memo`, { method: 'PUT', body: { adminMemo: memo } })
      onReload()
    } catch (e) {
      setMsg(errMsg(e))
    } finally {
      setBusy(false)
    }
  }

  const cancel = async () => {
    const reason = prompt('취소 사유를 적어 주세요. (손님에게 보여요)\n취소하면 재고가 돌아오고 입출고 기록에 남아요.\n※ 돈을 돌려주는 환불은 이니시스 상점관리자에서 따로 해야 해요.')
    if (!reason?.trim()) return
    setBusy(true)
    try {
      await api(`/admin/orders/${o.orderNo}/cancel`, { method: 'POST', body: { reason: reason.trim() } })
      onReload()
    } catch (e) {
      setMsg(errMsg(e))
      setBusy(false)
    }
  }

  return (
    <div className="pb-6 pl-[44px] grid lg:grid-cols-[1fr_1.2fr] gap-8 text-sm">
      <div className="space-y-4">
        <dl className="grid grid-cols-[72px_1fr] gap-y-1.5 text-bone/85">
          <dt className="text-ash">받는분</dt>
          <dd>
            {o.recipient} · {phoneText(o.phone)}
          </dd>
          <dt className="text-ash">주소</dt>
          <dd>
            ({o.zip}) {o.addr1} {o.addr2}
          </dd>
          {o.memo && (
            <>
              <dt className="text-ash">배송메모</dt>
              <dd>{o.memo}</dd>
            </>
          )}
          <dt className="text-ash">회원</dt>
          <dd>
            {o.user.name || '-'} {o.user.email && <span className="text-ash">· {o.user.email}</span>} <span className="text-ash">({o.user.provider})</span>
          </dd>
          <dt className="text-ash">결제</dt>
          <dd>
            상품 {won(o.itemsTotal)} + 배송비 {won(o.shippingFee)} = <b>{won(o.total)}</b>
            <span className="text-ash"> · {o.payMethod === 'bank' ? '계좌이체' : '카드'}{o.pgMode === 'mock' && ' (가짜 결제)'}</span>
          </dd>
          {o.paidAt && (
            <>
              <dt className="text-ash">결제일</dt>
              <dd>{fmtDate(o.paidAt)}</dd>
            </>
          )}
          {o.shippedAt && (
            <>
              <dt className="text-ash">출고</dt>
              <dd>{fmtDate(o.shippedAt)}</dd>
            </>
          )}
          {o.deliveredAt && (
            <>
              <dt className="text-ash">배송완료</dt>
              <dd>{fmtDate(o.deliveredAt)}</dd>
            </>
          )}
          {o.cancelReason && (
            <>
              <dt className="text-ash">사유</dt>
              <dd className="text-signal">{o.cancelReason}</dd>
            </>
          )}
        </dl>
        <table className="w-full text-[13px] border-t border-line">
          <tbody>
            {o.items.map((i, idx) => (
              <tr key={idx} className="border-b border-line/60">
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
        {paidFlow ? (
          <div className="flex flex-wrap gap-2">
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={selectCls}>
              {FLOW.map((k) => (
                <option key={k} value={k}>
                  {ORDER_STATUS[k]}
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
        ) : (
          <p className="text-ash">{ORDER_STATUS[o.status]} 상태라 배송 정보는 바꿀 수 없어요. 메모만 남길 수 있어요.</p>
        )}
        <textarea
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          rows={2}
          maxLength={1000}
          placeholder="관리자 메모 (교환 요청, 사이즈 문의, CS 내용 등 — 손님에게 보이지 않아요)"
          className="w-full bg-transparent border border-line p-2.5 text-sm outline-none focus:border-bone"
        />
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={save} disabled={busy} className="btn btn-solid h-9! px-5!">
            저장
          </button>
          {paidFlow && (
            <button onClick={cancel} disabled={busy} className="btn btn-ghost h-9! px-4!">
              주문 취소 (재고 복구)
            </button>
          )}
          {msg && <span className="text-[12px] text-signal">{msg}</span>}
        </div>
        {paidFlow && (
          <p className="text-[12px] text-ash leading-relaxed">
            주문 취소는 상태와 재고만 되돌려요. 실제 결제 취소·환불은 KG이니시스 상점관리자에서 처리해 주세요.
          </p>
        )}
      </div>
    </div>
  )
}
