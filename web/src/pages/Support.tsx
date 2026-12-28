import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useProducts } from '../context/ProductsContext'
import { api, errorText } from '../lib/api'

const CATEGORIES = ['상품', '배송', '교환·환불', '결제', '기타']

export default function Support() {
  const { user, loaded, config } = useAuth()
  const { getProduct } = useProducts()
  const [sp] = useSearchParams()
  const productId = Number(sp.get('product')) || null
  const product = productId ? getProduct(productId) : undefined
  const orderNo = sp.get('order') || ''

  const [category, setCategory] = useState(orderNo ? '배송' : productId ? '상품' : '기타')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const shop = config.shop

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setErr(null)
    try {
      await api('/inquiries', { method: 'POST', body: { category, title, body, productId: product ? product.id : undefined, orderNo: orderNo || undefined } })
      setDone(true)
    } catch (e2) {
      setErr(errorText(e2))
    } finally {
      setBusy(false)
    }
  }

  const next = `/support${sp.toString() ? `?${sp}` : ''}`

  return (
    <section className="pt-16">
      <div className="px-5 md:px-8 pt-16 md:pt-24 pb-10 border-b border-line">
        <p className="micro text-ash">Customer service</p>
        <h1 className="mt-3 text-7xl md:text-[9vw] leading-[0.85]">SUPPORT</h1>
      </div>
      <div className="grid lg:grid-cols-[1fr_380px]">
        <div className="px-5 md:px-8 py-10 lg:border-r border-line">
          <h2 className="text-3xl mb-6">1:1 INQUIRY</h2>
          {!loaded ? (
            <p className="text-ash">확인 중…</p>
          ) : !user ? (
            <div className="space-y-6 max-w-xl">
              <p className="text-bone/80">1:1 문의는 로그인 후 남길 수 있어요. 답변은 마이페이지에서 확인할 수 있어요.</p>
              <Link to={`/login?next=${encodeURIComponent(next)}`} className="btn btn-solid">
                로그인
              </Link>
            </div>
          ) : done ? (
            <div className="space-y-6 max-w-xl">
              <p className="text-lg">문의가 접수됐어요.</p>
              <p className="text-ash text-sm">영업일 기준 1~2일 안에 답변드릴게요. 답변은 마이페이지 › 1:1 문의에서 볼 수 있어요.</p>
              <Link to="/account?tab=inquiries" className="btn btn-ghost">
                내 문의 보기
              </Link>
            </div>
          ) : (
            <form onSubmit={submit} className="flex flex-col gap-3 max-w-2xl">
              {(product || orderNo) && (
                <p className="text-sm text-ash border border-line px-4 py-3">
                  {product && `상품: ${product.name.toUpperCase()}${product.color ? ` · ${product.color}` : ''}`}
                  {orderNo && `주문번호: ${orderNo}`}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {CATEGORIES.map((c) => (
                  <button
                    type="button"
                    key={c}
                    onClick={() => setCategory(c)}
                    className={`text-[13px] px-4 h-9 border transition-colors ${category === c ? 'border-bone bg-bone text-ink' : 'border-line text-ash hover:text-bone'}`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="제목" required minLength={2} maxLength={80} className="field" />
              <textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="내용 (교환·반품은 주문번호와 사유를 함께 적어 주세요)"
                required
                minLength={5}
                maxLength={3000}
                rows={8}
                className="bg-transparent border border-line p-3 text-sm outline-none focus:border-bone mt-2"
              />
              {err && <p className="micro text-signal">{err}</p>}
              <button disabled={busy} className="btn btn-solid self-start mt-4">
                {busy ? '보내는 중…' : '문의 남기기'}
              </button>
            </form>
          )}
        </div>
        <aside className="px-5 md:px-8 py-10 space-y-8 text-sm">
          <div>
            <p className="micro text-ash mb-2">고객센터</p>
            {shop.phone && <p className="font-display text-3xl">{shop.phone}</p>}
            {shop.hours && <p className="text-ash mt-2">{shop.hours}</p>}
            {shop.email && <p className="text-ash mt-1">{shop.email}</p>}
          </div>
          {config.kakaoChannelUrl && (
            <a href={config.kakaoChannelUrl} target="_blank" rel="noreferrer" className="btn btn-ghost w-full">
              카카오톡 채널로 문의
            </a>
          )}
          <ul className="border-t border-line">
            {[
              ['/returns', '배송·교환·반품 안내'],
              ['/terms', '이용약관'],
              ['/privacy', '개인정보처리방침'],
            ].map(([to, label]) => (
              <li key={to} className="border-b border-line">
                <Link to={to} className="flex justify-between py-4 text-bone/80 hover:text-bone">
                  {label} <span>→</span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </section>
  )
}
