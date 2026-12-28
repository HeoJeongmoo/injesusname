import { Router } from 'express';
import { query } from './db.js';
import { requireUser } from './auth.js';
import { httpError, wrap, str, int, oneOf } from './util.js';

export const INQUIRY_CATEGORIES = ['상품', '배송', '교환·환불', '결제', '기타'];

export const shapeInquiry = (r) => ({
  id: r.id,
  userName: r.user_name,
  productId: r.product_id,
  productName: r.product_name,
  orderNo: r.order_no,
  category: r.category,
  title: r.title,
  body: r.body,
  status: r.status,
  reply: r.reply,
  repliedAt: r.replied_at,
  createdAt: r.created_at,
});

export const inquiriesRouter = Router();
inquiriesRouter.use(requireUser);

// 로그인한 손님이 사이트에서 남기는 1:1 문의 → 관리자 화면 '문의함'에 쌓입니다.
inquiriesRouter.post(
  '/',
  wrap(async (req, res) => {
    const b = req.body || {};
    const category = oneOf(b.category || '기타', INQUIRY_CATEGORIES, '문의 종류');
    const title = str(b.title, { min: 2, max: 80, name: '제목' });
    const body = str(b.body, { min: 5, max: 3000, name: '내용' });

    let productId = null;
    let productName = '';
    if (b.productId !== undefined && b.productId !== null && b.productId !== '') {
      productId = int(b.productId, { min: 1, name: '상품' });
      const r = await query('select name from products where id = $1', [productId]);
      if (!r.rows[0]) productId = null;
      else productName = r.rows[0].name;
    }

    let orderNo = '';
    if (b.orderNo) {
      orderNo = str(b.orderNo, { max: 40, name: '주문번호' });
      const r = await query('select 1 from orders where order_no = $1 and user_id = $2', [orderNo, req.user.id]);
      if (!r.rowCount) throw httpError(400, '내 주문이 아닌 주문번호예요.');
    }

    const open = await query(`select count(*)::int as n from inquiries where user_id = $1 and created_at > now() - interval '1 day'`, [req.user.id]);
    if (open.rows[0].n >= 10) throw httpError(429, '하루에 남길 수 있는 문의 수를 넘었어요. 내일 다시 남겨 주세요.');

    const { rows } = await query(
      `insert into inquiries(user_id, user_name, product_id, product_name, order_no, category, title, body)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning *`,
      [req.user.id, req.user.name, productId, productName, orderNo, category, title, body]
    );
    res.status(201).json({ inquiry: shapeInquiry(rows[0]) });
  })
);

inquiriesRouter.get(
  '/',
  wrap(async (req, res) => {
    const { rows } = await query('select * from inquiries where user_id = $1 order by created_at desc limit 100', [req.user.id]);
    res.json({ inquiries: rows.map(shapeInquiry) });
  })
);
