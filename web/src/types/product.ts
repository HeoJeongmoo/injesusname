export type Category = 'men' | 'women' | 'unisex'

export interface Variant {
  id: number
  color: string
  size: string
  stock: number
}

export interface Product {
  id: number
  name: string
  /** 색상명 (예: Charcoal) */
  color?: string
  price: number
  /** 정가 (할인 표시용) */
  listPrice?: number | null
  category: Category
  /** 목록 카드에 먼저 보이는 이미지 (보통 프린트가 큰 쪽) */
  image: string
  /** 카드에 마우스를 올렸을 때 보이는 이미지 */
  hoverImage?: string
  /** 상세 페이지용 앞/뒤 이미지 */
  front?: string
  back?: string
  /** 카드 위에 붙는 작은 라벨 (예: NEW, DROP 001) */
  tag?: string
  /** 한 줄 설명 */
  summary?: string
  description?: string
  detailImages?: string[]
  sizes?: string[]
  /** 사이즈별 남은 수량. 없으면(서버 연결 전 정적 데이터) 재고 제한 없음 */
  stock?: Record<string, number>
  /** 사이즈별 옵션 번호 (주문할 때 서버에 보내요) */
  variants?: Variant[]
  reviewCount?: number
  ratingAvg?: number
  sold?: number
}

/** 해당 사이즈 남은 수량 (재고 정보가 없으면 Infinity) */
export const stockOf = (p: Product, size: string) => (p.stock ? (p.stock[size] ?? 0) : Infinity)
/** 모든 사이즈 품절 여부 */
export const isSoldOut = (p: Product) => (p.stock ? Object.values(p.stock).every((q) => q <= 0) : false)
/** 사이즈의 옵션 번호 */
export const variantOf = (p: Product, size: string) => p.variants?.find((v) => v.size === size)

export const CATEGORY_LABELS: Record<Category, string> = {
  men: 'Men',
  women: 'Women',
  unisex: 'Unisex',
}

export const DEFAULT_SIZES = ['S', 'M', 'L', 'XL']

/** 남성/여성 카테고리에서는 유니섹스 상품도 함께 보여줍니다 */
export const inCategory = (p: { category: Category }, c: Category) => p.category === c || p.category === 'unisex'
