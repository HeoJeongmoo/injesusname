import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { api } from '../../lib/api'
import { errMsg, input } from './utils'

interface Shop {
  name: string
  ceo: string
  bizNo: string
  mailOrderNo: string
  address: string
  privacyOfficer: string
  email: string
  phone: string
  hours: string
}
interface Pts {
  enabled: boolean
  rate: number
  reviewText: number
  reviewPhoto: number
  minUse: number
}
interface S {
  points: Pts
  feeRate: number
  shippingFee: number
  freeShippingOver: number
  shop: Shop
  sampleKeys: string[]
  pgMode: string
}

const FIELDS: [keyof Shop, string, string?][] = [
  ['name', '상호'],
  ['ceo', '대표자'],
  ['bizNo', '사업자등록번호', '000-00-00000'],
  ['mailOrderNo', '통신판매업 신고번호', '제2027-서울00-0000호'],
  ['address', '사업장 주소'],
  ['privacyOfficer', '개인정보 보호책임자'],
  ['email', '고객센터 이메일'],
  ['phone', '고객센터 전화'],
  ['hours', '운영 시간'],
]

const PG: Record<string, string> = { mock: '가짜 결제 (시연용 — 돈이 오가지 않아요)', stage: '이니시스 테스트 서버', prod: '실결제' }

export default function SettingsTab() {
  const [s, setS] = useState<S | null>(null)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const { refresh } = useAuth()

  useEffect(() => {
    api<S>('/admin/settings')
      .then(setS)
      .catch((e) => setMsg({ ok: false, text: errMsg(e) }))
  }, [])
  if (!s) return <p className="text-ash text-sm">{msg?.text ?? '불러오는 중…'}</p>

  const save = async () => {
    setMsg(null)
    try {
      await api('/admin/settings', { method: 'PUT', body: { feeRate: Number(s.feeRate), shippingFee: Number(s.shippingFee), freeShippingOver: Number(s.freeShippingOver), shop: s.shop, points: s.points } })
      setMsg({ ok: true, text: '저장했어요. 푸터·약관·주문 금액에 바로 반영돼요.' })
      setS({ ...s, sampleKeys: [] })
      await refresh()
      // 푸터 등 사이트 설정 다시 읽기
      window.setTimeout(() => window.location.reload(), 600)
    } catch (e) {
      setMsg({ ok: false, text: errMsg(e) })
    }
  }

  return (
    <div className="max-w-3xl space-y-10">
      <section>
        <h3 className="micro text-bone mb-4">결제 · 배송</h3>
        <p className="text-sm text-ash mb-4">
          결제 모드: <span className={s.pgMode === 'prod' ? 'text-bone' : 'text-amber-300'}>{PG[s.pgMode] ?? s.pgMode}</span> (서버 .env 의 INICIS_MODE 로 바꿔요)
        </p>
        <div className="grid sm:grid-cols-3 gap-4">
          <label className="text-[12px] text-ash space-y-1.5">
            <span>배송비 (원)</span>
            <input type="number" value={s.shippingFee} onChange={(e) => setS({ ...s, shippingFee: Number(e.target.value) })} className={`${input} w-full`} />
          </label>
          <label className="text-[12px] text-ash space-y-1.5">
            <span>무료배송 기준 (원 이상)</span>
            <input type="number" value={s.freeShippingOver} onChange={(e) => setS({ ...s, freeShippingOver: Number(e.target.value) })} className={`${input} w-full`} />
          </label>
          <label className="text-[12px] text-ash space-y-1.5">
            <span>PG 수수료율 % (참고용)</span>
            <input type="number" step="0.1" value={s.feeRate} onChange={(e) => setS({ ...s, feeRate: Number(e.target.value) })} className={`${input} w-full`} />
          </label>
        </div>
        <p className="text-[12px] text-ash mt-3 leading-relaxed">
          수수료율은 상품 화면의 정산 예상 금액 계산에만 써요. 손님 결제 금액에는 더하지 않아요. 이니시스 계약서의 값으로 바꿔 주세요.
        </p>
      </section>

      <section>
        <h3 className="micro text-bone mb-4">포인트</h3>
        <label className="flex items-center gap-2 text-sm mb-4">
          <input type="checkbox" checked={s.points.enabled} onChange={(e) => setS({ ...s, points: { ...s.points, enabled: e.target.checked } })} /> 포인트 쓰기 (끄면 적립·사용 모두 멈춰요. 이미 쌓인 포인트는 남아 있어요)
        </label>
        <div className="grid sm:grid-cols-4 gap-4">
          {(
            [
              ['rate', '구매 적립률 (%)', '0.1'],
              ['reviewText', '글 후기 적립 (P)', '1'],
              ['reviewPhoto', '사진 후기 적립 (P)', '1'],
              ['minUse', '최소 사용 (P)', '1'],
            ] as const
          ).map(([k, label, step]) => (
            <label key={k} className="text-[12px] text-ash space-y-1.5">
              <span>{label}</span>
              <input
                type="number"
                step={step}
                value={s.points[k]}
                disabled={!s.points.enabled}
                onChange={(e) => setS({ ...s, points: { ...s.points, [k]: Number(e.target.value) } })}
                className={`${input} w-full`}
              />
            </label>
          ))}
        </div>
        <p className="text-[12px] text-ash mt-3 leading-relaxed">
          구매 적립은 주문을 ‘배송 완료’로 바꿀 때 (결제금액 − 배송비) × 적립률만큼 들어가요. 주문을 취소하면 쓴 포인트는 돌려주고 적립은 회수해요. 후기를 지우면 후기 적립도 회수해요.
        </p>
      </section>

      <section>
        <h3 className="micro text-bone mb-4">사업자 정보 (사이트 하단·약관에 표시)</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          {FIELDS.map(([k, label, ph]) => (
            <label key={k} className={`text-[12px] space-y-1.5 ${k === 'address' || k === 'hours' ? 'sm:col-span-2' : ''}`}>
              <span className={s.sampleKeys.includes(k) ? 'text-amber-300' : 'text-ash'}>
                {label}
                {s.sampleKeys.includes(k) && ' · 샘플 값이에요'}
              </span>
              <input
                value={s.shop[k] ?? ''}
                placeholder={ph}
                onChange={(e) => setS({ ...s, shop: { ...s.shop, [k]: e.target.value } })}
                className={`${input} w-full ${s.sampleKeys.includes(k) ? 'border-amber-300/60' : ''}`}
              />
            </label>
          ))}
        </div>
      </section>

      <div className="flex items-center gap-4">
        <button onClick={save} className="btn btn-solid h-10! px-6!">
          저장
        </button>
        {msg && <span className={`text-sm ${msg.ok ? 'text-ash' : 'text-signal'}`}>{msg.text}</span>}
      </div>
    </div>
  )
}
