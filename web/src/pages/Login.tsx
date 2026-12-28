import { useEffect, useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AuthShell from '../components/AuthShell'
import SocialLogin from '../components/SocialLogin'
import { takeNext } from '../lib/api'

const PROVIDER: Record<string, string> = { local: '아이디', kakao: '카카오', google: 'Google', dev: '테스트' }

export default function Login() {
  const { user, loaded, login, logout, devLogin, config } = useAuth()
  const navigate = useNavigate()
  const [sp] = useSearchParams()

  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(sp.get('error'))
  const [busy, setBusy] = useState(false)

  // 결제·주문 조회 중 로그인하러 왔다면 로그인 후 그 페이지로 돌려보냅니다 (소셜 로그인 포함)
  useEffect(() => {
    if (!user) return
    const next = sp.get('next') || takeNext()
    if (next && next.startsWith('/') && !next.startsWith('//')) navigate(next, { replace: true })
  }, [user, navigate, sp])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const err = await login(loginId, password)
    setBusy(false)
    if (err) setError(err)
  }

  const dev = async (as: 'admin' | 'user') => {
    const err = await devLogin(as)
    if (err) setError(err)
  }

  if (!loaded) return <AuthShell title="LOGIN" eyebrow="Members"><p className="micro text-ash">확인 중…</p></AuthShell>

  if (user) {
    if (sp.get('next')) return <Navigate to={sp.get('next')!} replace />
    return (
      <AuthShell title="ACCOUNT" eyebrow="Welcome back">
        <p className="text-lg">{user.name}님, 환영합니다.</p>
        <p className="micro text-ash mt-2">
          {user.loginId || user.email || '—'} · {PROVIDER[user.provider] ?? user.provider} 로그인
        </p>
        <Link to="/account" className="btn btn-solid w-full mt-10">
          마이페이지
        </Link>
        {user.isAdmin && (
          <Link to="/admin" className="btn btn-ghost w-full mt-3">
            관리자 페이지
          </Link>
        )}
        <button onClick={logout} className="btn btn-ghost w-full mt-3">
          로그아웃
        </button>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="LOGIN" eyebrow="Members">
      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <input placeholder="아이디" value={loginId} onChange={(e) => setLoginId(e.target.value)} required autoComplete="username" autoCapitalize="none" className="field" />
        <input type="password" placeholder="비밀번호" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" className="field" />
        {error && <p className="micro text-signal mt-2 leading-relaxed">{error}</p>}
        <button type="submit" disabled={busy} className="btn btn-solid w-full mt-8">
          {busy ? '로그인 중…' : '로그인'}
        </button>
      </form>
      <div className="micro text-ash mt-8 flex justify-center gap-5">
        <Link to="/signup" className="text-bone link-line">
          회원가입
        </Link>
        <span aria-hidden className="w-px h-3 bg-line self-center" />
        <Link to="/forgot" className="hover:text-bone">
          비밀번호 찾기
        </Link>
      </div>
      <SocialLogin next={sp.get('next') || '/login'} />
      {config.providers.dev && (
        <div className="mt-10 border border-dashed border-line p-4">
          <p className="micro text-ash mb-3">내 컴퓨터(localhost)에서만 보이는 테스트 로그인</p>
          <div className="flex gap-2">
            <button onClick={() => dev('user')} className="btn btn-ghost flex-1 h-10!">
              테스트 손님
            </button>
            <button onClick={() => dev('admin')} className="btn btn-ghost flex-1 h-10!">
              테스트 관리자
            </button>
          </div>
        </div>
      )}
    </AuthShell>
  )
}
