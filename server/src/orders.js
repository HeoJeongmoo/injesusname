import { Router } from 'express';
import { config } from './config.js';
import { query, tx, getSettings } from './db.js';
import { requireUser } from './auth.js';
import { buildPcParams, buildMobileParams } from './inicis.js';
import { logMove } from './stock.js';
import { balanceOf, addPoints, pointSettings, refundUsed } from './points.js';
import { checkCoupon } from './coupons.js';
import { httpError, wrap, str, int, oneOf, phone, newOrderNo, hmac } from './util.js';

// ---- 재고 ------------------------------------------------------------------
// 재고는 "주문서를 만들고 결제창을 띄우는 순간" 먼저 잡아 둡니다(예약).
// 결제가 끝나면 그대로 확정, 실패/취소/시간초과(기본 30분)면 자동으로 되돌립니다.
async function reserve(client, lines) {
  const sorted = [...lines].sort((a, b) => a.variantId - b.variantId); // 데드락 방지
  for (const l of sorted) {
    const r = await client.query(
      'update product_variants set stock = stock - $2 where id = $1 and stock >= $2 returning stock',
      [l.variantId, l.qty]
    );
    if (!r.rowCount) throw httpError(409, `품절되었거나 재고가 부족해요: ${l.label || '선택한 상품'}`, { variantId: l.variantId });
  }
}

async function release(client, orderId) {
  await client.query(
    `update product_variants v set stock = stock + oi.qty
       from order_items oi where oi.order_id = $1 and oi.variant_id = v.id`,
    [orderId]
  );
}

// 결제 대기 중인 주문을 닫고(실패/만료/취소) 재고를 되돌립니다. 이미 닫힌 주문이면 아무 일도 안 합니다.
export async function closePending(orderNo, status, reason = '', client = null) {
  const run = async (c) => {
    const r = await c.query(
      `update orders set status = $2, cancel_reason = $3, updated_at = now()
        where order_no = $1 and status = 'pending' returning *`,
      [orderNo, status, reason]
    );
    if (r.rowCount) {
      await release(c, r.rows[0].id);
      await refundUsed(c, r.rows[0]);
    }
    return r.rowCount > 0;
  };
  return client ? run(client) : tx(run);
}

export async function expireStaleOrders() {
  const { rows } = await query(`select order_no from orders where status = 'pending' and expires_at < now()`);
  let n = 0;
  for (const r of rows) if (await closePending(r.order_no, 'expired', '결제 시간이 지났어요.')) n++;
  return n;
}

export class StockShortError extends Error {}

// 결제 승인 완료 → 주문 확정. 이미 확정된 주문이면 { already: true }.
export async function markPaid(orderNo, { tid, payMethod }) {
  return tx(async (c) => {
    const { rows } = await c.query('select * from orders where order_no = $1 for update', [orderNo]);
    const o = rows[0];
    if (!o) throw new Error('주문을 찾을 수 없습니다.');
    if (['paid', 'preparing', 'shipping', 'delivered'].includes(o.status)) return { already: true, order: o };
    if (o.status !== 'pending') {
      // 결제창을 오래 열어 둬서 주문이 이미 만료된 경우: 재고를 다시 잡아 보고, 안 되면 망취소 대상
      const { rows: items } = await c.query('select variant_id, qty, name from order_items where order_id = $1', [o.id]);
      if (items.some((i) => !i.variant_id)) throw new StockShortError('상품이 삭제되었습니다.');
      try {
        await c.query('savepoint re');
        await reserve(c, items.map((i) => ({ variantId: i.variant_id, qty: i.qty, label: i.name })));
      } catch (e) {
        await c.query('rollback to savepoint re');
        throw new StockShortError(e.message);
      }
      // 만료될 때 돌려줬던 포인트를 다시 사용 처리해요 (이미 그 금액만큼 덜 결제했으므로)
      if (o.points_used) await addPoints(c, { userId: o.user_id, change: -o.points_used, reason: 'use', memo: '결제 확인 후 다시 사용 처리', orderNo: o.order_no });
    }
    const r = await c.query(
      `update orders set status = 'paid', tid = $2, pay_method = coalesce(nullif($3,''), pay_method),
              paid_at = now(), expires_at = null, cancel_reason = '', updated_at = now()
        where id = $1 returning *`,
      [o.id, tid, payMethod || '']
    );
    const { rows: sold } = await c.query('select variant_id, qty from order_items where order_id = $1 and variant_id is not null', [o.id]);
    for (const i of sold) await logMove(c, { variantId: i.variant_id, change: -i.qty, reason: 'sale', orderNo: o.order_no, by: 'system' });
    return { already: false, order: r.rows[0] };
  });
}

// 관리자가 결제 완료된 주문을 취소 처리 → 재고 복구 (실제 환불은 이니시스 상점관리자에서)
export async function cancelPaidOrder(orderNo, reason, by = '') {
  return tx(async (c) => {
    const { rows } = await c.query('select * from orders where order_no = $1 for update', [orderNo]);
    const o = rows[0];
    if (!o) throw httpError(404, '주문을 찾을 수 없어요.');
    if (!['paid', 'preparing', 'shipping', 'delivered'].includes(o.status)) {
      throw httpError(400, '결제가 완료된 주문만 취소 처리할 수 있어요.');
    }
    await release(c, o.id);
    const { rows: back } = await c.query('select variant_id, qty from order_items where order_id = $1 and variant_id is not null', [o.id]);
    for (const i of back) await logMove(c, { variantId: i.variant_id, change: i.qty, reason: 'cancel', memo: reason, orderNo: o.order_no, by });
    await refundUsed(c, o, '주문 취소로 사용한 포인트를 돌려드렸어요');
    if (o.points_earned && o.user_id) {
      await addPoints(c, { userId: o.user_id, change: -o.points_earned, reason: 'revoke', memo: '주문 취소로 구매 적립 회수', orderNo: o.order_no, by });
      await c.query('update orders set points_earned = 0 where id = $1', [o.id]);
    }
    const r = await c.query(
      `update orders set status = 'cancelled', cancel_reason = $2, updated_at = now() where id = $1 returning *`,
      [o.id, reason]
    );
    return r.rows[0];
  });
}

// ---- 주문 응답 모양 --------------------------------------------------------
export function shapeOrder(o, items) {
  return {
    orderNo: o.order_no,
    status: o.status,
    itemsTotal: o.items_total,
    shippingFee: o.shipping_fee,
    total: o.total,
    couponName: o.coupon_name,
    couponDiscount: o.coupon_discount,
    pointsUsed: o.points_used,
    pointsEarned: o.points_earned,
    recipient: o.recipient,
    phone: o.phone,
    zip: o.zip,
    addr1: o.addr1,
    addr2: o.addr2,
    memo: o.memo,
    payMethod: o.pay_method,
    pgMode: o.pg_mode,
    tid: o.tid,
    paidAt: o.paid_at,
    expiresAt: o.expires_at,
    trackingCompany: o.tracking_company,
    trackingNo: o.tracking_no,
    cancelReason: o.cancel_reason,
    shippedAt: o.shipped_at,
    deliveredAt: o.delivered_at,
    createdAt: o.created_at,
    items: items.map((i) => ({
      id: i.id,
      productId: i.product_id,
      name: i.name,
      color: i.color || '',
      size: i.size,
      price: i.price,
      qty: i.qty,
      image: i.image,
    })),
  };
}

export async function loadOrderItems(orderIds) {
  if (!orderIds.length) return new Map();
  const { rows } = await query('select * from order_items where order_id = any($1) order by id', [orderIds]);
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.order_id)) m.set(r.order_id, []);
    m.get(r.order_id).push(r);
  }
  return m;
}

// 결제창에 넘길 값 만들기
export const orderRef = (orderNo) => `${orderNo}.${hmac(config.sessionSecret, 'ref:' + orderNo).slice(0, 20)}`;
export function parseRef(ref) {
  if (typeof ref !== 'string') return null;
  const [no, sig] = ref.split('.');
  if (!no || !sig) return null;
  return orderRef(no) === ref ? no : null;
}

async function buildPayment(order, user, device) {
  const { rows: items } = await query('select name from order_items where order_id = $1 order by id', [order.id]);
  const goodName = items.length > 1 ? `${items[0].name} 외 ${items.length - 1}건` : items[0]?.name || 'INJESUSNAME';
  const buyer = { name: order.recipient, phone: order.phone, email: user.email || '' };
  const ref = orderRef(order.order_no);

  if (config.inicis.mode === 'mock') {
    if (!config.inicis.allowMock) throw httpError(503, '가짜 결제는 이 주소에서 사용할 수 없어요.');
    return { kind: 'mock', url: `/pay/mock/${order.order_no}` };
  }
  if (device === 'mobile') {
    return { kind: 'mobile', ...buildMobileParams({ order, goodName, buyer, ref }) };
  }
  return { kind: 'pc', ...buildPcParams({ order, goodName, buyer, ref }) };
}

// ---- 라우터 ----------------------------------------------------------------
export const ordersRouter = Router();
ordersRouter.use(requireUser);

ordersRouter.post(
  '/',
  wrap(async (req, res) => {
    const b = req.body || {};
    const rawItems = Array.isArray(b.items) ? b.items : [];
    if (!rawItems.length || rawItems.length > 30) throw httpError(400, '주문할 상품이 없어요.');

    const merged = new Map();
    for (const i of rawItems) {
      const variantId = int(i?.variantId, { min: 1, name: '옵션' });
      const qty = int(i?.qty, { min: 1, max: 20, name: '수량' });
      merged.set(variantId, Math.min(20, (merged.get(variantId) || 0) + qty));
    }
    const ship = {
      recipient: str(b.shipping?.recipient, { min: 1, max: 30, name: '받는 분 이름' }),
      phone: phone(b.shipping?.phone),
      zip: str(b.shipping?.zip, { max: 10, name: '우편번호' }),
      addr1: str(b.shipping?.addr1, { min: 1, max: 200, name: '주소' }),
      addr2: str(b.shipping?.addr2, { max: 200, name: '상세주소' }),
      memo: str(b.shipping?.memo, { max: 200, name: '배송 메모' }),
    };
    const payMethod = oneOf(b.payMethod || 'card', ['card', 'bank'], '결제 수단');
    const couponCode = typeof b.couponCode === 'string' ? b.couponCode.slice(0, 40) : '';
    const wantPoints = b.usePoints === undefined || b.usePoints === null || b.usePoints === '' ? 0 : int(b.usePoints, { min: 0, max: 99999999, name: '사용 포인트' });
    const device = b.device === 'mobile' ? 'mobile' : 'pc';

    const order = await tx(async (c) => {
      // 이 손님의 다른 결제 대기 주문은 닫아서 재고를 돌려놓습니다.
      const { rows: old } = await c.query(`select order_no from orders where user_id = $1 and status = 'pending'`, [req.user.id]);
      for (const o of old) await closePending(o.order_no, 'expired', '새 주문으로 대체되었어요.', c);

      const { rows: vs } = await c.query(
        `select v.id as variant_id, v.color, v.size, p.id as product_id, p.name, p.color as product_color, p.price, coalesce(nullif(p.back, ''), p.front) as thumb, p.is_active
           from product_variants v join products p on p.id = v.product_id
          where v.id = any($1)`,
        [[...merged.keys()]]
      );
      if (vs.length !== merged.size || vs.some((v) => !v.is_active)) throw httpError(409, '판매가 끝났거나 없는 상품이 담겨 있어요. 장바구니를 확인해 주세요.');

      const lines = vs.map((v) => ({ ...v, qty: merged.get(v.variant_id), variantId: v.variant_id, label: [v.name, v.color, v.size].filter(Boolean).join(' ') }));
      await reserve(c, lines);

      const settings = await getSettings(c);
      const itemsTotal = lines.reduce((a, l) => a + l.price * l.qty, 0);
      // 배송비는 할인 전 상품 금액 기준이에요
      const shippingFee = itemsTotal >= settings.free_shipping_over ? 0 : settings.shipping_fee;

      // 쿠폰
      let coupon = null;
      let couponDiscount = 0;
      if (couponCode.trim()) {
        const r = await checkCoupon(c, { code: couponCode, userId: req.user.id, itemsTotal, lock: true });
        coupon = r.coupon;
        couponDiscount = r.discount;
      }

      // 포인트 (같은 손님의 동시 주문이 잔액을 두 번 쓰지 못하게 손님 줄을 잠가요)
      let pointsUsed = 0;
      if (wantPoints > 0) {
        const ps = await pointSettings(c);
        if (!ps.enabled) throw httpError(400, '지금은 포인트를 쓸 수 없어요.');
        if (wantPoints < ps.minUse) throw httpError(400, `포인트는 ${Number(ps.minUse).toLocaleString('ko-KR')}P 이상부터 쓸 수 있어요.`);
        await c.query('select id from users where id = $1 for update', [req.user.id]);
        const bal = await balanceOf(c, req.user.id);
        if (wantPoints > bal) throw httpError(400, `포인트가 부족해요. (보유 ${bal.toLocaleString('ko-KR')}P)`);
        pointsUsed = Math.min(wantPoints, itemsTotal - couponDiscount);
      }

      const total = itemsTotal - couponDiscount - pointsUsed + shippingFee;
      if (total < 100) throw httpError(400, '할인 후 결제 금액은 100원 이상이어야 해요. 포인트 사용을 줄여 주세요.');
      if (total > 99999999) throw httpError(400, '결제 금액이 올바르지 않아요.');

      const { rows } = await c.query(
        `insert into orders(order_no, user_id, status, items_total, shipping_fee, total, recipient, phone, zip, addr1, addr2, memo,
                            pay_method, pg_mode, expires_at, coupon_id, coupon_name, coupon_discount, points_used)
         values ($1,$2,'pending',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, now() + ($14 || ' minutes')::interval, $15, $16, $17, $18)
         returning *`,
        [newOrderNo(), req.user.id, itemsTotal, shippingFee, total, ship.recipient, ship.phone, ship.zip, ship.addr1, ship.addr2, ship.memo, payMethod, config.inicis.mode, String(config.pendingMinutes),
         coupon?.id ?? null, coupon?.name ?? '', couponDiscount, pointsUsed]
      );
      const o = rows[0];
      if (coupon) await c.query('insert into coupon_uses(coupon_id, user_id, order_id, discount) values ($1,$2,$3,$4)', [coupon.id, req.user.id, o.id, couponDiscount]);
      if (pointsUsed) await addPoints(c, { userId: req.user.id, change: -pointsUsed, reason: 'use', memo: '주문 결제에 사용', orderNo: o.order_no });
      for (const l of lines) {
        await c.query(
          'insert into order_items(order_id, product_id, variant_id, name, color, size, price, qty, image) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
          [o.id, l.product_id, l.variant_id, l.name, l.color || l.product_color || '', l.size, l.price, l.qty, l.thumb || '']
        );
      }
      return o;
    });

    const payment = await buildPayment(order, req.user, device);
    res.status(201).json({ orderNo: order.order_no, total: order.total, payment });
  })
);

// 결제창을 닫았다가 다시 열고 싶을 때
ordersRouter.post(
  '/:orderNo/pay',
  wrap(async (req, res) => {
    const { rows } = await query(`select * from orders where order_no = $1 and user_id = $2`, [req.params.orderNo, req.user.id]);
    const o = rows[0];
    if (!o) throw httpError(404, '주문을 찾을 수 없어요.');
    if (o.status !== 'pending' || new Date(o.expires_at) < new Date()) throw httpError(409, '결제 시간이 지난 주문이에요. 장바구니에서 다시 주문해 주세요.');
    const payment = await buildPayment(o, req.user, req.body?.device === 'mobile' ? 'mobile' : 'pc');
    res.json({ orderNo: o.order_no, total: o.total, payment });
  })
);

ordersRouter.get(
  '/',
  wrap(async (req, res) => {
    const { rows } = await query(
      `select * from orders where user_id = $1 and status <> 'failed' order by created_at desc limit 50`,
      [req.user.id]
    );
    const items = await loadOrderItems(rows.map((r) => r.id));
    res.json({ orders: rows.map((o) => shapeOrder(o, items.get(o.id) || [])) });
  })
);

ordersRouter.get(
  '/:orderNo',
  wrap(async (req, res) => {
    const { rows } = await query('select * from orders where order_no = $1 and user_id = $2', [req.params.orderNo, req.user.id]);
    if (!rows[0]) throw httpError(404, '주문을 찾을 수 없어요.');
    const items = await loadOrderItems([rows[0].id]);
    res.json({ order: shapeOrder(rows[0], items.get(rows[0].id) || []) });
  })
);

// 결제 전(대기) 주문만 손님이 직접 취소 가능. 결제 후 취소/환불은 1:1 문의로.
ordersRouter.post(
  '/:orderNo/cancel',
  wrap(async (req, res) => {
    const { rows } = await query('select status from orders where order_no = $1 and user_id = $2', [req.params.orderNo, req.user.id]);
    if (!rows[0]) throw httpError(404, '주문을 찾을 수 없어요.');
    if (rows[0].status !== 'pending') throw httpError(409, '결제가 끝난 주문은 1:1 문의로 취소를 요청해 주세요.');
    await closePending(req.params.orderNo, 'cancelled', '손님이 결제 전에 취소했어요.');
    res.json({ ok: true });
  })
);
