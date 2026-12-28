// 입출고 기록 — 재고 숫자가 바뀔 때마다 한 줄씩 남겨서, 나중에 "왜 이 수량이지?"를 추적할 수 있게 해요.
// (결제 대기 중 잠깐 잡아 두는 예약/해제는 기록하지 않고, 결제가 확정된 '판매'부터 남겨요)
export const MOVE_REASONS = ['inbound', 'sale', 'cancel', 'return', 'damage', 'adjust'];

export async function logMove(c, { variantId, change, reason, memo = '', orderNo = '', by = '' }) {
  if (!change) return;
  await c.query(
    `insert into stock_movements(variant_id, product_id, product_name, color, size, change, qty_after, reason, memo, order_no, created_by)
     select v.id, p.id, p.name, coalesce(nullif(p.color, ''), v.color), v.size, $2, v.stock, $3, $4, $5, $6
       from product_variants v join products p on p.id = v.product_id
      where v.id = $1`,
    [variantId, change, reason, String(memo).slice(0, 200), orderNo, String(by).slice(0, 100)]
  );
}

// 관리자 표시용 이름: 자체 가입이면 아이디, 소셜이면 이메일 또는 이름
export const actor = (u) => (u ? (u.provider === 'local' ? u.provider_id : u.email || u.name || `${u.provider}:${u.provider_id}`) : '');
