// 자체 회원가입 / 로그인 / 비밀번호 재설정 (아이디 + 이메일 + 비밀번호)
//  - 비밀번호는 scrypt 로 암호화해 저장합니다 (원문은 어디에도 남기지 않아요).
//  - 가입 때 이메일 인증은 하지 않으므로, 이메일로는 관리자 권한을 주지 않습니다. (관리자는 'local:아이디' 로만 지정)
import crypto from 'node:crypto';
import rateLimit from 'express-rate-limit';
import { config } from './config.js';
import { query, tx } from './db.js';
import { httpError, wrap, randomToken, sha256hex, str } from './util.js';
import { mailMode, sendMail, escapeHtml } from './mail.js';

// ---- 비밀번호 암호화 -------------------------------------------------------
const SCRYPT_N = 16384;
const scrypt = (pw, salt, n) =>
  new Promise((resolve, reject) =>
    crypto.scrypt(pw, salt, 64, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key)))
  );

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, SCRYPT_N);
  return `scrypt$${SCRYPT_N}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(pw, stored) {
  const [alg, n, saltB64, keyB64] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !Number(n)) return false;
  const want = Buffer.from(keyB64 || '', 'base64');
  if (!want.length) return false;
  const got = await scrypt(pw, Buffer.from(saltB64, 'base64'), Number(n));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

// 없는 아이디로 로그인해 볼 때도 같은 시간이 걸리도록 하는 가짜 해시
let dummyHash;
const dummy = () => (dummyHash ??= hashPassword('dummy-password-for-timing-1'));

// ---- 입력 검사 -------------------------------------------------------------
const LOGIN_ID = /^[a-z][a-z0-9]{3,19}$/;
const RESERVED = new Set([
  'admin', 'administrator', 'root', 'ijn', 'injesusname', 'system', 'support', 'master', 'manager', 'staff', 'owner',
  'guest', 'null', 'undefined', 'api', 'www', 'webmaster', 'official', 'cs', 'customer',
]);
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

export function checkLoginId(v) {
  const id = str(v, { min: 1, max: 40, name: '아이디' }).toLowerCase();
  if (!LOGIN_ID.test(id)) throw httpError(400, '아이디는 영문 소문자로 시작하고, 영문·숫자만 써서 4~20자로 만들어 주세요.');
  if (RESERVED.has(id)) throw httpError(400, '사용할 수 없는 아이디예요.');
  // 'local:아이디' 로 관리자 지정이 된 이름을 남이 먼저 가입해서 차지하지 못하게 막습니다.
  if (config.admins.some((a) => a.toLowerCase() === `local:${id}`)) throw httpError(400, '사용할 수 없는 아이디예요.');
  return id;
}

export function checkEmail(v) {
  const e = str(v, { min: 1, max: 100, name: '이메일' }).toLowerCase();
  if (!EMAIL.test(e)) throw httpError(400, '이메일 주소를 확인해 주세요.');
  return e;
}

export function checkPassword(v) {
  if (typeof v !== 'string' || v.length === 0) throw httpError(400, '비밀번호를 입력해 주세요.');
  if (v.length < 8) throw httpError(400, '비밀번호는 8자 이상으로 만들어 주세요.');
  if (v.length > 64) throw httpError(400, '비밀번호는 64자 이하로 만들어 주세요.');
  if (!/[A-Za-z]/.test(v) || !/[0-9]/.test(v)) throw httpError(400, '비밀번호는 영문과 숫자를 함께 써 주세요.');
  return v;
}

// ---- 요청 횟수 제한 --------------------------------------------------------
const tooMany = { error: '시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.' };
const limit = (windowMin, max, keyOf, extra = {}) =>
  rateLimit({
    windowMs: windowMin * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: tooMany,
    keyGenerator: (req) => keyOf(req),
    ...extra,
  });
const ipOf = (req) => req.ip || 'unknown';
const bodyStr = (req, k) => (typeof req.body?.[k] === 'string' ? req.body[k].trim().toLowerCase().slice(0, 100) : '');

// 로그인은 '실패한 시도'만 셉니다 (같은 IP 의 같은 아이디 10번, 같은 IP 전체 40번 / 15분)
const loginByIdLimit = limit(15, 10, (r) => `${ipOf(r)}|${bodyStr(r, 'loginId')}`, { skipSuccessfulRequests: true });
const loginByIpLimit = limit(15, 40, (r) => ipOf(r), { skipSuccessfulRequests: true });
const signupLimit = limit(60, 30, (r) => ipOf(r));
const forgotByIpLimit = limit(60, 6, (r) => ipOf(r));
const forgotByEmailLimit = limit(60, 3, (r) => `mail|${bodyStr(r, 'email')}`);
const resetLimit = limit(15, 15, (r) => ipOf(r));
const changePwLimit = limit(15, 10, (r) => `${ipOf(r)}|${r.user?.id || 0}`, { skipSuccessfulRequests: true });

const RESET_MINUTES = 60;

export function mountLocalAuth(router, { createSession }) {
  // 회원가입
  router.post(
    '/signup',
    signupLimit,
    wrap(async (req, res) => {
      const b = req.body || {};
      const loginId = checkLoginId(b.loginId);
      const email = checkEmail(b.email);
      const name = str(b.name, { min: 1, max: 30, name: '이름' });
      const password = checkPassword(b.password);
      if (b.agree !== true) throw httpError(400, '이용약관과 개인정보 처리방침에 동의해 주세요.');
      const hash = await hashPassword(password);
      let user;
      try {
        const { rows } = await query(
          `insert into users(provider, provider_id, email, name, password_hash, is_admin)
           values ('local', $1, $2, $3, $4, false) returning id`,
          [loginId, email, name, hash]
        );
        user = rows[0];
      } catch (e) {
        if (e.code === '23505') {
          throw httpError(409, String(e.constraint).includes('email') ? '이미 가입된 이메일이에요.' : '이미 사용 중인 아이디예요.');
        }
        throw e;
      }
      await createSession(res, user.id);
      console.log(`[auth] 자체 가입: accountId=local:${loginId}`);
      res.status(201).json({ ok: true });
    })
  );

  // 로그인
  router.post(
    '/login',
    loginByIpLimit,
    loginByIdLimit,
    wrap(async (req, res) => {
      const b = req.body || {};
      const loginId = typeof b.loginId === 'string' ? b.loginId.trim().toLowerCase().slice(0, 40) : '';
      const password = typeof b.password === 'string' ? b.password.slice(0, 200) : '';
      const fail = () => httpError(401, '아이디 또는 비밀번호가 맞지 않아요.');
      if (!loginId || !password) throw fail();
      const { rows } = await query(
        `select id, password_hash from users where provider = 'local' and provider_id = $1`,
        [loginId]
      );
      const u = rows[0];
      const ok = await verifyPassword(password, u ? u.password_hash : await dummy());
      if (!u || !ok) throw fail();
      await query('update users set last_login_at = now() where id = $1', [u.id]);
      await createSession(res, u.id);
      res.json({ ok: true });
    })
  );

  // 비밀번호 찾기: 가입된 이메일이면 재설정 링크를 메일로 보냅니다. (가입 여부는 알려 주지 않아요)
  router.post(
    '/forgot',
    forgotByIpLimit,
    forgotByEmailLimit,
    wrap(async (req, res) => {
      if (mailMode() === 'off') {
        throw httpError(503, '메일 발송 설정이 아직 안 됐어요. 고객센터로 문의해 주세요.');
      }
      const email = checkEmail(req.body?.email);
      const { rows } = await query(
        `select id, provider_id, name from users where provider = 'local' and lower(email) = $1`,
        [email]
      );
      const u = rows[0];
      if (u) {
        const token = randomToken(32);
        await tx(async (c) => {
          await c.query('delete from password_resets where user_id = $1', [u.id]);
          await c.query(
            `insert into password_resets(token_hash, user_id, expires_at)
             values ($1, $2, now() + make_interval(mins => $3))`,
            [sha256hex(token), u.id, RESET_MINUTES]
          );
        });
        // 토큰은 # 뒤에 넣어서 접속 기록(서버 로그)에 남지 않게 합니다.
        const link = `${config.publicUrl}/reset#token=${token}`;
        const text = [
          `안녕하세요, ${u.name}님.`,
          'INJESUSNAME의 비밀번호 재설정을 요청하셨어요.',
          '',
          `아이디: ${u.provider_id}`,
          '',
          `아래 링크에서 새 비밀번호를 정해 주세요. (${RESET_MINUTES}분 안에 한 번만 쓸 수 있어요)`,
          link,
          '',
          '요청하신 적이 없다면 이 메일을 무시해 주세요. 비밀번호는 바뀌지 않아요.',
        ].join('\n');
        const html =
          `<p>안녕하세요, ${escapeHtml(u.name)}님.</p><p>INJESUSNAME의 비밀번호 재설정을 요청하셨어요.</p>` +
          `<p>아이디: <b>${escapeHtml(u.provider_id)}</b></p>` +
          `<p>아래 버튼에서 새 비밀번호를 정해 주세요. (${RESET_MINUTES}분 안에 한 번만 쓸 수 있어요)</p>` +
          `<p><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 24px;background:#FFD66B;color:#3b2f63;border-radius:999px;text-decoration:none;font-weight:700">비밀번호 다시 정하기</a></p>` +
          `<p style="color:#666;font-size:13px">버튼이 안 눌리면 이 주소를 복사해 주세요: ${escapeHtml(link)}<br>요청하신 적이 없다면 이 메일을 무시해 주세요. 비밀번호는 바뀌지 않아요.</p>`;
        // 메일 발송이 느려도 응답 시간으로 가입 여부를 알 수 없도록, 기다리지 않고 바로 응답합니다.
        sendMail({ to: email, subject: '[INJESUSNAME] 비밀번호 재설정 안내', text, html }).catch((e) =>
          console.error('[mail] 비밀번호 재설정 메일 발송 실패:', e.message)
        );
      }
      res.json({ ok: true });
    })
  );

  // 새 비밀번호 저장
  router.post(
    '/reset',
    resetLimit,
    wrap(async (req, res) => {
      const token = typeof req.body?.token === 'string' ? req.body.token.slice(0, 200) : '';
      const password = checkPassword(req.body?.password);
      if (!token) throw httpError(400, '링크가 올바르지 않아요. 비밀번호 찾기를 다시 해 주세요.');
      const hash = await hashPassword(password);
      const done = await tx(async (c) => {
        const { rows } = await c.query(
          `update password_resets set used_at = now()
            where token_hash = $1 and used_at is null and expires_at > now()
            returning user_id`,
          [sha256hex(token)]
        );
        if (!rows[0]) return false;
        const uid = rows[0].user_id;
        await c.query(`update users set password_hash = $2 where id = $1 and provider = 'local'`, [uid, hash]);
        await c.query('delete from sessions where user_id = $1', [uid]); // 다른 기기 로그인은 모두 풀기
        await c.query('delete from password_resets where user_id = $1', [uid]);
        return true;
      });
      if (!done) throw httpError(400, '링크가 만료되었거나 이미 사용했어요. 비밀번호 찾기를 다시 해 주세요.');
      res.json({ ok: true });
    })
  );
}

// 로그인한 상태에서 비밀번호 바꾸기 (마이페이지). req.user, req.sessionId 가 필요합니다.
export const changePasswordHandler = [
  changePwLimit,
  wrap(async (req, res) => {
    if (req.user.provider !== 'local') throw httpError(400, '구글·카카오로 가입한 계정은 비밀번호가 없어요.');
    const current = typeof req.body?.current === 'string' ? req.body.current.slice(0, 200) : '';
    const next = checkPassword(req.body?.next);
    const { rows } = await query('select password_hash from users where id = $1', [req.user.id]);
    if (!(await verifyPassword(current, rows[0]?.password_hash))) throw httpError(400, '현재 비밀번호가 맞지 않아요.');
    const hash = await hashPassword(next);
    await query('update users set password_hash = $2 where id = $1', [req.user.id, hash]);
    await query('delete from sessions where user_id = $1 and id <> $2', [req.user.id, req.sessionId || '']); // 다른 기기는 로그아웃
    res.json({ ok: true });
  }),
];
