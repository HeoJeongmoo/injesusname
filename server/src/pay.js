import express, { Router } from 'express';
import crypto from 'node:crypto';
import { config } from './config.js';
import { query } from './db.js';
import { requireUser } from './auth.js';
import {
  checkPcAuthUrl,
  checkPcNetCancelUrl,
  checkMobileReqUrl,
  approvePc,
  netCancelPc,
  approveMobile,
  netCancelMobile,
} from './inicis.js';
import { markPaid, closePending, parseRef, StockShortError } from './orders.js';
import { httpError, wrap, str, oneOf } from './util.js';

export const payRouter = Router();

const PAID = ['paid', 'preparing', 'shipping', 'delivered'];

// 이니시스 결제창은 iframe/팝업 안에서 우리 주소를 열 수 있어서, 결과 화면은 "맨 위 창"을 옮겨 줍니다.
function topRedirect(res, path) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const url = config.publicUrl + path;
  res
    .status(200)
    .set('Cache-Control', 'no-store')
    .set('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'`)
    .type('html')
    .send(
      `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
        `<meta http-equiv="refresh" content="1;url=${url.replace(/"/g, '%22')}"><title>이동 중</title></head>` +
        `<body style="font-family:sans-serif;text-align:center;padding:40px">잠시만 기다려 주세요…` +
        `<script nonce="${nonce}">var u=${JSON.stringify(url).replace(/</g, '\\u003c')};try{window.top.location.replace(u)}catch(e){location.replace(u)}</script>` +
        `</body></html>`
    );
}

const failPath = (orderNo, code, why) =>
  `/order/fail?no=${encodeURIComponent(orderNo || '')}&code=${encodeURIComponent(code || '')}&why=${encodeURIComponent(why || '')}`;
const donePath = (orderNo) => `/order/complete/${encodeURIComponent(orderNo)}`;

async function findOrder(orderNo) {
  if (typeof orderNo !== 'string' || !/^[A-Za-z0-9]{6,40}$/.test(orderNo)) return null;
  const { rows } = await query('select * from orders where order_no = $1', [orderNo]);
  return rows[0] || null;
}

const form = express.urlencoded({ extended: false, limit: '100kb' });

// 가짜 결제 모드에서는 결제사 콜백 주소를 아예 쓰지 않습니다.
payRouter.use(['/return', '/mobile/next'], (_req, res, next) =>
  config.inicis.mode === 'mock' ? topRedirect(res, failPath('', 'MOCK', '가짜 결제 모드에서는 이 주소를 쓰지 않아요.')) : next()
);

// ---- PC: 인증 결과 수신 (returnUrl) ---------------------------------------
payRouter.post(
  '/return',
  form,
  wrap(async (req, res) => {
    const b = req.body || {};
    const refNo = parseRef(b.merchantData);
    const orderNo = typeof b.orderNumber === 'string' ? b.orderNumber : refNo;
    const order = await findOrder(orderNo);
    if (!order) return topRedirect(res, failPath('', b.resultCode, '주문을 찾을 수 없어요.'));
    if (PAID.includes(order.status)) return topRedirect(res, donePath(order.order_no)); // 새로고침 등

    // 인증 실패/취소
    if (b.resultCode !== '0000') {
      if (refNo === order.order_no) await closePending(order.order_no, 'failed', `인증 실패 ${b.resultCode || ''}`);
      return topRedirect(res, failPath(order.order_no, b.resultCode, '결제가 취소되었거나 실패했어요.'));
    }

    const { mid } = config.inicis;
    let authUrl;
    let netCancelUrl;
    try {
      if (b.mid !== mid) throw new Error('상점 아이디가 다릅니다.');
      authUrl = checkPcAuthUrl(b.authUrl, b.idc_name).toString();
      netCancelUrl = checkPcNetCancelUrl(b.netCancelUrl, b.idc_name).toString();
      if (typeof b.authToken !== 'string' || b.authToken.length < 10 || b.authToken.length > 300) throw new Error('인증 토큰 오류');
    } catch (e) {
      console.error('[pay] return 검증 실패:', e.message);
      return topRedirect(res, failPath(order.order_no, 'VERIFY', '결제 정보를 확인할 수 없어요.'));
    }

    const cancel = async () => {
      try {
        const r = await netCancelPc({ netCancelUrl, authToken: b.authToken, mid });
        console.error('[pay] 망취소 결과:', r.resultCode, r.resultMsg);
      } catch (e) {
        console.error('[pay] 망취소 실패 (이니시스 상점관리자에서 확인 필요):', e.message);
      }
    };

    let ap;
    try {
      ap = await approvePc({ authUrl, authToken: b.authToken, mid });
    } catch (e) {
      console.error('[pay] 승인 요청 실패:', e.message);
      await cancel(); // 승인이 났는지 알 수 없으니 망취소로 정리
      await closePending(order.order_no, 'failed', '승인 요청 실패');
      return topRedirect(res, failPath(order.order_no, 'NET', '결제 승인 중 오류가 났어요. 결제되지 않았습니다.'));
    }

    if (ap.resultCode !== '0000') {
      await closePending(order.order_no, 'failed', `승인 실패 ${ap.resultCode}`);
      return topRedirect(res, failPath(order.order_no, ap.resultCode, '카드 승인에 실패했어요.'));
    }

    // 금액·주문번호 위변조 확인
    if (String(ap.MOID) !== order.order_no || Number(ap.TotPrice) !== order.total) {
      console.error('[pay] 금액/주문번호 불일치', { MOID: ap.MOID, TotPrice: ap.TotPrice, expect: order.total });
      await cancel();
      await closePending(order.order_no, 'failed', '금액 불일치');
      return topRedirect(res, failPath(order.order_no, 'AMOUNT', '결제 금액이 맞지 않아 취소했어요.'));
    }

    try {
      await markPaid(order.order_no, { tid: String(ap.tid || ''), payMethod: '' });
    } catch (e) {
      console.error('[pay] 주문 확정 실패 → 망취소:', e.message);
      await cancel();
      await closePending(order.order_no, 'failed', e instanceof StockShortError ? '재고 부족' : '주문 처리 오류');
      return topRedirect(
        res,
        failPath(order.order_no, 'STOCK', e instanceof StockShortError ? '그 사이 재고가 소진되어 결제를 취소했어요.' : '주문 처리 중 오류가 나서 결제를 취소했어요.')
      );
    }
    return topRedirect(res, donePath(order.order_no));
  })
);

// 결제창에서 X 를 눌렀을 때
payRouter.all('/close', form, (_req, res) => topRedirect(res, '/cart?pay=closed'));

// ---- 모바일: 인증 결과 수신 (P_NEXT_URL) -----------------------------------
payRouter.post(
  '/mobile/next',
  form,
  wrap(async (req, res) => {
    const b = req.body || {};
    const orderNo = parseRef(b.P_NOTI);
    const order = orderNo && (await findOrder(orderNo));
    if (!order) return topRedirect(res, failPath('', b.P_STATUS, '주문을 찾을 수 없어요.'));
    if (PAID.includes(order.status)) return topRedirect(res, donePath(order.order_no));

    if (b.P_STATUS !== '00') {
      await closePending(order.order_no, 'failed', `인증 실패 ${b.P_STATUS || ''}`);
      return topRedirect(res, failPath(order.order_no, b.P_STATUS, '결제가 취소되었거나 실패했어요.'));
    }

    let reqUrl;
    try {
      reqUrl = checkMobileReqUrl(b.P_REQ_URL, b.idc_name).toString();
      if (typeof b.P_TID !== 'string' || !/^[A-Za-z0-9_\-]{6,80}$/.test(b.P_TID)) throw new Error('TID 오류');
    } catch (e) {
      console.error('[pay] mobile 검증 실패:', e.message);
      return topRedirect(res, failPath(order.order_no, 'VERIFY', '결제 정보를 확인할 수 없어요.'));
    }

    const cancel = async (oid, amt) => {
      try {
        const r = await netCancelMobile({ reqUrl, tid: b.P_TID, amt, oid });
        console.error('[pay] 모바일 망취소 결과:', r.P_STATUS, r.P_RMESG1);
      } catch (e) {
        console.error('[pay] 모바일 망취소 실패 (이니시스 상점관리자에서 확인 필요):', e.message);
      }
    };

    let ap;
    try {
      ap = await approveMobile({ reqUrl, tid: b.P_TID });
    } catch (e) {
      console.error('[pay] 모바일 승인 요청 실패:', e.message);
      await cancel(order.order_no, order.total);
      await closePending(order.order_no, 'failed', '승인 요청 실패');
      return topRedirect(res, failPath(order.order_no, 'NET', '결제 승인 중 오류가 났어요. 결제되지 않았습니다.'));
    }
    if (ap.P_STATUS !== '00') {
      await closePending(order.order_no, 'failed', `승인 실패 ${ap.P_STATUS}`);
      return topRedirect(res, failPath(order.order_no, ap.P_STATUS, '카드 승인에 실패했어요.'));
    }
    if (String(ap.P_OID) !== order.order_no || Number(ap.P_AMT) !== order.total) {
      console.error('[pay] 모바일 금액/주문번호 불일치', { P_OID: ap.P_OID, P_AMT: ap.P_AMT, expect: order.total });
      await cancel(order.order_no, order.total);
      await closePending(order.order_no, 'failed', '금액 불일치');
      return topRedirect(res, failPath(order.order_no, 'AMOUNT', '결제 금액이 맞지 않아 취소했어요.'));
    }
    try {
      await markPaid(order.order_no, { tid: String(ap.P_TID || b.P_TID), payMethod: '' });
    } catch (e) {
      console.error('[pay] 모바일 주문 확정 실패 → 망취소:', e.message);
      await cancel(order.order_no, order.total);
      await closePending(order.order_no, 'failed', e instanceof StockShortError ? '재고 부족' : '주문 처리 오류');
      return topRedirect(res, failPath(order.order_no, 'STOCK', '재고가 소진되었거나 처리 중 오류가 나서 결제를 취소했어요.'));
    }
    return topRedirect(res, donePath(order.order_no));
  })
);

// ---- 가짜 결제 (INICIS_MODE=mock, localhost 에서만) -------------------------
payRouter.post(
  '/mock/complete',
  requireUser,
  wrap(async (req, res) => {
    if (config.inicis.mode !== 'mock' || !config.inicis.allowMock) throw httpError(404, '없는 주소입니다.');
    const orderNo = str(req.body?.orderNo, { min: 6, max: 40, name: '주문번호' });
    const result = oneOf(req.body?.result, ['success', 'fail'], '결과');
    const { rows } = await query('select * from orders where order_no = $1 and user_id = $2', [orderNo, req.user.id]);
    const order = rows[0];
    if (!order) throw httpError(404, '주문을 찾을 수 없어요.');
    if (result === 'fail') {
      await closePending(orderNo, 'failed', '테스트 결제 실패');
      return res.json({ redirect: failPath(orderNo, 'MOCK', '테스트 결제를 실패로 처리했어요.') });
    }
    try {
      await markPaid(orderNo, { tid: `MOCK-${Date.now()}`, payMethod: '' });
    } catch (e) {
      await closePending(orderNo, 'failed', '재고 부족');
      return res.json({ redirect: failPath(orderNo, 'STOCK', '그 사이 재고가 소진되었어요.') });
    }
    res.json({ redirect: donePath(orderNo) });
  })
);
