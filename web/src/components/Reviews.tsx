import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { api, uploadImage } from '../lib/api'
import { useGet } from '../lib/hooks'
import { prepareReviewPhoto } from '../lib/image'
import { useAuth } from '../context/AuthContext'

export interface Review {
  id: number
  rating: number
  fit: '' | 'small' | 'normal' | 'large'
  size: string
  body: string
  photos: string[]
  name: string
  createdAt: string
  reply: string
  repliedAt: string | null
  mine: boolean
}
export interface MyReview extends Review {
  status: 'visible' | 'hidden'
  productId: number
  productName: string
  productImage: string
}
export interface Writable {
  orderItemId: number
  productId: number
  name: string
  color: string
  size: string
  image: string
  orderNo: string
}
interface Summary {
  count: number
  avg: number
  dist: number[]
  fit: { small: number; normal: number; large: number }
  photos: number
}

const FIT: Record<string, string> = { small: '작아요', normal: '딱 맞아요', large: '커요' }
const day = (s: string) => new Date(s).toLocaleDateString('ko-KR', { year: '2-digit', month: '2-digit', day: '2-digit' })

function Star({ on, size }: { on: boolean; size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden className={on ? 'text-bone' : 'text-ash/60'}>
      <path d="M10 1.5l2.6 5.5 6 .8-4.4 4.1 1.1 5.9L10 15l-5.3 2.8 1.1-5.9L1.4 7.8l6-.8z" fill={on ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.2" />
    </svg>
  )
}

export function Stars({ value, size = 13 }: { value: number; size?: number }) {
  return (
    <span className="inline-flex gap-0.5 shrink-0" aria-label={`별점 ${value}점`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} on={i <= Math.round(value)} size={size} />
      ))}
    </span>
  )
}

/** 후기 쓰기 / 고치기 */
export function ReviewForm({ orderItemId, edit, onDone }: { orderItemId?: number; edit?: MyReview; onDone: () => void }) {
  const [rating, setRating] = useState(edit?.rating ?? 5)
  const [fit, setFit] = useState<Review['fit']>(edit?.fit ?? '')
  const [body, setBody] = useState(edit?.body ?? '')
  const [photos, setPhotos] = useState<string[]>(edit?.photos ?? [])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const addPhoto = async (f: File) => {
    setErr(null)
    try {
      setBusy(true)
      const url = await uploadImage(await prepareReviewPhoto(f), 'review')
      setPhotos((p) => [...p, url].slice(0, 3))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (body.trim().length < 10) return setErr('후기는 10자 이상 적어 주세요.')
    setBusy(true)
    setErr(null)
    try {
      const payload = { rating, fit, body, photos }
      if (edit) await api(`/reviews/${edit.id}`, { method: 'PUT', body: payload })
      else await api('/reviews', { method: 'POST', body: { ...payload, orderItemId } })
      onDone()
    } catch (e2) {
      setErr((e2 as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-3 border border-line p-4">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((i) => (
            <button type="button" key={i} onClick={() => setRating(i)} aria-label={`${i}점`} className="p-0.5">
              <Star on={i <= rating} size={20} />
            </button>
          ))}
        </div>
        <div className="flex gap-2">
          {(['small', 'normal', 'large'] as const).map((k) => (
            <button
              type="button"
              key={k}
              onClick={() => setFit(fit === k ? '' : k)}
              className={`text-[12px] px-3 h-8 border ${fit === k ? 'border-bone text-bone' : 'border-line text-ash hover:text-bone'}`}
            >
              {FIT[k]}
            </button>
          ))}
        </div>
      </div>
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={4}
        maxLength={1000}
        placeholder="핏, 원단, 프린트 느낌을 알려 주세요. (10자 이상)"
        className="w-full bg-transparent border border-line p-3 text-sm outline-none focus:border-bone"
      />
      <div className="flex items-center gap-2">
        {photos.map((u) => (
          <div key={u} className="relative w-16 h-16 bg-ink-2">
            <img src={u} alt="" className="w-full h-full object-cover" />
            <button type="button" onClick={() => setPhotos((p) => p.filter((x) => x !== u))} className="absolute -top-2 -right-2 w-5 h-5 bg-bone text-ink text-[11px]" aria-label="사진 빼기">
              ×
            </button>
          </div>
        ))}
        {photos.length < 3 && (
          <label className="w-16 h-16 border border-dashed border-line flex items-center justify-center text-ash text-[11px] cursor-pointer hover:text-bone">
            + 사진
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => e.target.files?.[0] && addPhoto(e.target.files[0])} />
          </label>
        )}
        <span className="text-[11px] text-ash ml-2">최대 3장</span>
      </div>
      {err && <p className="micro text-signal">{err}</p>}
      <button disabled={busy} className="btn btn-solid h-10! px-6!">
        {busy ? '잠시만요…' : edit ? '고치기' : '후기 올리기'}
      </button>
    </form>
  )
}

/** 상품 상세 아래 후기 영역 */
export function ProductReviews({ productId }: { productId: number }) {
  const { user } = useAuth()
  const [sort, setSort] = useState<'new' | 'high' | 'low' | 'photo'>('new')
  const [page, setPage] = useState(1)
  const { data, loading } = useGet<{ summary: Summary; reviews: Review[]; hasMore: boolean }>(`/reviews/product/${productId}?sort=${sort}&page=${page}`)
  const [zoom, setZoom] = useState<string | null>(null)
  const s = data?.summary
  const fitTotal = s ? s.fit.small + s.fit.normal + s.fit.large : 0

  return (
    <section id="reviews" className="px-5 md:px-8 py-16 border-t border-line">
      <div className="flex flex-wrap items-end justify-between gap-6 mb-8">
        <div>
          <p className="micro text-ash">Reviews</p>
          <h2 className="text-5xl md:text-6xl leading-none mt-2">REVIEWS {s ? <span className="text-ash">{s.count}</span> : null}</h2>
        </div>
        <Link to={user ? '/account?tab=reviews' : '/login?next=/account?tab=reviews'} className="micro text-ash hover:text-bone link-line">
          후기 쓰기 (배송 완료 후)
        </Link>
      </div>

      {s && s.count > 0 && (
        <div className="grid md:grid-cols-[220px_1fr_220px] gap-8 border-y border-line py-8 mb-8">
          <div>
            <p className="font-display text-7xl leading-none">{s.avg.toFixed(1)}</p>
            <div className="mt-3">
              <Stars value={s.avg} size={16} />
            </div>
          </div>
          <ul className="space-y-1.5">
            {[5, 4, 3, 2, 1].map((n) => (
              <li key={n} className="flex items-center gap-3 text-[12px] text-ash">
                <span className="w-6">{n}점</span>
                <span className="flex-1 h-1.5 bg-ink-3">
                  <span className="block h-full bg-bone" style={{ width: `${(s.dist[n - 1] / s.count) * 100}%` }} />
                </span>
                <span className="w-6 text-right">{s.dist[n - 1]}</span>
              </li>
            ))}
          </ul>
          {fitTotal > 0 && (
            <div className="space-y-1.5 text-[12px]">
              <p className="micro text-ash mb-2">사이즈 느낌</p>
              {(['small', 'normal', 'large'] as const).map((k) => (
                <p key={k} className="flex justify-between">
                  <span className="text-ash">{FIT[k]}</span>
                  <span>{Math.round((s.fit[k] / fitTotal) * 100)}%</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {s && s.count > 0 && (
        <div className="flex gap-5 mb-6">
          {(
            [
              ['new', '최신순'],
              ['high', '별점 높은순'],
              ['low', '별점 낮은순'],
              ['photo', `사진 후기 ${s.photos}`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => {
                setSort(k)
                setPage(1)
              }}
              className={`micro ${sort === k ? 'text-bone' : 'text-ash hover:text-bone'}`}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {loading && !data ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : !data?.reviews.length ? (
        <p className="text-ash text-sm">{sort === 'photo' ? '사진 후기가 아직 없어요.' : '아직 후기가 없어요. 첫 후기를 남겨 주세요.'}</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {data.reviews.map((r) => (
            <li key={r.id} className="py-6 grid md:grid-cols-[200px_1fr] gap-3 md:gap-8">
              <div className="space-y-1.5">
                <Stars value={r.rating} />
                <p className="micro text-ash">
                  {r.name} · {day(r.createdAt)}
                </p>
                <p className="micro text-ash">
                  {r.size && `구매 ${r.size}`}
                  {r.fit && ` · ${FIT[r.fit]}`}
                </p>
              </div>
              <div className="space-y-3">
                <p className="text-sm text-bone/85 whitespace-pre-line leading-relaxed">{r.body}</p>
                {r.photos.length > 0 && (
                  <div className="flex gap-2">
                    {r.photos.map((u) => (
                      <button key={u} onClick={() => setZoom(u)} className="w-20 h-20 bg-ink-2 overflow-hidden">
                        <img src={u} alt="후기 사진" className="w-full h-full object-cover hover:scale-105 transition-transform" />
                      </button>
                    ))}
                  </div>
                )}
                {r.reply && (
                  <div className="border-l-2 border-line pl-4 text-[13px]">
                    <p className="micro text-ash mb-1">INJESUSNAME</p>
                    <p className="text-bone/80 whitespace-pre-line">{r.reply}</p>
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && (page > 1 || data.hasMore) && (
        <div className="flex justify-center gap-6 mt-8">
          <button disabled={page === 1} onClick={() => setPage((p) => p - 1)} className="micro text-ash hover:text-bone disabled:opacity-30">
            ← 이전
          </button>
          <span className="micro">{page}</span>
          <button disabled={!data.hasMore} onClick={() => setPage((p) => p + 1)} className="micro text-ash hover:text-bone disabled:opacity-30">
            다음 →
          </button>
        </div>
      )}
      {zoom && (
        <button onClick={() => setZoom(null)} className="fixed inset-0 z-[80] bg-ink/90 flex items-center justify-center p-6" aria-label="닫기">
          <img src={zoom} alt="" className="max-w-full max-h-full object-contain" />
        </button>
      )}
    </section>
  )
}
