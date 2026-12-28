// 쿠폰 — 코드 검사와 할인 금액 계산. 사용 기록은 주문과 묶여 있어서,
// 주문이 실패·만료·취소되면 따로 되돌리지 않아도 '안 쓴 쿠폰'으로 쳐요.
import { httpError } from './util.js';

const LIVE = `('pending','paid','preparing','shipping','delivered')`;
export const normCode = (v) => String(v || '').trim().toUpperCase().replace(/\s+/g, '');

export function discountOf(cp, itemsTotal) {
  let d = cp.kind === 'percent' ? Math.floor((itemsTotal * cp.value) / 100 / 10) * 10 : cp.value;
  if (cp.kind === 'percent' && cp.max_discount) d = Math.min(d, cp.max_discount);
  return Math.max(0, Math.min(d, itemsTotal));
}

/** 쿠폰을 쓸 수 있는지 검사하고 할인 금액을 돌려줘요. lock=true 면 주문 만드는 중(동시 사용 방지) */
export async function checkCoupon(c, { code, userId, itemsTotal, lock = false }) {
  const k = normCode(code);
  if (!k) throw httpError(400, '쿠폰 코드를 입력해 주세요.');
  const { rows } = await c.query(`select * from coupons where upper(code) = $1 ${lock ? 'for update' : ''}`, [k]);
  const cp = rows[0];
  if (!cp || !cp.active) throw httpError(400, '사용할 수 없는 쿠폰 코드예요.');
  const now = Date.now();
  if (cp.starts_at && new Date(cp.starts_at).getTime() > now) throw httpError(400, '아직 사용 기간이 아닌 쿠폰이에요.');
  if (cp.ends_at && new Date(cp.ends_at).getTime() < now) throw httpError(400, '사용 기간이 끝난 쿠폰이에요.');
  if (itemsTotal < cp.min_order) throw httpError(400, `상품 금액이 ${cp.min_order.toLocaleString('ko-KR')}원 이상일 때 쓸 수 있는 쿠폰이에요.`);
  if (cp.usage_limit) {
    const u = await c.query(`select count(*)::int as n from coupon_uses cu join orders o on o.id = cu.order_id where cu.coupon_id = $1 and o.status in ${LIVE}`, [cp.id]);
    if (u.rows[0].n >= cp.usage_limit) throw httpError(400, '선착순 수량이 모두 사용된 쿠폰이에요.');
  }
  if (userId && cp.per_user > 0) {
    const u = await c.query(
      `select count(*)::int as n from coupon_uses cu join orders o on o.id = cu.order_id
        where cu.coupon_id = $1 and cu.user_id = $2 and o.status in ${LIVE}`,
      [cp.id, userId]
    );
    if (u.rows[0].n >= cp.per_user) throw httpError(400, '이미 사용한 쿠폰이에요.');
  }
  const discount = discountOf(cp, itemsTotal);
  if (discount <= 0) throw httpError(400, '할인되는 금액이 없어요.');
  return { coupon: cp, discount };
}

export const shapeCoupon = (r, used = 0) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  kind: r.kind,
  value: r.value,
  minOrder: r.min_order,
  maxDiscount: r.max_discount,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  usageLimit: r.usage_limit,
  perUser: r.per_user,
  active: r.active,
  used,
  createdAt: r.created_at,
});
