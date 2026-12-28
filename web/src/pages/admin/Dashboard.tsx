import { errorText } from '../../lib/api'
import { useGet } from '../../lib/hooks'
import { won } from '../../lib/format'
import { Panel, Stat } from './ui'
import type { Tab } from './types'

interface Summary {
  newOrders: number
  openInquiries: number
  newReviews: number
  lowStock: { productId: number; name: string; productColor: string; variantId: number; color: string; size: string; stock: number }[]
  today: { count: number; total: number }
  toShip: number
  shipping: number
  daily: { day: string; total: number; count: number }[]
  month: { count: number; total: number }
  best: { name: string; qty: number }[]
  waitlist: number
}

const SAMPLE_LABEL: Record<string, string> = {
  bizNo: '사업자등록번호',
  mailOrderNo: '통신판매업 신고번호',
  address: '주소',
  privacyOfficer: '개인정보 보호책임자',
  email: '이메일',
  phone: '고객센터 번호',
  hours: '운영 시간',
}

export default function Dashboard({ go }: { go: (tab: Tab, filter?: string) => void }) {
  const { data: s, error } = useGet<Summary>('/admin/summary')
  const { data: st } = useGet<{ sampleKeys: string[]; pgMode: string }>('/admin/settings')

  if (error) return <p className="text-signal text-sm">{errorText(error)}</p>
  if (!s) return <p className="text-ash text-sm">불러오는 중…</p>
  const max = Math.max(1, ...s.daily.map((d) => d.total))
  const out = s.lowStock.filter((x) => x.stock === 0)
  const low = s.lowStock.filter((x) => x.stock > 0)

  return (
    <div className="space-y-8">
      {(st?.pgMode === 'mock' || (st && st.sampleKeys.length > 0)) && (
        <div className="border border-amber-300/50 px-5 py-4 text-sm text-amber-200 space-y-1.5">
          {st.pgMode === 'mock' && <p>● 지금은 <b>가짜 결제(시연) 모드</b>예요. 주문은 되지만 돈은 오가지 않아요. 이니시스 계약 후 서버 .env 를 바꿔 주세요.</p>}
          {st.sampleKeys.length > 0 && (
            <p>
              ● 사업자 정보에 샘플 값이 남아 있어요: {st.sampleKeys.map((k) => SAMPLE_LABEL[k] ?? k).join(', ')}.{' '}
              <button onClick={() => go('settings')} className="underline">
                설정에서 바꾸기 →
              </button>
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-line border border-line">
        <Stat label="오늘 결제" value={s.today.count} sub={won(s.today.total)} />
        <button onClick={() => go('orders', 'toship')} className="text-left">
          <Stat label="출고 대기 →" value={s.toShip} sub={`새 주문 ${s.newOrders} · 준비중 ${s.toShip - s.newOrders}`} tone={s.toShip ? 'bad' : undefined} />
        </button>
        <button onClick={() => go('orders', 'shipping')} className="text-left">
          <Stat label="배송중 →" value={s.shipping} sub="배송완료 처리 필요" />
        </button>
        <button onClick={() => go('inventory')} className="text-left">
          <Stat
            label="재고 경고 →"
            value={s.lowStock.length}
            sub={`품절 ${out.length} · 3개 이하 ${low.length}`}
            tone={out.length ? 'bad' : low.length ? 'warn' : undefined}
          />
        </button>
        <button onClick={() => go('inquiries')} className="text-left">
          <Stat label="답변 대기 문의 →" value={s.openInquiries} tone={s.openInquiries ? 'warn' : undefined} />
        </button>
        <button onClick={() => go('reviews')} className="text-left">
          <Stat label="답글 없는 새 후기 →" value={s.newReviews} sub="최근 14일" />
        </button>
        <button onClick={() => go('waitlist')} className="text-left">
          <Stat label="드롭 알림 신청 →" value={s.waitlist} />
        </button>
        <Stat label="30일 매출" value={<span className="text-3xl md:text-4xl">{won(s.month.total)}</span>} sub={`${s.month.count}건`} />
      </div>

      <div className="grid lg:grid-cols-[1.4fr_1fr] gap-6">
        <Panel title="최근 7일 매출 (결제 기준)">
          <div className="flex items-end gap-2 h-44">
            {s.daily.map((d) => (
              <div key={d.day} className="flex-1 flex flex-col items-center justify-end gap-2 h-full group">
                <span className="text-[11px] text-ash opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                  {d.total ? `${Math.round(d.total / 1000)}k · ${d.count}건` : '-'}
                </span>
                <div className="w-full bg-bone/80 group-hover:bg-signal transition-colors" style={{ height: `${Math.max(2, (d.total / max) * 100)}%` }} />
                <span className="micro text-ash">{d.day.slice(5).replace('-', '/')}</span>
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="30일 베스트">
          {s.best.length ? (
            <ol className="space-y-2.5">
              {s.best.map((b, i) => (
                <li key={b.name} className="flex items-center gap-3 text-sm">
                  <span className="micro text-ash w-4">{i + 1}</span>
                  <span className="flex-1 truncate">{b.name.toUpperCase()}</span>
                  <span className="micro">{b.qty}장</span>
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
        {s.lowStock.length ? (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-2">
            {s.lowStock.map((x) => (
              <li key={x.variantId} className="flex items-center gap-3 text-sm border-b border-line/60 py-1.5">
                <span className="flex-1 truncate">
                  {x.name.toUpperCase()} <span className="text-ash">{x.productColor}</span>
                </span>
                <span className="micro text-ash">{[x.color, x.size].filter(Boolean).join(' ')}</span>
                <span className={`micro w-12 text-right ${x.stock === 0 ? 'text-signal' : 'text-amber-300'}`}>{x.stock === 0 ? '품절' : `${x.stock}개`}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-ash text-sm">판매중인 모든 사이즈의 재고가 3개보다 많아요.</p>
        )}
      </Panel>
    </div>
  )
}
