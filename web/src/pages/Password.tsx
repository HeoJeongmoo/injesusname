import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import AuthShell from '../components/AuthShell'
import { useAuth } from '../context/AuthContext'
import { api } from '../lib/api'

const PW_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/

export function ForgotPage() {
  const { config } = useAuth()
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const off = config.loaded && config.providers.mail === 'off'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api('/auth/forgot', { method: 'POST', body: { email } })
      setDone(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title="RESET" eyebrow="Forgot password">
      {done ? (
        <div className="space-y-4">
          <p className="text-lg">메일을 확인해 주세요.</p>
          <p className="text-sm text-ash leading-relaxed">
            가입된 이메일이면 비밀번호 재설정 링크를 보냈어요. 링크는 60분 동안 한 번만 쓸 수 있어요. 메일이 보이지 않으면 스팸함도 확인해 주세요.
          </p>
          <Link to="/login" className="btn btn-ghost w-full mt-6">
            로그인으로
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <p className="text-sm text-ash leading-relaxed mb-4">
            아이디로 가입할 때 적은 이메일을 입력하면 비밀번호를 새로 만드는 링크를 보내 드려요. 카카오·구글로 가입했다면 그 서비스로 로그인해 주세요.
          </p>
          {off && <p className="micro text-signal mb-2">메일 발송이 아직 준비되지 않았어요. 고객센터로 문의해 주세요.</p>}
          <input type="email" placeholder="가입한 이메일" value={email} onChange={(e) => setEmail(e.target.value)} required className="field" />
          {error && <p className="micro text-signal mt-2">{error}</p>}
          <button type="submit" disabled={busy || off} className="btn btn-solid w-full mt-8">
            {busy ? '보내는 중…' : '재설정 링크 받기'}
          </button>
          <Link to="/login" className="micro text-ash hover:text-bone text-center mt-6">
            로그인으로 돌아가기
          </Link>
        </form>
      )}
    </AuthShell>
  )
}

export function ResetPage() {
  // 링크는 /reset#token=… 형태 (토큰이 서버 로그·리퍼러에 남지 않게 # 뒤에 둬요)
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token') || '')
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(token ? null : '링크가 올바르지 않아요. 비밀번호 찾기를 다시 해 주세요.')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!PW_RULE.test(pw)) return setError('비밀번호는 영문과 숫자를 섞어 8자 이상으로 만들어 주세요.')
    if (pw !== pw2) return setError('비밀번호가 일치하지 않습니다.')
    setBusy(true)
    setError(null)
    try {
      await api('/auth/reset', { method: 'POST', body: { token, password: pw } })
      history.replaceState(null, '', '/reset')
      setDone(true)
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthShell title="NEW PW" eyebrow="Reset password">
      {done ? (
        <div className="space-y-4">
          <p className="text-lg">비밀번호를 바꿨어요.</p>
          <p className="text-sm text-ash">다른 기기의 로그인은 모두 풀렸어요. 새 비밀번호로 로그인해 주세요.</p>
          <Link to="/login" className="btn btn-solid w-full mt-6">
            로그인
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-2">
          <input type="password" placeholder="새 비밀번호 (영문+숫자 8자 이상)" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" className="field" />
          <input type="password" placeholder="새 비밀번호 확인" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" className="field" />
          {error && <p className="micro text-signal mt-2">{error}</p>}
          <button type="submit" disabled={busy || !token} className="btn btn-solid w-full mt-8">
            {busy ? '바꾸는 중…' : '비밀번호 바꾸기'}
          </button>
        </form>
      )}
    </AuthShell>
  )
}
