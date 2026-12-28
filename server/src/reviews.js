import express, { Router } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from './config.js';
import { query } from './db.js';
import { requireUser } from './auth.js';
import { addPoints, pointSettings } from './points.js';
import { httpError, wrap, str, int, oneOf, imageUrls } from './util.js';

export const FITS = ['small', 'normal', 'large'];
export const MAX_PHOTOS = 3;
export const REVIEW_MIN = 10;
export const REVIEW_MAX = 1000;
const PAGE = 8;

// 이름 가리기: 홍길동 → 홍*동, 김철 → 김*, 남궁민수 → 남**수
export function maskName(name) {
  const c = [...String(name || '').trim()];
  if (!c.length) return '손님';
  if (c.length === 1) return c[0] + '*';
  if (c.length === 2) return c[0] + '*';
  return c[0] + '*'.repeat(c.length - 2) + c[c.length - 1];
}

export const shapeReview = (r, viewerId) => ({
  id: r.id,
  rating: r.rating,
  fit: r.fit,
  size: r.size,
  body: r.body,
  photos: r.photos,
  name: maskName(r.user_name),
  createdAt: r.created_at,
  reply: r.reply,
  repliedAt: r.replied_at,
  mine: !!viewerId && r.user_id === viewerId,
});

// 평균·별점 분포·사이즈 후기 모아보기
export async function reviewSummary(productId) {
  const { rows } = await query(
    `select rating, fit, (jsonb_array_length(photos) > 0) as has_photo
       from reviews where product_id = $1 and status = 'visible'`,
    [productId]
  );
  const dist = [0, 0, 0, 0, 0];
  const fit = { small: 0, normal: 0, large: 0 };
  let sum = 0;
  let photos = 0;
  for (const r of rows) {
    dist[r.rating - 1] += 1;
    sum += r.rating;
    if (r.fit) fit[r.fit] += 1;
    if (r.has_photo) photos += 1;
  }
  return { count: rows.length, avg: rows.length ? Math.round((sum / rows.length) * 10) / 10 : 0, dist, fit, photos };
}

function sniff(buf) {
  if (buf.length > 12 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return 'webp';
  return null; // 손님 사진은 gif 를 받지 않아요
}

function parseBody(b, { partial = false } = {}) {
  const rating = int(b.rating, { min: 1, max: 5, name: '별점' });
  const fit = oneOf(b.fit || '', ['', ...FITS], '사이즈 느낌');
  const body = str(b.body, { min: REVIEW_MIN, max: REVIEW_MAX, name: '후기 내용' });
  const photos = imageUrls(b.photos ?? [], '사진');
  if (photos.length > MAX_PHOTOS) throw httpError(400, `사진은 ${MAX_PHOTOS}장까지 올릴 수 있어요.`);
  if (new Set(photos).size !== photos.length) throw httpError(400, '같은 사진이 두 번 들어 있어요.');
  return { rating, fit, body, photos };
}

// 후기로 받은 포인트 회수 (후기를 지우면)
export async function revokeReviewPoints(reviewId, memo, by = '') {
  const { rows } = await query(
    `select user_id, coalesce(sum(change), 0)::int as n from point_ledger where ref = $1 group by user_id`,
    [`review:${reviewId}`]
  );
  for (const r of rows) if (r.n > 0) await addPoints({ query: (t, p) => query(t, p) }, { userId: r.user_id, change: -r.n, reason: 'revoke', memo, ref: `review:${reviewId}`, by });
}

export const reviewsRouter = Router();

// ---- 상품별 후기 목록 (누구나) ----------------------------------------------
reviewsRouter.get(
  '/product/:id(\\d+)',
  wrap(async (req, res) => {
    const productId = Number(req.params.id);
    const sort = oneOf(String(req.query.sort || 'new'), ['new', 'high', 'low', 'photo'], '정렬');
    const page = int(String(req.query.page || '1'), { min: 1, max: 500, name: '쪽' });
    const where = ["product_id = $1", "status = 'visible'"];
    if (sort === 'photo') where.push('jsonb_array_length(photos) > 0');
    const order = { new: 'created_at desc, id desc', photo: 'created_at desc, id desc', high: 'rating desc, created_at desc, id desc', low: 'rating asc, created_at desc, id desc' }[sort];
    const [summary, list] = await Promise.all([
      reviewSummary(productId),
      query(`select * from reviews where ${where.join(' and ')} order by ${order} limit ${PAGE + 1} offset ${(page - 1) * PAGE}`, [productId]),
    ]);
    const rows = list.rows.slice(0, PAGE);
    res.json({ summary, reviews: rows.map((r) => shapeReview(r, req.user?.id)), page, hasMore: list.rows.length > PAGE });
  })
);

// ---- 아래부터는 로그인 필요 ---------------------------------------------------
// 내가 쓸 수 있는 후기(배송완료 상품) + 내가 쓴 후기
reviewsRouter.get(
  '/mine',
  requireUser,
  wrap(async (req, res) => {
    const [writable, written] = await Promise.all([
      query(
        `select oi.id as order_item_id, oi.product_id, oi.name, oi.color, oi.size, oi.image, o.order_no, o.paid_at
           from order_items oi join orders o on o.id = oi.order_id
          where o.user_id = $1 and o.status = 'delivered' and oi.product_id is not null
            and not exists (select 1 from reviews r where r.order_item_id = oi.id)
          order by o.created_at desc, oi.id limit 100`,
        [req.user.id]
      ),
      query(
        `select r.*, p.name as product_name, coalesce(nullif(oi.image, ''), nullif(p.back, ''), p.front, '') as product_image
           from reviews r join products p on p.id = r.product_id
           left join order_items oi on oi.id = r.order_item_id
          where r.user_id = $1 order by r.created_at desc limit 100`,
        [req.user.id]
      ),
    ]);
    res.json({
      writable: writable.rows.map((r) => ({
        orderItemId: r.order_item_id,
        productId: r.product_id,
        name: r.name,
        color: r.color,
        size: r.size,
        image: r.image,
        orderNo: r.order_no,
        paidAt: r.paid_at,
      })),
      written: written.rows.map((r) => ({
        ...shapeReview(r, req.user.id),
        status: r.status,
        productId: r.product_id,
        productName: r.product_name,
        productImage: r.product_image,
      })),
    });
  })
);

// 후기 사진 올리기 (로그인한 손님, 한 장 5MB 이하)
reviewsRouter.post(
  '/upload',
  requireUser,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }),
  wrap(async (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw httpError(400, '사진(JPG, PNG, WEBP · 5MB 이하)만 올릴 수 있어요.');
    const ext = sniff(req.body);
    if (!ext) throw httpError(400, '사진 파일이 아니에요.');
    await fs.promises.mkdir(config.uploadDir, { recursive: true });
    const name = `rv${Date.now().toString(36)}${crypto.randomBytes(8).toString('hex')}.${ext}`;
    await fs.promises.writeFile(path.join(config.uploadDir, name), req.body, { mode: 0o644 });
    res.status(201).json({ url: `/uploads/${name}` });
  })
);

reviewsRouter.post(
  '/',
  requireUser,
  wrap(async (req, res) => {
    const b = req.body || {};
    const orderItemId = int(b.orderItemId, { min: 1, name: '주문 상품' });
    const v = parseBody(b);
    const { rows } = await query(
      `select oi.id, oi.product_id, oi.size, o.status
         from order_items oi join orders o on o.id = oi.order_id
        where oi.id = $1 and o.user_id = $2`,
      [orderItemId, req.user.id]
    );
    const item = rows[0];
    if (!item) throw httpError(400, '내가 주문한 상품이 아니에요.');
    if (item.status !== 'delivered') throw httpError(400, '배송이 끝난 상품만 후기를 쓸 수 있어요.');
    if (!item.product_id) throw httpError(400, '판매가 종료되어 후기를 쓸 수 없는 상품이에요.');
    try {
      const r = await query(
        `insert into reviews(product_id, user_id, order_item_id, user_name, size, rating, fit, body, photos)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
        [item.product_id, req.user.id, item.id, req.user.name || '', item.size, v.rating, v.fit, v.body, JSON.stringify(v.photos)]
      );
      // 후기 적립 (사진이 있으면 사진 후기 금액)
      const ps = await pointSettings({ query: (t, p) => query(t, p) });
      const pts = ps.enabled ? (v.photos.length ? ps.reviewPhoto : ps.reviewText) : 0;
      if (pts > 0) await addPoints({ query: (t, p) => query(t, p) }, { userId: req.user.id, change: pts, reason: 'review', memo: v.photos.length ? '사진 후기 적립' : '후기 적립', ref: `review:${r.rows[0].id}` });
      res.status(201).json({ review: shapeReview(r.rows[0], req.user.id), points: pts });
    } catch (e) {
      if (e.code === '23505') throw httpError(409, '이미 후기를 남긴 상품이에요. 내 후기에서 고칠 수 있어요.');
      throw e;
    }
  })
);

reviewsRouter.put(
  '/:id(\\d+)',
  requireUser,
  wrap(async (req, res) => {
    const v = parseBody(req.body || {});
    const r = await query(
      `update reviews set rating = $3, fit = $4, body = $5, photos = $6, updated_at = now()
        where id = $1 and user_id = $2 returning *`,
      [Number(req.params.id), req.user.id, v.rating, v.fit, v.body, JSON.stringify(v.photos)]
    );
    if (!r.rows[0]) throw httpError(404, '내 후기를 찾을 수 없어요.');
    res.json({ review: shapeReview(r.rows[0], req.user.id) });
  })
);

reviewsRouter.delete(
  '/:id(\\d+)',
  requireUser,
  wrap(async (req, res) => {
    const r = await query('delete from reviews where id = $1 and user_id = $2 returning id', [Number(req.params.id), req.user.id]);
    if (!r.rowCount) throw httpError(404, '내 후기를 찾을 수 없어요.');
    await revokeReviewPoints(r.rows[0].id, '후기 삭제로 적립 회수');
    res.json({ ok: true });
  })
);
