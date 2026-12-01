import { useEffect, useMemo, useState } from 'react'
import { won } from '../../lib/format'
import { db, kstDate, LOW_STOCK, SIZES } from './utils'
import { Panel, Stat } from './ui'

interface O {
  id: string
  status: string
  total: number
  created_at: string
  order_items: { name: string; size: string; qty: number }[]
}
interface P {
  id: number
  name: string
  color: string | null
  active: boolean
  product_stock: { size: string; qty: number }[]
}

const SOLD = ['paid', 'preparing', 'shipped', 'delivered']

export default function Dashboard({ go }: { go: (tab: 'orders' | 'inventory', filter?: string) => void }) {
  const [orders, setOrders] = useState<O[] | null>(null)
  const [products, setProducts] = useState<P[]>([])
  const [now] = useState(() => Date.now())

  useEffect(() => {
    const since = new Date(now - 30 * 86400e3).toISOString()
    db()
      .from('orders')
      .select('id,status,total,created_at,order_items(name,size,qty)')
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .then(({ data }) => setOrders((data as O[]) ?? []))
    db()
      .from('products')
      .select('id,name,color,active,product_stock(size,qty)')
      .order('sort')
      .then(({ data }) => setProducts((data as P[]) ?? []))
  }, [now])

  const s = useMemo(() => {
    const list = orders ?? []
    const sold = list.filter((o) => SOLD.includes(o.status))
    const t = kstDate(new Date(now).toISOString())
    const todays = sold.filter((o) => kstDate(o.created_at) === t)
    // 최근 7일 일별 매출
    const days = Array.from({ length: 7 }, (_, i) => kstDate(new Date(now - (6 - i) * 86400e3).toISOString()))
    const daily = days.map((d) => {
      const os = sold.filter((o) => kstDate(o.created_at) === d)
      return { d, n: os.length, sum: os.reduce((a, o) => a + o.total, 0) }
    })
    // 30일 베스트 (상품·사이즈별 판매 수량)
    const best = new Map<string, number>()
    sold.forEach((o) => o.order_items.forEach((i) => best.set(i.name, (best.get(i.name) ?? 0) + i.qty)))
    // 재고 경고
    const skus = products
      .filter((p) => p.active)
      .flatMap((p) => SIZES.map((size) => ({ p, size, qty: p.product_stock.find((x) => x.size === size)?.qty ?? 0 })))
    return {
      todayN: todays.length,
      todaySum: todays.reduce((a, o) => a + o.total, 0),
      toShip: list.filter((o) => o.status === 'paid' || o.status === 'preparing').length,
      shipping: list.filter((o) => o.status === 'shipped').length,
      monthSum: sold.reduce((a, o) => a + o.total, 0),
      monthN: sold.length,
      daily,
      best: [...best.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5),
      out: skus.filter((x) => x.qty === 0),
      low: skus.filter((x) => x.qty > 0 && x.qty <= LOW_STOCK).sort((a, b) => a.qty - b.qty),
    }
  }, [orders, products, now])

  if (!orders) return <p className="text-ash text-sm">불러오는 중…</p>
  const max = Math.max(1, ...s.daily.map((d) => d.sum))

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line">
        <Stat label="오늘 주문" value={s.todayN} sub={won(s.todaySum)} />
        <button onClick={() => go('orders', 'toship')} className="text-left">
          <Stat label="출고 대기 →" value={s.toShip} sub="결제완료 + 상품준비중" tone={s.toShip ? 'bad' : undefined} />
        </button>
        <button onClick={() => go('orders', 'shipped')} className="text-left">
          <Stat label="배송중 →" value={s.shipping} sub="배송완료 처리 필요" />
        </button>
        <button onClick={() => go('inventory')} className="text-left">
          <Stat
            label="재고 경고 →"
            value={s.out.length + s.low.length}
            sub={`품절 ${s.out.length} · ${LOW_STOCK}개 이하 ${s.low.length}`}
            tone={s.out.length ? 'bad' : s.low.length ? 'warn' : undefined}
          />
        </button>
      </div>

      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6">
        <Panel title="최근 7일 매출" action={<span className="micro text-ash">30일 {won(s.monthSum)} · {s.monthN}건</span>}>
          <div className="flex items-end gap-2 h-44">
            {s.daily.map((d) => (
              <div key={d.d} className="flex-1 flex flex-col items-center justify-end gap-2 h-full group">
                <span className="text-[11px] text-ash opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                  {d.sum ? `${Math.round(d.sum / 1000)}k · ${d.n}건` : '-'}
                </span>
                <div className="w-full bg-bone/80 group-hover:bg-signal transition-colors" style={{ height: `${Math.max(2, (d.sum / max) * 100)}%` }} />
                <span className="micro text-ash">{d.d.slice(5).replace('-', '/')}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="30일 베스트">
          {s.best.length ? (
            <ol className="space-y-2.5">
              {s.best.map(([name, n], i) => (
                <li key={name} className="flex items-center gap-3 text-sm">
                  <span className="micro text-ash w-4">{i + 1}</span>
                  <span className="flex-1 truncate">{name.toUpperCase()}</span>
                  <span className="micro">{n}장</span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-ash text-sm">아직 판매가 없어요.</p>
          )}
        </Panel>
      </div>

      <Panel
        title="재고 경고"
        action={
          <button onClick={() => go('inventory')} className="micro text-ash hover:text-bone">
            재고 관리 →
          </button>
        }
      >
        {s.out.length + s.low.length ? (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2">
            {[...s.out, ...s.low].map(({ p, size, qty }) => (
              <li key={`${p.id}-${size}`} className="flex items-center gap-3 text-sm border-b border-line/60 py-1.5">
                <span className="flex-1 truncate">
                  {p.name.toUpperCase()} <span className="text-ash">{p.color}</span>
                </span>
                <span className="micro text-ash">{size}</span>
                <span className={`micro w-12 text-right ${qty === 0 ? 'text-signal' : 'text-amber-300'}`}>{qty === 0 ? '품절' : `${qty}개`}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ash text-sm">판매중인 모든 사이즈의 재고가 {LOW_STOCK}개보다 많아요.</p>
        )}
      </Panel>
    </div>
  )
}
