import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, extra) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
export const httpError = (status, message, extra) => new HttpError(status, message, extra);

// async 라우트 에러를 express 에러 핸들러로 넘겨줍니다.
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export const hmac = (secret, s) => crypto.createHmac('sha256', secret).update(s).digest('hex');
export const safeEqual = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

// ---- 입력 검증 도우미 ------------------------------------------------------
export function str(v, { min = 0, max = 200, name = '값', trim = true } = {}) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw httpError(400, `${name} 형식이 올바르지 않습니다.`);
  const s = trim ? v.trim() : v;
  if (s.length < min) throw httpError(400, `${name}을(를) 입력해 주세요.`);
  if (s.length > max) throw httpError(400, `${name}이(가) 너무 깁니다. (최대 ${max}자)`);
  return s;
}

export function int(v, { min = 0, max = 100000000, name = '숫자' } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isInteger(n) || n < min || n > max) {
    throw httpError(400, `${name}은(는) ${min} 이상 ${max} 이하의 정수여야 합니다.`);
  }
  return n;
}

export function oneOf(v, allowed, name = '값') {
  if (!allowed.includes(v)) throw httpError(400, `${name}이(가) 올바르지 않습니다.`);
  return v;
}

export function phone(v) {
  const s = str(v, { min: 1, max: 20, name: '연락처' }).replace(/[^0-9+]/g, '');
  if (s.length < 9 || s.length > 15) throw httpError(400, '연락처를 확인해 주세요.');
  return s;
}

// 업로드된 이미지 URL만 허용 (외부 주소 삽입 방지)
export function imageUrls(v, name = '이미지') {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > 20) throw httpError(400, `${name} 목록이 올바르지 않습니다.`);
  return v.map((u) => {
    if (typeof u !== 'string' || !/^\/uploads\/[A-Za-z0-9_-]+\.(jpg|png|webp|gif)$/.test(u)) {
      throw httpError(400, `${name} 주소가 올바르지 않습니다.`);
    }
    return u;
  });
}

// 상품 사진 한 장: 업로드한 사진(/uploads/…) 또는 사이트에 들어 있는 기본 상품 사진(/images/products/…)
export function productImage(v, name = '이미지') {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || !/^\/(uploads\/[A-Za-z0-9_-]+|images\/products\/[A-Za-z0-9_\/-]+)\.(jpg|jpeg|png|webp|gif)$/.test(v) || v.includes('..')) {
    throw httpError(400, `${name} 주소가 올바르지 않습니다.`);
  }
  return v;
}

// 이니시스 결제창에 넘길 문자열(상품명/이름)에서 문제 되는 문자를 걷어냅니다.
export function pgSafe(s, max) {
  const t = String(s)
    .replace(/[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ \-_.,()\[\]/+]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return Buffer.byteLength(t) <= max ? t : [...t].reduce((acc, ch) => (Buffer.byteLength(acc + ch) <= max ? acc + ch : acc), '');
}

export function newOrderNo() {
  const d = new Date(Date.now() + 9 * 3600 * 1000); // KST
  const p = (n, l = 2) => String(n).padStart(l, '0');
  const stamp = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  return `IJN${stamp}${crypto.randomInt(1000, 10000)}`; // 21자
}

export const won = (n) => `${Number(n).toLocaleString('ko-KR')}원`;
