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

// 브라우저·라이브러리가 내는 영어 에러를 손님이 알아볼 수 있는 한국어로 바꿔요
const KO: [RegExp, string][] = [
  [/failed to fetch|networkerror|load failed|network request failed|err_internet|err_connection/i, '서버에 연결할 수 없어요. 인터넷 연결을 확인하고 잠시 뒤 다시 시도해 주세요.'],
  [/timeout|timed out|aborted/i, '응답이 늦어요. 잠시 뒤 다시 시도해 주세요.'],
  [/unexpected token|json/i, '서버 응답을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요.'],
  [/quota|storage/i, '브라우저 저장 공간이 부족해요. 브라우저 설정을 확인해 주세요.'],
  [/permission|denied|not allowed/i, '권한이 없어 처리하지 못했어요.'],
]
const hasHangul = (s: string) => /[가-힣]/.test(s)

/** 어떤 에러든 화면에 보여 줄 한국어 문장으로 */
export function errorText(e: unknown, fallback = '요청에 실패했어요. 잠시 뒤 다시 시도해 주세요.') {
  const m = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  if (!m) return fallback
  if (hasHangul(m)) return m
  return KO.find(([re]) => re.test(m))?.[1] ?? fallback
}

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
  if (!res.ok) {
    const fromServer = (data as { error?: string } | null)?.error
    const byStatus =
      res.status === 401 ? '로그인이 필요해요.' : res.status === 403 ? '권한이 없어요.' : res.status === 404 ? '찾을 수 없어요.' : res.status === 413 ? '파일이 너무 커요.' : res.status === 429 ? '요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.' : res.status >= 500 ? '서버에 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.' : '요청에 실패했어요.'
    throw new ApiError(fromServer && hasHangul(fromServer) ? fromServer : byStatus, res.status, data)
  }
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
  couponName: string
  couponDiscount: number
  pointsUsed: number
  pointsEarned: number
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
