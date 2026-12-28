// 포인트 — 장부(point_ledger)에 더하고 빼는 줄을 쌓고, 잔액은 합계로 계산해요.
import { getSettings } from './db.js';

export const DEFAULT_POINTS = { enabled: true, rate: 1, reviewText: 300, reviewPhoto: 500, minUse: 1000 };
export const pointSettings = async (c) => ({ ...DEFAULT_POINTS, ...((await getSettings(c)).points || {}) });

export async function balanceOf(c, userId) {
  const { rows } = await c.query('select coalesce(sum(change), 0)::int as n from point_ledger where user_id = $1', [userId]);
  return rows[0].n;
}

export async function addPoints(c, { userId, change, reason, memo = '', orderNo = '', ref = '', by = '' }) {
  if (!change || !userId) return;
  await c.query(
    `insert into point_ledger(user_id, change, reason, memo, order_no, ref, created_by) values ($1,$2,$3,$4,$5,$6,$7)`,
    [userId, change, reason, String(memo).slice(0, 200), orderNo, ref, String(by).slice(0, 100)]
  );
}

// 결제 대기 주문이 실패·만료·취소되면: 사용한 포인트를 돌려줘요
export async function refundUsed(c, order, memo = '주문이 완료되지 않아 사용한 포인트를 돌려드렸어요') {
  if (!order?.points_used || !order.user_id) return;
  await addPoints(c, { userId: order.user_id, change: order.points_used, reason: 'refund', memo, orderNo: order.order_no });
}

// 배송완료된 주문: 결제금액(배송비 제외)의 적립률만큼 한 번만 적립
export async function grantDelivered(c, orderNos) {
  if (!orderNos.length) return 0;
  const ps = await pointSettings(c);
  if (!ps.enabled || !(Number(ps.rate) > 0)) return 0;
  const { rows } = await c.query(
    `select id, order_no, user_id, total, shipping_fee from orders
      where order_no = any($1) and status = 'delivered' and points_earned = 0 and user_id is not null for update`,
    [orderNos]
  );
  let n = 0;
  for (const o of rows) {
    const pts = Math.floor(((o.total - o.shipping_fee) * Number(ps.rate)) / 100);
    if (pts <= 0) continue;
    await addPoints(c, { userId: o.user_id, change: pts, reason: 'earn', memo: `구매 적립 ${ps.rate}%`, orderNo: o.order_no });
    await c.query('update orders set points_earned = $2 where id = $1', [o.id, pts]);
    n++;
  }
  return n;
}
