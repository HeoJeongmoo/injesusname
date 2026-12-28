// 자체 회원가입/로그인/비밀번호 재설정 테스트
//   1) 서버 없이 도는 검사 (암호화·입력 검사)
//   2) 켜진 서버 + DB 를 두드리는 통합 검사:  TEST_BASE=http://localhost:3000 node --test test/localauth.test.js
//        - 비밀번호 재설정 흐름은 서버 로그에서 링크를 읽어요:  TEST_API_LOG=/경로/api.log
//        - 관리자 아이디 선점 방지는 서버를 ADMIN_USERS=local:ownerone 으로 켰을 때만:  TEST_ADMIN_LOCAL_ID=ownerone
// (테스트 계정이 DB 에 남습니다. 운영 DB 에서 실행하지 마세요.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

process.env.SESSION_SECRET ||= 'local-test-secret-1234567890';
process.env.ADMIN_USERS = process.env.ADMIN_USERS || 'local:ownerone';
const { hashPassword, verifyPassword, checkLoginId, checkEmail, checkPassword } = await import('../src/localauth.js');

// ── 1) 서버 없이 ───────────────────────────────────────────
test('비밀번호는 암호화되어 저장되고, 맞는 값만 통과한다', async () => {
  const h = await hashPassword('Abcd1234');
  assert.match(h, /^scrypt\$16384\$/);
  assert.ok(!h.includes('Abcd1234'));
  assert.equal(await verifyPassword('Abcd1234', h), true);
  assert.equal(await verifyPassword('abcd1234', h), false);
  assert.equal(await verifyPassword('Abcd1234', 'plain'), false);
  assert.equal(await verifyPassword('Abcd1234', null), false);
  assert.notEqual(h, await hashPassword('Abcd1234'), '같은 비밀번호도 매번 다른 값(salt)');
});

test('아이디·이메일·비밀번호 규칙', () => {
  assert.equal(checkLoginId('  MyId01 '), 'myid01');
  for (const bad of ['abc', '1abcd', 'ab cd', 'abcd!', 'a'.repeat(21), '한글아이디', 'admin', 'Administrator', 'ownerone']) {
    assert.throws(() => checkLoginId(bad), (e) => e.status === 400, bad);
  }
  assert.equal(checkEmail(' Me@Example.COM '), 'me@example.com');
  for (const bad of ['', 'a', 'a@b', 'a@b.', 'a b@c.com', '@c.com', 'a@@c.com']) {
    assert.throws(() => checkEmail(bad), (e) => e.status === 400, bad);
  }
  assert.equal(checkPassword('Abcd1234'), 'Abcd1234');
  for (const bad of ['', 'Ab1', 'abcdefgh', '12345678', 'a1'.repeat(33)]) {
    assert.throws(() => checkPassword(bad), (e) => e.status === 400, bad);
  }
});

// ── 2) 서버가 켜져 있을 때 ─────────────────────────────────
const BASE = process.env.TEST_BASE || 'http://localhost:3000';
const serverUp = await fetch(BASE + '/api/health').then((r) => r.ok, () => false);
const online = (name, a, b) => {
  const [opts, fn] = typeof a === 'function' ? [{}, a] : [a, b];
  return test(name, { ...opts, skip: serverUp ? opts.skip || false : '서버가 꺼져 있어요 (TEST_BASE)' }, fn);
};

class Client {
  cookie = '';
  async req(method, path, body) {
    const r = await fetch(BASE + path, {
      method,
      redirect: 'manual',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    for (const c of r.headers.getSetCookie?.() || []) {
      const [kv] = c.split(';');
      const [k, v] = kv.split('=');
      this.cookie = this.cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(v ? kv : []).join('; ');
    }
    let json = null;
    try { json = await r.json(); } catch { /* not json */ }
    return { status: r.status, json };
  }
  get = (p) => this.req('GET', p);
  post = (p, b = {}) => this.req('POST', p, b);
  put = (p, b = {}) => this.req('PUT', p, b);
}

const stamp = Date.now().toString(36).slice(-7);
const ID = `tu${stamp}`;
const EMAIL = `${ID}@example.com`;
const PW = 'Sunny2024ok';
const signupBody = (o = {}) => ({ loginId: ID, email: EMAIL, name: '김에덴', password: PW, agree: true, ...o });

online('가입하면 바로 로그인되고, 관리자는 아니다', async () => {
  const c = new Client();
  const r = await c.post('/api/auth/signup', signupBody());
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const me = await c.get('/api/me');
  assert.equal(me.json.user.loginId, ID);
  assert.equal(me.json.user.provider, 'local');
  assert.equal(me.json.user.accountId, `local:${ID}`);
  assert.equal(me.json.user.isAdmin, false);
  assert.equal(me.json.user.email, EMAIL);
  assert.ok(!JSON.stringify(me.json).includes('password'), '비밀번호 관련 값이 응답에 없어야 해요');
});

online('가입 입력이 잘못되면 거절한다', async () => {
  const c = new Client();
  assert.equal((await c.post('/api/auth/signup', signupBody({ loginId: ID }))).status, 409, '같은 아이디');
  assert.equal((await c.post('/api/auth/signup', signupBody({ loginId: ID.toUpperCase() }))).status, 409, '대소문자만 다른 아이디');
  const dupMail = await c.post('/api/auth/signup', signupBody({ loginId: `${ID}b`, email: EMAIL.toUpperCase() }));
  assert.equal(dupMail.status, 409, '대소문자만 다른 이메일');
  assert.match(dupMail.json.error, /이메일/);
  assert.equal((await c.post('/api/auth/signup', signupBody({ loginId: `${ID}c`, email: `${ID}c@example.com`, password: 'short1' }))).status, 400);
  assert.equal((await c.post('/api/auth/signup', signupBody({ loginId: `${ID}c`, email: `${ID}c@example.com`, password: 'onlyletters' }))).status, 400);
  assert.equal((await c.post('/api/auth/signup', signupBody({ loginId: `${ID}c`, email: `${ID}c@example.com`, agree: false }))).status, 400, '동의 안 함');
  assert.equal((await c.post('/api/auth/signup', signupBody({ loginId: 'admin', email: `${ID}d@example.com` }))).status, 400, '예약 아이디');
  assert.equal((await c.post('/api/auth/signup', { loginId: ID })).status, 400);
  const nobody = await c.get('/api/me');
  assert.equal(nobody.json.user, null, '실패한 가입으로 로그인되면 안 돼요');
});

online('관리자로 지정된 local 아이디는 남이 먼저 가입할 수 없다', { skip: !process.env.TEST_ADMIN_LOCAL_ID }, async () => {
  const r = await new Client().post('/api/auth/signup', signupBody({ loginId: process.env.TEST_ADMIN_LOCAL_ID, email: `${ID}adm@example.com` }));
  assert.equal(r.status, 400);
});

online('로그인: 맞으면 들어가고, 틀리면 이유를 알려 주지 않는다', async () => {
  const c = new Client();
  const bad1 = await c.post('/api/auth/login', { loginId: ID, password: 'Wrong1234' });
  const bad2 = await c.post('/api/auth/login', { loginId: `nobody${stamp}`, password: PW });
  assert.equal(bad1.status, 401);
  assert.equal(bad2.status, 401);
  assert.equal(bad1.json.error, bad2.json.error, '없는 아이디와 틀린 비밀번호의 안내가 같아야 해요');
  assert.equal((await c.get('/api/me')).json.user, null);
  assert.equal((await c.post('/api/auth/login', {})).status, 401);
  assert.equal((await c.post('/api/auth/login', { loginId: ID, password: { $ne: 1 } })).status, 401);
  const ok = await c.post('/api/auth/login', { loginId: ID.toUpperCase(), password: PW });
  assert.equal(ok.status, 200);
  assert.equal((await c.get('/api/me')).json.user.loginId, ID);
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/me')).json.user, null);
});

online('비밀번호 변경: 현재 비밀번호를 확인하고, 다른 기기는 로그아웃된다', async () => {
  const a = new Client();
  const b = new Client();
  await a.post('/api/auth/login', { loginId: ID, password: PW });
  await b.post('/api/auth/login', { loginId: ID, password: PW });
  assert.equal((await new Client().put('/api/me/password', { current: PW, next: 'Newpass2024' })).status, 401, '로그인 안 하면 불가');
  assert.equal((await a.put('/api/me/password', { current: 'Wrong1234', next: 'Newpass2024' })).status, 400);
  assert.equal((await a.put('/api/me/password', { current: PW, next: 'weak' })).status, 400);
  assert.equal((await a.put('/api/me/password', { current: PW, next: 'Newpass2024' })).status, 200);
  assert.ok((await a.get('/api/me')).json.user, '바꾼 기기는 그대로 로그인');
  assert.equal((await b.get('/api/me')).json.user, null, '다른 기기는 로그아웃');
  assert.equal((await new Client().post('/api/auth/login', { loginId: ID, password: PW })).status, 401, '옛 비밀번호 불가');
  assert.equal((await new Client().post('/api/auth/login', { loginId: ID, password: 'Newpass2024' })).status, 200);
  assert.equal((await a.put('/api/me/password', { current: 'Newpass2024', next: PW })).status, 200, '원래대로');
});

online('구글·카카오·테스트 계정은 비밀번호 변경을 쓸 수 없다', async () => {
  const d = new Client();
  assert.equal((await d.post('/api/auth/dev', { as: 'user' })).status, 200);
  assert.equal((await d.put('/api/me/password', { current: 'x', next: 'Abcd1234' })).status, 400);
});

online('비밀번호 찾기: 가입 여부를 알려 주지 않고, 링크는 한 번만 쓸 수 있다', { skip: process.env.TEST_API_LOG ? false : 'TEST_API_LOG 가 없어요' }, async () => {
  const log = () => fs.readFileSync(process.env.TEST_API_LOG, 'utf8');
  const linkFor = (text, email) => {
    const i = text.lastIndexOf(`받는 사람: ${email}`);
    if (i < 0) return null;
    return text.slice(i).match(/\/reset#token=([\w-]+)/)?.[1] ?? null;
  };
  const wait = async (email, prev) => {
    for (let i = 0; i < 20; i++) {
      const t = linkFor(log(), email);
      if (t && t !== prev) return t;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };
  const c = new Client();
  const none = await c.post('/api/auth/forgot', { email: `nobody${stamp}@example.com` });
  const yes = await c.post('/api/auth/forgot', { email: EMAIL.toUpperCase() });
  assert.equal(none.status, 200);
  assert.equal(yes.status, 200);
  assert.deepEqual(none.json, yes.json, '응답이 같아야 가입 여부가 드러나지 않아요');
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(linkFor(log(), `nobody${stamp}@example.com`), null, '가입 안 한 주소로는 메일이 없어야 해요');
  const t1 = await wait(EMAIL);
  assert.ok(t1, '재설정 링크가 로그에 있어야 해요');
  assert.ok(log().includes(`아이디: ${ID}`), '메일에 아이디가 들어가요');

  const t2req = await c.post('/api/auth/forgot', { email: EMAIL });
  assert.equal(t2req.status, 200);
  const t2 = await wait(EMAIL, t1);
  assert.ok(t2 && t2 !== t1);
  assert.equal((await c.post('/api/auth/reset', { token: t1, password: 'Resetpass2024' })).status, 400, '새 링크를 받으면 옛 링크는 못 써요');
  assert.equal((await c.post('/api/auth/reset', { token: 'garbage', password: 'Resetpass2024' })).status, 400);
  assert.equal((await c.post('/api/auth/reset', { token: t2, password: 'weak' })).status, 400, '약한 비밀번호는 거절 (링크는 살아 있어야 함)');

  const logged = new Client();
  await logged.post('/api/auth/login', { loginId: ID, password: PW });
  assert.equal((await c.post('/api/auth/reset', { token: t2, password: 'Resetpass2024' })).status, 200);
  assert.equal((await c.post('/api/auth/reset', { token: t2, password: 'Another2024x' })).status, 400, '한 번 쓴 링크는 못 써요');
  assert.equal((await logged.get('/api/me')).json.user, null, '재설정하면 기존 로그인은 풀려요');
  assert.equal((await new Client().post('/api/auth/login', { loginId: ID, password: PW })).status, 401);
  assert.equal((await new Client().post('/api/auth/login', { loginId: ID, password: 'Resetpass2024' })).status, 200);
});

online('로그인 시도를 너무 많이 하면 잠시 막힌다', { skip: process.env.TEST_RATELIMIT ? false : 'TEST_RATELIMIT=1 일 때만 (같은 IP 의 시도 횟수를 써요)' }, async () => {
  const c = new Client();
  const id = `lock${stamp}`;
  let last;
  for (let i = 0; i < 12; i++) last = await c.post('/api/auth/login', { loginId: id, password: 'Wrong1234' });
  assert.equal(last.status, 429);
  assert.equal((await c.post('/api/auth/login', { loginId: ID, password: 'Resetpass2024' })).status, 200, '다른 아이디는 영향 없어요');
});
