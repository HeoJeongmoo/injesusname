import { useCallback, useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { PRODUCT_SELECT, useProducts } from '../context/ProductsContext'
import { supabase } from '../lib/supabase'
import { setNext } from '../lib/api'
import { fmtDate } from '../lib/format'
import Dashboard from './admin/Dashboard'
import OrdersTab from './admin/OrdersTab'
import InventoryTab from './admin/InventoryTab'
import { downloadCsv, input, LOW_STOCK, SIZES } from './admin/utils'

type Tab = 'dashboard' | 'orders' | 'inventory' | 'products' | 'waitlist'

export default function Admin() {
  const { user } = useAuth()
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null)
  const [tab, setTab] = useState<Tab>('dashboard')
  const [orderFilter, setOrderFilter] = useState('active')
  const go = (t: Tab, filter?: string) => {
    if (filter) setOrderFilter(filter)
    setTab(t)
    window.scrollTo({ top: 0 })
  }

  useEffect(() => {
    if (!supabase || !user) return
    supabase.rpc('is_admin').then(({ data }) => setIsAdmin(Boolean(data)))
  }, [user])

  if (!supabase) return <Gate>Supabase 키를 설정하면 관리자 페이지를 쓸 수 있어요. (docs/SETUP.md)</Gate>
  if (!user) {
    setNext('/admin')
    return <Navigate to="/login" replace />
  }
  if (isAdmin === null) return <Gate>확인 중…</Gate>
  if (!isAdmin) return <Gate>관리자 계정이 아니에요. Supabase의 admins 테이블에 {user.email || '이 계정의 이메일'}을 추가해 주세요.</Gate>

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-12 pb-6 border-b border-line flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="micro text-ash">Admin · {user.email}</p>
          <h1 className="mt-2 text-6xl md:text-7xl leading-none">DASHBOARD</h1>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-3">
          {(
            [
              ['dashboard', '대시보드'],
              ['orders', '주문·배송'],
              ['inventory', '재고'],
              ['products', '상품'],
              ['waitlist', '알림 신청'],
            ] as const
          ).map(([k, label]) => (
            <button key={k} onClick={() => go(k, k === 'orders' ? 'active' : undefined)} className={`micro link-line ${tab === k ? 'active text-bone' : 'text-ash hover:text-bone'}`}>
              {label}
            </button>
          ))}
        </nav>
      </div>
      <div className="px-5 md:px-8 py-8">
        {tab === 'dashboard' && <Dashboard go={go} />}
        {tab === 'orders' && <OrdersTab key={orderFilter} initialFilter={orderFilter} />}
        {tab === 'inventory' && <InventoryTab />}
        {tab === 'products' && <ProductsTab goInventory={() => go('inventory')} />}
        {tab === 'waitlist' && <WaitlistTab />}
      </div>
    </section>
  )
}

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <section className="min-h-[70svh] pt-16 flex items-center px-5 md:px-8">
      <div>
        <p className="micro text-ash">Admin</p>
        <p className="mt-4 text-bone/80 max-w-lg leading-relaxed">{children}</p>
        <Link to="/" className="btn btn-ghost mt-8">
          Home
        </Link>
      </div>
    </section>
  )
}

/* ───────────── 상품·재고 ───────────── */
interface PRow {
  id: number
  name: string
  color: string | null
  price: number
  category: 'men' | 'women' | 'unisex'
  front: string | null
  back: string | null
  tag: string | null
  description: string | null
  active: boolean
  sort: number
  product_stock: { size: string; qty: number }[]
}

function ProductsTab({ goInventory }: { goInventory: () => void }) {
  const [rows, setRows] = useState<PRow[]>([])
  const { refresh } = useProducts()

  const load = useCallback(async () => {
    const { data } = await supabase!.from('products').select(`${PRODUCT_SELECT},active,sort`).order('sort').order('id')
    setRows((data as PRow[]) ?? [])
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const add = async () => {
    const { error } = await supabase!.from('products').insert({ name: 'new tee', price: 39000, active: false, sort: rows.length })
    if (error) alert(error.message)
    load()
  }

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <button onClick={add} className="btn btn-solid h-10! px-5!">
          + 상품 추가
        </button>
        <span className="micro text-ash">숨김 상태로 추가돼요. 정보를 채우고 재고 탭에서 입고한 뒤 “판매중”을 켜세요.</span>
      </div>
      {!rows.length && <p className="text-ash text-sm">상품이 없어요. supabase/seed.sql 을 실행하면 지금 사이트의 상품이 들어가요.</p>}
      <ul className="space-y-3">
        {rows.map((r) => (
          <ProductEditor
            key={r.id}
            row={r}
            goInventory={goInventory}
            onSaved={() => {
              load()
              refresh()
            }}
          />
        ))}
      </ul>
    </div>
  )
}

function ProductEditor({ row, onSaved, goInventory }: { row: PRow; onSaved: () => void; goInventory: () => void }) {
  const [p, setP] = useState(row)
  const stockOf = (s: string) => row.product_stock.find((x) => x.size === s)?.qty ?? 0
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const set = <K extends keyof PRow>(k: K, v: PRow[K]) => setP((x) => ({ ...x, [k]: v }))

  const upload = async (side: 'front' | 'back', file: File) => {
    const path = `${row.id}/${side}-${Date.now()}.${file.name.split('.').pop()}`
    const { error } = await supabase!.storage.from('products').upload(path, file, { upsert: true })
    if (error) return setMsg(error.message)
    set(side, supabase!.storage.from('products').getPublicUrl(path).data.publicUrl)
  }

  const save = async () => {
    setBusy(true)
    setMsg(null)
    const { error } = await supabase!
      .from('products')
      .update({
        name: p.name,
        color: p.color || null,
        price: Number(p.price) || 0,
        category: p.category,
        front: p.front || null,
        back: p.back || null,
        tag: p.tag || null,
        description: p.description || null,
        active: p.active,
        sort: Number(p.sort) || 0,
      })
      .eq('id', row.id)
    setBusy(false)
    if (error) setMsg(error.message)
    else {
      setMsg('저장됨')
      onSaved()
    }
  }

  const total = SIZES.reduce((n, s) => n + stockOf(s), 0)

  return (
    <li className={`border border-line p-4 grid lg:grid-cols-[150px_1fr] gap-5 ${p.active ? '' : 'opacity-60'}`}>
      <div className="grid grid-cols-2 lg:grid-cols-1 gap-2">
        {(['front', 'back'] as const).map((side) => (
          <label key={side} className="block cursor-pointer">
            <div className="aspect-[4/5] bg-ink-2 flex items-center justify-center overflow-hidden">
              {p[side] ? <img src={p[side]!} alt="" className="w-full h-full object-contain p-2" /> : <span className="micro text-ash">{side}</span>}
            </div>
            <span className="micro text-ash block mt-1">{side} 이미지 바꾸기</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files?.[0] && upload(side, e.target.files[0])} />
          </label>
        ))}
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2 items-center">
          <span className="micro text-ash w-10">#{row.id}</span>
          <input value={p.name} onChange={(e) => set('name', e.target.value)} placeholder="상품명" className={`${input} w-56`} />
          <input value={p.color ?? ''} onChange={(e) => set('color', e.target.value)} placeholder="색상" className={`${input} w-32`} />
          <input type="number" value={p.price} onChange={(e) => set('price', Number(e.target.value))} className={`${input} w-28`} />
          <input value={p.tag ?? ''} onChange={(e) => set('tag', e.target.value)} placeholder="태그 (NEW)" className={`${input} w-28`} />
          <select value={p.category} onChange={(e) => set('category', e.target.value as PRow['category'])} className={`${input} bg-ink`}>
            <option value="unisex">unisex</option>
            <option value="men">men</option>
            <option value="women">women</option>
          </select>
          <input type="number" value={p.sort} onChange={(e) => set('sort', Number(e.target.value))} title="정렬 순서 (작을수록 앞)" className={`${input} w-16`} />
          <label className="flex items-center gap-2 text-sm ml-2">
            <input type="checkbox" checked={p.active} onChange={(e) => set('active', e.target.checked)} /> 판매중
          </label>
        </div>
        <textarea
          value={p.description ?? ''}
          onChange={(e) => set('description', e.target.value)}
          placeholder="상품 설명"
          rows={2}
          className="w-full bg-transparent border border-line p-2.5 text-sm outline-none focus:border-bone"
        />
        <div className="flex flex-wrap items-center gap-3">
          <span className="micro text-ash">재고</span>
          {SIZES.map((s) => (
            <span key={s} className="text-sm">
              {s} <b className={`font-normal tabular-nums ${stockOf(s) === 0 ? 'text-signal' : stockOf(s) <= LOW_STOCK ? 'text-amber-300' : 'text-bone'}`}>{stockOf(s)}</b>
            </span>
          ))}
          <span className="micro text-ash">합계 {total}</span>
          <button onClick={goInventory} className="micro text-ash hover:text-bone link-line">
            입고·수정은 재고 탭 →
          </button>
          <button onClick={save} disabled={busy} className="btn btn-solid h-9! px-5! ml-auto">
            {busy ? '저장 중…' : '저장'}
          </button>
          {msg && <span className={`micro ${msg === '저장됨' ? 'text-ash' : 'text-signal'}`}>{msg}</span>}
        </div>
      </div>
    </li>
  )
}

/* ───────────── 알림 신청 ───────────── */
function WaitlistTab() {
  const [rows, setRows] = useState<{ email: string; source: string | null; created_at: string }[]>([])

  useEffect(() => {
    supabase!
      .from('waitlist')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data }) => setRows(data ?? []))
  }, [])

  const csv = () =>
    downloadCsv(`injesusname-waitlist-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['email', 'source', 'created_at'],
      ...rows.map((r) => [r.email, r.source, r.created_at]),
    ])

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <span className="micro text-ash">{rows.length}명</span>
        <button onClick={csv} disabled={!rows.length} className="btn btn-ghost h-10! px-5!">
          CSV 다운로드
        </button>
      </div>
      <ul className="divide-y divide-line border-y border-line max-w-2xl">
        {rows.map((r) => (
          <li key={r.email} className="py-3 flex justify-between gap-4 text-sm">
            <span>{r.email}</span>
            <span className="micro text-ash">
              {r.source} · {fmtDate(r.created_at)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
