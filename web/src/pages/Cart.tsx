import { Link, useSearchParams } from 'react-router-dom'
import { useCart } from '../context/CartContext'
import { useConfig } from '../context/AuthContext'
import { useProducts } from '../context/ProductsContext'
import { won } from '../lib/format'
import { stockOf } from '../types/product'

export default function Cart() {
  const { lines, subtotal, setQty, remove, count } = useCart()
  const { shipping } = useConfig()
  const { source } = useProducts()
  const [sp] = useSearchParams()
  const shippingFee = subtotal >= shipping.freeOver || subtotal === 0 ? 0 : shipping.fee
  const short = lines.filter((l) => stockOf(l.product, l.size) < l.qty)

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-16 md:pt-24 pb-10 border-b border-line">
        <h1 className="text-7xl md:text-[10vw] leading-[0.85]">
          BAG<sup className="micro text-ash align-top ml-2">({count})</sup>
        </h1>
      </div>

      {lines.length === 0 ? (
        <div className="px-5 md:px-8 py-32 flex flex-col items-center gap-6 text-center">
          <p className="font-display text-7xl text-outline">EMPTY</p>
          <p className="text-ash">장바구니가 비어 있습니다.</p>
          <Link to="/shop" className="btn btn-ghost">Continue shopping</Link>
        </div>
      ) : (
        <div className="grid lg:grid-cols-[1fr_420px]">
          <ul className="divide-y divide-line lg:border-r border-line">
            {lines.map((l) => (
              <li key={`${l.id}-${l.size}`} className="flex gap-5 md:gap-8 p-5 md:p-8">
                <Link to={`/product/${l.id}`} className="w-28 md:w-40 aspect-[4/5] bg-ink-2 shrink-0 flex items-center justify-center">
                  <img src={l.product.image} alt={l.product.name} className="w-full h-full object-contain p-3" />
                </Link>
                <div className="flex-1 flex flex-col">
                  <div className="flex justify-between gap-4">
                    <div>
                      <p className="font-display text-2xl md:text-4xl uppercase leading-none">{l.product.name}</p>
                      <p className="micro text-ash mt-2">{l.product.color ? `${l.product.color} · ` : ''}Size {l.size} · {won(l.product.price)}</p>
                      {stockOf(l.product, l.size) < l.qty && (
                        <p className="micro text-signal mt-2">
                          {stockOf(l.product, l.size) <= 0 ? '품절됐어요' : `남은 수량 ${stockOf(l.product, l.size)}개 — 수량을 줄여 주세요`}
                        </p>
                      )}
                    </div>
                    <p className="micro whitespace-nowrap">{won(l.product.price * l.qty)}</p>
                  </div>
                  <div className="mt-auto flex items-center justify-between pt-6">
                    <div className="flex items-center border border-line">
                      <button className="w-10 h-10 micro" onClick={() => setQty(l.id, l.size, l.qty - 1)} aria-label="수량 감소">−</button>
                      <span className="w-10 text-center micro">{l.qty}</span>
                      <button className="w-10 h-10 micro" onClick={() => setQty(l.id, l.size, l.qty + 1)} aria-label="수량 증가">+</button>
                    </div>
                    <button onClick={() => remove(l.id, l.size)} className="micro text-ash link-line hover:text-bone">Remove</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>

          <aside className="p-5 md:p-8">
            <div className="lg:sticky lg:top-head-gap space-y-5">
              <p className="micro text-ash">Order summary</p>
              <div className="flex justify-between micro"><span className="text-ash">Subtotal</span><span>{won(subtotal)}</span></div>
              <div className="flex justify-between micro"><span className="text-ash">Shipping</span><span>{shippingFee ? won(shippingFee) : 'FREE'}</span></div>
              <div className="flex justify-between border-t border-line pt-5">
                <span className="font-display text-3xl">TOTAL</span>
                <span className="font-display text-3xl">{won(subtotal + shippingFee)}</span>
              </div>
              {sp.get('pay') === 'closed' && <p className="micro text-ash">결제창을 닫았어요. 다시 결제하려면 아래 버튼을 눌러 주세요.</p>}
              {source !== 'db' ? (
                <>
                  <button disabled className="btn btn-solid w-full">Checkout — opening soon</button>
                  <p className="micro text-ash text-center">서버에 연결되지 않아 지금은 주문할 수 없어요</p>
                </>
              ) : short.length ? (
                <button disabled className="btn btn-solid w-full">재고를 확인해 주세요</button>
              ) : (
                <Link to="/checkout" className="btn btn-solid w-full">Checkout</Link>
              )}
            </div>
          </aside>
        </div>
      )}
    </section>
  )
}
