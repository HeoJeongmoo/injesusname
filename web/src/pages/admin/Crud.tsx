import { useState, type ReactNode } from 'react'
import { api, uploadImage } from '../../lib/api'
import { useGet } from '../../lib/hooks'
import { shrinkIfBig } from '../../lib/image'
import { errMsg, input, selectCls } from './utils'

/** 화면에 보여 줄 칸 하나 */
export type Field =
  | { key: string; label: string; type: 'text' | 'link'; placeholder?: string; wide?: boolean; required?: boolean }
  | { key: string; label: string; type: 'textarea'; placeholder?: string; rows?: number }
  | { key: string; label: string; type: 'number'; placeholder?: string }
  | { key: string; label: string; type: 'datetime' }
  | { key: string; label: string; type: 'check' }
  | { key: string; label: string; type: 'select'; options: [string, string][] }
  | { key: string; label: string; type: 'image' }

type Row = Record<string, unknown> & { id: number }

// 날짜: 서버는 ISO, 입력칸은 'YYYY-MM-DDTHH:mm'(내 컴퓨터 시간)
const toLocal = (iso: unknown) => {
  if (!iso) return ''
  const d = new Date(String(iso))
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
const fromLocal = (v: unknown) => (v ? new Date(String(v)).toISOString() : null)
// eslint-disable-next-line react-refresh/only-export-components
export const fmtWhen = (iso: unknown) => (iso ? new Date(String(iso)).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')

// eslint-disable-next-line react-refresh/only-export-components
export function period(r: Record<string, unknown>) {
  const a = fmtWhen(r.startsAt)
  const b = fmtWhen(r.endsAt)
  if (!a && !b) return '상시'
  return `${a || '지금'} ~ ${b || '계속'}`
}

function ImageField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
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
    <div className="flex items-end gap-3">
      <label className="w-28 h-28 bg-ink-2 border border-line flex items-center justify-center cursor-pointer overflow-hidden">
        {value ? <img src={value} alt="" className="w-full h-full object-cover" /> : <span className="micro text-ash">{busy ? '올리는 중…' : '+ 이미지'}</span>}
        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => e.target.files?.[0] && pick(e.target.files[0])} />
      </label>
      {value && (
        <button type="button" onClick={() => onChange('')} className="micro text-ash hover:text-signal">
          빼기
        </button>
      )}
    </div>
  )
}

function Editor({ fields, initial, onSave, onClose, onDelete }: { fields: Field[]; initial: Record<string, unknown>; onSave: (v: Record<string, unknown>) => Promise<void>; onClose: () => void; onDelete?: () => void }) {
  const [v, setV] = useState<Record<string, unknown>>(() => {
    const o: Record<string, unknown> = { ...initial }
    fields.forEach((f) => f.type === 'datetime' && (o[f.key] = toLocal(o[f.key])))
    return o
  })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const set = (k: string, x: unknown) => setV((o) => ({ ...o, [k]: x }))

  const save = async () => {
    setBusy(true)
    setMsg(null)
    const body: Record<string, unknown> = { ...v }
    fields.forEach((f) => {
      if (f.type === 'datetime') body[f.key] = fromLocal(v[f.key])
      if (f.type === 'number') body[f.key] = v[f.key] === '' || v[f.key] == null ? null : Number(v[f.key])
    })
    try {
      await onSave(body)
    } catch (e) {
      setMsg(errMsg(e))
      setBusy(false)
    }
  }

  return (
    <div className="border border-line p-4 md:p-5 my-3 space-y-4">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-4 gap-y-3">
        {fields.map((f) => {
          const val = v[f.key]
          const wrap = (node: ReactNode, span = '') => (
            <label key={f.key} className={`text-[12px] text-ash space-y-1.5 ${span}`}>
              <span className="block">{f.label}</span>
              {node}
            </label>
          )
          switch (f.type) {
            case 'textarea':
              return wrap(
                <textarea
                  value={String(val ?? '')}
                  onChange={(e) => set(f.key, e.target.value)}
                  rows={f.rows ?? 5}
                  placeholder={f.placeholder}
                  className="w-full bg-transparent border border-line p-2.5 text-sm text-bone outline-none focus:border-bone"
                />,
                'sm:col-span-2 lg:col-span-4',
              )
            case 'check':
              return (
                <label key={f.key} className="flex items-center gap-2 text-sm self-end h-9">
                  <input type="checkbox" checked={Boolean(val)} onChange={(e) => set(f.key, e.target.checked)} /> {f.label}
                </label>
              )
            case 'select':
              return wrap(
                <select value={String(val ?? '')} onChange={(e) => set(f.key, e.target.value)} className={`${selectCls} w-full text-bone`}>
                  {f.options.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>,
              )
            case 'datetime':
              return wrap(
                <span className="flex gap-1">
                  <input type="datetime-local" value={String(val ?? '')} onChange={(e) => set(f.key, e.target.value)} className={`${input} w-full text-bone [color-scheme:dark]`} />
                  {Boolean(val) && (
                    <button type="button" onClick={() => set(f.key, '')} className="text-ash hover:text-bone px-1" aria-label="날짜 지우기">
                      ×
                    </button>
                  )}
                </span>,
              )
            case 'image':
              return wrap(<ImageField value={String(val ?? '')} onChange={(x) => set(f.key, x)} />)
            case 'number':
              return wrap(<input type="number" value={val == null ? '' : String(val)} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} className={`${input} w-full text-bone`} />)
            default:
              return wrap(
                <input value={String(val ?? '')} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} className={`${input} w-full text-bone`} />,
                f.wide ? 'sm:col-span-2' : '',
              )
          }
        })}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button onClick={save} disabled={busy} className="btn btn-solid h-9! px-6!">
          {busy ? '저장 중…' : '저장'}
        </button>
        <button onClick={onClose} className="btn btn-ghost h-9! px-4!">
          닫기
        </button>
        {onDelete && (
          <button onClick={onDelete} className="micro text-ash hover:text-signal ml-auto">
            삭제
          </button>
        )}
        {msg && <span className="text-[12px] text-signal w-full">{msg}</span>}
      </div>
    </div>
  )
}

/** 목록 + 추가/수정/삭제가 같은 모양인 메뉴(공지·이벤트·띠배너·팝업·쿠폰)에 쓰는 틀 */
export function CrudTab<T extends Row>({
  path,
  listKey = 'items',
  fields,
  blank,
  addLabel,
  hint,
  row,
  confirmDelete = '삭제할까요? 되돌릴 수 없어요.',
}: {
  path: string
  listKey?: string
  fields: Field[]
  blank: Record<string, unknown>
  addLabel: string
  hint?: ReactNode
  row: (r: T) => ReactNode
  confirmDelete?: string
}) {
  const { data, loading, reload } = useGet<Record<string, T[]>>(`/admin/${path}`)
  const [open, setOpen] = useState<number | 'new' | null>(null)
  const list = data?.[listKey] ?? []

  const done = () => {
    setOpen(null)
    reload()
  }
  const remove = async (id: number) => {
    if (!confirm(confirmDelete)) return
    try {
      const r = await api<{ deactivated?: boolean }>(`/admin/${path}/${id}`, { method: 'DELETE' })
      if (r?.deactivated) alert('이미 쓰인 기록이 있어서 지우지 않고 "사용 안 함"으로 바꿨어요.')
      done()
    } catch (e) {
      alert(errMsg(e))
    }
  }

  return (
    <div className="max-w-5xl">
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <button onClick={() => setOpen(open === 'new' ? null : 'new')} className="btn btn-solid h-10! px-5!">
          + {addLabel}
        </button>
        {hint && <span className="text-[12px] text-ash leading-relaxed">{hint}</span>}
      </div>
      {open === 'new' && <Editor fields={fields} initial={blank} onClose={() => setOpen(null)} onSave={async (b) => (await api(`/admin/${path}`, { method: 'POST', body: b }), done())} />}
      {loading && !data ? (
        <p className="text-ash text-sm">불러오는 중…</p>
      ) : !list.length ? (
        <p className="text-ash text-sm">아직 없어요.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {list.map((r) => (
            <li key={r.id}>
              <button onClick={() => setOpen(open === r.id ? null : r.id)} className="w-full text-left py-3.5">
                {row(r)}
              </button>
              {open === r.id && (
                <Editor
                  fields={fields}
                  initial={r}
                  onClose={() => setOpen(null)}
                  onDelete={() => remove(r.id)}
                  onSave={async (b) => (await api(`/admin/${path}/${r.id}`, { method: 'PUT', body: b }), done())}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
