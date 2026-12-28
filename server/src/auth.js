import { Router } from 'express';
import { config } from './config.js';
import { query, pool } from './db.js';
import { httpError, wrap, randomToken, sha256hex, safeEqual, str } from './util.js';
import { mountLocalAuth, changePasswordHandler } from './localauth.js';
import { mailMode } from './mail.js';

const COOKIE = 'ijn_sid';
const OAUTH_COOKIE = 'ijn_oauth';
const SESSION_DAYS = 30;

export function parseCookies(header) {
  const out = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* 잘못된 쿠키는 무시 */
    }
  }
  return out;
}

const cookieOpts = (maxAgeMs) => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.cookieSecure,
  path: '/',
  maxAge: maxAgeMs,
});

// ---- 관리자 판정 -----------------------------------------------------------
// ADMIN_USERS 에는 "google:me@gmail.com", "kakao:1234567890", "local:myid", "me@gmail.com" 형태를 쉼표로 적습니다.
// (자체 가입 계정은 이메일 인증을 하지 않으므로 이메일이 아니라 'local:아이디' 로만 지정할 수 있어요.)
export function matchesAdmin({ provider, providerId, email, emailVerified }) {
  const keys = [`${provider}:${providerId}`.toLowerCase()];
  if (email && emailVerified) {
    keys.push(email.toLowerCase(), `${provider}:${email.toLowerCase()}`);
  }
  return config.admins.some((a) => keys.includes(a.toLowerCase()));
}

export async function syncAdmins() {
  const { rows } = await query('select id, provider, provider_id, email, is_admin from users');
  for (const u of rows) {
    // 구글 이메일은 로그인 때 검증된 값만 저장하므로 그대로 사용합니다. 카카오 이메일은 신뢰하지 않습니다.
    const want = matchesAdmin({
      provider: u.provider,
      providerId: u.provider_id,
      email: u.email,
      emailVerified: u.provider === 'google',
    });
    if (want !== u.is_admin && u.provider !== 'dev') {
      await query('update users set is_admin=$2 where id=$1', [u.id, want]);
    }
  }
}

// ---- 세션 ------------------------------------------------------------------
export async function createSession(res, userId) {
  const token = randomToken(32);
  const expires = new Date(Date.now() + SESSION_DAYS * 86400 * 1000);
  await query('insert into sessions(id, user_id, expires_at) values ($1,$2,$3)', [sha256hex(token), userId, expires]);
  res.cookie(COOKIE, token, cookieOpts(SESSION_DAYS * 86400 * 1000));
}

export const attachUser = wrap(async (req, _res, next) => {
  req.user = null;
  req.sessionId = '';
  const token = parseCookies(req.headers.cookie)[COOKIE];
  if (token) {
    const { rows } = await query(
      `select u.id, u.provider, u.provider_id, u.email, u.name, u.phone, u.is_admin
         from sessions s join users u on u.id = s.user_id
        where s.id = $1 and s.expires_at > now()`,
      [sha256hex(token)]
    );
    if (rows[0]) {
      req.user = rows[0];
      req.sessionId = sha256hex(token);
    }
  }
  next();
});

export const requireUser = (req, _res, next) =>
  req.user ? next() : next(httpError(401, '로그인이 필요합니다.'));
export const requireAdmin = (req, _res, next) => {
  if (!req.user) return next(httpError(401, '로그인이 필요합니다.'));
  if (!req.user.is_admin) return next(httpError(403, '관리자만 사용할 수 있습니다.'));
  next();
};

export const publicUser = (u) =>
  u && {
    id: u.id,
    name: u.name,
    email: u.email || '',
    phone: u.phone || '',
    provider: u.provider,
    loginId: u.provider === 'local' ? u.provider_id : '',
    accountId: `${u.provider}:${u.provider_id}`,
    isAdmin: !!u.is_admin,
  };

// ---- 소셜 로그인 -----------------------------------------------------------
const PROVIDERS = {
  google: {
    enabled: () => !!(config.google.id && config.google.secret),
    authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    authParams: () => ({
      client_id: config.google.id,
      scope: 'openid email profile',
      response_type: 'code',
      prompt: 'select_account',
    }),
    tokenBody: (code, redirect) => ({
      code,
      client_id: config.google.id,
      client_secret: config.google.secret,
      redirect_uri: redirect,
      grant_type: 'authorization_code',
    }),
    async profile(accessToken) {
      const r = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error('google userinfo ' + r.status);
      const j = await r.json();
      return {
        providerId: String(j.sub),
        email: j.email || null,
        emailVerified: j.email_verified === true,
        name: j.name || (j.email ? j.email.split('@')[0] : '구글 회원'),
      };
    },
  },
  kakao: {
    enabled: () => !!config.kakao.id,
    authorize: 'https://kauth.kakao.com/oauth/authorize',
    token: 'https://kauth.kakao.com/oauth/token',
    authParams: () => ({
      client_id: config.kakao.id,
      response_type: 'code',
      // 이메일은 카카오 비즈 앱 검수 후에만 받을 수 있어서 기본은 닉네임만 요청합니다.
      scope: config.kakao.requestEmail ? 'profile_nickname account_email' : 'profile_nickname',
    }),
    tokenBody: (code, redirect) => ({
      grant_type: 'authorization_code',
      client_id: config.kakao.id,
      redirect_uri: redirect,
      code,
      ...(config.kakao.secret ? { client_secret: config.kakao.secret } : {}),
    }),
    async profile(accessToken) {
      const r = await fetch('https://kapi.kakao.com/v2/user/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(10000),
      });
      if (!r.ok) throw new Error('kakao user/me ' + r.status);
      const j = await r.json();
      const acc = j.kakao_account || {};
      return {
        providerId: String(j.id),
        email: acc.email || null,
        emailVerified: false, // 카카오 이메일은 관리자 판정에 쓰지 않습니다 (카카오 숫자 ID 사용)
        name: acc.profile?.nickname || j.properties?.nickname || '카카오 회원',
      };
    },
  },
};

export const providerStatus = () => ({
  google: PROVIDERS.google.enabled(),
  kakao: PROVIDERS.kakao.enabled(),
  dev: config.devLogin,
  local: true,
  mail: mailMode(), // 'smtp' 실제 발송 / 'log' 개발용(서버 로그에 링크) / 'off' 비밀번호 찾기 사용 불가
});

const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)[^\\\r\n]*$/.test(n) ? n : '/');

async function upsertUser(profile, provider) {
  const admin = matchesAdmin({ provider, ...profile });
  const { rows } = await query(
    `insert into users(provider, provider_id, email, name, is_admin)
     values ($1,$2,$3,$4,$5)
     on conflict (provider, provider_id) do update
       set email = coalesce(excluded.email, users.email),
           name = case when users.name = '' then excluded.name else users.name end,
           is_admin = excluded.is_admin,
           last_login_at = now()
     returning id, is_admin`,
    [provider, profile.providerId, profile.email, profile.name, admin]
  );
  console.log(
    `[auth] ${provider} 로그인: accountId=${provider}:${profile.providerId} email=${profile.email || '-'} admin=${rows[0].is_admin}`
  );
  return rows[0];
}

export const authRouter = Router();

authRouter.get('/providers', (_req, res) => res.json(providerStatus()));
mountLocalAuth(authRouter, { createSession });

authRouter.get('/:provider(google|kakao)', (req, res, next) => {
  const p = PROVIDERS[req.params.provider];
  if (!p.enabled()) return next(httpError(503, '이 로그인 방식은 아직 설정되지 않았습니다.'));
  const state = randomToken(16);
  const next_ = safeNext(req.query.next);
  res.cookie(OAUTH_COOKIE, JSON.stringify({ state, next: next_ }), cookieOpts(10 * 60 * 1000));
  const params = new URLSearchParams({
    ...p.authParams(),
    redirect_uri: `${config.publicUrl}/api/auth/${req.params.provider}/callback`,
    state,
  });
  res.redirect(`${p.authorize}?${params}`);
});

authRouter.get(
  '/:provider(google|kakao)/callback',
  wrap(async (req, res) => {
    const provider = req.params.provider;
    const p = PROVIDERS[provider];
    if (!p.enabled()) throw httpError(503, '이 로그인 방식은 아직 설정되지 않았습니다.');

    let saved = {};
    try {
      saved = JSON.parse(parseCookies(req.headers.cookie)[OAUTH_COOKIE] || '{}');
    } catch {
      /* 무시 */
    }
    res.clearCookie(OAUTH_COOKIE, { path: '/' });
    const next_ = safeNext(saved.next);
    const fail = (why) => res.redirect(`/login?error=${encodeURIComponent(why)}`);

    if (req.query.error) return fail('로그인이 취소되었어요.');
    if (!saved.state || typeof req.query.state !== 'string' || !safeEqual(saved.state, req.query.state)) {
      return fail('로그인 정보가 맞지 않아요. 다시 시도해 주세요.');
    }
    if (typeof req.query.code !== 'string') return fail('로그인에 실패했어요.');

    try {
      const tr = await fetch(p.token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(p.tokenBody(req.query.code, `${config.publicUrl}/api/auth/${provider}/callback`)),
        signal: AbortSignal.timeout(10000),
      });
      const tj = await tr.json();
      if (!tr.ok || !tj.access_token) throw new Error('token ' + tr.status + ' ' + (tj.error || ''));
      const profile = await p.profile(tj.access_token);
      const user = await upsertUser(profile, provider);
      await createSession(res, user.id);
      res.redirect(next_);
    } catch (e) {
      console.error('[auth] 소셜 로그인 실패:', e.message);
      fail('로그인에 실패했어요. 잠시 뒤 다시 시도해 주세요.');
    }
  })
);

// 개발용 로그인: localhost 에서만 동작
authRouter.post(
  '/dev',
  wrap(async (req, res) => {
    if (!config.devLogin) throw httpError(404, '없는 주소입니다.');
    const who = str(req.body?.as, { max: 10, name: '구분' });
    if (!/^(admin|user\d{0,2})$/.test(who)) throw httpError(400, '구분이 올바르지 않습니다.');
    const { rows } = await query(
      `insert into users(provider, provider_id, email, name, is_admin)
       values ('dev', $1, $2, $3, $4)
       on conflict (provider, provider_id) do update set last_login_at = now(), is_admin = excluded.is_admin
       returning id`,
      [who, `${who}@dev.local`, who === 'admin' ? '테스트 관리자' : `테스트 손님 ${who.slice(4)}`.trim(), who === 'admin']
    );
    await createSession(res, rows[0].id);
    res.json({ ok: true });
  })
);

authRouter.post(
  '/logout',
  wrap(async (req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    if (token) await query('delete from sessions where id=$1', [sha256hex(token)]);
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  })
);

export async function purgeSessions() {
  await pool.query('delete from sessions where expires_at < now()');
  await pool.query(`delete from password_resets where expires_at < now() - interval '1 day'`);
}

// 마이페이지: 이름/연락처 수정
export const meRouter = Router();
meRouter.get('/', (req, res) => res.json({ user: publicUser(req.user) }));
meRouter.put('/password', requireUser, ...changePasswordHandler);
meRouter.put(
  '/',
  requireUser,
  wrap(async (req, res) => {
    const name = str(req.body?.name, { min: 1, max: 40, name: '이름' });
    const phone = str(req.body?.phone, { max: 20, name: '연락처' }).replace(/[^0-9+]/g, '');
    const { rows } = await query(
      'update users set name=$2, phone=$3 where id=$1 returning id, provider, provider_id, email, name, phone, is_admin',
      [req.user.id, name, phone]
    );
    res.json({ user: publicUser(rows[0]) });
  })
);
