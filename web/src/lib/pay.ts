// KG이니시스 결제창 열기 — 서버가 만들어 준 값(payment)을 그대로 결제창에 넘겨요.
export type Payment =
  | { kind: 'mock'; url: string }
  | { kind: 'mobile'; action: string; acceptCharset?: string; fields: Record<string, string> }
  | { kind: 'pc'; scriptUrl: string; fields: Record<string, string> }

declare global {
  interface Window {
    INIStdPay?: { pay: (formId: string) => void }
  }
}

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const old = document.querySelector<HTMLScriptElement>(`script[data-src="${src}"]`)
    if (old?.dataset.done) return resolve()
    const s = document.createElement('script')
    s.src = src
    s.charset = 'UTF-8'
    s.dataset.src = src
    s.onload = () => {
      s.dataset.done = '1'
      resolve()
    }
    s.onerror = () => reject(new Error('결제 모듈을 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'))
    document.head.appendChild(s)
  })
}

function makeForm(id: string, fields: Record<string, string>, opts: { action?: string; charset?: string } = {}) {
  document.getElementById(id)?.remove()
  const f = document.createElement('form')
  f.id = id
  f.method = 'post'
  if (opts.action) f.action = opts.action
  if (opts.charset) f.acceptCharset = opts.charset
  f.style.display = 'none'
  for (const [k, v] of Object.entries(fields)) {
    const i = document.createElement('input')
    i.type = 'hidden'
    i.name = k
    i.value = v ?? ''
    f.appendChild(i)
  }
  document.body.appendChild(f)
  return f
}

export async function startPayment(payment: Payment, navigate: (to: string) => void) {
  if (payment.kind === 'mock') return navigate(payment.url)
  if (payment.kind === 'mobile') {
    makeForm('inicis-mobile-form', payment.fields, { action: payment.action, charset: payment.acceptCharset || 'euc-kr' }).submit()
    return
  }
  await loadScript(payment.scriptUrl)
  makeForm('inicis-form', payment.fields)
  if (!window.INIStdPay?.pay) throw new Error('결제창을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.')
  window.INIStdPay.pay('inicis-form')
}

export const isMobileDevice = () => /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
