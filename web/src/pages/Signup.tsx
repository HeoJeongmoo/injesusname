import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import AuthShell from '../components/AuthShell'
import SocialLogin from '../components/SocialLogin'
import { takeNext } from '../lib/api'

const ID_RULE = /^[a-z][a-z0-9]{3,19}$/
const PW_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/

export default function Signup() {
  const { signup, user } = useAuth()
  const navigate = useNavigate()

  const [f, setF] = useState({ loginId: '', email: '', name: '', password: '', confirm: '' })
  const [agree, setAgree] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF((c) => ({ ...c, [k]: e.target.value }))

  if (user && !busy) return <Navigate to="/account" replace />

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const loginId = f.loginId.trim().toLowerCase()
    if (!ID_RULE.test(loginId)) return setError('아이디는 영문 소문자로 시작하고, 영문·숫자 4~20자로 만들어 주세요.')
    if (!PW_RULE.test(f.password)) return setError('비밀번호는 영문과 숫자를 섞어 8자 이상으로 만들어 주세요.')
    if (f.password !== f.confirm) return setError('비밀번호가 일치하지 않습니다.')
    if (!agree) return setError('이용약관과 개인정보처리방침에 동의해 주세요.')
    setBusy(true)
    const err = await signup({ loginId, email: f.email.trim(), name: f.name.trim(), password: f.password, agree })
    setBusy(false)
    if (err) return setError(err)
    navigate(takeNext() ?? '/', { replace: true })
  }

  return (
    <AuthShell title="JOIN" eyebrow="Become a member">
      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <input placeholder="아이디 (영문 소문자·숫자 4~20자)" value={f.loginId} onChange={on('loginId')} required autoComplete="username" autoCapitalize="none" maxLength={20} className="field" />
        <input type="email" placeholder="이메일 (비밀번호 찾기에 써요)" value={f.email} onChange={on('email')} required autoComplete="email" className="field" />
        <input placeholder="이름" value={f.name} onChange={on('name')} required autoComplete="name" maxLength={30} className="field" />
        <input type="password" placeholder="비밀번호 (영문+숫자 8자 이상)" value={f.password} onChange={on('password')} required minLength={8} autoComplete="new-password" className="field" />
        <input type="password" placeholder="비밀번호 확인" value={f.confirm} onChange={on('confirm')} required autoComplete="new-password" className="field" />
        <label className="flex items-start gap-2.5 text-[13px] text-bone/80 mt-5 leading-relaxed">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />
          <span>
            <Link to="/terms" target="_blank" className="link-line text-bone">이용약관</Link>과{' '}
            <Link to="/privacy" target="_blank" className="link-line text-bone">개인정보처리방침</Link>에 동의합니다. (필수)
          </span>
        </label>
        {error && <p className="micro text-signal mt-2 leading-relaxed">{error}</p>}
        <button type="submit" disabled={busy} className="btn btn-solid w-full mt-8">
          {busy ? '처리 중…' : '회원가입'}
        </button>
      </form>
      <p className="micro text-ash mt-8 text-center">
        이미 계정이 있으신가요?{' '}
        <Link to="/login" className="text-bone link-line">
          로그인
        </Link>
      </p>
      <SocialLogin />
    </AuthShell>
  )
}
