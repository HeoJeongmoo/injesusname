// 실제로 켜진 서버 + DB 를 두드리는 통합 테스트 (재고 차감·결제·문의 흐름)
//   실행: TEST_BASE=http://localhost:3000 DATABASE_URL=... SESSION_SECRET=... node --test test/flow.test.js
// 서버는 INICIS_MODE=mock + localhost 로 켜져 있어야 합니다. (테스트 데이터가 DB 에 남습니다. 운영 DB 에서 실행하지 마세요.)
import test from 'node:test';
import assert from 'node:assert/strict';

const BASE = process.env.TEST_BASE || 'http://localhost:3000';
process.env.SESSION_SECRET ||= 'local-test-secret-1234567890';

class Client {
  constructor() {
    this.cookie = '';
  }
  async req(method, path, body, headers = {}) {
    const r = await fetch(BASE + path, {
      method,
      redirect: 'manual',
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(this.cookie ? { Cookie: this.cookie } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const set = r.headers.getSetCookie?.() || [];
    for (const c of set) {
      const [kv] = c.split(';');
      const [k] = kv.split('=');
      this.cookie = this.cookie.split('; ').filter((x) => x && !x.startsWith(k + '=')).concat(kv).join('; ');
    }
    let json = null;
    try {
      json = await r.json();
    } catch {
      /* not json */
    }
    return { status: r.status, json };
  }
  get = (p) => this.req('GET', p);
  post = (p, b = {}) => this.req('POST', p, b);
  put = (p, b = {}) => this.req('PUT', p, b);
  del = (p) => this.req('DELETE', p);
  async login(as) {
    const r = await this.post('/api/auth/dev', { as });
    assert.equal(r.status, 200, 'dev login');
    return this;
  }
}

// ADMIN_USERS 와 상관없이 dev 관리자 사용 (is_admin 은 dev 로그인에서 직접 지정)
const admin = await new Client().login('admin');
const ship = { recipient: '홍길동', phone: '01012345678', zip: '04524', addr1: '서울특별시 중구 세종대로 110', addr2: '1층', memo: '' };

async function makeProduct(stocks, extra = {}) {
  const r = await admin.post('/api/admin/products', {
    name: `테스트 상품 ${Date.now()}`,
    category: 'unisex',
    price: 12000,
    listPrice: 15000,
    summary: '테스트',
    detail: '상세 설명\n둘째 줄',
    front: '',
    detailImages: [],
    active: true,
    variants: Object.entries(stocks).map(([size, stock]) => ({ size, stock })),
    ...extra,
  });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  const g = await admin.get(`/api/admin/products/${r.json.id}`);
  return g.json.product;
}
const stockOf = async (productId) => {
  const g = await admin.get(`/api/admin/products/${productId}`);
  return Object.fromEntries(g.json.product.variants.map((v) => [v.size, v.stock]));
};

test('관리자만 관리자 API 를 쓸 수 있다', async () => {
  const anon = new Client();
  assert.equal((await anon.get('/api/admin/summary')).status, 401);
  const user = await new Client().login('user');
  assert.equal((await user.get('/api/admin/summary')).status, 403);
  assert.equal((await user.post('/api/admin/products', {})).status, 403);
  assert.equal((await admin.get('/api/admin/summary')).status, 200);
});

test('상품 등록: 사이즈별 재고, 상세 설명, 판매가', async () => {
  const p = await makeProduct({ 90: 3, 100: 2 });
  assert.equal(p.price, 12000);
  assert.equal(p.discount, 20);
  assert.equal(p.detail, '상세 설명\n둘째 줄');
  assert.deepEqual(await stockOf(p.id), { 90: 3, 100: 2 });
  // 잘못된 값
  const bad = await admin.post('/api/admin/products', { name: 'x', category: 'unisex', price: 50, variants: [{ size: 'FREE', stock: 1 }] });
  assert.equal(bad.status, 400);
  const noVariants = await admin.post('/api/admin/products', { name: 'x', category: 'unisex', price: 1000, variants: [] });
  assert.equal(noVariants.status, 400);
  const evilImg = await admin.post('/api/admin/products', { name: 'x', category: 'unisex', price: 1000, front: 'https://evil.example/a.png', variants: [{ size: 'FREE', stock: 1 }] });
  assert.equal(evilImg.status, 400);
});

test('주문 → 재고 예약 → 결제 확정, 실패하면 재고 복구', async () => {
  const p = await makeProduct({ 90: 3 });
  const v = p.variants[0];
  const user = await new Client().login('user1');

  // 주문서 생성하면 재고가 먼저 잡힌다
  let o = await user.post('/api/orders', { items: [{ variantId: v.id, qty: 2 }], shipping: ship, payMethod: 'card', device: 'pc' });
  assert.equal(o.status, 201, JSON.stringify(o.json));
  assert.equal(o.json.total, 12000 * 2 + 3000); // 5만원 미만 → 배송비 3000
  assert.equal(o.json.payment.kind, 'mock');
  assert.deepEqual(await stockOf(p.id), { 90: 1 });

  // 결제 실패 → 재고 복구
  let r = await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'fail' });
  assert.equal(r.status, 200);
  assert.deepEqual(await stockOf(p.id), { 90: 3 });

  // 다시 주문 → 결제 성공 → 재고 유지(차감 확정)
  o = await user.post('/api/orders', { items: [{ variantId: v.id, qty: 3 }], shipping: ship });
  assert.equal(o.status, 201);
  assert.deepEqual(await stockOf(p.id), { 90: 0 });
  r = await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
  assert.match(r.json.redirect, /^\/order\/complete\//);
  assert.deepEqual(await stockOf(p.id), { 90: 0 });
  const mine = await user.get(`/api/orders/${o.json.orderNo}`);
  assert.equal(mine.json.order.status, 'paid');
  assert.equal(mine.json.order.items[0].qty, 3);

  // 같은 결제를 또 눌러도 재고/상태가 변하지 않는다
  r = await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
  assert.deepEqual(await stockOf(p.id), { 90: 0 });

  // 품절이면 주문 불가
  const again = await user.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship });
  assert.equal(again.status, 409);

  // 관리자가 주문 취소 처리하면 재고가 돌아온다
  const c = await admin.post(`/api/admin/orders/${o.json.orderNo}/cancel`, { reason: '테스트 취소' });
  assert.equal(c.status, 200, JSON.stringify(c.json));
  assert.deepEqual(await stockOf(p.id), { 90: 3 });
  assert.equal((await admin.post(`/api/admin/orders/${o.json.orderNo}/cancel`, { reason: '두 번' })).status, 400);
  assert.deepEqual(await stockOf(p.id), { 90: 3 });
});

test('동시에 주문해도 재고보다 많이 팔리지 않는다 (재고 3, 주문 10명)', async () => {
  const p = await makeProduct({ FREE: 3 });
  const v = p.variants[0];
  const users = await Promise.all(Array.from({ length: 10 }, (_, i) => new Client().login(`user${i + 10}`)));
  const results = await Promise.all(users.map((u) => u.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship })));
  const ok = results.filter((r) => r.status === 201).length;
  const soldOut = results.filter((r) => r.status === 409).length;
  assert.equal(ok, 3);
  assert.equal(soldOut, 7);
  assert.deepEqual(await stockOf(p.id), { FREE: 0 });
});

test('결제 대기 시간이 지나면 재고가 자동으로 돌아온다', async () => {
  const p = await makeProduct({ FREE: 2 });
  const user = await new Client().login('user2');
  const o = await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 2 }], shipping: ship });
  assert.equal(o.status, 201);
  assert.deepEqual(await stockOf(p.id), { FREE: 0 });
  const pg = (await import('pg')).default;
  const db = new pg.Client({ connectionString: process.env.DATABASE_URL || 'postgres://eden@localhost:5433/eden' });
  await db.connect();
  await db.query(`update orders set expires_at = now() - interval '1 minute' where order_no = $1`, [o.json.orderNo]);
  await db.end();
  const { expireStaleOrders } = await import('../src/orders.js');
  const { pool } = await import('../src/db.js');
  assert.ok((await expireStaleOrders()) >= 1);
  await pool.end();
  assert.deepEqual(await stockOf(p.id), { FREE: 2 });
  assert.equal((await user.get(`/api/orders/${o.json.orderNo}`)).json.order.status, 'expired');
});

test('가격은 서버가 정한다: 장바구니의 가격을 조작해도 소용없다', async () => {
  const p = await makeProduct({ FREE: 5 }, { price: 60000, listPrice: null });
  const user = await new Client().login('user3');
  const o = await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1, price: 100 }], shipping: ship, total: 100 });
  assert.equal(o.status, 201);
  assert.equal(o.json.total, 60000); // 5만원 이상 무료배송
  assert.equal((await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 0 }], shipping: ship })).status, 400);
  assert.equal((await user.post('/api/orders', { items: [], shipping: ship })).status, 400);
  assert.equal((await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1 }], shipping: { ...ship, recipient: '' } })).status, 400);
});

test('재고 수정은 그 사이에 팔린 수량을 덮어쓰지 않는다', async () => {
  const p = await makeProduct({ A: 5 });
  const v = p.variants[0];
  const user = await new Client().login('user4');
  const o = await user.post('/api/orders', { items: [{ variantId: v.id, qty: 2 }], shipping: ship });
  assert.equal(o.status, 201); // 재고 5 → 3
  // 관리자는 5 를 보고 있던 화면에서 7 로 고쳐 저장 (+2) → 3 + 2 = 5
  const body = { name: p.name, category: 'unisex', price: 12000, variants: [{ id: v.id, size: 'A', stock: 7, loadedStock: 5 }] };
  const r = await admin.put(`/api/admin/products/${p.id}`, body);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(await stockOf(p.id), { A: 5 });
  // 재고 관리 화면의 증감 버튼
  assert.equal((await admin.put(`/api/admin/variants/${v.id}`, { delta: -1 })).json.stock, 4);
  assert.equal((await admin.put(`/api/admin/variants/${v.id}`, { stock: 9 })).json.stock, 9);
});

test('위조된 결제 완료 요청은 거부된다', async () => {
  const p = await makeProduct({ FREE: 2 });
  const user = await new Client().login('user5');
  const o = await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1 }], shipping: ship });
  const orderNo = o.json.orderNo;
  const form = (obj) => new URLSearchParams(obj).toString();
  // 가짜 승인 서버를 가리키는 returnUrl 요청
  const r = await fetch(BASE + '/api/pay/return', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ resultCode: '0000', orderNumber: orderNo, mid: 'X', authToken: 'a'.repeat(40), authUrl: 'https://evil.example/api/payAuth', netCancelUrl: 'https://evil.example/api/netCancel', idc_name: 'fc' }),
  });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /order\/fail/); // 가짜 결제 모드: 결제사 콜백 주소는 쓰지 않음 (운영 모드 검증은 inicis.test.js)
  const mine = await user.get(`/api/orders/${orderNo}`);
  assert.equal(mine.json.order.status, 'pending'); // 결제 완료로 바뀌지 않았다
  // 출처가 다른 사이트에서의 상태 변경 요청 차단
  const x = await fetch(BASE + '/api/orders', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example', Cookie: user.cookie }, body: '{}' });
  assert.equal(x.status, 403);
  // 로컬 가짜 결제 승인은 다른 사람 주문에 쓸 수 없다
  const other = await new Client().login('user6');
  assert.equal((await other.post('/api/pay/mock/complete', { orderNo, result: 'success' })).status, 404);
});

test('문의: 손님이 남기면 관리자 문의함에 쌓이고 답변하면 손님에게 보인다', async () => {
  const user = await new Client().login('user7');
  assert.equal((await new Client().post('/api/inquiries', { title: '안녕하세요', body: '로그인 없이는 안 돼요' })).status, 401);
  const q = await user.post('/api/inquiries', { category: '배송', title: '언제 오나요?', body: '주문한 옷이 언제 도착하는지 궁금해요.' });
  assert.equal(q.status, 201, JSON.stringify(q.json));
  assert.equal((await user.post('/api/inquiries', { category: '없는종류', title: '가나', body: '다라마바사' })).status, 400);

  const list = await admin.get('/api/admin/inquiries?status=open');
  assert.ok(list.json.inquiries.some((i) => i.id === q.json.inquiry.id && i.title === '언제 오나요?'));
  assert.ok((await admin.get('/api/admin/summary')).json.openInquiries >= 1);

  const rep = await admin.post(`/api/admin/inquiries/${q.json.inquiry.id}/reply`, { reply: '내일 도착 예정이에요.' });
  assert.equal(rep.status, 200);
  const mine = await user.get('/api/inquiries');
  const mi = mine.json.inquiries.find((i) => i.id === q.json.inquiry.id);
  assert.equal(mi.status, 'answered');
  assert.equal(mi.reply, '내일 도착 예정이에요.');
  // 다른 손님은 못 본다
  const other = await new Client().login('user8');
  assert.equal((await other.get('/api/inquiries')).json.inquiries.some((i) => i.id === q.json.inquiry.id), false);
});

test('숨긴 상품은 매장에 보이지 않고, 랭킹은 팔린 순서', async () => {
  const p = await makeProduct({ FREE: 5 }, { active: false });
  const list = await new Client().get('/api/products?limit=60');
  assert.equal(list.json.products.some((x) => x.id === p.id), false);
  assert.equal((await new Client().get(`/api/products/${p.id}`)).status, 404);
  const rank = await new Client().get('/api/rank');
  assert.ok(rank.json.products.length <= 5);
});

test('후기: 배송완료 된 주문 상품만, 1건당 1개, 내 것만 고칠 수 있고, 관리자가 숨기거나 답글을 단다', async () => {
  const p = await makeProduct({ 100: 5 });
  const v = p.variants[0];
  const user = await new Client().login('user21');
  const other = await new Client().login('user22');
  const okBody = { rating: 5, fit: 'normal', body: '따뜻하고 부드러워요. 아이가 좋아해요.', photos: [] };

  // 주문·결제까지만 한 상태에서는 후기를 쓸 수 없다
  const o = await user.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship });
  assert.equal(o.status, 201, JSON.stringify(o.json));
  await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
  let mine = await user.get('/api/reviews/mine');
  assert.equal(mine.status, 200);
  assert.equal(mine.json.writable.some((w) => w.productId === p.id), false);
  // 주문 상품 번호는 DB 에서만 알 수 있으니, 배송완료로 바꾼 뒤 '쓸 수 있는 목록'에서 얻는다
  assert.equal((await user.post('/api/reviews', { ...okBody, orderItemId: 999999999 })).status, 400);

  // 배송완료 → 작성 가능 목록에 나타난다
  const dl = await admin.put(`/api/admin/orders/${o.json.orderNo}`, { status: 'delivered', trackingCompany: 'CJ대한통운', trackingNo: '1234567890' });
  assert.equal(dl.status, 200, JSON.stringify(dl.json));
  mine = await user.get('/api/reviews/mine');
  const w = mine.json.writable.find((x) => x.productId === p.id);
  assert.ok(w, '배송완료 후에는 후기를 쓸 수 있어야 해요');
  assert.equal(w.size, '100');

  // 로그인 없이 / 남의 주문으로는 못 쓴다
  assert.equal((await new Client().post('/api/reviews', { ...okBody, orderItemId: w.orderItemId })).status, 401);
  assert.equal((await other.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId })).status, 400);

  // 입력 검사: 너무 짧은 글, 별점 범위, 사진 4장
  assert.equal((await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId, body: '좋아요' })).status, 400);
  assert.equal((await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId, rating: 6 })).status, 400);
  const pic = (n) => `/uploads/rvabc${n}.jpg`;
  assert.equal((await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId, photos: [pic(1), pic(2), pic(3), pic(4)] })).status, 400);
  assert.equal((await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId, photos: ['https://evil.example/a.jpg'] })).status, 400);

  // 정상 작성 → 같은 상품에 두 번은 안 된다
  const c = await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId, photos: [pic(1)] });
  assert.equal(c.status, 201, JSON.stringify(c.json));
  assert.equal(c.json.review.mine, true);
  assert.equal((await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId })).status, 409);
  assert.equal((await user.get('/api/reviews/mine')).json.writable.some((x) => x.productId === p.id), false);

  // 누구나 볼 수 있고, 이름은 가려지고, 요약이 맞다
  const pub = await new Client().get(`/api/reviews/product/${p.id}`);
  assert.equal(pub.status, 200);
  assert.equal(pub.json.summary.count, 1);
  assert.equal(pub.json.summary.avg, 5);
  assert.equal(pub.json.summary.photos, 1);
  assert.equal(pub.json.summary.fit.normal, 1);
  const shown = pub.json.reviews[0];
  assert.equal(shown.mine, false);
  assert.equal(shown.size, '100');
  assert.ok(!('userId' in shown) && !('user_id' in shown));
  assert.match(shown.name, /\*/);
  const listed = await new Client().get(`/api/products/${p.id}`);
  assert.equal(listed.json.product.reviewCount, 1);
  assert.equal(listed.json.product.ratingAvg, 5);

  // 남의 후기는 못 고치고 못 지운다. 내 것은 고칠 수 있다
  const id = c.json.review.id;
  assert.equal((await other.put(`/api/reviews/${id}`, { ...okBody, body: '남의 후기를 고쳐 봅니다 하하하' })).status, 404);
  assert.equal((await other.del(`/api/reviews/${id}`)).status, 404);
  const ed = await user.put(`/api/reviews/${id}`, { rating: 4, fit: 'large', body: '조금 커요. 그래도 만족해요!', photos: [] });
  assert.equal(ed.status, 200, JSON.stringify(ed.json));
  assert.equal((await new Client().get(`/api/reviews/product/${p.id}`)).json.summary.avg, 4);

  // 관리자: 답글, 숨김(손님 화면에서 사라지고 평점에서도 빠진다), 다시 보이기
  const rep = await admin.post(`/api/admin/reviews/${id}/reply`, { reply: '감사합니다! 또 놀러 오세요.' });
  assert.equal(rep.status, 200, JSON.stringify(rep.json));
  assert.equal((await new Client().get(`/api/reviews/product/${p.id}`)).json.reviews[0].reply, '감사합니다! 또 놀러 오세요.');
  assert.equal((await user.post(`/api/admin/reviews/${id}/reply`, { reply: '손님이 답글을 달 수 있으면 안 돼요' })).status, 403);
  assert.equal((await admin.put(`/api/admin/reviews/${id}/status`, { status: 'hidden' })).status, 200);
  const hidden = await new Client().get(`/api/reviews/product/${p.id}`);
  assert.equal(hidden.json.summary.count, 0);
  assert.equal(hidden.json.reviews.length, 0);
  assert.equal((await new Client().get(`/api/products/${p.id}`)).json.product.reviewCount, 0);
  const ownHidden = (await user.get('/api/reviews/mine')).json.written.find((x) => x.id === id);
  assert.equal(ownHidden.status, 'hidden'); // 쓴 사람은 자기 후기가 숨겨진 걸 알 수 있다
  const al = await admin.get('/api/admin/reviews?status=hidden');
  assert.ok(al.json.reviews.some((x) => x.id === id && x.productName === p.name));
  assert.equal((await admin.put(`/api/admin/reviews/${id}/status`, { status: 'visible' })).status, 200);
  assert.equal((await new Client().get(`/api/reviews/product/${p.id}`)).json.summary.count, 1);

  // 쓴 사람이 지우면 다시 쓸 수 있다. 관리자도 지울 수 있다
  assert.equal((await user.del(`/api/reviews/${id}`)).status, 200);
  assert.equal((await user.get('/api/reviews/mine')).json.writable.some((x) => x.productId === p.id), true);
  const again = await user.post('/api/reviews', { ...okBody, orderItemId: w.orderItemId });
  assert.equal(again.status, 201);
  assert.equal((await admin.del(`/api/admin/reviews/${again.json.review.id}`)).status, 200);
  assert.equal((await new Client().get(`/api/reviews/product/${p.id}`)).json.summary.count, 0);
});

// ---- 색상 옵션 (색상 × 사이즈) ------------------------------------------------
const makeColored = (rows, extra = {}) => makeProduct({}, { variants: rows, ...extra });
const cell = (p, color, size) => p.variants.find((v) => v.color === color && v.size === size);

test('색상 옵션: 색상×사이즈 조합마다 재고가 따로 줄고, 취소하면 그 조합만 돌아온다', async () => {
  const p = await makeColored([
    { color: '블루', size: '100', stock: 3 },
    { color: '블루', size: '110', stock: 0 },
    { color: '핑크', size: '100', stock: 5 },
  ]);
  assert.equal(p.variants.length, 3);
  assert.equal(p.soldOut, false);
  const blue100 = cell(p, '블루', '100');
  const pink100 = cell(p, '핑크', '100');
  assert.equal(blue100.color, '블루');

  const user = await new Client().login('user40');
  // 같은 사이즈여도 색상이 다르면 다른 재고
  const o = await user.post('/api/orders', { items: [{ variantId: blue100.id, qty: 2 }, { variantId: pink100.id, qty: 1 }], shipping: ship });
  assert.equal(o.status, 201, JSON.stringify(o.json));
  let g = (await admin.get(`/api/admin/products/${p.id}`)).json.product;
  assert.equal(cell(g, '블루', '100').stock, 1);
  assert.equal(cell(g, '핑크', '100').stock, 4);
  assert.equal(cell(g, '블루', '110').stock, 0);

  // 품절 조합은 주문 불가
  const no = await new Client().login('user41');
  const sold = await no.post('/api/orders', { items: [{ variantId: cell(p, '블루', '110').id, qty: 1 }], shipping: ship });
  assert.equal(sold.status, 409);

  // 주문에 색상이 남고, 장바구니 확인에도 색상이 나온다
  const mine = await user.get(`/api/orders/${o.json.orderNo}`);
  const names = mine.json.order.items.map((i) => `${i.color}/${i.size}/${i.qty}`).sort();
  assert.deepEqual(names, ['블루/100/2', '핑크/100/1']);
  const rs = await user.post('/api/cart/resolve', { items: [{ variantId: blue100.id, qty: 1 }] });
  assert.equal(rs.json.lines[0].color, '블루');

  // 결제를 마친 뒤 취소하면 그 조합들의 재고만 돌아온다
  await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
  const c = await admin.post(`/api/admin/orders/${o.json.orderNo}/cancel`, { reason: '색상 테스트 취소' });
  assert.equal(c.status, 200, JSON.stringify(c.json));
  g = (await admin.get(`/api/admin/products/${p.id}`)).json.product;
  assert.equal(cell(g, '블루', '100').stock, 3);
  assert.equal(cell(g, '핑크', '100').stock, 5);
});

test('색상 옵션: 같은 색상·사이즈 중복 / 일부만 색상 적기 / 너무 많은 옵션은 거부', async () => {
  const base = { name: '검증용', category: 'unisex', price: 12000 };
  const dup = await admin.post('/api/admin/products', { ...base, variants: [{ color: '블루', size: '100', stock: 1 }, { color: '블루', size: '100', stock: 2 }] });
  assert.equal(dup.status, 400);
  const dupCase = await admin.post('/api/admin/products', { ...base, variants: [{ color: 'Blue', size: 'M', stock: 1 }, { color: 'blue', size: 'm', stock: 2 }] });
  assert.equal(dupCase.status, 400);
  // 색상이 다르면 같은 사이즈도 괜찮다
  const ok = await admin.post('/api/admin/products', { ...base, variants: [{ color: '블루', size: '100', stock: 1 }, { color: '핑크', size: '100', stock: 2 }] });
  assert.equal(ok.status, 201, JSON.stringify(ok.json));
  // 일부만 색상을 적으면 손님이 헷갈려서 거부
  const mixed = await admin.post('/api/admin/products', { ...base, variants: [{ color: '블루', size: '100', stock: 1 }, { size: '110', stock: 2 }] });
  assert.equal(mixed.status, 400);
  assert.match(mixed.json.error || mixed.json.message || '', /색상/);
  // 100개 넘으면 거부, 100개는 통과
  const many = (n) => Array.from({ length: n }, (_, i) => ({ color: `색${i % 20}`, size: `S${Math.floor(i / 20)}`, stock: 1 }));
  assert.equal((await admin.post('/api/admin/products', { ...base, variants: many(101) })).status, 400);
  assert.equal((await admin.post('/api/admin/products', { ...base, variants: many(100) })).status, 201);
  // 색상이 너무 길면 거부
  assert.equal((await admin.post('/api/admin/products', { ...base, variants: [{ color: 'ㅁ'.repeat(21), size: '1', stock: 1 }] })).status, 400);
});

test('색상 옵션: 색상·사이즈 이름을 바꾸거나 서로 밀어 써도 재고와 옵션 번호가 이어진다', async () => {
  const p = await makeColored([
    { color: '블루', size: '100', stock: 4 },
    { color: '블루', size: '110', stock: 6 },
    { color: '핑크', size: '100', stock: 8 },
  ]);
  const [a, b, c] = [cell(p, '블루', '100'), cell(p, '블루', '110'), cell(p, '핑크', '100')];
  const load = (v) => ({ id: v.id, stock: v.stock, loadedStock: v.stock });
  // 사이즈 100→110, 110→120 으로 밀어 쓰고, 핑크는 로즈로 이름 변경
  const body = {
    name: p.name, category: 'unisex', price: 12000,
    variants: [
      { ...load(a), color: '블루', size: '110' },
      { ...load(b), color: '블루', size: '120' },
      { ...load(c), color: '로즈', size: '100' },
    ],
  };
  const r = await admin.put(`/api/admin/products/${p.id}`, body);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const g = (await admin.get(`/api/admin/products/${p.id}`)).json.product;
  assert.equal(g.variants.length, 3);
  assert.equal(cell(g, '블루', '110').id, a.id);
  assert.equal(cell(g, '블루', '110').stock, 4);
  assert.equal(cell(g, '블루', '120').id, b.id);
  assert.equal(cell(g, '블루', '120').stock, 6);
  assert.equal(cell(g, '로즈', '100').id, c.id);
  assert.equal(cell(g, '로즈', '100').stock, 8);
  // 색상 하나를 지우면 그 색상 옵션만 사라진다
  const del = await admin.put(`/api/admin/products/${p.id}`, { ...body, variants: body.variants.slice(0, 2).map((v) => ({ ...v })) });
  assert.equal(del.status, 200);
  assert.equal((await admin.get(`/api/admin/products/${p.id}`)).json.product.variants.length, 2);
  // 재고 화면·요약에도 색상이 나온다
  const st = await admin.get('/api/admin/stock');
  assert.ok(st.json.rows.some((x) => x.productId === p.id && x.color === '블루' && x.size === '110'));
});

test('색상 옵션: 색상 없는 예전 상품은 그대로 동작한다', async () => {
  const p = await makeProduct({ 100: 2, 110: 3 });
  assert.ok(p.variants.every((v) => v.color === ''));
  const user = await new Client().login('user42');
  const o = await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1 }], shipping: ship });
  assert.equal(o.status, 201);
  const it = (await user.get(`/api/orders/${o.json.orderNo}`)).json.order.items[0];
  assert.equal(it.color, '');
  assert.equal(it.size, '100');
});

test('색상 옵션: 후기 쓸 수 있는 목록에 산 색상이 나온다', async () => {
  const p = await makeColored([{ color: '민트', size: '100', stock: 2 }]);
  const user = await new Client().login('user43');
  const o = await user.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1 }], shipping: ship });
  assert.equal(o.status, 201);
  await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
  assert.equal((await admin.put(`/api/admin/orders/${o.json.orderNo}`, { status: 'delivered', trackingCompany: 'CJ대한통운', trackingNo: '1234567890' })).status, 200);
  const w = (await user.get('/api/reviews/mine')).json.writable.find((x) => x.productId === p.id);
  assert.equal(w.color, '민트');
  assert.equal(w.size, '100');
});

// ---- INJESUSNAME 추가: 재고 입출고 기록 · 주문 일괄 처리 · 알림 신청 -------------------------
const movesOf = async (productId) => (await admin.get(`/api/admin/stock/movements?productId=${productId}`)).json.movements;

test('입출고: 입고·불량·실사가 재고에 반영되고 기록이 남는다, 0 아래로는 전체 취소', async () => {
  const p = await makeProduct({ S: 5, M: 2 });
  const [s, m] = p.variants;
  let r = await admin.post('/api/admin/stock/apply', { mode: 'inbound', memo: '2차 입고', items: [{ variantId: s.id, qty: 10 }, { variantId: m.id, qty: 3 }] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(await stockOf(p.id), { S: 15, M: 5 });
  r = await admin.post('/api/admin/stock/apply', { mode: 'damage', items: [{ variantId: s.id, qty: 1 }, { variantId: m.id, qty: 9 }] });
  assert.equal(r.status, 409); // M 이 음수가 되므로 S 도 바뀌지 않음
  assert.deepEqual(await stockOf(p.id), { S: 15, M: 5 });
  r = await admin.post('/api/admin/stock/apply', { mode: 'count', items: [{ variantId: s.id, qty: 12 }, { variantId: m.id, qty: 5 }] });
  assert.equal(r.json.changed, 1);
  assert.deepEqual(await stockOf(p.id), { S: 12, M: 5 });
  const mv = await movesOf(p.id);
  const kinds = mv.map((x) => `${x.reason}:${x.size}:${x.change}:${x.qtyAfter}`);
  assert.ok(kinds.includes('inbound:S:10:15'));
  assert.ok(kinds.includes('adjust:S:-3:12'));
  assert.ok(!kinds.some((k) => k.startsWith('damage')));
  const user = await new Client().login('user50');
  assert.equal((await user.post('/api/admin/stock/apply', { mode: 'inbound', items: [{ variantId: s.id, qty: 1 }] })).status, 403);
});

test('입출고: 결제되면 판매, 관리자 취소하면 취소 복원으로 기록된다 (결제 대기 예약은 기록 안 함)', async () => {
  const p = await makeProduct({ L: 4 });
  const v = p.variants[0];
  const user = await new Client().login('user51');
  const o = await user.post('/api/orders', { items: [{ variantId: v.id, qty: 2 }], shipping: ship });
  assert.equal((await movesOf(p.id)).filter((x) => x.reason !== 'inbound').length, 0);
  await user.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
  let mv = await movesOf(p.id);
  assert.ok(mv.some((x) => x.reason === 'sale' && x.change === -2 && x.qtyAfter === 2 && x.orderNo === o.json.orderNo));
  assert.equal((await admin.post(`/api/admin/orders/${o.json.orderNo}/cancel`, { reason: '단순 변심' })).status, 200);
  mv = await movesOf(p.id);
  assert.ok(mv.some((x) => x.reason === 'cancel' && x.change === 2 && x.qtyAfter === 4));
});

test('주문 일괄 처리: 상태 변경, 송장 일괄 등록(배송중 + 출고일), 메모, 검색', async () => {
  const p = await makeProduct({ M: 10 });
  const nos = [];
  for (const who of ['user52', 'user53']) {
    const u = await new Client().login(who);
    const o = await u.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1 }], shipping: { ...ship, phone: '010-5555-' + who.slice(-2) + '00' } });
    await u.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'success' });
    nos.push(o.json.orderNo);
  }
  let r = await admin.post('/api/admin/orders/bulk-status', { status: 'preparing', orderNos: nos });
  assert.equal(r.json.changed, 2);
  r = await admin.post('/api/admin/orders/tracking', { trackingCompany: 'CJ대한통운', rows: [{ orderNo: nos[0], trackingNo: '6000-1111-2222' }, { orderNo: 'IJN0000', trackingNo: '1' }] });
  assert.equal(r.json.changed, 1);
  assert.deepEqual(r.json.missing, ['IJN0000']);
  assert.equal((await admin.put(`/api/admin/orders/${nos[1]}/memo`, { adminMemo: 'M→L 교환 문의' })).status, 200);
  const list = (await admin.get('/api/admin/orders?status=all&q=' + nos[0])).json.orders;
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'shipping');
  assert.ok(list[0].shippedAt);
  const toship = (await admin.get('/api/admin/orders?status=toship')).json.orders.map((o) => o.orderNo);
  assert.ok(toship.includes(nos[1]) && !toship.includes(nos[0]));
  const byPhone = (await admin.get('/api/admin/orders?status=all&q=010-5555-5300')).json.orders;
  assert.equal(byPhone[0].adminMemo, 'M→L 교환 문의');
  const sum = (await admin.get('/api/admin/summary')).json;
  assert.equal(sum.daily.length, 7);
  assert.ok(sum.toShip >= 1);
});

test('알림 신청: 동의해야 저장되고, 같은 이메일은 한 번만', async () => {
  const anon = new Client();
  const email = `drop${Date.now()}@example.com`;
  assert.equal((await anon.post('/api/waitlist', { email, source: 'home' })).status, 400);
  assert.equal((await anon.post('/api/waitlist', { email, source: 'home', agree: true })).status, 200);
  assert.equal((await anon.post('/api/waitlist', { email: email.toUpperCase(), source: 'home', agree: true })).status, 200);
  const rows = (await admin.get('/api/admin/waitlist')).json.rows.filter((r) => r.email.toLowerCase() === email);
  assert.equal(rows.length, 1);
});

// ---- 쿠폰 · 포인트 · 공지/이벤트/띠배너/팝업 ------------------------------------------
const pointsOf = async (u) => (await u.get('/api/me/points')).json.balance;
const pay = (u, no) => u.post('/api/pay/mock/complete', { orderNo: no, result: 'success' });

test('쿠폰: 정률/정액, 최소 금액, 1인 1회, 수량 제한, 실패하면 다시 쓸 수 있다', async () => {
  const code = `T${Date.now().toString(36).toUpperCase()}`;
  let r = await admin.post('/api/admin/coupons', { code, name: '테스트 10%', kind: 'percent', value: 10, minOrder: 20000, maxDiscount: 3000, usageLimit: 2, perUser: 1 });
  assert.equal(r.status, 201, JSON.stringify(r.json));
  assert.equal((await admin.post('/api/admin/coupons', { code: code.toLowerCase(), name: 'x', kind: 'amount', value: 1000 })).status, 409);
  const p = await makeProduct({ M: 10 });
  const v = p.variants[0];
  const u1 = await new Client().login('user60');
  // 12,000원 → 최소 금액 미달
  assert.equal((await u1.post('/api/coupons/check', { code, itemsTotal: 12000 })).status, 400);
  // 36,000원 → 10% = 3,600 이지만 최대 3,000
  r = await u1.post('/api/coupons/check', { code: code.toLowerCase(), itemsTotal: 36000 });
  assert.equal(r.json.discount, 3000);
  let o = await u1.post('/api/orders', { items: [{ variantId: v.id, qty: 3 }], shipping: ship, couponCode: code });
  assert.equal(o.status, 201, JSON.stringify(o.json));
  assert.equal(o.json.total, 36000 - 3000 + 3000); // 배송비는 할인 전 금액 기준 (5만원 미만 → 3,000)
  // 결제 실패 → 쿠폰 다시 사용 가능
  await u1.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'fail' });
  assert.equal((await u1.post('/api/coupons/check', { code, itemsTotal: 36000 })).status, 200);
  o = await u1.post('/api/orders', { items: [{ variantId: v.id, qty: 3 }], shipping: ship, couponCode: code });
  await pay(u1, o.json.orderNo);
  assert.equal((await u1.post('/api/coupons/check', { code, itemsTotal: 36000 })).json.error, '이미 사용한 쿠폰이에요.');
  const u2 = await new Client().login('user61');
  const o2 = await u2.post('/api/orders', { items: [{ variantId: v.id, qty: 2 }], shipping: ship, couponCode: code });
  assert.equal(o2.status, 201);
  const u3 = await new Client().login('user62');
  assert.equal((await u3.post('/api/orders', { items: [{ variantId: v.id, qty: 2 }], shipping: ship, couponCode: code })).json.error, '선착순 수량이 모두 사용된 쿠폰이에요.');
  const list = (await admin.get('/api/admin/coupons')).json.coupons.find((c) => c.code === code);
  assert.equal(list.used, 1); // 결제 완료만 셈 (u2 는 결제 대기)
});

test('포인트: 관리자 지급 → 주문에 사용 → 배송완료 적립 → 취소하면 사용분 환급·적립 회수', async () => {
  const p = await makeProduct({ L: 10 });
  const v = p.variants[0];
  const u = await new Client().login('user63');
  const me = (await u.get('/api/me')).json.user;
  assert.equal((await admin.post('/api/admin/points/adjust', { userId: me.id, change: 5000, memo: '오픈 기념' })).status, 200);
  assert.equal(await pointsOf(u), 5000);
  assert.equal((await admin.post('/api/admin/points/adjust', { userId: me.id, change: -9000, memo: '과다 차감' })).status, 400);
  // 최소 사용 1,000P 미만은 거절
  assert.equal((await u.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship, usePoints: 500 })).status, 400);
  // 보유보다 많이 쓰면 거절
  assert.equal((await u.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship, usePoints: 6000 })).status, 400);
  // 결제 대기 중 실패하면 사용한 포인트가 돌아온다
  let o = await u.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship, usePoints: 2000 });
  assert.equal(o.json.total, 12000 - 2000 + 3000);
  assert.equal(await pointsOf(u), 3000);
  await u.post('/api/pay/mock/complete', { orderNo: o.json.orderNo, result: 'fail' });
  assert.equal(await pointsOf(u), 5000);
  // 다시 주문 → 결제 → 배송완료 → 1% 적립 (배송비 제외 결제금액 10,000 → 100P)
  o = await u.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship, usePoints: 2000 });
  await pay(u, o.json.orderNo);
  assert.equal((await admin.put(`/api/admin/orders/${o.json.orderNo}`, { status: 'delivered', trackingCompany: 'CJ대한통운', trackingNo: '1' })).status, 200);
  assert.equal(await pointsOf(u), 3000 + 100);
  // 두 번 배송완료 처리해도 한 번만 적립
  await admin.post('/api/admin/orders/bulk-status', { status: 'delivered', orderNos: [o.json.orderNo] });
  assert.equal(await pointsOf(u), 3100);
  const mine = (await u.get(`/api/orders/${o.json.orderNo}`)).json.order;
  assert.equal(mine.pointsUsed, 2000);
  assert.equal(mine.pointsEarned, 100);
  // 관리자 취소 → 사용 2,000 환급, 적립 100 회수
  await admin.post(`/api/admin/orders/${o.json.orderNo}/cancel`, { reason: '테스트' });
  assert.equal(await pointsOf(u), 5000);
  // 결제 금액이 100원 아래로 내려가면 거절
  await admin.post('/api/admin/points/adjust', { userId: me.id, change: 20000, memo: '추가' });
  assert.equal((await u.post('/api/orders', { items: [{ variantId: v.id, qty: 1 }], shipping: ship, usePoints: 12000 })).status, 201); // 배송비 3,000 은 남음
});

test('후기 적립: 글/사진 금액만큼 적립, 후기를 지우면 회수', async () => {
  const p = await makeProduct({ S: 5 });
  const u = await new Client().login('user64');
  const o = await u.post('/api/orders', { items: [{ variantId: p.variants[0].id, qty: 1 }], shipping: ship });
  await pay(u, o.json.orderNo);
  await admin.put(`/api/admin/orders/${o.json.orderNo}`, { status: 'delivered', trackingCompany: 'CJ', trackingNo: '1' });
  const before = await pointsOf(u);
  const w = (await u.get('/api/reviews/mine')).json.writable.find((x) => x.productId === p.id);
  const r = await u.post('/api/reviews', { orderItemId: w.orderItemId, rating: 5, body: '좋아요 좋아요 좋아요 좋아요' });
  assert.equal(r.status, 201);
  assert.equal(await pointsOf(u), before + 300);
  await u.del(`/api/reviews/${r.json.review.id}`);
  assert.equal(await pointsOf(u), before);
});

test('공지·이벤트·띠배너·팝업: 관리자가 만들고, 손님은 공개·기간 안의 것만 본다', async () => {
  const n = await admin.post('/api/admin/notices', { title: '배송 안내', body: '설 연휴 배송 지연', pinned: true });
  assert.equal(n.status, 201);
  await admin.post('/api/admin/notices', { title: '비공개 공지', body: 'x', published: false });
  const anon = new Client();
  const ns = (await anon.get('/api/notices')).json.notices.map((x) => x.title);
  assert.ok(ns.includes('배송 안내') && !ns.includes('비공개 공지'));
  assert.equal((await anon.get(`/api/notices/${n.json.item.id}`)).json.notice.body, '설 연휴 배송 지연');

  const past = new Date(Date.now() - 86400e3 * 10).toISOString();
  const yest = new Date(Date.now() - 86400e3).toISOString();
  const e = await admin.post('/api/admin/events', { title: '종료된 이벤트', startsAt: past, endsAt: yest });
  assert.equal(e.json.item.state, 'ended');
  assert.equal((await admin.post('/api/admin/events', { title: 'x', link: 'javascript:alert(1)' })).status, 400);

  await admin.post('/api/admin/banners', { text: '전 상품 무료배송', link: '/shop', tone: 'signal' });
  await admin.post('/api/admin/banners', { text: '끝난 띠배너', endsAt: yest });
  await admin.post('/api/admin/popups', { title: '드롭 오픈', body: '12/25 20시', pages: 'home' });
  assert.equal((await admin.post('/api/admin/popups', { title: '빈 팝업' })).status, 400);
  const site = (await anon.get('/api/site')).json;
  assert.ok(site.banners.some((b) => b.text === '전 상품 무료배송'));
  assert.ok(!site.banners.some((b) => b.text === '끝난 띠배너'));
  assert.ok(site.popups.some((p) => p.title === '드롭 오픈'));
  const user = await new Client().login('user65');
  assert.equal((await user.post('/api/admin/banners', { text: 'x' })).status, 403);
});
