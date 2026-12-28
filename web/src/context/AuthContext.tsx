import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from '../lib/api'
import { BUSINESS } from '../config'

export type SocialProvider = 'kakao' | 'google'

export interface User {
  id: number
  name: string
  email: string
  phone: string
  /** local(자체 가입) · google · kakao · dev(로컬 테스트) */
  provider: string
  loginId: string
  /** 관리자 지정용 계정 ID (예: local:myid, google:…) */
  accountId: string
  isAdmin: boolean
}

export interface ShopInfo {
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

export interface SiteConfig {
  loaded: boolean
  pgMode: string
  providers: { google?: boolean; kakao?: boolean; dev?: boolean; local?: boolean; mail?: 'smtp' | 'log' | 'off' }
  kakaoChannelUrl: string
  shipping: { fee: number; freeOver: number }
  shop: Partial<ShopInfo>
}

interface AuthContextValue {
  user: User | null
  /** /api/me 응답을 받았는지 (받기 전엔 로그인 여부를 몰라요) */
  loaded: boolean
  config: SiteConfig
  refresh: () => Promise<User | null>
  login: (loginId: string, password: string) => Promise<string | null>
  signup: (f: { loginId: string; email: string; name: string; password: string; agree: boolean }) => Promise<string | null>
  /** 카카오·구글 로그인 페이지로 이동 */
  loginWith: (provider: SocialProvider, next?: string) => void
  /** localhost 전용 테스트 로그인 */
  devLogin: (as: 'admin' | 'user') => Promise<string | null>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const DEFAULT_CONFIG: SiteConfig = {
  loaded: false,
  pgMode: '',
  providers: {},
  kakaoChannelUrl: '',
  shipping: { fee: 3000, freeOver: 50000 },
  shop: {},
}

const msg = (e: unknown) => (e instanceof Error ? e.message : '요청에 실패했어요.')

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [config, setConfig] = useState<SiteConfig>(DEFAULT_CONFIG)

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: User | null }>('/me')
      setUser(r.user)
      return r.user
    } catch {
      setUser(null)
      return null
    } finally {
      setLoaded(true)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    refresh()
    api<Omit<SiteConfig, 'loaded'>>('/config')
      .then((c) => setConfig({ ...DEFAULT_CONFIG, ...c, loaded: true }))
      .catch(() => setConfig((c) => ({ ...c, loaded: true })))
  }, [refresh])

  const login = useCallback<AuthContextValue['login']>(
    async (loginId, password) => {
      try {
        await api('/auth/login', { method: 'POST', body: { loginId, password } })
        await refresh()
        return null
      } catch (e) {
        return msg(e)
      }
    },
    [refresh],
  )

  const signup = useCallback<AuthContextValue['signup']>(
    async (f) => {
      try {
        await api('/auth/signup', { method: 'POST', body: f })
        await refresh()
        return null
      } catch (e) {
        return msg(e)
      }
    },
    [refresh],
  )

  const loginWith = useCallback((provider: SocialProvider, next = '/login') => {
    window.location.assign(`/api/auth/${provider}?next=${encodeURIComponent(next)}`)
  }, [])

  const devLogin = useCallback<AuthContextValue['devLogin']>(
    async (as) => {
      try {
        await api('/auth/dev', { method: 'POST', body: { as: as === 'user' ? 'user1' : 'admin' } })
        await refresh()
        return null
      } catch (e) {
        return msg(e)
      }
    },
    [refresh],
  )

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } catch {
      /* 이미 로그아웃 */
    }
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, loaded, config, refresh, login, signup, loginWith, devLogin, logout }),
    [user, loaded, config, refresh, login, signup, loginWith, devLogin, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth는 AuthProvider 내부에서만 사용할 수 있습니다.')
  return ctx
}

// eslint-disable-next-line react-refresh/only-export-components
export const useConfig = () => useAuth().config

/** 푸터·약관에 보이는 사업자 정보 — 관리자 > 설정 값을 쓰고, 서버에 연결되기 전에는 config.ts 값을 써요 */
// eslint-disable-next-line react-refresh/only-export-components
export function useBusiness() {
  const s = useAuth().config.shop
  return {
    companyName: s.name || BUSINESS.companyName,
    ceo: s.ceo || BUSINESS.ceo,
    bizNumber: s.bizNo || BUSINESS.bizNumber,
    mailOrderNumber: s.mailOrderNo || BUSINESS.mailOrderNumber,
    address: s.address || BUSINESS.address,
    phone: s.phone || BUSINESS.phone,
    email: s.email || BUSINESS.email,
    privacyOfficer: s.privacyOfficer || BUSINESS.privacyOfficer,
    hours: s.hours || '',
    hosting: BUSINESS.hosting,
  }
}
