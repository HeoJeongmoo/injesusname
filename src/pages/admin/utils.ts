import { supabase } from '../../lib/supabase'

/** 이 수량 이하이면 '재고 부족'으로 표시 */
export const LOW_STOCK = 3
export const SIZES = ['S', 'M', 'L', 'XL']

export const db = () => supabase!

export const input = 'bg-transparent border border-line px-2.5 h-9 text-sm outline-none focus:border-bone'
export const selectCls = `${input} bg-ink`

export const REASONS: Record<string, string> = {
  inbound: '입고',
  sale: '판매',
  cancel: '취소 복원',
  return: '반품 입고',
  damage: '불량·분실',
  adjust: '실사 조정',
}

export const RPC_ERRORS: Record<string, string> = {
  NOT_ADMIN: '관리자 권한이 없어요.',
  NEGATIVE_STOCK: '재고가 0보다 작아질 수 없어요.',
  ALREADY_RESTORED: '이미 재고를 되돌린 주문이에요.',
  NOT_PAID: '결제되지 않은 주문이에요.',
  ZERO_CHANGE: '수량을 입력해 주세요.',
}
export const rpcError = (msg: string) => {
  const key = Object.keys(RPC_ERRORS).find((k) => msg.includes(k))
  if (key) return RPC_ERRORS[key]
  if (msg.includes('Could not find the function') || msg.includes('stock_movements'))
    return 'DB 업데이트가 필요해요. supabase/migrations/002_scm.sql 을 실행해 주세요.'
  return msg
}

/** CSV 파일 다운로드 (엑셀에서 한글이 깨지지 않도록 BOM 포함) */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v)
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const body = rows.map((r) => r.map(esc).join(',')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' }))
  a.download = filename
  a.click()
  URL.revokeObjectURL(a.href)
}

export const today = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)
/** KST 기준 날짜 문자열 (YYYY-MM-DD) */
export const kstDate = (iso: string) => new Date(new Date(iso).getTime() + 9 * 3600e3).toISOString().slice(0, 10)

