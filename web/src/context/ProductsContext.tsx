import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { products as staticProducts } from '../data/products'
import type { Category, Product, Variant } from '../types/product'

/** 서버(/api/products)가 돌려주는 상품 */
export interface ApiProduct {
  id: number
  name: string
  color: string
  category: Category
  price: number
  listPrice: number | null
  tag: string
  front: string
  back: string
  image: string
  summary: string
  detail: string
  detailImages: string[]
  sort: number
  variants: Variant[]
  soldOut: boolean
  sold: number
  reviewCount: number
  ratingAvg: number
  active?: boolean
  totalStock?: number
}

const SIZE_ORDER = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'FREE']

// eslint-disable-next-line react-refresh/only-export-components
export function toProduct(r: ApiProduct): Product {
  const variants = [...r.variants].sort((a, b) => SIZE_ORDER.indexOf(a.size) - SIZE_ORDER.indexOf(b.size))
  const stock = Object.fromEntries(variants.map((v) => [v.size, v.stock]))
  return {
    id: r.id,
    name: r.name,
    color: r.color || undefined,
    price: r.price,
    listPrice: r.listPrice,
    category: r.category,
    image: r.back || r.front,
    hoverImage: r.back && r.front ? r.front : undefined,
    front: r.front || undefined,
    back: r.back || undefined,
    tag: r.tag || undefined,
    summary: r.summary || undefined,
    description: r.detail || undefined,
    detailImages: r.detailImages,
    sizes: variants.map((v) => v.size),
    stock,
    variants,
    reviewCount: r.reviewCount,
    ratingAvg: r.ratingAvg,
    sold: r.sold,
  }
}

interface Value {
  products: Product[]
  loading: boolean
  /** 데이터 출처: db = 서버, static = 서버에 연결하지 못해 src/data/products.ts 사용 (주문 불가) */
  source: 'db' | 'static'
  getProduct: (id: number) => Product | undefined
  refresh: () => Promise<void>
}

const Ctx = createContext<Value | null>(null)

export function ProductsProvider({ children }: { children: ReactNode }) {
  const [products, setProducts] = useState<Product[]>([])
  const [source, setSource] = useState<'db' | 'static'>('db')
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ products: ApiProduct[] }>('/products')
      setProducts(r.products.map(toProduct))
      setSource('db')
    } catch {
      // 서버가 꺼져 있으면(화면만 띄워 볼 때) 정적 데이터로 보여 줘요. 이때는 주문할 수 없어요.
      setProducts(staticProducts)
      setSource('static')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh()
  }, [refresh])

  const value = useMemo(
    () => ({ products, loading, source, refresh, getProduct: (id: number) => products.find((p) => p.id === id) }),
    [products, loading, source, refresh],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useProducts() {
  const v = useContext(Ctx)
  if (!v) throw new Error('useProducts는 ProductsProvider 안에서만 사용할 수 있습니다.')
  return v
}
