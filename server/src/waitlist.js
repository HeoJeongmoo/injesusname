import { Router } from 'express';
import { query } from './db.js';
import { checkEmail } from './localauth.js';
import { httpError, wrap, str } from './util.js';

// 드롭 오픈 알림 신청 (로그인 없이 이메일만)
export const waitlistRouter = Router();

waitlistRouter.post(
  '/',
  wrap(async (req, res) => {
    const email = checkEmail(req.body?.email);
    const source = str(req.body?.source, { max: 40, name: '출처' });
    if (req.body?.agree !== true) throw httpError(400, '소식 받기에 동의해 주세요.');
    await query(
      `insert into waitlist(email, source) values ($1, $2)
       on conflict (lower(email)) do nothing`,
      [email, source]
    );
    res.json({ ok: true });
  })
);
