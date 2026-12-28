import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useGet } from '../lib/hooks'
import { fmtDate } from '../lib/format'
import Dashboard from './admin/Dashboard'
import OrdersTab from './admin/OrdersTab'
import InventoryTab from './admin/InventoryTab'
import ProductsTab from './admin/ProductsTab'
import InquiriesTab from './admin/InquiriesTab'
import ReviewsTab from './admin/ReviewsTab'
import SettingsTab from './admin/SettingsTab'
import { downloadCsv } from './admin/utils'
import type { Tab } from './admin/types'

const TABS: [Tab, string][] = [
  ['dashboard', '대시보드'],
  ['orders', '주문·배송'],
  ['inventory', '재고'],
  ['products', '상품'],
  ['inquiries', '문의함'],
  ['reviews', '후기'],
  ['waitlist', '알림 신청'],
  ['settings', '설정'],
]

export default function Admin() {
  const { user, loaded } = useAuth()
  const [sp, setSp] = useSearchParams()
  const tab = (TABS.find(([k]) => k === sp.get('tab'))?.[0] ?? 'dashboard') as Tab
  const orderFilter = sp.get('filter') || 'active'

  const go = (t: Tab, filter?: string) => {
    const next: Record<string, string> = t === 'dashboard' ? {} : { tab: t }
    if (t === 'orders' && filter) next.filter = filter
    setSp(next)
    window.scrollTo({ top: 0 })
  }

  if (!loaded) return <Gate>확인 중…</Gate>
  if (!user) return <Navigate to="/login?next=/admin" replace />
  if (!user.isAdmin)
    return (
      <Gate>
        관리자 계정이 아니에요. 서버에서 <code className="text-bone">./deploy/make-admin.sh {user.loginId || '아이디'}</code> 를 실행하거나, 서버 .env 의 ADMIN_USERS 에{' '}
        <code className="text-bone">{user.accountId}</code> 를 넣고 다시 로그인해 주세요.
      </Gate>
    )

  const label = TABS.find(([k]) => k === tab)![1]

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-12 pb-6 border-b border-line flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="micro text-ash">
            Admin · {user.loginId || user.email || user.name}
          </p>
          <h1 className="mt-2 text-6xl md:text-7xl leading-none">{tab === 'dashboard' ? 'DASHBOARD' : label}</h1>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-3">
          {TABS.map(([k, l]) => (
            <button key={k} onClick={() => go(k)} className={`micro link-line ${tab === k ? 'active text-bone' : 'text-ash hover:text-bone'}`}>
              {l}
            </button>
          ))}
        </nav>
      </div>
      <div className="px-5 md:px-8 py-8">
        {tab === 'dashboard' && <Dashboard go={go} />}
        {tab === 'orders' && <OrdersTab key={orderFilter} initialFilter={orderFilter} />}
        {tab === 'inventory' && <InventoryTab />}
        {tab === 'products' && <ProductsTab goInventory={() => go('inventory')} />}
        {tab === 'inquiries' && <InquiriesTab />}
        {tab === 'reviews' && <ReviewsTab />}
        {tab === 'waitlist' && <WaitlistTab />}
        {tab === 'settings' && <SettingsTab />}
      </div>
    </section>
  )
}

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <section className="min-h-[70svh] pt-16 flex items-center px-5 md:px-8">
      <div>
        <p className="micro text-ash">Admin</p>
        <p className="mt-4 text-bone/80 max-w-xl leading-relaxed">{children}</p>
        <Link to="/" className="btn btn-ghost mt-8">
          Home
        </Link>
      </div>
    </section>
  )
}

/* ───────────── 알림 신청 ───────────── */
function WaitlistTab() {
  const { data, loading } = useGet<{ rows: { email: string; source: string; createdAt: string }[] }>('/admin/waitlist')
  const [q, setQ] = useState('')
  const rows = (data?.rows ?? []).filter((r) => r.email.includes(q.trim().toLowerCase()))

  const csv = () =>
    downloadCsv(`injesusname-waitlist-${new Date().toISOString().slice(0, 10)}.csv`, [
      ['email', 'source', 'created_at'],
      ...rows.map((r) => [r.email, r.source, r.createdAt]),
    ])

  return (
    <div>
      <div className="flex flex-wrap items-center gap-4 mb-6">
        <span className="micro text-ash">{loading ? '불러오는 중…' : `${data?.rows.length ?? 0}명`}</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이메일 검색" className="bg-transparent border border-line px-2.5 h-9 text-sm outline-none focus:border-bone w-56" />
        <button onClick={csv} disabled={!rows.length} className="btn btn-ghost h-10! px-5!">
          CSV 다운로드
        </button>
      </div>
      <ul className="divide-y divide-line border-y border-line max-w-2xl">
        {rows.map((r) => (
          <li key={r.email} className="py-3 flex justify-between gap-4 text-sm">
            <span>{r.email}</span>
            <span className="micro text-ash">
              {r.source} · {fmtDate(r.createdAt)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}
