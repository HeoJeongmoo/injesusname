import express, { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { query, tx, getSettings, SAMPLE_SHOP, SAMPLE_REAL_KEYS } from './db.js';
import { requireAdmin } from './auth.js';
import { CATEGORIES, THUMB, productQuery, shapeProduct } from './shop.js';
import { logMove, actor } from './stock.js';
import { grantDelivered, DEFAULT_POINTS } from './points.js';
import { shapeOrder, loadOrderItems, cancelPaidOrder } from './orders.js';
import { shapeInquiry } from './inquiries.js';
import { shapeReview, revokeReviewPoints } from './reviews.js';
import { httpError, wrap, str, int, oneOf, imageUrls, productImage } from './util.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

// ---- 대시보드 --------------------------------------------------------------
const SOLD = `('paid','preparing','shipping','delivered')`;
adminRouter.get(
  '/summary',
  wrap(async (_req, res) => {
    const [orders, inq, rev, low, sales, flow, daily, best, wait] = await Promise.all([
      query(`select count(*)::int as n from orders where status = 'paid'`),
      query(`select count(*)::int as n from inquiries where status = 'open'`),
      query(`select count(*)::int as n from reviews where status = 'visible' and reply = '' and created_at > now() - interval '14 days'`),
      query(
        `select p.id as product_id, p.name, p.color as product_color, v.id as variant_id, v.color, v.size, v.stock
           from product_variants v join products p on p.id = v.product_id
          where p.is_active and v.stock <= 3 order by v.stock, p.sort, p.name limit 30`
      ),
      query(
        `select coalesce(sum(total),0)::int as total, count(*)::int as n from orders
          where status in ${SOLD} and paid_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul'`
      ),
      query(
        `select count(*) filter (where status in ('paid','preparing'))::int as to_ship,
                count(*) filter (where status = 'shipping')::int as shipping
           from orders`
      ),
      query(
        `select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(o.total),0)::int as total, count(o.id)::int as n
           from generate_series((now() at time zone 'Asia/Seoul')::date - 6, (now() at time zone 'Asia/Seoul')::date, interval '1 day') d
           left join orders o on o.status in ${SOLD} and (o.paid_at at time zone 'Asia/Seoul')::date = d::date
          group by d order by d`
      ),
      query(
        `select oi.name, sum(oi.qty)::int as qty
           from order_items oi join orders o on o.id = oi.order_id
          where o.status in ${SOLD} and o.paid_at > now() - interval '30 days'
          group by oi.name order by qty desc limit 5`
      ),
      query(`select count(*)::int as n from waitlist`),
    ]);
    const month = await query(`select coalesce(sum(total),0)::int as total, count(*)::int as n from orders where status in ${SOLD} and paid_at > now() - interval '30 days'`);
    res.json({
      newOrders: orders.rows[0].n,
      openInquiries: inq.rows[0].n,
      newReviews: rev.rows[0].n,
      lowStock: low.rows.map((r) => ({ productId: r.product_id, name: r.name, productColor: r.product_color, variantId: r.variant_id, color: r.color, size: r.size, stock: r.stock })),
      today: { count: sales.rows[0].n, total: sales.rows[0].total },
      toShip: flow.rows[0].to_ship,
      shipping: flow.rows[0].shipping,
      daily: daily.rows.map((r) => ({ day: r.day, total: r.total, count: r.n })),
      month: { count: month.rows[0].n, total: month.rows[0].total },
      best: best.rows.map((r) => ({ name: r.name, qty: r.qty })),
      waitlist: wait.rows[0].n,
    });
  })
);

// ---- 상품 ------------------------------------------------------------------
function parseProduct(b) {
  const name = str(b.name, { min: 1, max: 100, name: '상품명' });
  const color = str(b.color, { max: 40, name: '컬러' });
  const category = oneOf(b.category || 'unisex', CATEGORIES, '카테고리');
  const price = int(b.price, { min: 100, max: 99999999, name: '판매가' });
  const listPrice = b.listPrice === null || b.listPrice === undefined || b.listPrice === '' ? null : int(b.listPrice, { min: 0, max: 99999999, name: '정가' });
  const tag = str(b.tag, { max: 20, name: '태그' });
  const front = productImage(b.front, '앞면 이미지');
  const back = productImage(b.back, '뒷면 이미지');
  const summary = str(b.summary, { max: 200, name: '한 줄 설명' });
  const detail = str(b.detail, { max: 20000, name: '상세 설명', trim: false });
  const detailImages = imageUrls(b.detailImages, '상세 이미지');
  const sort = b.sort === undefined || b.sort === '' ? 0 : int(b.sort, { min: -9999, max: 9999, name: '진열 순서' });
  const active = b.active === undefined ? true : !!b.active;

  const vs = Array.isArray(b.variants) ? b.variants : [];
  if (vs.length < 1 || vs.length > 100) throw httpError(400, '옵션(색상·사이즈)을 1개 이상 100개 이하로 입력해 주세요. 사이즈가 없는 상품은 FREE 로 적으세요.');
  const seen = new Set();
  const variants = vs.map((v, i) => {
    const color = str(v?.color ?? '', { max: 20, name: '색상' });
    const size = str(v?.size, { min: 1, max: 20, name: '사이즈' });
    const key = `${color.toLowerCase()}\u0000${size.toLowerCase()}`;
    if (seen.has(key)) throw httpError(400, `${color ? `"${color}" ` : ''}사이즈 "${size}" 가 중복되었어요.`);
    seen.add(key);
    return {
      id: v?.id ? int(v.id, { min: 1, name: '옵션 번호' }) : null,
      color,
      size,
      stock: int(v?.stock ?? 0, { min: 0, max: 99999, name: '재고' }),
      loaded: v?.loadedStock === undefined || v?.loadedStock === null ? null : int(v.loadedStock, { min: 0, max: 99999, name: '불러온 재고' }),
      sort: i,
    };
  });
  // 색상은 "전부 적거나, 전부 비우거나" 둘 중 하나예요. 일부만 적으면 손님 화면에서 어떤 색인지 알 수 없어요.
  const withColor = variants.filter((v) => v.color).length;
  if (withColor > 0 && withColor < variants.length) throw httpError(400, '색상을 쓰려면 모든 옵션 줄에 색상을 적어 주세요. 색상이 없는 상품은 색상 칸을 모두 비워 두세요.');
  return { name, color, category, price, listPrice, tag, front, back, summary, detail, detailImages, sort, active, variants };
}

async function saveVariants(c, productId, variants, by = '') {
  const { rows: existing } = await c.query('select id from product_variants where product_id = $1', [productId]);
  const existingIds = new Set(existing.map((r) => r.id));
  const keep = new Set();
  const kept = variants.filter((v) => v.id && existingIds.has(v.id));
  // 색상·사이즈 이름을 서로 바꾸거나 밀어 쓰는 경우(예: 100→110, 110→120)에 이름이 잠깐 겹치지 않도록,
  // 남기는 옵션의 이름을 먼저 임시 값으로 비워 둡니다. 같은 트랜잭션 안이라 손님 눈에는 보이지 않아요.
  for (const v of kept) {
    await c.query(`update product_variants set color = '~', size = '~' || id::text where id = $1`, [v.id]);
  }
  for (const v of kept) {
    keep.add(v.id);
    // 폼을 열어 둔 사이에 팔린 수량이 덮어써지지 않도록, 바꾼 만큼(차이)만 더하고 뺍니다.
    const before = (await c.query('select stock from product_variants where id = $1', [v.id])).rows[0].stock;
    let after;
    if (v.loaded !== null) {
      after = (await c.query(
        `update product_variants set color = $2, size = $3, sort = $4, stock = greatest(0, stock + ($5::int - $6::int)) where id = $1 returning stock`,
        [v.id, v.color, v.size, v.sort, v.stock, v.loaded]
      )).rows[0].stock;
    } else {
      after = (await c.query('update product_variants set color = $2, size = $3, sort = $4, stock = $5 where id = $1 returning stock', [v.id, v.color, v.size, v.sort, v.stock])).rows[0].stock;
    }
    await logMove(c, { variantId: v.id, change: after - before, reason: 'adjust', memo: '상품 수정 화면', by });
  }
  for (const v of variants) {
    if (!(v.id && existingIds.has(v.id))) {
      const r = await c.query(
        `insert into product_variants(product_id, color, size, stock, sort) values ($1,$2,$3,$4,$5)
         on conflict (product_id, color, size) do update set stock = excluded.stock, sort = excluded.sort returning id`,
        [productId, v.color, v.size, v.stock, v.sort]
      );
      keep.add(r.rows[0].id);
      await logMove(c, { variantId: r.rows[0].id, change: v.stock, reason: 'inbound', memo: '옵션 추가', by });
    }
  }
  const drop = [...existingIds].filter((id) => !keep.has(id));
  if (drop.length) await c.query('delete from product_variants where id = any($1)', [drop]);
}

adminRouter.get(
  '/products',
  wrap(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.q) {
      params.push(`%${String(req.query.q).slice(0, 40).replace(/[%_\\]/g, '')}%`);
      where.push(`p.name ilike $${params.length}`);
    }
    if (req.query.category) {
      params.push(oneOf(String(req.query.category), CATEGORIES, '카테고리'));
      where.push(`p.category = $${params.length}`);
    }
    const { sql, params: p } = productQuery(where.join(' and '), params, 'order by p.sort asc, p.id asc limit 500');
    const { rows } = await query(sql, p);
    res.json({ products: rows.map((r) => shapeProduct(r, { admin: true })) });
  })
);

adminRouter.get(
  '/products/:id(\\d+)',
  wrap(async (req, res) => {
    const { sql, params } = productQuery('p.id = $1', [Number(req.params.id)]);
    const { rows } = await query(sql, params);
    if (!rows[0]) throw httpError(404, '상품을 찾을 수 없어요.');
    res.json({ product: shapeProduct(rows[0], { admin: true }) });
  })
);

adminRouter.post(
  '/products',
  wrap(async (req, res) => {
    const p = parseProduct(req.body || {});
    const id = await tx(async (c) => {
      const { rows } = await c.query(
        `insert into products(name, color, category, price, list_price, tag, front, back, summary, detail, detail_images, sort, is_active)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
        [p.name, p.color, p.category, p.price, p.listPrice, p.tag, p.front, p.back, p.summary, p.detail, JSON.stringify(p.detailImages), p.sort, p.active]
      );
      await saveVariants(c, rows[0].id, p.variants.map((v) => ({ ...v, id: null, loaded: null })), actor(req.user));
      return rows[0].id;
    });
    res.status(201).json({ id });
  })
);

adminRouter.put(
  '/products/:id(\\d+)',
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const p = parseProduct(req.body || {});
    await tx(async (c) => {
      const r = await c.query(
        `update products set name=$2, color=$3, category=$4, price=$5, list_price=$6, tag=$7, front=$8, back=$9, summary=$10, detail=$11,
                detail_images=$12, sort=$13, is_active=$14, updated_at=now()
          where id=$1 returning id`,
        [id, p.name, p.color, p.category, p.price, p.listPrice, p.tag, p.front, p.back, p.summary, p.detail, JSON.stringify(p.detailImages), p.sort, p.active]
      );
      if (!r.rowCount) throw httpError(404, '상품을 찾을 수 없어요.');
      await saveVariants(c, id, p.variants, actor(req.user));
    });
    res.json({ ok: true });
  })
);

adminRouter.delete(
  '/products/:id(\\d+)',
  wrap(async (req, res) => {
    const r = await query('delete from products where id = $1', [Number(req.params.id)]);
    if (!r.rowCount) throw httpError(404, '상품을 찾을 수 없어요.');
    res.json({ ok: true });
  })
);

// 재고 빠른 수정: 절대값(stock) 또는 증감(delta) — 입출고 기록에 '실사·수정'으로 남아요
adminRouter.put(
  '/variants/:id(\\d+)',
  wrap(async (req, res) => {
    const id = Number(req.params.id);
    const out = await tx(async (c) => {
      const cur = await c.query('select stock from product_variants where id = $1 for update', [id]);
      if (!cur.rows[0]) throw httpError(404, '옵션을 찾을 수 없어요.');
      const before = cur.rows[0].stock;
      const next = req.body?.delta !== undefined
        ? Math.max(0, before + int(req.body.delta, { min: -99999, max: 99999, name: '증감' }))
        : int(req.body?.stock, { min: 0, max: 99999, name: '재고' });
      await c.query('update product_variants set stock = $2 where id = $1', [id, next]);
      await logMove(c, { variantId: id, change: next - before, reason: 'adjust', memo: '빠른 수정', by: actor(req.user) });
      return { id, stock: next };
    });
    res.json(out);
  })
);

// 여러 옵션 한꺼번에: 입고·반품 입고·불량(증감) 또는 실사(절대값). 하나라도 0 아래로 내려가면 전체 취소.
adminRouter.post(
  '/stock/apply',
  wrap(async (req, res) => {
    const b = req.body || {};
    const mode = oneOf(b.mode, ['inbound', 'return', 'damage', 'count'], '작업');
    const memo = str(b.memo, { max: 200, name: '메모' });
    const items = Array.isArray(b.items) ? b.items.slice(0, 500) : [];
    if (!items.length) throw httpError(400, '바꿀 수량을 입력해 주세요.');
    const by = actor(req.user);
    const n = await tx(async (c) => {
      let changed = 0;
      for (const it of items) {
        const id = int(it?.variantId, { min: 1, name: '옵션' });
        const cur = await c.query(
          `select v.stock, p.name, v.size from product_variants v join products p on p.id = v.product_id where v.id = $1 for update of v`,
          [id]
        );
        if (!cur.rows[0]) throw httpError(404, '옵션을 찾을 수 없어요.');
        const { stock: before, name, size } = cur.rows[0];
        let next;
        if (mode === 'count') next = int(it.qty, { min: 0, max: 99999, name: '실사 수량' });
        else {
          const q = int(it.qty, { min: 1, max: 99999, name: '수량' });
          next = before + (mode === 'damage' ? -q : q);
        }
        if (next < 0) throw httpError(409, `${name} ${size}: 재고가 0보다 작아질 수 없어요. (지금 ${before}개)`);
        if (next === before) continue;
        await c.query('update product_variants set stock = $2 where id = $1', [id, next]);
        await logMove(c, { variantId: id, change: next - before, reason: mode === 'count' ? 'adjust' : mode, memo: memo || (mode === 'count' ? '재고 실사' : ''), by });
        changed++;
      }
      return changed;
    });
    res.json({ ok: true, changed: n });
  })
);

adminRouter.get(
  '/stock/movements',
  wrap(async (req, res) => {
    const params = [];
    let where = '';
    if (req.query.productId) {
      params.push(int(String(req.query.productId), { min: 1, name: '상품' }));
      where = 'where product_id = $1';
    }
    const { rows } = await query(`select * from stock_movements ${where} order by created_at desc, id desc limit 300`, params);
    res.json({
      movements: rows.map((m) => ({
        id: m.id, productId: m.product_id, productName: m.product_name, color: m.color, size: m.size, change: m.change,
        qtyAfter: m.qty_after, reason: m.reason, memo: m.memo, orderNo: m.order_no, createdBy: m.created_by, createdAt: m.created_at,
      })),
    });
  })
);

adminRouter.get(
  '/stock',
  wrap(async (req, res) => {
    const params = [];
    let where = '';
    if (req.query.q) {
      params.push(`%${String(req.query.q).slice(0, 40).replace(/[%_\\]/g, '')}%`);
      where = `where p.name ilike $1`;
    }
    const { rows } = await query(
      `select p.id as product_id, p.name, p.color as product_color, p.category, p.is_active, ${THUMB} as thumb, v.id as variant_id, v.color, v.size, v.stock
         from product_variants v join products p on p.id = v.product_id ${where}
        order by p.sort, p.id, v.sort, v.id limit 3000`,
      params
    );
    res.json({
      rows: rows.map((r) => ({
        productId: r.product_id,
        name: r.name,
        productColor: r.product_color,
        category: r.category,
        active: r.is_active,
        image: r.thumb || '',
        variantId: r.variant_id,
        color: r.color,
        size: r.size,
        stock: r.stock,
      })),
    });
  })
);

// ---- 이미지 업로드 ---------------------------------------------------------
function sniff(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  if (buf.length > 6 && ['GIF87a', 'GIF89a'].includes(buf.subarray(0, 6).toString())) return 'gif';
  return null;
}

adminRouter.post(
  '/upload',
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], limit: '8mb' }),
  wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw httpError(400, '이미지 파일(JPG, PNG, WEBP, GIF · 8MB 이하)만 올릴 수 있어요.');
    const ext = sniff(req.body);
    if (!ext) throw httpError(400, '이미지 파일이 아니에요.');
    await fs.promises.mkdir(config.uploadDir, { recursive: true });
    const name = `${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}.${ext}`;
    await fs.promises.writeFile(path.join(config.uploadDir, name), req.body, { mode: 0o644 });
    res.status(201).json({ url: `/uploads/${name}` });
  })
);

// ---- 주문 ------------------------------------------------------------------
const ORDER_STATUSES = ['pending', 'paid', 'preparing', 'shipping', 'delivered', 'cancelled', 'failed', 'expired'];
const PAID_FLOW = ['paid', 'preparing', 'shipping', 'delivered'];
const day = (v, name) => {
  const s = String(v || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw httpError(400, `${name} 형식이 올바르지 않아요.`);
  return s;
};

// 상태를 바꿀 때 출고·배송완료 시각도 함께 기록해요 (이미 적힌 시각은 유지)
const STAMP = `shipped_at = case when $STATUS = 'shipping' then coalesce(shipped_at, now()) else shipped_at end,
               delivered_at = case when $STATUS = 'delivered' then coalesce(delivered_at, now()) else delivered_at end`;
const stamp = (idx) => STAMP.replaceAll('$STATUS', `$${idx}`);

adminRouter.get(
  '/orders',
  wrap(async (req, res) => {
    const where = [];
    const params = [];
    const add = (cond, val) => {
      params.push(val);
      where.push(cond.replaceAll('?', `$${params.length}`));
    };
    const s = String(req.query.status || '');
    if (s === 'active') where.push(`o.status in ('paid','preparing','shipping')`);
    else if (s === 'toship') where.push(`o.status in ('paid','preparing')`);
    else if (s === 'all') where.push(`o.status not in ('failed','expired')`);
    else if (s) add('o.status = ?', oneOf(s, ORDER_STATUSES, '상태'));
    else where.push(`o.status not in ('failed','expired')`);
    if (req.query.from) add(`o.created_at >= (?::date)::timestamp at time zone 'Asia/Seoul'`, day(req.query.from, '시작일'));
    if (req.query.to) add(`o.created_at < ((?::date) + 1)::timestamp at time zone 'Asia/Seoul'`, day(req.query.to, '종료일'));
    if (req.query.q) {
      let q = String(req.query.q).trim().slice(0, 40).replace(/[%_\\]/g, '');
      if (/^[0-9-]+$/.test(q)) q = q.replace(/-/g, ''); // 연락처·송장은 숫자만 저장돼 있어요
      add(`(o.order_no ilike ? or o.recipient ilike ? or o.phone like ? or replace(o.tracking_no, '-', '') ilike ?)`, `%${q}%`);
    }
    const { rows } = await query(
      `select o.*, u.name as user_name, u.email as user_email, u.provider as user_provider
         from orders o left join users u on u.id = o.user_id
        ${where.length ? 'where ' + where.join(' and ') : ''}
        order by o.created_at desc limit 500`,
      params
    );
    const items = await loadOrderItems(rows.map((r) => r.id));
    res.json({
      orders: rows.map((o) => ({
        ...shapeOrder(o, items.get(o.id) || []),
        adminMemo: o.admin_memo,
        user: { name: o.user_name || '', email: o.user_email || '', provider: o.user_provider || '' },
      })),
    });
  })
);

adminRouter.put(
  '/orders/:orderNo',
  wrap(async (req, res) => {
    const b = req.body || {};
    const status = oneOf(b.status, PAID_FLOW, '상태');
    const company = str(b.trackingCompany, { max: 30, name: '택배사' });
    const no = str(b.trackingNo, { max: 40, name: '송장번호' });
    const memo = b.adminMemo === undefined ? null : str(b.adminMemo, { max: 1000, name: '관리자 메모' });
    const r = await query(
      `update orders set status = $2, tracking_company = $3, tracking_no = $4, admin_memo = coalesce($5, admin_memo), ${stamp(2)}, updated_at = now()
        where order_no = $1 and status in ('paid','preparing','shipping','delivered') returning order_no`,
      [req.params.orderNo, status, company, no, memo]
    );
    if (!r.rowCount) throw httpError(409, '결제가 완료된 주문만 상태를 바꿀 수 있어요.');
    if (status === 'delivered') await tx((c) => grantDelivered(c, [req.params.orderNo]));
    res.json({ ok: true });
  })
);

// 관리자 메모만 (취소된 주문에도 남길 수 있어요)
adminRouter.put(
  '/orders/:orderNo/memo',
  wrap(async (req, res) => {
    const memo = str(req.body?.adminMemo, { max: 1000, name: '관리자 메모' });
    const r = await query('update orders set admin_memo = $2, updated_at = now() where order_no = $1', [req.params.orderNo, memo]);
    if (!r.rowCount) throw httpError(404, '주문을 찾을 수 없어요.');
    res.json({ ok: true });
  })
);

// 여러 주문 상태 한 번에 바꾸기
adminRouter.post(
  '/orders/bulk-status',
  wrap(async (req, res) => {
    const status = oneOf(req.body?.status, PAID_FLOW, '상태');
    const nos = Array.isArray(req.body?.orderNos) ? req.body.orderNos.slice(0, 500).map((n) => str(n, { min: 1, max: 40, name: '주문번호' })) : [];
    if (!nos.length) throw httpError(400, '주문을 골라 주세요.');
    const r = await query(
      `update orders set status = $2, ${stamp(2)}, updated_at = now()
        where order_no = any($1) and status in ('paid','preparing','shipping','delivered')`,
      [nos, status]
    );
    if (status === 'delivered') await tx((c) => grantDelivered(c, nos));
    res.json({ ok: true, changed: r.rowCount, skipped: nos.length - r.rowCount });
  })
);

// 송장 일괄 등록: [{orderNo, trackingNo}] → 송장 저장 + 배송중
adminRouter.post(
  '/orders/tracking',
  wrap(async (req, res) => {
    const company = str(req.body?.trackingCompany, { min: 1, max: 30, name: '택배사' });
    const rows = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 1000) : [];
    if (!rows.length) throw httpError(400, '주문번호와 송장번호를 붙여 넣어 주세요.');
    let ok = 0;
    const missing = [];
    for (const row of rows) {
      const no = str(row?.orderNo, { min: 1, max: 40, name: '주문번호' });
      const tn = str(row?.trackingNo, { min: 1, max: 40, name: '송장번호' });
      const r = await query(
        `update orders set tracking_company = $2, tracking_no = $3,
                status = case when status in ('paid','preparing') then 'shipping' else status end,
                shipped_at = coalesce(shipped_at, now()), updated_at = now()
          where order_no = $1 and status in ('paid','preparing','shipping','delivered')`,
        [no, company, tn]
      );
      if (r.rowCount) ok++;
      else missing.push(no);
    }
    res.json({ ok: true, changed: ok, missing });
  })
);

adminRouter.post(
  '/orders/:orderNo/cancel',
  wrap(async (req, res) => {
    const reason = str(req.body?.reason, { min: 1, max: 200, name: '취소 사유' });
    await cancelPaidOrder(req.params.orderNo, reason, actor(req.user));
    res.json({ ok: true });
  })
);

// ---- 알림 신청 ---------------------------------------------------------------
adminRouter.get(
  '/waitlist',
  wrap(async (_req, res) => {
    const { rows } = await query('select email, source, created_at from waitlist order by created_at desc limit 5000');
    res.json({ rows: rows.map((r) => ({ email: r.email, source: r.source, createdAt: r.created_at })) });
  })
);

// ---- 문의 ------------------------------------------------------------------
adminRouter.get(
  '/inquiries',
  wrap(async (req, res) => {
    const params = [];
    let where = '';
    if (req.query.status) {
      params.push(oneOf(String(req.query.status), ['open', 'answered', 'closed'], '상태'));
      where = 'where status = $1';
    }
    const { rows } = await query(`select * from inquiries ${where} order by (status = 'open') desc, created_at desc limit 200`, params);
    res.json({ inquiries: rows.map(shapeInquiry) });
  })
);

adminRouter.post(
  '/inquiries/:id(\\d+)/reply',
  wrap(async (req, res) => {
    const reply = str(req.body?.reply, { min: 1, max: 3000, name: '답변' });
    const r = await query(
      `update inquiries set reply = $2, status = 'answered', replied_at = now() where id = $1 returning *`,
      [Number(req.params.id), reply]
    );
    if (!r.rows[0]) throw httpError(404, '문의를 찾을 수 없어요.');
    res.json({ inquiry: shapeInquiry(r.rows[0]) });
  })
);

adminRouter.put(
  '/inquiries/:id(\\d+)/status',
  wrap(async (req, res) => {
    const status = oneOf(req.body?.status, ['open', 'answered', 'closed'], '상태');
    const r = await query('update inquiries set status = $2 where id = $1 returning *', [Number(req.params.id), status]);
    if (!r.rows[0]) throw httpError(404, '문의를 찾을 수 없어요.');
    res.json({ inquiry: shapeInquiry(r.rows[0]) });
  })
);

// ---- 후기 ------------------------------------------------------------------
const shapeAdminReview = (r) => ({
  ...shapeReview(r),
  fullName: r.user_name,
  status: r.status,
  productId: r.product_id,
  productName: r.product_name || '',
  orderNo: r.order_no || '',
});

adminRouter.get(
  '/reviews',
  wrap(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.status) {
      params.push(oneOf(String(req.query.status), ['visible', 'hidden'], '상태'));
      where.push(`r.status = $${params.length}`);
    }
    if (req.query.unreplied === '1') where.push(`r.reply = ''`);
    if (req.query.productId) {
      params.push(int(String(req.query.productId), { min: 1, name: '상품' }));
      where.push(`r.product_id = $${params.length}`);
    }
    if (req.query.rating) {
      params.push(int(String(req.query.rating), { min: 1, max: 5, name: '별점' }));
      where.push(`r.rating = $${params.length}`);
    }
    const { rows } = await query(
      `select r.*, p.name as product_name, o.order_no
         from reviews r join products p on p.id = r.product_id
         left join order_items oi on oi.id = r.order_item_id
         left join orders o on o.id = oi.order_id
        ${where.length ? 'where ' + where.join(' and ') : ''}
        order by r.created_at desc limit 200`,
      params
    );
    res.json({ reviews: rows.map(shapeAdminReview) });
  })
);

adminRouter.post(
  '/reviews/:id(\\d+)/reply',
  wrap(async (req, res) => {
    const reply = str(req.body?.reply, { max: 500, name: '답글' }); // 비우고 저장하면 답글이 지워져요
    const r = await query(
      `update reviews set reply = $2, replied_at = case when $2 = '' then null else now() end where id = $1 returning *`,
      [Number(req.params.id), reply]
    );
    if (!r.rows[0]) throw httpError(404, '후기를 찾을 수 없어요.');
    res.json({ review: shapeReview(r.rows[0]) });
  })
);

adminRouter.put(
  '/reviews/:id(\\d+)/status',
  wrap(async (req, res) => {
    const status = oneOf(req.body?.status, ['visible', 'hidden'], '상태');
    // (나중에 포인트를 넣는다면: 숨김·삭제 때 적립 회수 여부를 정하는 자리)
    const r = await query('update reviews set status = $2 where id = $1 returning *', [Number(req.params.id), status]);
    if (!r.rows[0]) throw httpError(404, '후기를 찾을 수 없어요.');
    res.json({ review: shapeReview(r.rows[0]) });
  })
);

adminRouter.delete(
  '/reviews/:id(\\d+)',
  wrap(async (req, res) => {
    const r = await query('delete from reviews where id = $1 returning id', [Number(req.params.id)]);
    if (!r.rowCount) throw httpError(404, '후기를 찾을 수 없어요.');
    await revokeReviewPoints(r.rows[0].id, '관리자가 후기 삭제', actor(req.user));
    res.json({ ok: true });
  })
);

// ---- 설정 ------------------------------------------------------------------
adminRouter.get(
  '/settings',
  wrap(async (_req, res) => {
    const s = await getSettings();
    // 샘플 값 그대로인 칸 (name 은 브랜드 이름이라 제외)
    const sampleKeys = Object.keys(SAMPLE_SHOP).filter((k) => !SAMPLE_REAL_KEYS.includes(k) && (s.shop?.[k] ?? '').trim() === SAMPLE_SHOP[k]);
    res.json({ feeRate: s.fee_rate, shippingFee: s.shipping_fee, freeShippingOver: s.free_shipping_over, shop: s.shop, points: { ...DEFAULT_POINTS, ...(s.points || {}) }, sampleKeys, shopSample: SAMPLE_SHOP, pgMode: config.inicis.mode });
  })
);

adminRouter.put(
  '/settings',
  wrap(async (req, res) => {
    const b = req.body || {};
    const feeRate = Number(b.feeRate);
    if (!Number.isFinite(feeRate) || feeRate < 0 || feeRate > 30) throw httpError(400, '수수료율은 0 ~ 30 사이 숫자(%)로 입력해 주세요.');
    const shippingFee = int(b.shippingFee, { min: 0, max: 100000, name: '배송비' });
    const freeShippingOver = int(b.freeShippingOver, { min: 0, max: 10000000, name: '무료배송 기준' });
    const sh = b.shop || {};
    const shop = {
      name: str(sh.name, { min: 1, max: 60, name: '상호명' }),
      ceo: str(sh.ceo, { max: 40, name: '대표자' }),
      bizNo: str(sh.bizNo, { max: 30, name: '사업자등록번호' }),
      mailOrderNo: str(sh.mailOrderNo, { max: 60, name: '통신판매업 신고번호' }),
      address: str(sh.address, { max: 200, name: '주소' }),
      privacyOfficer: str(sh.privacyOfficer, { max: 40, name: '개인정보보호책임자' }),
      email: str(sh.email, { max: 100, name: '이메일' }),
      phone: str(sh.phone, { max: 30, name: '고객센터 번호' }),
      hours: str(sh.hours, { max: 100, name: '운영 시간' }),
    };
    const put = (key, value) =>
      query('insert into settings(key, value) values ($1,$2) on conflict (key) do update set value = excluded.value', [key, JSON.stringify(value)]);
    await put('fee_rate', feeRate);
    await put('shipping_fee', shippingFee);
    await put('free_shipping_over', freeShippingOver);
    await put('shop', shop);
    if (b.points) {
      const p = b.points;
      const rate = Number(p.rate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 50) throw httpError(400, '적립률은 0 ~ 50 사이 숫자(%)로 입력해 주세요.');
      await put('points', {
        enabled: !!p.enabled,
        rate,
        reviewText: int(p.reviewText ?? 0, { min: 0, max: 100000, name: '글 후기 적립' }),
        reviewPhoto: int(p.reviewPhoto ?? 0, { min: 0, max: 100000, name: '사진 후기 적립' }),
        minUse: int(p.minUse ?? 0, { min: 0, max: 1000000, name: '최소 사용 포인트' }),
      });
    }
    res.json({ ok: true });
  })
);
