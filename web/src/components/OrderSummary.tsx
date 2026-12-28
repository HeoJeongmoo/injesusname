import { itemText, phoneText, type Order } from '../lib/api'
import { won } from '../lib/format'

/** 주문 한 건의 상품·금액·배송지 */
export default function OrderSummary({ o }: { o: Order }) {
  return (
    <div className="border border-line">
      <ul className="divide-y divide-line">
        {o.items.map((i, idx) => (
          <li key={idx} className="flex items-center gap-4 p-4">
            <div className="w-14 aspect-[4/5] bg-ink-2 shrink-0">{i.image && <img src={i.image} alt="" className="w-full h-full object-contain p-1" />}</div>
            <p className="flex-1 min-w-0 text-sm">
              {itemText(i)} <span className="text-ash">× {i.qty}</span>
            </p>
            <p className="micro whitespace-nowrap">{won(i.price * i.qty)}</p>
          </li>
        ))}
      </ul>
      <dl className="border-t border-line p-4 grid grid-cols-[88px_1fr] gap-y-2 text-sm">
        <dt className="text-ash">상품 금액</dt>
        <dd>{won(o.itemsTotal)}</dd>
        {o.couponDiscount > 0 && (
          <>
            <dt className="text-ash">쿠폰</dt>
            <dd>
              −{won(o.couponDiscount)} <span className="text-ash">({o.couponName})</span>
            </dd>
          </>
        )}
        {o.pointsUsed > 0 && (
          <>
            <dt className="text-ash">포인트</dt>
            <dd>−{o.pointsUsed.toLocaleString('ko-KR')}P</dd>
          </>
        )}
        <dt className="text-ash">배송비</dt>
        <dd>{o.shippingFee ? won(o.shippingFee) : '무료'}</dd>
        <dt className="text-ash">결제 금액</dt>
        <dd className="font-display text-2xl leading-none">{won(o.total)}</dd>
        <dt className="text-ash">받는 분</dt>
        <dd>
          {o.recipient} · {phoneText(o.phone)}
        </dd>
        <dt className="text-ash">주소</dt>
        <dd>
          {o.zip ? `(${o.zip}) ` : ''}
          {o.addr1} {o.addr2}
        </dd>
        {o.memo && (
          <>
            <dt className="text-ash">메모</dt>
            <dd>{o.memo}</dd>
          </>
        )}
        {o.pointsEarned > 0 && (
          <>
            <dt className="text-ash">적립</dt>
            <dd>+{o.pointsEarned.toLocaleString('ko-KR')}P</dd>
          </>
        )}
        {o.trackingNo && (
          <>
            <dt className="text-ash">송장</dt>
            <dd>
              {o.trackingCompany} {o.trackingNo}
            </dd>
          </>
        )}
      </dl>
    </div>
  )
}
