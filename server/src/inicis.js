// KG이니시스 표준결제(PC) / 모바일 결제 연동 모듈
// 근거: https://manual.inicis.com/pay/stdpay_pc.html (표준결제 PC·모바일 매뉴얼)
//  - PC signature    = SHA256("oid=…&price=…&timestamp=…")
//  - PC verification = SHA256("oid=…&price=…&signKey=…&timestamp=…")
//  - PC mKey         = SHA256(signKey)
//  - 승인 signature    = SHA256("authToken=…&timestamp=…")
//  - 승인 verification = SHA256("authToken=…&signKey=…&timestamp=…")
//  - 모바일 P_CHKFAKE = BASE64(SHA512(P_AMT + P_OID + P_TIMESTAMP + HashKey))
// 해시 문자열이 이니시스 공식 샘플과 한 글자라도 다르면 결제가 거절됩니다. 문자열을 만드는 곳은 이 파일뿐입니다.
import crypto from 'node:crypto';
import { config } from './config.js';
import { pgSafe } from './util.js';

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const hashes = {
  signature: ({ oid, price, timestamp }) => sha256(`oid=${oid}&price=${price}&timestamp=${timestamp}`),
  verification: ({ oid, price, signKey, timestamp }) =>
    sha256(`oid=${oid}&price=${price}&signKey=${signKey}&timestamp=${timestamp}`),
  mKey: (signKey) => sha256(signKey),
  authSignature: ({ authToken, timestamp }) => sha256(`authToken=${authToken}&timestamp=${timestamp}`),
  authVerification: ({ authToken, signKey, timestamp }) =>
    sha256(`authToken=${authToken}&signKey=${signKey}&timestamp=${timestamp}`),
  mobileChkFake: ({ amt, oid, timestamp, hashKey }) =>
    crypto.createHash('sha512').update(`${amt}${oid}${timestamp}${hashKey}`).digest('base64'),
};

const stage = () => config.inicis.mode === 'stage';

// 결제 완료 후 받는 승인 주소가 진짜 이니시스 서버인지 확인합니다. (가짜 결제완료 요청 방지)
const PC_HOSTS = { fc: 'fcstdpay.inicis.com', ks: 'ksstdpay.inicis.com', stg: 'stgstdpay.inicis.com' };
const MO_HOSTS = { fc: 'fcmobile.inicis.com', ks: 'ksmobile.inicis.com', stg: 'stgmobile.inicis.com' };

function checkUrl(raw, hosts, idc, { pathStarts }) {
  let u;
  try {
    u = new URL(String(raw));
  } catch {
    throw new Error('이니시스 주소 형식 오류');
  }
  const allowed = stage() ? [hosts.stg] : [hosts.fc, hosts.ks];
  if (u.protocol !== 'https:' || u.port || u.username || !allowed.includes(u.hostname)) {
    throw new Error(`허용되지 않은 이니시스 주소: ${u.hostname}`);
  }
  if (idc && hosts[idc] && hosts[idc] !== u.hostname) throw new Error('idc_name 과 승인 주소가 맞지 않습니다.');
  if (!u.pathname.startsWith(pathStarts)) throw new Error('이니시스 주소 경로 오류');
  return u;
}
export const checkPcAuthUrl = (url, idc) => checkUrl(url, PC_HOSTS, idc, { pathStarts: '/api/' });
export const checkPcNetCancelUrl = (url, idc) => checkUrl(url, PC_HOSTS, idc, { pathStarts: '/api/' });
export const checkMobileReqUrl = (url, idc) => checkUrl(url, MO_HOSTS, idc, { pathStarts: '/smart/' });

export const pcScriptUrl = () =>
  stage() ? 'https://stgstdpay.inicis.com/stdjs/INIStdPay.js' : 'https://stdpay.inicis.com/stdjs/INIStdPay.js';

// 결제창을 띄우는 데 필요한 값 (PC)
export function buildPcParams({ order, goodName, buyer, ref }) {
  const { mid, signKey } = config.inicis;
  const timestamp = String(Date.now());
  const price = String(order.total);
  const oid = order.order_no;
  return {
    scriptUrl: pcScriptUrl(),
    fields: {
      version: '1.0',
      gopaymethod: order.pay_method === 'bank' ? 'DirectBank' : 'Card',
      mid,
      oid,
      price,
      timestamp,
      use_chkfake: 'Y',
      signature: hashes.signature({ oid, price, timestamp }),
      verification: hashes.verification({ oid, price, signKey, timestamp }),
      mKey: hashes.mKey(signKey),
      currency: 'WON',
      goodname: pgSafe(goodName, 40) || 'INJESUSNAME',
      buyername: pgSafe(buyer.name, 30) || '고객',
      buyertel: buyer.phone,
      buyeremail: buyer.email || 'noreply@example.com',
      returnUrl: `${config.publicUrl}/api/pay/return`,
      closeUrl: `${config.publicUrl}/api/pay/close`,
      acceptmethod: 'centerCd(Y)',
      merchantData: ref,
    },
  };
}

// 모바일 결제창 (form POST → https://mobile.inicis.com/smart/payment/)
export function buildMobileParams({ order, goodName, buyer, ref }) {
  const { mid, mobileHashKey } = config.inicis;
  const timestamp = String(Date.now());
  const amt = String(order.total);
  return {
    action: stage() ? 'https://stgmobile.inicis.com/smart/payment/' : 'https://mobile.inicis.com/smart/payment/',
    acceptCharset: 'euc-kr',
    fields: {
      P_INI_PAYMENT: order.pay_method === 'bank' ? 'BANK' : 'CARD',
      P_MID: mid,
      P_OID: order.order_no,
      P_AMT: amt,
      P_GOODS: pgSafe(goodName, 80) || 'INJESUSNAME',
      P_UNAME: pgSafe(buyer.name, 30) || '고객',
      P_MOBILE: buyer.phone,
      P_EMAIL: buyer.email || '',
      P_NEXT_URL: `${config.publicUrl}/api/pay/mobile/next`,
      P_NOTI: ref,
      P_TIMESTAMP: timestamp,
      P_CHKFAKE: hashes.mobileChkFake({ amt, oid: order.order_no, timestamp, hashKey: mobileHashKey }),
      P_RESERVED: 'centerCd=Y&amt_hash=Y',
    },
  };
}

async function postForm(url, fields, { eucKr = false } = {}) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });
  const buf = Buffer.from(await r.arrayBuffer());
  const text = new TextDecoder(eucKr ? 'euc-kr' : 'utf-8').decode(buf);
  return { status: r.status, text };
}

// PC 승인 요청 → 이니시스 응답(JSON)
export async function approvePc({ authUrl, authToken, mid }) {
  const timestamp = String(Date.now());
  const { signKey } = config.inicis;
  const { status, text } = await postForm(authUrl, {
    mid,
    authToken,
    timestamp,
    signature: hashes.authSignature({ authToken, timestamp }),
    verification: hashes.authVerification({ authToken, signKey, timestamp }),
    charset: 'UTF-8',
    format: 'JSON',
  });
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`이니시스 승인 응답을 읽을 수 없습니다 (HTTP ${status})`);
  }
  return json;
}

// PC 망취소: 승인은 났는데 우리 쪽 처리에 실패했을 때만 사용 (일반 취소 아님)
export async function netCancelPc({ netCancelUrl, authToken, mid }) {
  const timestamp = String(Date.now());
  const { signKey } = config.inicis;
  const { text } = await postForm(netCancelUrl, {
    mid,
    authToken,
    timestamp,
    signature: hashes.authSignature({ authToken, timestamp }),
    verification: hashes.authVerification({ authToken, signKey, timestamp }),
    charset: 'UTF-8',
    format: 'JSON',
  });
  try {
    return JSON.parse(text);
  } catch {
    return { resultCode: 'parse-error', resultMsg: text.slice(0, 200) };
  }
}

// 모바일 승인 요청 (응답은 key=value&… 형식, EUC-KR)
export async function approveMobile({ reqUrl, tid }) {
  const { text } = await postForm(reqUrl, { P_MID: config.inicis.mid, P_TID: tid }, { eucKr: true });
  return Object.fromEntries(new URLSearchParams(text));
}

export async function netCancelMobile({ reqUrl, tid, amt, oid }) {
  const u = new URL(reqUrl);
  const timestamp = String(Date.now());
  const { mid, mobileHashKey } = config.inicis;
  const { text } = await postForm(
    `${u.origin}/smart/payNetCancel.ini`,
    {
      P_TID: tid,
      P_MID: mid,
      P_AMT: String(amt),
      P_OID: oid,
      P_TIMESTAMP: timestamp,
      P_CHKFAKE: hashes.mobileChkFake({ amt: String(amt), oid, timestamp, hashKey: mobileHashKey }),
    },
    { eucKr: true }
  );
  return Object.fromEntries(new URLSearchParams(text));
}
