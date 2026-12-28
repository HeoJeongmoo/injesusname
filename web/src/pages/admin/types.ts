import type { Order } from '../../lib/api'

export type Tab =
  | 'dashboard'
  | 'orders'
  | 'inventory'
  | 'products'
  | 'inquiries'
  | 'reviews'
  | 'points'
  | 'waitlist'
  | 'coupons'
  | 'events'
  | 'notices'
  | 'banners'
  | 'popups'
  | 'settings'

export interface AdminOrder extends Order {
  adminMemo: string
  user: { name: string; email: string; provider: string }
}
