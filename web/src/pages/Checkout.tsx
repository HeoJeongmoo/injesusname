import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { useAuth } from '../context/AuthContext'
import { useProducts } from '../context/ProductsContext'
import { won } from '../lib/format'
import { api, errorText } from '../lib/api'
import { isMobileDevice, startPayment, type Payment } from '../lib/pay'
import { searchAddress } from '../lib/postcode'
import { variantOf } from '../types/product'

const ADDR_KEY = 'ijn_last_shipping'

interface Shipping {
  recipient: string
  phone: string
  zip: string
  addr1: string
  addr2: string
  memo: string
}

const EMPTY: Shipping = { recipient: '', phone: '', zip: '', addr1: '', addr2: '', memo: '' }
const MEMOS = ['문 앞에 놓아주세요', '경비실에 맡겨주세요', '배송 전 연락 바랍니다']

function loadShipping(): Shipping {
  try {
    return { ...EMPTY, ...JSON.parse(localStorage.getItem(ADDR_KEY) || '{}') }
  } catch {
    return EMPTY
  }
}

export default function Checkout() {
  const { lines, subtotal } = useCart()
  const { user, loaded, config } = useAuth()
  const { source, loading } = useProducts()
  const navigate = useNavigate()
  const [s, setS] = useState<Shipping>(loadShipping)
  const [payMethod, setPayMethod] = useState<'card' | 'bank'>('card')
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [orderNo, setOrderNo] = useState('')
  const [opened, setOpened] = useState(false)

  // 쿠폰·포인트
  const [couponInput, setCouponInput] = useState('')
  const [coupon, setCoupon] = useState<{ code: string; name: string; discount: number; base: number } | null>(null)
  const [couponMsg, setCouponMsg] = useState<string | null>(null)
  const [points, setPoints] = useState<{ balance: number; minUse: number; enabled: boolean } | null>(null)
  const [usePoints, setUsePoints] = useState(0)

  useEffect(() => {
    if (!user) return
    api<{ balance: number; settings: { minUse: number; enabled: boolean } }>('/me/points')
      .then((r) => setPoints({ balance: r.balance, minUse: r.settings.minUse, enabled: r.settings.enabled }))
      .catch(() => {})
  }, [user])

  const { fee, freeOver } = config.shipping
  const shippingFee = subtotal >= freeOver || subtotal === 0 ? 0 : fee
  // 장바구니 금액이 바뀌면 쿠폰은 다시 확인해야 해요 (확인했던 금액과 같을 때만 적용)
  const discount = coupon && coupon.base === subtotal ? coupon.discount : 0
  const maxPoints = Math.max(0, Math.min(points?.balance ?? 0, subtotal - discount + shippingFee - 100, subtotal - discount))
  const pointsApplied = Math.min(usePoints, maxPoints)
  const total = subtotal - discount - pointsApplied + shippingFee

  const applyCoupon = async () => {
    setCouponMsg(null)
    try {
      const r = await api<{ code: string; name: string; discount: number }>('/coupons/check', { method: 'POST', body: { code: couponInput, itemsTotal: subtotal } })
      setCoupon({ ...r, base: subtotal })
      setCouponMsg(`${r.name} 적용 — ${won(r.discount)} 할인`)
    } catch (e) {
      setCoupon(null)
      setCouponMsg(errorText(e))
    }
  }
  const short = lines.find((l) => {
    const v = variantOf(l.product, l.size)
    return !v || v.stock < l.qty
  })
  const mock = config.pgMode === 'mock'

  if (loading || !loaded) return <div className="min-h-[80svh] pt-16" />
  if (!lines.length && !orderNo) return <Navigate to="/cart" replace />
  if (loaded && !user) return <Navigate to="/login?next=/checkout" replace />

  const set = (k: keyof Shipping) => (e: { target: { value: string } }) => setS((p) => ({ ...p, [k]: e.target.value }))

  const findAddress = async () => {
    try {
      const r = await searchAddress()
      if (r) setS((p) => ({ ...p, zip: r.zipcode, addr1: r.address }))
    } catch (e) {
      setError(errorText(e, '주소 검색을 열지 못했습니다. 우편번호와 주소를 직접 입력해 주세요.'))
    }
  }

  const pay = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!s.recipient.trim()) return setError('받는 분 이름을 입력해 주세요.')
    if (s.phone.replace(/[^0-9]/g, '').length < 9) return setError('연락처를 정확히 입력해 주세요.')
    if (!s.addr1.trim()) return setError('주소 검색으로 배송지를 입력해 주세요.')
    if (!agree) return setError('주문 내용 확인 및 결제 진행에 동의해 주세요.')
    if (source !== 'db') return setError('지금은 서버에 연결되지 않아 주문할 수 없어요.')
    if (pointsApplied > 0 && points && pointsApplied < points.minUse) return setError(`포인트는 ${points.minUse.toLocaleString('ko-KR')}P 이상부터 쓸 수 있어요.`)
    if (short && !orderNo) return setError(`${short.product.name.toUpperCase()} ${short.size} 재고가 부족해요. 장바구니에서 수량을 줄여 주세요.`)

    setBusy(true)
    try {
      localStorage.setItem(ADDR_KEY, JSON.stringify({ ...s, memo: '' }))
      const device = isMobileDevice() ? 'mobile' : 'pc'
      let r: { orderNo: string; total: number; payment: Payment }
      if (orderNo) {
        // 결제창을 닫았다가 다시 여는 경우: 같은 주문(재고 예약 유지)으로 다시 열어요
        r = await api(`/orders/${orderNo}/pay`, { method: 'POST', body: { device } })
      } else {
        r = await api('/orders', {
          method: 'POST',
          body: {
            items: lines.map((l) => ({ variantId: variantOf(l.product, l.size)!.id, qty: l.qty })),
            shipping: s,
            payMethod,
            device,
            couponCode: discount ? coupon?.code : undefined,
            usePoints: pointsApplied || undefined,
          },
        })
        setOrderNo(r.orderNo)
      }
      await startPayment(r.payment, navigate)
      setOpened(true)
      setBusy(false)
    } catch (err) {
      setError(errorText(err, '결제를 진행하지 못했습니다.'))
      setBusy(false)
    }
  }

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-16 md:pt-24 pb-10 border-b border-line">
        <p className="micro text-ash">Secure checkout</p>
        <h1 className="mt-3 text-7xl md:text-[9vw] leading-[0.85]">CHECKOUT</h1>
      </div>

      <form onSubmit={pay} className="grid lg:grid-cols-[1fr_440px]">
        <div className="lg:border-r border-line">
          {/* 배송지 */}
          <div className="px-5 md:px-8 py-10 border-b border-line">
            <h2 className="text-3xl">SHIPPING</h2>
            <div className="mt-6 grid sm:grid-cols-2 gap-x-6 gap-y-2 max-w-2xl">
              <input className="field" placeholder="받는 분" value={s.recipient} onChange={set('recipient')} required disabled={!!orderNo} />
              <input className="field" placeholder="연락처 (010-0000-0000)" inputMode="tel" value={s.phone} onChange={set('phone')} required disabled={!!orderNo} />
              <div className="sm:col-span-2 flex items-end gap-3">
                <input className="field flex-1" placeholder="우편번호" value={s.zip} onChange={set('zip')} disabled={!!orderNo} />
                <button type="button" onClick={findAddress} disabled={!!orderNo} className="btn btn-ghost h-11! px-5! shrink-0">
                  주소 검색
                </button>
              </div>
              <input className="field sm:col-span-2" placeholder="기본 주소" value={s.addr1} onChange={set('addr1')} disabled={!!orderNo} />
              <input className="field sm:col-span-2" placeholder="상세 주소 (동·호수)" value={s.addr2} onChange={set('addr2')} disabled={!!orderNo} />
              <input className="field sm:col-span-2" placeholder="배송 메모 (선택)" value={s.memo} onChange={set('memo')} list="memos" disabled={!!orderNo} />
              <datalist id="memos">
                {MEMOS.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>
          </div>

          {/* 결제 수단 */}
          <div className="px-5 md:px-8 py-10">
            <h2 className="text-3xl">PAYMENT</h2>
            {mock && (
              <p className="mt-4 text-[13px] text-amber-300 leading-relaxed max-w-2xl">
                지금은 테스트 결제 모드예요. 실제 돈이 나가지 않는 가짜 결제창이 열려요.
              </p>
            )}
            <div className="mt-6 grid sm:grid-cols-2 gap-3 max-w-2xl">
              {(
                [
                  ['card', '신용·체크카드', 'KG이니시스 결제창 · 간편결제 포함'],
                  ['bank', '실시간 계좌이체', '내 계좌에서 바로 이체'],
                ] as const
              ).map(([v, title, desc]) => (
                <label
                  key={v}
                  className={`flex gap-3 items-start border p-4 cursor-pointer transition-colors ${payMethod === v ? 'border-bone bg-ink-2' : 'border-line hover:border-ash'} ${orderNo ? 'opacity-60 cursor-default' : ''}`}
                >
                  <input type="radio" name="pay" checked={payMethod === v} onChange={() => setPayMethod(v)} disabled={!!orderNo} className="mt-1" />
                  <span>
                    <span className="block text-sm text-bone">{title}</span>
                    <span className="block text-[12px] text-ash mt-1">{desc}</span>
                  </span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* 주문 요약 */}
        <aside className="p-5 md:p-8 border-t lg:border-t-0 border-line">
          <div className="lg:sticky lg:top-head-gap space-y-5">
            <p className="micro text-ash">Order summary</p>
            <ul className="divide-y divide-line border-y border-line">
              {lines.map((l) => (
                <li key={`${l.id}-${l.size}`} className="flex gap-4 py-4">
                  <div className="w-16 aspect-[4/5] bg-ink-2 shrink-0">
                    <img src={l.product.image} alt="" className="w-full h-full object-contain p-1.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-display text-lg uppercase leading-tight truncate">{l.product.name}</p>
                    <p className="micro text-ash mt-1">
                      {l.product.color ? `${l.product.color} · ` : ''}
                      {l.size} · {l.qty}개
                    </p>
                  </div>
                  <p className="micro whitespace-nowrap">{won(l.product.price * l.qty)}</p>
                </li>
              ))}
            </ul>
            <div className="flex justify-between micro">
              <span className="text-ash">Subtotal</span>
              <span>{won(subtotal)}</span>
            </div>
            <div className="flex justify-between micro">
              <span className="text-ash">Shipping</span>
              <span>{shippingFee ? won(shippingFee) : 'FREE'}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between micro">
                <span className="text-ash">Coupon</span>
                <span className="text-signal">−{won(discount)}</span>
              </div>
            )}
            {pointsApplied > 0 && (
              <div className="flex justify-between micro">
                <span className="text-ash">Points</span>
                <span className="text-signal">−{pointsApplied.toLocaleString('ko-KR')}P</span>
              </div>
            )}

            {/* 쿠폰 · 포인트 */}
            <div className="border border-line p-4 space-y-4">
              <div>
                <p className="micro text-ash mb-2">쿠폰</p>
                <div className="flex gap-2">
                  <input
                    value={couponInput}
                    onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                    placeholder="쿠폰 코드"
                    disabled={!!orderNo}
                    className="flex-1 min-w-0 bg-transparent border border-line px-3 h-10 text-sm outline-none focus:border-bone uppercase"
                  />
                  {discount ? (
                    <button type="button" disabled={!!orderNo} onClick={() => (setCoupon(null), setCouponMsg(null), setCouponInput(''))} className="btn btn-ghost h-10! px-4!">
                      빼기
                    </button>
                  ) : (
                    <button type="button" disabled={!couponInput.trim() || !!orderNo} onClick={applyCoupon} className="btn btn-ghost h-10! px-4!">
                      적용
                    </button>
                  )}
                </div>
                {couponMsg && <p className={`text-[12px] mt-2 ${discount ? 'text-bone/80' : 'text-signal'}`}>{coupon && !discount ? '장바구니가 바뀌어서 쿠폰을 다시 적용해 주세요.' : couponMsg}</p>}
              </div>
              {points?.enabled && (
                <div>
                  <p className="micro text-ash mb-2 flex justify-between">
                    <span>포인트</span>
                    <span>보유 {points.balance.toLocaleString('ko-KR')}P</span>
                  </p>
                  <div className="flex gap-2">
                    <input
                      inputMode="numeric"
                      value={usePoints || ''}
                      onChange={(e) => setUsePoints(Math.max(0, Number(e.target.value.replace(/[^\d]/g, '')) || 0))}
                      placeholder={`${points.minUse.toLocaleString('ko-KR')}P 이상`}
                      disabled={!!orderNo || points.balance < points.minUse}
                      className="flex-1 min-w-0 bg-transparent border border-line px-3 h-10 text-sm outline-none focus:border-bone"
                    />
                    <button type="button" disabled={!!orderNo || maxPoints < points.minUse} onClick={() => setUsePoints(maxPoints)} className="btn btn-ghost h-10! px-4!">
                      전액
                    </button>
                  </div>
                  {usePoints > maxPoints && <p className="text-[12px] text-ash mt-2">최대 {maxPoints.toLocaleString('ko-KR')}P까지 쓸 수 있어요.</p>}
                </div>
              )}
            </div>
            {shippingFee > 0 && <p className="text-[12px] text-ash">{won(freeOver - subtotal)} 더 담으면 무료배송</p>}
            <div className="flex justify-between border-t border-line pt-5">
              <span className="font-display text-3xl">TOTAL</span>
              <span className="font-display text-3xl">{won(total)}</span>
            </div>

            <label className="flex items-start gap-2.5 text-[13px] text-ash cursor-pointer">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5" />
              <span>
                주문 상품과 결제 금액을 확인했으며,{' '}
                <Link to="/terms" className="underline" target="_blank">
                  이용약관
                </Link>
                ·
                <Link to="/returns" className="underline" target="_blank">
                  교환·반품 규정
                </Link>
                에 동의합니다. (필수)
              </span>
            </label>

            {error && <p className="micro text-signal leading-relaxed">{error}</p>}
            {opened && (
              <p className="text-[12px] text-ash leading-relaxed">
                결제창이 열렸어요. 창이 보이지 않으면 아래 버튼으로 다시 열어 주세요. 결제 대기 중에는 재고를 30분 동안 잡아 둬요.
              </p>
            )}

            <button type="submit" disabled={busy || !user} className="btn btn-solid w-full">
              {busy ? '결제창 여는 중…' : opened ? '결제창 다시 열기' : `${won(total)} 결제하기`}
            </button>
          </div>
        </aside>
      </form>
    </section>
  )
}
