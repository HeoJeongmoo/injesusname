import { errorText } from '../../lib/api'
/** 이 수량 이하이면 '재고 부족'으로 표시 */
export const LOW_STOCK = 3
export const SIZES = ['S', 'M', 'L', 'XL']

export const input = 'bg-transparent border border-line px-2.5 h-9 text-sm outline-none focus:border-bone'
export const selectCls = `${input} bg-ink`

export const REASONS: Record<string, string> = {
  inbound: '입고',
  sale: '판매',
  cancel: '취소 복원',
  return: '반품 입고',
  damage: '불량·분실',
  adjust: '실사·수정',
}

/** 에러 메시지 꺼내기 */
export const errMsg = (e: unknown) => (errorText(e, '요청에 실패했어요.'))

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

