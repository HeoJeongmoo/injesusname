// 우리 서버(/api) 호출 도우미 — 같은 주소라 로그인 쿠키가 자동으로 같이 가요.
export class ApiError extends Error {
  status: number
  data: unknown
  constructor(message: string, status: number, data?: unknown) {
    super(message)
    this.status = status
    this.data = data
  }
}

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE'

export async function api<T = unknown>(path: string, opts: { method?: Method; body?: unknown } = {}): Promise<T> {
  const { method = 'GET', body } = opts
  const isBlob = typeof Blob !== 'undefined' && body instanceof Blob
  let res: Response
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined && !isBlob ? { 'Content-Type': 'application/json' } : isBlob ? { 'Content-Type': (body as Blob).type } : undefined,
      body: body === undefined ? undefined : isBlob ? (body as Blob) : JSON.stringify(body),
    })
  } catch {
    throw new ApiError('서버에 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.', 0)
  }
  let data: unknown = null
  try {
    data = await res.json()
  } catch {
    /* 본문 없음 */
  }
  if (!res.ok) throw new ApiError((data as { error?: string } | null)?.error || '요청에 실패했어요.', res.status, data)
  return data as T
}

export const qs = (obj: Record<string, string | number | undefined | null | false>) => {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(obj)) if (v !== undefined && v !== null && v !== '' && v !== false) p.set(k, String(v))
  const s = p.toString()
  return s ? '?' + s : ''
}

/** 이미지 업로드 (관리자: 8MB, 후기 사진: 5MB) → '/uploads/…' 주소 */
export async function uploadImage(file: Blob, kind: 'admin' | 'review' = 'admin') {
  const r = await api<{ url: string }>(kind === 'admin' ? '/admin/upload' : '/reviews/upload', { method: 'POST', body: file })
  return r.url
}

/** 로그인 후 돌아갈 주소 저장/꺼내기 */
const NEXT_KEY = 'ijn_next'
export const setNext = (path: string) => {
  try {
    sessionStorage.setItem(NEXT_KEY, path)
  } catch {
    /* ignore */
  }
}
export const takeNext = () => {
  try {
    const v = sessionStorage.getItem(NEXT_KEY)
    sessionStorage.removeItem(NEXT_KEY)
    return v
  } catch {
    return null
  }
}

export const ORDER_STATUS: Record<string, string> = {
  pending: '결제 대기',
  paid: '결제 완료',
  preparing: '상품 준비중',
  shipping: '배송중',
  delivered: '배송 완료',
  cancelled: '주문 취소',
  failed: '결제 실패',
  expired: '결제 시간 만료',
}
export const PAID_STATUSES = ['paid', 'preparing', 'shipping', 'delivered']

export interface OrderItem {
  id: number
  productId: number | null
  name: string
  color: string
  size: string
  price: number
  qty: number
  image: string
}
export interface Order {
  orderNo: string
  status: string
  itemsTotal: number
  shippingFee: number
  total: number
  recipient: string
  phone: string
  zip: string
  addr1: string
  addr2: string
  memo: string
  payMethod: string
  pgMode: string
  paidAt: string | null
  expiresAt: string | null
  trackingCompany: string
  trackingNo: string
  cancelReason: string
  shippedAt: string | null
  deliveredAt: string | null
  createdAt: string
  items: OrderItem[]
}

export const itemText = (i: { name: string; color?: string; size: string }) => [i.name.toUpperCase(), i.color, i.size].filter(Boolean).join(' · ')

/** 연락처 보기 좋게: 01012345678 → 010-1234-5678 */
export const phoneText = (p: string) => p.replace(/^(\d{3})(\d{3,4})(\d{4})$/, '$1-$2-$3')
