import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config, assertConfig } from './config.js';
import { migrate, seedProducts, pool } from './db.js';
import { attachUser, authRouter, meRouter, syncAdmins, purgeSessions } from './auth.js';
import { shopRouter } from './shop.js';
import { ordersRouter, expireStaleOrders } from './orders.js';
import { payRouter } from './pay.js';
import { inquiriesRouter } from './inquiries.js';
import { reviewsRouter } from './reviews.js';
import { adminRouter } from './admin.js';
import { waitlistRouter } from './waitlist.js';
import { siteRouter, marketingAdminRouter } from './marketing.js';
import { HttpError } from './util.js';

assertConfig();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy); // nginx(+Caddy) 뒤에서 실행

app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-origin' } }));

// 다른 사이트에서 날아온 상태 변경 요청 차단 (결제사 콜백 /api/pay/* 는 예외)
const siteOrigin = new URL(config.publicUrl).origin;
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path.startsWith('/pay/return') || req.path.startsWith('/pay/close') || req.path.startsWith('/pay/mobile')) {
    return next();
  }
  const origin = req.get('origin');
  if (origin && origin !== siteOrigin) return res.status(403).json({ error: '허용되지 않은 요청입니다.' });
  next();
});

app.use(express.json({ limit: '1mb' }));

const limiter = (windowMin, max) =>
  rateLimit({ windowMs: windowMin * 60 * 1000, limit: max, standardHeaders: true, legacyHeaders: false, message: { error: '요청이 너무 많아요. 잠시 뒤 다시 시도해 주세요.' } });

app.get('/api/health', async (_req, res) => {
  await pool.query('select 1');
  res.json({ ok: true });
});

app.use('/api', limiter(5, 1200));
app.use('/api', attachUser);
app.use('/api/auth', limiter(15, 120), authRouter);
app.use('/api/me', meRouter);
app.use('/api/orders', limiter(60, 200), ordersRouter);
app.use('/api/pay', payRouter);
app.use('/api/inquiries', limiter(60, 60), inquiriesRouter);
app.use('/api/reviews/upload', limiter(60, 40)); // 후기 사진은 한 시간에 40장까지
app.use('/api/reviews', limiter(60, 240), reviewsRouter);
app.use('/api/waitlist', limiter(60, 20), waitlistRouter);
app.use('/api/admin', marketingAdminRouter);
app.use('/api/admin', adminRouter);
app.use('/api', limiter(15, 300), siteRouter);
app.use('/api', shopRouter);

app.use(
  '/uploads',
  express.static(config.uploadDir, {
    index: false,
    maxAge: '30d',
    immutable: true,
    dotfiles: 'ignore',
    setHeaders: (res) => res.setHeader('Content-Disposition', 'inline'),
  })
);

app.use('/api', (_req, res) => res.status(404).json({ error: '없는 주소입니다.' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, ...(err.extra || {}) });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: '요청 형식이 올바르지 않습니다.' });
  if (err?.type === 'entity.too.large') {
    const url = String(req.originalUrl || '');
    const isUpload = url.startsWith('/api/admin/upload');
    const isReviewUpload = url.startsWith('/api/reviews/upload');
    return res.status(413).json({ error: isReviewUpload ? '사진 한 장이 5MB를 넘어요. 크기를 줄여서 다시 올려 주세요.' : isUpload ? '사진 한 장이 8MB를 넘어요. 크기를 줄여서 다시 올려 주세요.' : '보내는 내용이 너무 큽니다.' });
  }
  console.error('[error]', err);
  res.status(500).json({ error: '서버에서 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.' });
});

async function waitForDb() {
  for (let i = 0; i < 30; i++) {
    try {
      await pool.query('select 1');
      return;
    } catch (e) {
      console.log(`[db] 연결 대기 중… (${e.code || e.message})`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  throw new Error('데이터베이스에 연결할 수 없습니다.');
}

await waitForDb();
await migrate();
await seedProducts();
await syncAdmins();
await expireStaleOrders();
setInterval(() => expireStaleOrders().catch((e) => console.error('[cron] 주문 만료 처리 실패', e)), 60 * 1000);
setInterval(() => purgeSessions().catch(() => {}), 6 * 3600 * 1000);

app.listen(config.port, () => {
  console.log(`[ijn] 서버 시작: ${config.publicUrl} (결제 모드: ${config.inicis.mode})`);
  if (config.inicis.mode === 'mock') {
    console.log('[ijn] ⚠️  가짜 결제 모드입니다. 실제 돈이 오가지 않아요. 서비스 오픈 전 INICIS_MODE 를 stage/prod 로 바꾸세요.');
  }
  if (config.devLogin) console.log('[ijn] 개발용 로그인이 켜져 있습니다 (localhost 에서만 동작).');
  if (!config.admins.length) console.log('[ijn] ADMIN_USERS 가 비어 있어요. 관리자 계정을 지정해야 관리자 화면에 들어갈 수 있습니다.');
});
