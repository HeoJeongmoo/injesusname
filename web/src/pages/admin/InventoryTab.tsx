import { useCallback, useEffect, useMemo, useState } from 'react'
import { useProducts } from '../../context/ProductsContext'
import { api, qs } from '../../lib/api'
import { fmtDate } from '../../lib/format'
import { downloadCsv, errMsg, input, LOW_STOCK, REASONS, selectCls, SIZES, today } from './utils'
import { Panel } from './ui'

interface Row {
  productId: number
  name: string
  productColor: string
  active: boolean
  image: string
  variantId: number
  color: string
  size: string
  stock: number
}
interface P {
  id: number
  name: string
  color: string
  active: boolean
  image: string
  variants: Row[]
}
interface M {
  id: number
  productId: number | null
  productName: string
  color: string
  size: string
  change: number
  qtyAfter: number
  reason: string
  memo: string
  orderNo: string
  createdBy: string
  createdAt: string
}

type Mode = 'inbound' | 'count'
type ManualReason = 'inbound' | 'return' | 'damage'

export default function InventoryTab() {
  const [rows, setRows] = useState<P[]>([])
  const [moves, setMoves] = useState<M[] | null>(null)
  const [mode, setMode] = useState<Mode>('inbound')
  const [reason, setReason] = useState<ManualReason>('inbound')
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [onlyActive, setOnlyActive] = useState(true)
  const [histProduct, setHistProduct] = useState<number | 'all'>('all')
  const { refresh } = useProducts()

  const load = useCallback(async () => {
    try {
      const r = await api<{ rows: Row[] }>('/admin/stock')
      const map = new Map<number, P>()
      for (const v of r.rows) {
        if (!map.has(v.productId)) map.set(v.productId, { id: v.productId, name: v.name, color: v.productColor, active: v.active, image: v.image, variants: [] })
        map.get(v.productId)!.variants.push(v)
      }
      setRows([...map.values()])
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) })
    }
  }, [])

  const loadMoves = useCallback(async () => {
    try {
      const r = await api<{ movements: M[] }>('/admin/stock/movements' + qs({ productId: histProduct === 'all' ? '' : histProduct }))
      setMoves(r.movements)
    } catch {
      setMoves([])
    }
  }, [histProduct])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadMoves()
  }, [loadMoves])

  // 표의 사이즈 칸: 기본 S·M·L·XL + 상품에 따로 있는 사이즈
  const sizeCols = useMemo(() => {
    const extra = new Set<string>()
    rows.forEach((p) => p.variants.forEach((v) => !SIZES.includes(v.size) && extra.add(v.size)))
    return [...SIZES, ...extra]
  }, [rows])

  // 색상 옵션이 있는 상품은 같은 사이즈가 여러 줄일 수 있어서, 표에서는 사이즈별 합계를 보여 주고 입력은 첫 옵션에 들어가요
  const cell = (p: P, s: string) => p.variants.find((x) => x.size === s)
  const qty = (p: P, s: string) => p.variants.filter((x) => x.size === s).reduce((n, x) => n + x.stock, 0)
  const key = (id: number, s: string) => `${id}:${s}`
  const list = rows.filter((r) => !onlyActive || r.active)
  const names = useMemo(() => new Map(rows.map((r) => [r.id, `${r.name.toUpperCase()}${r.color ? ` · ${r.color}` : ''}`])), [rows])

  // 입력된 칸만 모아 변경 목록 만들기
  const changes = Object.entries(draft)
    .filter(([, v]) => v.trim() !== '')
    .map(([k, v]) => {
      const [id, size] = k.split(':')
      const p = rows.find((r) => r.id === Number(id))!
      const n = Math.trunc(Number(v))
      const cur = qty(p, size)
      const delta = mode === 'count' ? n - cur : reason === 'damage' ? -Math.abs(n) : Math.abs(n)
      return { id: Number(id), size, n, cur, delta, next: cur + delta, variantId: cell(p, size)!.variantId }
    })
    .filter((c) => Number.isFinite(c.n) && c.delta !== 0)
  const invalid = changes.some((c) => c.next < 0)

  const apply = async () => {
    if (!changes.length || invalid) return
    setBusy(true)
    setMsg(null)
    try {
      const r = await api<{ changed: number }>('/admin/stock/apply', {
        method: 'POST',
        body: {
          mode: mode === 'count' ? 'count' : reason,
          memo,
          items: changes.map((c) => ({ variantId: c.variantId, qty: mode === 'count' ? c.n : Math.abs(c.delta) })),
        },
      })
      setMsg({ ok: true, text: `${r.changed}개 옵션 반영 완료` })
      setDraft({})
      setMemo('')
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) })
    }
    setBusy(false)
    load()
    loadMoves()
    refresh()
  }

  const exportStock = () =>
    downloadCsv(`injesusname-재고-${today()}.csv`, [
      ['상품ID', '상품명', '색상', '판매중', ...sizeCols, '합계'],
      ...rows.map((p) => [p.id, p.name, p.color, p.active ? 'Y' : 'N', ...sizeCols.map((s) => qty(p, s)), sizeCols.reduce((n, s) => n + qty(p, s), 0)]),
    ])

  const totals = sizeCols.map((s) => list.reduce((n, p) => n + qty(p, s), 0))
  const hist = moves ?? []

  return (
    <div className="space-y-8">
      {/* 작업 선택 */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex border border-line">
          {(
            [
              ['inbound', '입고 · 출고 처리'],
              ['count', '재고 실사'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => (setMode(k), setDraft({}))}
              className={`px-4 h-9 text-sm ${mode === k ? 'bg-bone text-ink' : 'text-ash hover:text-bone'}`}
            >
              {label}
            </button>
          ))}
        </div>
        {mode === 'inbound' && (
          <select value={reason} onChange={(e) => setReason(e.target.value as ManualReason)} className={selectCls}>
            <option value="inbound">입고 (+)</option>
            <option value="return">반품 입고 (+)</option>
            <option value="damage">불량·분실 (−)</option>
          </select>
        )}
        <label className="flex items-center gap-2 text-sm text-ash ml-2">
          <input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} /> 판매중 상품만
        </label>
        <button onClick={exportStock} className="micro text-ash hover:text-bone ml-auto">
          재고 CSV
        </button>
      </div>
      <p className="text-[13px] text-ash -mt-5">
        {mode === 'count'
          ? '창고에서 직접 센 수량을 입력하세요. 현재 재고와의 차이가 “실사 조정”으로 기록돼요.'
          : reason === 'damage'
            ? '빠지는 수량을 입력하세요. (예: 2 → 2장 차감)'
            : '들어온 수량을 입력하세요. (예: 20 → 현재 재고에 20장 추가)'}{' '}
        결제되면 재고는 자동으로 빠지고 “판매”로 기록됩니다.
      </p>

      {/* 재고 매트릭스 */}
      <div className="overflow-x-auto border border-line">
        <table className="w-full text-sm min-w-[640px]">
          <thead>
            <tr className="bg-ink-3 text-left">
              <th className="micro text-ash font-normal px-4 py-2.5">상품</th>
              {sizeCols.map((s) => (
                <th key={s} className="micro text-ash font-normal px-2 py-2.5 text-center w-28">
                  {s}
                </th>
              ))}
              <th className="micro text-ash font-normal px-4 py-2.5 text-right w-20">합계</th>
            </tr>
          </thead>
          <tbody>
            {list.map((p) => (
              <tr key={p.id} className={`border-t border-line ${p.active ? '' : 'opacity-50'}`}>
                <td className="px-4 py-2">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-11 bg-ink-2 shrink-0">{p.image && <img src={p.image} alt="" className="w-full h-full object-contain" />}</div>
                    <div className="min-w-0">
                      <p className="truncate">{p.name.toUpperCase()}</p>
                      <p className="text-[12px] text-ash truncate">
                        {p.color} {!p.active && '· 숨김'}
                      </p>
                    </div>
                  </div>
                </td>
                {sizeCols.map((s) => {
                  if (!cell(p, s)) return <td key={s} className="px-2 py-2 text-center text-ash/40">—</td>
                  const q = qty(p, s)
                  const c = changes.find((x) => x.id === p.id && x.size === s)
                  return (
                    <td key={s} className="px-2 py-2 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className={`w-7 text-right tabular-nums ${q === 0 ? 'text-signal' : q <= LOW_STOCK ? 'text-amber-300' : ''}`}>{q}</span>
                        <input
                          inputMode="numeric"
                          value={draft[key(p.id, s)] ?? ''}
                          onChange={(e) => setDraft((d) => ({ ...d, [key(p.id, s)]: e.target.value.replace(/[^\d]/g, '') }))}
                          placeholder={mode === 'count' ? '실사' : reason === 'damage' ? '−' : '+'}
                          className={`${input} h-8! w-14 px-1.5! text-center ${c && c.next < 0 ? 'border-signal!' : c ? 'border-bone!' : ''}`}
                        />
                      </div>
                      {c && <p className={`text-[11px] mt-0.5 ${c.next < 0 ? 'text-signal' : 'text-ash'}`}>→ {c.next}</p>}
                    </td>
                  )
                })}
                <td className="px-4 py-2 text-right tabular-nums">{sizeCols.reduce((n, s) => n + qty(p, s), 0)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-line bg-ink-2">
              <td className="px-4 py-2.5 micro text-ash">합계</td>
              {totals.map((t, i) => (
                <td key={sizeCols[i]} className="px-2 py-2.5 text-center tabular-nums">
                  {t}
                </td>
              ))}
              <td className="px-4 py-2.5 text-right tabular-nums">{totals.reduce((a, b) => a + b, 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      {/* 반영 바 */}
      <div className="sticky bottom-4 z-10 bg-ink/95 backdrop-blur border border-line p-3 flex flex-wrap items-center gap-3">
        <span className="micro text-bone">{changes.length ? `${changes.length}개 옵션 변경` : '변경 없음'}</span>
        <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (예: 2차 생산분, 공장 불량 회수)" className={`${input} flex-1 min-w-[200px]`} />
        {changes.length > 0 && (
          <button onClick={() => setDraft({})} className="micro text-ash hover:text-bone">
            입력 지우기
          </button>
        )}
        <button onClick={apply} disabled={!changes.length || invalid || busy} className="btn btn-solid h-9! px-5! disabled:opacity-40">
          {busy ? '반영 중…' : '반영'}
        </button>
        {invalid && <span className="text-[12px] text-signal">재고가 0보다 작아지는 칸이 있어요.</span>}
        {msg && <span className={`text-[12px] ${msg.ok ? 'text-ash' : 'text-signal'}`}>{msg.text}</span>}
      </div>

      {/* 입출고 기록 */}
      <Panel
        title="입출고 기록"
        action={
          <select value={histProduct} onChange={(e) => setHistProduct(e.target.value === 'all' ? 'all' : Number(e.target.value))} className={`${selectCls} h-8!`}>
            <option value="all">전체 상품</option>
            {rows.map((r) => (
              <option key={r.id} value={r.id}>
                {names.get(r.id)}
              </option>
            ))}
          </select>
        }
      >
        {moves === null ? (
          <p className="text-ash text-sm">불러오는 중…</p>
        ) : hist.length ? (
          <div className="overflow-x-auto max-h-[480px]">
            <table className="w-full text-[13px] min-w-[640px]">
              <thead className="sticky top-0 bg-ink">
                <tr className="text-left text-ash">
                  <th className="font-normal py-1.5">일시</th>
                  <th className="font-normal">구분</th>
                  <th className="font-normal">상품</th>
                  <th className="font-normal text-center">사이즈</th>
                  <th className="font-normal text-right">변동</th>
                  <th className="font-normal text-right">이후</th>
                  <th className="font-normal pl-4">메모 · 처리자</th>
                </tr>
              </thead>
              <tbody>
                {hist.map((m) => (
                  <tr key={m.id} className="border-t border-line/60">
                    <td className="py-1.5 text-ash whitespace-nowrap">{fmtDate(m.createdAt)}</td>
                    <td>{REASONS[m.reason] ?? m.reason}</td>
                    <td className="truncate max-w-[220px]">{m.productName.toUpperCase()}{m.color && <span className="text-ash"> · {m.color}</span>}</td>
                    <td className="text-center">{m.size}</td>
                    <td className={`text-right tabular-nums ${m.change > 0 ? 'text-emerald-300' : 'text-signal'}`}>
                      {m.change > 0 ? `+${m.change}` : m.change}
                    </td>
                    <td className="text-right tabular-nums">{m.qtyAfter}</td>
                    <td className="pl-4 text-ash truncate max-w-[300px]">
                      {[m.orderNo, m.memo, m.createdBy === 'system' ? '자동' : m.createdBy].filter(Boolean).join(' · ')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-ash text-sm">아직 기록이 없어요. 입고·실사를 반영하거나 주문이 결제되면 여기에 쌓여요.</p>
        )}
      </Panel>
    </div>
  )
}
