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
import { BannersTab, CouponsTab, EventsTab, NoticesTab, PointsTab, PopupsTab } from './admin/MarketingTabs'
import { downloadCsv } from './admin/utils'
import type { Tab } from './admin/types'

// 메뉴가 많아서 다섯 묶음으로 나눠요. 위 줄에서 묶음을 고르면 아래 줄에 그 안의 메뉴가 나와요.
const GROUPS: { label: string; tabs: [Tab, string][] }[] = [
  {
    label: '주문 관리',
    tabs: [
      ['dashboard', '대시보드'],
      ['orders', '주문·배송'],
      ['inventory', '재고'],
      ['products', '상품'],
    ],
  },
  {
    label: '고객',
    tabs: [
      ['inquiries', '문의함'],
      ['reviews', '후기'],
      ['points', '포인트'],
      ['waitlist', '알림 신청'],
    ],
  },
  {
    label: '마케팅',
    tabs: [
      ['coupons', '쿠폰'],
      ['events', '이벤트'],
    ],
  },
  {
    label: '사이트 꾸미기',
    tabs: [
      ['notices', '공지사항'],
      ['banners', '띠배너'],
      ['popups', '팝업'],
    ],
  },
  { label: '설정', tabs: [['settings', '설정']] },
]
const TABS = GROUPS.flatMap((g) => g.tabs)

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
  const group = GROUPS.find((g) => g.tabs.some(([k]) => k === tab))!

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-12 pb-6 border-b border-line flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="micro text-ash">
            Admin · {group.label} · {user.loginId || user.email || user.name}
          </p>
          <h1 className="mt-2 text-6xl md:text-7xl leading-none">{tab === 'dashboard' ? 'DASHBOARD' : label}</h1>
        </div>
        <nav className="flex flex-wrap border border-line">
          {GROUPS.map((g) => (
            <button
              key={g.label}
              onClick={() => go(g.tabs[0][0])}
              className={`px-4 h-10 text-[13px] border-r border-line last:border-r-0 transition-colors ${g === group ? 'bg-bone text-ink' : 'text-ash hover:text-bone'}`}
            >
              {g.label}
            </button>
          ))}
        </nav>
      </div>
      {group.tabs.length > 1 && (
        <nav className="px-5 md:px-8 border-b border-line flex flex-wrap gap-x-7">
          {group.tabs.map(([k, l]) => (
            <button key={k} onClick={() => go(k)} className={`micro py-4 border-b-2 -mb-px ${tab === k ? 'border-bone text-bone' : 'border-transparent text-ash hover:text-bone'}`}>
              {l}
            </button>
          ))}
        </nav>
      )}
      <div className="px-5 md:px-8 py-8">
        {tab === 'dashboard' && <Dashboard go={go} />}
        {tab === 'orders' && <OrdersTab key={orderFilter} initialFilter={orderFilter} />}
        {tab === 'inventory' && <InventoryTab />}
        {tab === 'products' && <ProductsTab goInventory={() => go('inventory')} />}
        {tab === 'inquiries' && <InquiriesTab />}
        {tab === 'reviews' && <ReviewsTab />}
        {tab === 'waitlist' && <WaitlistTab />}
        {tab === 'points' && <PointsTab />}
        {tab === 'coupons' && <CouponsTab />}
        {tab === 'events' && <EventsTab />}
        {tab === 'notices' && <NoticesTab />}
        {tab === 'banners' && <BannersTab />}
        {tab === 'popups' && <PopupsTab />}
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
