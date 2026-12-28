import { useEffect, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { useProducts } from '../context/ProductsContext'
import { api, ORDER_STATUS, PAID_STATUSES, type Order, errorText } from '../lib/api'
import { useGet } from '../lib/hooks'
import { won } from '../lib/format'
import OrderSummary from '../components/OrderSummary'

function Result({ title, eyebrow, children }: { title: string; eyebrow: string; children: ReactNode }) {
  return (
    <section className="min-h-[80svh] pt-16">
      <div className="px-5 md:px-8 py-16 md:py-24 max-w-3xl">
        <p className="micro text-ash">{eyebrow}</p>
        <h1 className="text-7xl md:text-9xl leading-[0.85] mt-3 mb-10">{title}</h1>
        {children}
      </div>
    </section>
  )
}

/** /pay/mock/:orderNo — 가짜(테스트) 결제창. INICIS_MODE=mock 일 때만 서버가 이 주소로 보내요. */
export function PayMock() {
  const { orderNo } = useParams()
  const { data, loading, error } = useGet<{ order: Order }>(`/orders/${orderNo}`)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const o = data?.order

  const done = async (result: 'success' | 'fail') => {
    setBusy(true)
    setErr('')
    try {
      const r = await api<{ redirect: string }>('/pay/mock/complete', { method: 'POST', body: { orderNo, result } })
      window.location.assign(r.redirect)
    } catch (e) {
      setErr(errorText(e))
      setBusy(false)
    }
  }

  return (
    <Result title="TEST PAY" eyebrow="Mock payment">
      <p className="text-[13px] text-amber-300 border border-amber-300/40 p-4 leading-relaxed mb-8">
        진짜 결제가 아니에요. 개발·시연용 가짜 결제창이라 카드나 계좌에서 돈이 나가지 않아요.
      </p>
      {loading ? (
        <p className="text-ash">불러오는 중…</p>
      ) : error ? (
        <p className="text-signal">{errorText(error)}</p>
      ) : (
        o && (
          <div className="space-y-6">
            <p className="micro text-ash">주문번호 {o.orderNo}</p>
            <p className="font-display text-5xl">{won(o.total)}</p>
            {o.status !== 'pending' ? (
              <p className="text-ash">이미 처리된 주문이에요. ({ORDER_STATUS[o.status]})</p>
            ) : (
              <div className="flex flex-col sm:flex-row gap-3">
                <button disabled={busy} onClick={() => done('success')} className="btn btn-solid">
                  결제 성공 처리
                </button>
                <button disabled={busy} onClick={() => done('fail')} className="btn btn-ghost">
                  결제 실패 처리
                </button>
              </div>
            )}
            {err && <p className="text-signal text-sm">{err}</p>}
          </div>
        )
      )}
    </Result>
  )
}

/** /order/complete/:orderNo — 결제가 끝나면 서버가 이 주소로 보내요 */
export function OrderComplete() {
  const { orderNo } = useParams()
  const { clear } = useCart()
  const { refresh } = useProducts()
  const { data, loading, error } = useGet<{ order: Order }>(`/orders/${orderNo}`)
  const o = data?.order
  const paid = Boolean(o && PAID_STATUSES.includes(o.status))

  useEffect(() => {
    if (!paid) return
    clear()
    refresh() // 줄어든 재고 반영
  }, [paid, clear, refresh])

  return (
    <Result title={paid ? 'THANK YOU.' : 'CHECKING…'} eyebrow={`Order ${orderNo}`}>
      {loading ? (
        <p className="text-ash">주문을 확인하고 있어요.</p>
      ) : error ? (
        <p className="text-signal">{errorText(error)}</p>
      ) : (
        o && (
          <div className="space-y-8">
            {paid ? (
              <p className="text-bone/80">주문이 완료되었습니다. 출고되면 마이페이지에서 송장번호를 확인할 수 있어요.</p>
            ) : (
              <p className="text-amber-300">아직 결제가 확인되지 않았어요. (현재 상태: {ORDER_STATUS[o.status]}) 잠시 뒤 마이페이지에서 다시 확인해 주세요.</p>
            )}
            <OrderSummary o={o} />
            <div className="flex flex-col sm:flex-row gap-3">
              <Link to="/account" className="btn btn-solid">
                주문 내역 보기
              </Link>
              <Link to="/shop" className="btn btn-ghost">
                계속 쇼핑하기
              </Link>
            </div>
          </div>
        )
      )}
    </Result>
  )
}

/** /order/fail — 결제 취소·실패 */
export function OrderFail() {
  const [sp] = useSearchParams()
  const why = sp.get('why') || '결제가 완료되지 않았어요.'
  const code = sp.get('code')
  return (
    <Result title="PAYMENT FAILED" eyebrow="Payment">
      <p className="text-bone/80">
        {why}
        {code ? <span className="text-ash"> (코드 {code})</span> : null}
      </p>
      <p className="text-sm text-ash mt-4 leading-relaxed">혹시 카드 결제 알림이 왔다면 1:1 문의로 주문번호와 함께 알려 주세요. 확인해서 바로 처리해 드릴게요.</p>
      <div className="flex flex-col sm:flex-row gap-3 mt-10">
        <Link to="/cart" className="btn btn-solid">
          장바구니로
        </Link>
        <Link to="/support" className="btn btn-ghost">
          1:1 문의
        </Link>
      </div>
    </Result>
  )
}
