import type { Order } from '../../lib/api'

export type Tab = 'dashboard' | 'orders' | 'inventory' | 'products' | 'inquiries' | 'reviews' | 'waitlist' | 'settings'

export interface AdminOrder extends Order {
  adminMemo: string
  user: { name: string; email: string; provider: string }
}
