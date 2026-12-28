import { useCallback, useEffect, useState } from 'react'
import { useProducts, type ApiProduct } from '../../context/ProductsContext'
import { api, uploadImage } from '../../lib/api'
import { shrinkIfBig } from '../../lib/image'
import { won } from '../../lib/format'
import { errMsg, input, LOW_STOCK, selectCls, SIZES } from './utils'

const VAT = 0.1
/** PG 수수료(참고용) — 손님 결제금액에는 더하지 않아요 */
function feeOf(price: number, rate: number) {
  const fee = Math.round((price * rate) / 100)
  const vat = Math.round(fee * VAT)
  return { fee: fee + vat, settle: price - fee - vat }
}
/** 받고 싶은 정산 금액 → 권장 판매가 (100원 단위 올림) */
const priceFor = (settle: number, rate: number) => (settle > 0 ? Math.ceil(settle / (1 - (rate / 100) * (1 + VAT)) / 100) * 100 : 0)

interface VRow {
  id?: number
  size: string
  color: string
  stock: number
  loadedStock?: number
}
interface Form {
  name: string
  color: string
  category: 'men' | 'women' | 'unisex'
  price: number
  listPrice: string
  tag: string
  sort: number
  active: boolean
  front: string
  back: string
  summary: string
  detail: string
  detailImages: string[]
  variants: VRow[]
}

const blank = (sort: number): Form => ({
  name: '',
  color: '',
  category: 'unisex',
  price: 39000,
  listPrice: '',
  tag: 'NEW',
  sort,
  active: false,
  front: '',
  back: '',
  summary: '',
  detail: '',
  detailImages: [],
  variants: SIZES.map((size) => ({ size, color: '', stock: 0 })),
})

const fromApi = (p: ApiProduct): Form => ({
  name: p.name,
  color: p.color,
  category: p.category,
  price: p.price,
  listPrice: p.listPrice == null ? '' : String(p.listPrice),
  tag: p.tag,
  sort: p.sort,
  active: Boolean(p.active),
  front: p.front,
  back: p.back,
  summary: p.summary,
  detail: p.detail,
  detailImages: p.detailImages,
  variants: p.variants.map((v) => ({ id: v.id, size: v.size, color: v.color, stock: v.stock, loadedStock: v.stock })),
})

export default function ProductsTab({ goInventory }: { goInventory: () => void }) {
  const [rows, setRows] = useState<ApiProduct[] | null>(null)
  const [q, setQ] = useState('')
  const [editing, setEditing] = useState<number | 'new' | null>(null)
  const [feeRate, setFeeRate] = useState(3.5)
  const { refresh } = useProducts()

  const load = useCallback(async () => {
    const r = await api<{ products: ApiProduct[] }>('/admin/products' + (q ? `?q=${encodeURIComponent(q)}` : ''))
    setRows(r.products)
  }, [q])

  useEffect(() => {
    const t = setTimeout(() => load().catch(() => setRows([])), 250)
    return () => clearTimeout(t)
  }, [load])
  useEffect(() => {
    api<{ feeRate: number }>('/admin/settings')
      .then((s) => setFeeRate(Number(s.feeRate) || 0))
      .catch(() => {})
  }, [])

  const saved = () => {
    setEditing(null)
    load()
    refresh()
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-6">
        <button onClick={() => setEditing('new')} className="btn btn-solid h-10! px-5!">
          + 상품 추가
        </button>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="상품명 검색" className={`${input} w-56`} />
        <span className="micro text-ash">숨김으로 만들고, 사진·설명·재고를 채운 뒤 “판매중”을 켜세요. 재고 수정은 재고 탭에서 해요.</span>
      </div>

      {editing === 'new' && <Editor sort={rows?.length ?? 0} feeRate={feeRate} onClose={() => setEditing(null)} onSaved={saved} goInventory={goInventory} />}

      {rows === null ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : !rows.length ? (
        <p className="text-ash text-sm">상품이 없어요.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {rows.map((p) => (
            <li key={p.id}>
              <button onClick={() => setEditing(editing === p.id ? null : p.id)} className={`w-full text-left py-3 flex items-center gap-4 ${p.active ? '' : 'opacity-55'}`}>
                <div className="w-11 h-14 bg-ink-2 shrink-0">{p.image && <img src={p.image} alt="" className="w-full h-full object-contain p-0.5" />}</div>
                <span className="micro text-ash w-10">#{p.id}</span>
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-sm">
                    {p.name.toUpperCase()} {p.color && <span className="text-ash">· {p.color}</span>}
                  </span>
                  <span className="block micro text-ash mt-1">
                    {p.category} · 진열 {p.sort}
                    {p.tag && ` · ${p.tag}`}
                    {!p.active && ' · 숨김'}
                  </span>
                </span>
                <span className="hidden md:flex gap-3 text-[12px]">
                  {p.variants.map((v) => (
                    <span key={v.id} className={v.stock === 0 ? 'text-signal' : v.stock <= LOW_STOCK ? 'text-amber-300' : 'text-ash'}>
                      {[v.color, v.size].filter(Boolean).join(' ')} {v.stock}
                    </span>
                  ))}
                </span>
                <span className="micro w-24 text-right">{won(p.price)}</span>
              </button>
              {editing === p.id && <Editor product={p} sort={p.sort} feeRate={feeRate} onClose={() => setEditing(null)} onSaved={saved} goInventory={goInventory} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function ImageSlot({ label, url, onChange }: { label: string; url: string; onChange: (u: string) => void }) {
  const [busy, setBusy] = useState(false)
  const pick = async (f: File) => {
    setBusy(true)
    try {
      onChange(await uploadImage(await shrinkIfBig(f)))
    } catch (e) {
      alert(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div>
      <label className="block cursor-pointer">
        <div className="aspect-[4/5] bg-ink-2 flex items-center justify-center overflow-hidden">
          {url ? <img src={url} alt="" className="w-full h-full object-contain p-2" /> : <span className="micro text-ash">{busy ? '올리는 중…' : label}</span>}
        </div>
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
      </label>
      <div className="flex justify-between mt-1">
        <span className="micro text-ash">{label}</span>
        {url && (
          <button type="button" onClick={() => onChange('')} className="micro text-ash hover:text-signal">
            빼기
          </button>
        )}
      </div>
    </div>
  )
}

function Editor({
  product,
  sort,
  feeRate,
  onClose,
  onSaved,
  goInventory,
}: {
  product?: ApiProduct
  sort: number
  feeRate: number
  onClose: () => void
  onSaved: () => void
  goInventory: () => void
}) {
  const [f, setF] = useState<Form>(() => (product ? fromApi(product) : blank(sort)))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [want, setWant] = useState('')
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }))
  const fee = feeOf(Number(f.price) || 0, feeRate)

  const addDetail = async (files: FileList) => {
    setBusy(true)
    try {
      for (const file of [...files]) {
        const u = await uploadImage(await shrinkIfBig(file))
        setF((x) => ({ ...x, detailImages: [...x.detailImages, u] }))
      }
    } catch (e) {
      setMsg(errMsg(e))
    } finally {
      setBusy(false)
    }
  }
  const moveDetail = (i: number, d: -1 | 1) =>
    setF((x) => {
      const a = [...x.detailImages]
      const j = i + d
      if (j < 0 || j >= a.length) return x
      ;[a[i], a[j]] = [a[j], a[i]]
      return { ...x, detailImages: a }
    })

  const save = async () => {
    setBusy(true)
    setMsg(null)
    const body = {
      ...f,
      price: Number(f.price),
      listPrice: f.listPrice === '' ? null : Number(f.listPrice),
      sort: Number(f.sort) || 0,
      variants: f.variants.map((v) => ({ id: v.id, size: v.size.trim(), color: v.color.trim(), stock: Number(v.stock) || 0, loadedStock: v.loadedStock })),
    }
    try {
      if (product) await api(`/admin/products/${product.id}`, { method: 'PUT', body })
      else await api('/admin/products', { method: 'POST', body })
      onSaved()
    } catch (e) {
      setMsg(errMsg(e))
      setBusy(false)
    }
  }

  const remove = async () => {
    if (!product || !confirm(`#${product.id} ${product.name} 을(를) 지울까요? 주문 기록은 남지만 되돌릴 수 없어요. 판매만 멈추려면 '판매중'을 끄세요.`)) return
    try {
      await api(`/admin/products/${product.id}`, { method: 'DELETE' })
      onSaved()
    } catch (e) {
      setMsg(errMsg(e))
    }
  }

  return (
    <div className="border border-line p-4 md:p-5 my-3 grid lg:grid-cols-[300px_1fr] gap-6">
      <div className="grid grid-cols-2 gap-2 self-start">
        <ImageSlot label="앞면" url={f.front} onChange={(u) => set('front', u)} />
        <ImageSlot label="뒷면 (목록 대표)" url={f.back} onChange={(u) => set('back', u)} />
      </div>

      <div className="space-y-4 min-w-0">
        <div className="flex flex-wrap gap-2 items-center">
          <input value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="상품명 (예: conquerors tee)" className={`${input} w-60`} />
          <input value={f.color} onChange={(e) => set('color', e.target.value)} placeholder="컬러 (예: Charcoal)" className={`${input} w-36`} />
          <select value={f.category} onChange={(e) => set('category', e.target.value as Form['category'])} className={selectCls}>
            <option value="unisex">unisex</option>
            <option value="men">men</option>
            <option value="women">women</option>
          </select>
          <input value={f.tag} onChange={(e) => set('tag', e.target.value)} placeholder="태그 (NEW)" className={`${input} w-28`} />
          <label className="flex items-center gap-1.5 text-[12px] text-ash">
            진열
            <input type="number" value={f.sort} onChange={(e) => set('sort', Number(e.target.value))} title="작을수록 앞" className={`${input} w-16`} />
          </label>
          <label className="flex items-center gap-2 text-sm ml-1">
            <input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} /> 판매중
          </label>
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          <label className="flex items-center gap-1.5 text-[12px] text-ash">
            판매가
            <input type="number" value={f.price} onChange={(e) => set('price', Number(e.target.value))} className={`${input} w-28`} />
          </label>
          <label className="flex items-center gap-1.5 text-[12px] text-ash">
            정가(선택)
            <input type="number" value={f.listPrice} onChange={(e) => set('listPrice', e.target.value)} placeholder="할인 표시용" className={`${input} w-28`} />
          </label>
          <span className="text-[12px] text-ash">
            수수료 {feeRate}%+VAT ≈ {won(fee.fee)} → 정산 예정 <b className="text-bone font-normal">{won(fee.settle)}</b>
          </span>
          <span className="flex items-center gap-1.5 text-[12px] text-ash">
            · 받고 싶은 정산액
            <input type="number" value={want} onChange={(e) => setWant(e.target.value)} className={`${input} w-24 h-8!`} />
            {Number(want) > 0 && (
              <button type="button" onClick={() => set('price', priceFor(Number(want), feeRate))} className="underline">
                → {won(priceFor(Number(want), feeRate))}로 맞추기
              </button>
            )}
          </span>
        </div>

        <input value={f.summary} onChange={(e) => set('summary', e.target.value)} placeholder="한 줄 설명 (선택)" maxLength={200} className={`${input} w-full`} />
        <textarea
          value={f.detail}
          onChange={(e) => set('detail', e.target.value)}
          placeholder="상세 설명 (원단, 핏, 프린트, 말씀 구절 등 — 줄바꿈 그대로 보여요)"
          rows={4}
          className="w-full bg-transparent border border-line p-2.5 text-sm outline-none focus:border-bone"
        />

        <div>
          <p className="micro text-ash mb-2">상세 이미지 (설명 아래에 순서대로 붙어요)</p>
          <div className="flex flex-wrap gap-2">
            {f.detailImages.map((u, i) => (
              <div key={u} className="w-20">
                <div className="w-20 h-24 bg-ink-2">
                  <img src={u} alt="" className="w-full h-full object-cover" />
                </div>
                <div className="flex justify-between text-[11px] text-ash mt-0.5">
                  <button type="button" onClick={() => moveDetail(i, -1)} className="hover:text-bone">
                    ←
                  </button>
                  <button type="button" onClick={() => set('detailImages', f.detailImages.filter((x) => x !== u))} className="hover:text-signal">
                    빼기
                  </button>
                  <button type="button" onClick={() => moveDetail(i, 1)} className="hover:text-bone">
                    →
                  </button>
                </div>
              </div>
            ))}
            <label className="w-20 h-24 border border-dashed border-line flex items-center justify-center text-[11px] text-ash cursor-pointer hover:text-bone">
              {busy ? '올리는 중…' : '+ 추가'}
              <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files?.length && addDetail(e.target.files)} />
            </label>
          </div>
        </div>

        <div>
          <p className="micro text-ash mb-2">
            사이즈 옵션 {product && <span className="normal-case">— 기존 옵션의 재고는 재고 탭에서 바꿔요 (입출고 기록이 남아요)</span>}
          </p>
          <div className="flex flex-wrap gap-2 items-end">
            {f.variants.map((v, i) => (
              <div key={v.id ?? `n${i}`} className="border border-line p-2 flex items-center gap-2">
                <input
                  value={v.size}
                  onChange={(e) => set('variants', f.variants.map((x, j) => (j === i ? { ...x, size: e.target.value } : x)))}
                  className={`${input} w-14 h-8! text-center`}
                  aria-label="사이즈"
                />
                {v.id ? (
                  <span className={`text-[12px] w-12 ${v.stock === 0 ? 'text-signal' : 'text-ash'}`}>재고 {v.stock}</span>
                ) : (
                  <label className="text-[12px] text-ash flex items-center gap-1">
                    재고
                    <input
                      type="number"
                      min={0}
                      value={v.stock}
                      onChange={(e) => set('variants', f.variants.map((x, j) => (j === i ? { ...x, stock: Number(e.target.value) } : x)))}
                      className={`${input} w-16 h-8!`}
                    />
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => set('variants', f.variants.filter((_, j) => j !== i))}
                  className="text-ash hover:text-signal text-sm px-1"
                  aria-label="옵션 빼기"
                  title={v.id && v.stock > 0 ? '재고가 남아 있어요' : '빼기'}
                >
                  ×
                </button>
              </div>
            ))}
            <button type="button" onClick={() => set('variants', [...f.variants, { size: '', color: '', stock: 0 }])} className="micro text-ash hover:text-bone h-12 px-2">
              + 사이즈 추가
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button onClick={save} disabled={busy} className="btn btn-solid h-9! px-6!">
            {busy ? '저장 중…' : product ? '저장' : '상품 만들기'}
          </button>
          <button onClick={onClose} className="btn btn-ghost h-9! px-4!">
            닫기
          </button>
          {product && (
            <>
              <button onClick={goInventory} className="micro text-ash hover:text-bone link-line">
                입고·실사는 재고 탭 →
              </button>
              <button onClick={remove} className="micro text-ash hover:text-signal ml-auto">
                상품 삭제
              </button>
            </>
          )}
          {msg && <span className="text-[12px] text-signal w-full">{msg}</span>}
        </div>
      </div>
    </div>
  )
}
