// 마케팅·사이트 꾸미기: 쿠폰 · 포인트 · 공지 · 이벤트 · 띠배너 · 팝업
import { Router } from 'express';
import { query, tx } from './db.js';
import { requireUser, requireAdmin } from './auth.js';
import { checkCoupon, normCode, shapeCoupon } from './coupons.js';
import { addPoints, balanceOf, pointSettings } from './points.js';
import { actor } from './stock.js';
import { httpError, wrap, str, int, oneOf, productImage } from './util.js';

// ---- 공통 도우미 -------------------------------------------------------------
const LIVE_NOW = `(starts_at is null or starts_at <= now()) and (ends_at is null or ends_at > now())`;

function when(v, name) {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) throw httpError(400, `${name} 날짜 형식이 올바르지 않아요.`);
  return d.toISOString();
}
// 사이트 안 주소(/로 시작) 또는 http(s) 주소만
function link(v) {
  const s = str(v, { max: 300, name: '링크' });
  if (s && !/^\/(?!\/)/.test(s) && !/^https?:\/\//i.test(s)) throw httpError(400, '링크는 /product/3 처럼 / 로 시작하거나 https:// 로 시작해야 해요.');
  return s;
}
const bool = (v, d = true) => (v === undefined ? d : !!v);
const id = (req) => int(req.params.id, { min: 1, name: '번호' });

// ============================================================================
// 손님용 (누구나)
// ============================================================================
export const siteRouter = Router();

// 지금 보여 줄 띠배너·팝업
siteRouter.get(
  '/site',
  wrap(async (_req, res) => {
    const [b, p] = await Promise.all([
      query(`select id, text, link, tone from banners where active and ${LIVE_NOW} order by sort, id`),
      query(`select id, title, body, image, link, pages from popups where active and ${LIVE_NOW} order by sort, id limit 3`),
    ]);
    res.json({ banners: b.rows, popups: p.rows });
  })
);

const shapeNotice = (r, full = false) => ({ id: r.id, title: r.title, pinned: r.pinned, createdAt: r.created_at, ...(full ? { body: r.body } : {}) });
siteRouter.get(
  '/notices',
  wrap(async (_req, res) => {
    const { rows } = await query('select id, title, pinned, created_at from notices where published order by pinned desc, created_at desc limit 200');
    res.json({ notices: rows.map((r) => shapeNotice(r)) });
  })
);
siteRouter.get(
  '/notices/:id(\\d+)',
  wrap(async (req, res) => {
    const { rows } = await query('select * from notices where id = $1 and published', [id(req)]);
    if (!rows[0]) throw httpError(404, '공지를 찾을 수 없어요.');
    res.json({ notice: shapeNotice(rows[0], true) });
  })
);

const eventState = (r) => {
  const now = Date.now();
  if (r.starts_at && new Date(r.starts_at).getTime() > now) return 'upcoming';
  if (r.ends_at && new Date(r.ends_at).getTime() <= now) return 'ended';
  return 'live';
};
const shapeEvent = (r, full = false) => ({
  id: r.id,
  title: r.title,
  summary: r.summary,
  image: r.image,
  link: r.link,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  state: eventState(r),
  ...(full ? { body: r.body } : {}),
});
siteRouter.get(
  '/events',
  wrap(async (_req, res) => {
    const { rows } = await query('select * from events where published order by (ends_at is not null and ends_at <= now()), coalesce(starts_at, created_at) desc limit 100');
    res.json({ events: rows.map((r) => shapeEvent(r)) });
  })
);
siteRouter.get(
  '/events/:id(\\d+)',
  wrap(async (req, res) => {
    const { rows } = await query('select * from events where id = $1 and published', [id(req)]);
    if (!rows[0]) throw httpError(404, '이벤트를 찾을 수 없어요.');
    res.json({ event: shapeEvent(rows[0], true) });
  })
);

// 쿠폰 미리 확인 (결제 화면에서 '적용' 눌렀을 때)
siteRouter.post(
  '/coupons/check',
  requireUser,
  wrap(async (req, res) => {
    const itemsTotal = int(req.body?.itemsTotal, { min: 0, max: 99999999, name: '상품 금액' });
    const { coupon, discount } = await checkCoupon({ query: (t, p) => query(t, p) }, { code: req.body?.code, userId: req.user.id, itemsTotal });
    res.json({ code: coupon.code, name: coupon.name, discount });
  })
);

// 내 포인트
siteRouter.get(
  '/me/points',
  requireUser,
  wrap(async (req, res) => {
    const [bal, list, ps] = await Promise.all([
      balanceOf({ query: (t, p) => query(t, p) }, req.user.id),
      query('select change, reason, memo, order_no, created_at from point_ledger where user_id = $1 order by created_at desc, id desc limit 200', [req.user.id]),
      pointSettings({ query: (t, p) => query(t, p) }),
    ]);
    res.json({
      balance: bal,
      settings: { enabled: ps.enabled, rate: ps.rate, reviewText: ps.reviewText, reviewPhoto: ps.reviewPhoto, minUse: ps.minUse },
      history: list.rows.map((r) => ({ change: r.change, reason: r.reason, memo: r.memo, orderNo: r.order_no, createdAt: r.created_at })),
    });
  })
);

// ============================================================================
// 관리자용
// ============================================================================
export const marketingAdminRouter = Router();
marketingAdminRouter.use(requireAdmin);

// ---- 쿠폰 ------------------------------------------------------------------
function parseCoupon(b) {
  const code = normCode(b.code);
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw httpError(400, '쿠폰 코드는 영문·숫자·-·_ 로 3~30자예요. (예: WELCOME10)');
  const kind = oneOf(b.kind, ['percent', 'amount'], '할인 방식');
  const value = int(b.value, { min: 1, max: kind === 'percent' ? 90 : 9999999, name: kind === 'percent' ? '할인율(%)' : '할인 금액' });
  return {
    code,
    name: str(b.name, { min: 1, max: 60, name: '쿠폰 이름' }),
    kind,
    value,
    minOrder: int(b.minOrder ?? 0, { min: 0, max: 99999999, name: '최소 주문 금액' }),
    maxDiscount: b.maxDiscount === '' || b.maxDiscount == null ? null : int(b.maxDiscount, { min: 1, max: 99999999, name: '최대 할인 금액' }),
    startsAt: when(b.startsAt, '시작'),
    endsAt: when(b.endsAt, '종료'),
    usageLimit: b.usageLimit === '' || b.usageLimit == null ? null : int(b.usageLimit, { min: 1, max: 1000000, name: '전체 수량' }),
    perUser: int(b.perUser ?? 1, { min: 0, max: 100, name: '1인당 사용 횟수' }),
    active: bool(b.active),
  };
}
const couponArgs = (c) => [c.code, c.name, c.kind, c.value, c.minOrder, c.maxDiscount, c.startsAt, c.endsAt, c.usageLimit, c.perUser, c.active];
const dupe = (e) => {
  if (e.code === '23505') throw httpError(409, '같은 코드의 쿠폰이 이미 있어요.');
  throw e;
};

marketingAdminRouter.get(
  '/coupons',
  wrap(async (_req, res) => {
    const { rows } = await query(
      `select c.*, coalesce(u.n, 0)::int as used from coupons c
         left join (select cu.coupon_id, count(*) as n from coupon_uses cu join orders o on o.id = cu.order_id
                     where o.status in ('paid','preparing','shipping','delivered') group by cu.coupon_id) u on u.coupon_id = c.id
        order by c.created_at desc`
    );
    res.json({ coupons: rows.map((r) => shapeCoupon(r, r.used)) });
  })
);
marketingAdminRouter.post(
  '/coupons',
  wrap(async (req, res) => {
    const c = parseCoupon(req.body || {});
    const r = await query(
      `insert into coupons(code, name, kind, value, min_order, max_discount, starts_at, ends_at, usage_limit, per_user, active)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      couponArgs(c)
    ).catch(dupe);
    res.status(201).json({ coupon: shapeCoupon(r.rows[0]) });
  })
);
marketingAdminRouter.put(
  '/coupons/:id(\\d+)',
  wrap(async (req, res) => {
    const c = parseCoupon(req.body || {});
    const r = await query(
      `update coupons set code=$1, name=$2, kind=$3, value=$4, min_order=$5, max_discount=$6, starts_at=$7, ends_at=$8, usage_limit=$9, per_user=$10, active=$11
        where id = $12 returning *`,
      [...couponArgs(c), id(req)]
    ).catch(dupe);
    if (!r.rows[0]) throw httpError(404, '쿠폰을 찾을 수 없어요.');
    res.json({ coupon: shapeCoupon(r.rows[0]) });
  })
);
marketingAdminRouter.delete(
  '/coupons/:id(\\d+)',
  wrap(async (req, res) => {
    // 사용 기록이 있는 쿠폰은 지우지 않고 '사용 안 함'으로 바꿔요 (주문의 할인 기록은 그대로 남아요)
    const used = await query('select 1 from coupon_uses where coupon_id = $1 limit 1', [id(req)]);
    if (used.rowCount) {
      await query('update coupons set active = false where id = $1', [id(req)]);
      return res.json({ ok: true, deactivated: true });
    }
    await query('delete from coupons where id = $1', [id(req)]);
    res.json({ ok: true });
  })
);

// ---- 포인트 ----------------------------------------------------------------
marketingAdminRouter.get(
  '/points',
  wrap(async (req, res) => {
    const q = String(req.query.q || '').trim().slice(0, 40).replace(/[%_\\]/g, '');
    const params = [];
    let where = '';
    if (q) {
      params.push(`%${q}%`);
      where = `where u.name ilike $1 or u.email ilike $1 or u.provider_id ilike $1 or u.phone like $1`;
    }
    const { rows } = await query(
      `select u.id, u.name, u.email, u.provider, u.provider_id, coalesce(sum(l.change), 0)::int as balance, max(l.created_at) as last_at
         from users u left join point_ledger l on l.user_id = u.id ${where}
        group by u.id order by ${q ? 'u.name' : 'last_at desc nulls last, u.id desc'} limit 100`,
      params
    );
    const recent = await query(
      `select l.*, u.name as user_name from point_ledger l join users u on u.id = l.user_id order by l.created_at desc, l.id desc limit 100`
    );
    res.json({
      users: rows.map((r) => ({ id: r.id, name: r.name, email: r.email || '', account: `${r.provider}:${r.provider_id}`, balance: r.balance })),
      recent: recent.rows.map((l) => ({ id: l.id, userId: l.user_id, userName: l.user_name, change: l.change, reason: l.reason, memo: l.memo, orderNo: l.order_no, createdBy: l.created_by, createdAt: l.created_at })),
    });
  })
);
marketingAdminRouter.post(
  '/points/adjust',
  wrap(async (req, res) => {
    const userId = int(req.body?.userId, { min: 1, name: '회원' });
    const change = int(req.body?.change, { min: -10000000, max: 10000000, name: '포인트' });
    if (!change) throw httpError(400, '지급하거나 차감할 포인트를 입력해 주세요.');
    const memo = str(req.body?.memo, { min: 1, max: 200, name: '사유' });
    const bal = await tx(async (c) => {
      const u = await c.query('select id from users where id = $1 for update', [userId]);
      if (!u.rowCount) throw httpError(404, '회원을 찾을 수 없어요.');
      const cur = await balanceOf(c, userId);
      if (cur + change < 0) throw httpError(400, `잔액(${cur.toLocaleString('ko-KR')}P)보다 많이 차감할 수 없어요.`);
      await addPoints(c, { userId, change, reason: 'admin', memo, by: actor(req.user) });
      return cur + change;
    });
    res.json({ ok: true, balance: bal });
  })
);

// ---- 공지·이벤트·띠배너·팝업: 같은 모양의 목록/추가/수정/삭제 ------------------
function crud(path, table, parse, shape, order) {
  marketingAdminRouter.get(
    `/${path}`,
    wrap(async (_req, res) => {
      const { rows } = await query(`select * from ${table} order by ${order}`);
      res.json({ items: rows.map(shape) });
    })
  );
  marketingAdminRouter.post(
    `/${path}`,
    wrap(async (req, res) => {
      const v = parse(req.body || {});
      const keys = Object.keys(v);
      const { rows } = await query(
        `insert into ${table}(${keys.join(',')}) values (${keys.map((_, i) => `$${i + 1}`).join(',')}) returning *`,
        Object.values(v)
      );
      res.status(201).json({ item: shape(rows[0]) });
    })
  );
  marketingAdminRouter.put(
    `/${path}/:id(\\d+)`,
    wrap(async (req, res) => {
      const v = parse(req.body || {});
      const keys = Object.keys(v);
      const touch = ['notices', 'events'].includes(table) ? ', updated_at = now()' : '';
      const { rows } = await query(
        `update ${table} set ${keys.map((k, i) => `${k} = $${i + 1}`).join(', ')}${touch} where id = $${keys.length + 1} returning *`,
        [...Object.values(v), id(req)]
      );
      if (!rows[0]) throw httpError(404, '찾을 수 없어요.');
      res.json({ item: shape(rows[0]) });
    })
  );
  marketingAdminRouter.delete(
    `/${path}/:id(\\d+)`,
    wrap(async (req, res) => {
      await query(`delete from ${table} where id = $1`, [id(req)]);
      res.json({ ok: true });
    })
  );
}

const dates = (r) => ({ startsAt: r.starts_at, endsAt: r.ends_at });

crud(
  'notices',
  'notices',
  (b) => ({ title: str(b.title, { min: 1, max: 120, name: '제목' }), body: str(b.body, { max: 20000, name: '내용', trim: false }), pinned: bool(b.pinned, false), published: bool(b.published) }),
  (r) => ({ id: r.id, title: r.title, body: r.body, pinned: r.pinned, published: r.published, createdAt: r.created_at, updatedAt: r.updated_at }),
  'pinned desc, created_at desc'
);
crud(
  'events',
  'events',
  (b) => ({
    title: str(b.title, { min: 1, max: 120, name: '제목' }),
    summary: str(b.summary, { max: 200, name: '한 줄 소개' }),
    body: str(b.body, { max: 20000, name: '내용', trim: false }),
    image: productImage(b.image, '이미지'),
    link: link(b.link),
    starts_at: when(b.startsAt, '시작'),
    ends_at: when(b.endsAt, '종료'),
    published: bool(b.published),
  }),
  (r) => ({ id: r.id, title: r.title, summary: r.summary, body: r.body, image: r.image, link: r.link, ...dates(r), published: r.published, state: eventState(r), createdAt: r.created_at }),
  'created_at desc'
);
crud(
  'banners',
  'banners',
  (b) => ({
    text: str(b.text, { min: 1, max: 120, name: '문구' }),
    link: link(b.link),
    tone: oneOf(b.tone || 'signal', ['signal', 'bone', 'ink'], '색'),
    sort: int(b.sort ?? 0, { min: -999, max: 999, name: '순서' }),
    starts_at: when(b.startsAt, '시작'),
    ends_at: when(b.endsAt, '종료'),
    active: bool(b.active),
  }),
  (r) => ({ id: r.id, text: r.text, link: r.link, tone: r.tone, sort: r.sort, ...dates(r), active: r.active }),
  'sort, id'
);
crud(
  'popups',
  'popups',
  (b) => {
    const v = {
      title: str(b.title, { min: 1, max: 80, name: '제목' }),
      body: str(b.body, { max: 1000, name: '내용', trim: false }),
      image: productImage(b.image, '이미지'),
      link: link(b.link),
      pages: oneOf(b.pages || 'home', ['home', 'all'], '보여 줄 곳'),
      sort: int(b.sort ?? 0, { min: -999, max: 999, name: '순서' }),
      starts_at: when(b.startsAt, '시작'),
      ends_at: when(b.endsAt, '종료'),
      active: bool(b.active),
    };
    if (!v.image && !v.body.trim()) throw httpError(400, '팝업에 이미지나 내용 중 하나는 넣어 주세요.');
    return v;
  },
  (r) => ({ id: r.id, title: r.title, body: r.body, image: r.image, link: r.link, pages: r.pages, sort: r.sort, ...dates(r), active: r.active }),
  'sort, id'
);
