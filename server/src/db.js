import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import { logMove } from './stock.js';

const { Pool, types } = pg;
// count(*) 등 bigint 를 숫자로 받습니다.
types.setTypeParser(20, (v) => Number(v));

export const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });

export const query = (text, params) => pool.query(text, params);

export async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (e) {
    try {
      await client.query('rollback');
    } catch {
      /* ignore */
    }
    throw e;
  } finally {
    client.release();
  }
}

// 푸터에 보이는 사업자 정보의 "샘플" 값 — 관리자 > 설정에서 진짜 정보로 바꿔야 해요.
// (샘플 그대로 두면 관리자 대시보드에 경고가 떠요)
export const SAMPLE_SHOP = {
  name: 'INJESUSNAME',
  ceo: '김병주, 허정무',
  bizNo: '000-00-00000',
  mailOrderNo: '제0000-서울00-0000호',
  address: '서울특별시 00구 00로 00, 0층',
  privacyOfficer: '김병주',
  email: 'contact@injesusname.example',
  phone: '000-0000-0000',
  hours: '평일 11:00 – 17:00 / 토·일·공휴일 휴무',
};
// 대표자는 실제 값이라 샘플 경고에서 빼요
export const SAMPLE_REAL_KEYS = ['name', 'ceo'];

export async function migrate() {
  const dir = path.dirname(fileURLToPath(import.meta.url));
  const sql = fs.readFileSync(path.join(dir, '..', 'db', 'schema.sql'), 'utf8');
  await pool.query(sql);
  // 기본 설정 (이미 있으면 건드리지 않음)
  const defaults = {
    fee_rate: 3.5, // 관리자 계산 참고용 PG 수수료율(%) — 이니시스 계약서 값으로 수정하세요
    shipping_fee: 3000,
    free_shipping_over: 50000,
    shop: SAMPLE_SHOP,
    // 포인트: 구매 적립률(%), 후기 적립(글/사진), 한 번에 쓸 수 있는 최소 포인트
    points: { enabled: true, rate: 1, reviewText: 300, reviewPhoto: 500, minUse: 1000 },
  };
  for (const [key, value] of Object.entries(defaults)) {
    await pool.query('insert into settings(key, value) values ($1, $2) on conflict (key) do nothing', [
      key,
      JSON.stringify(value),
    ]);
  }
  // 예전에 만든 DB: 비어 있는 사업자 정보 칸만 샘플로 채워요. 딱 한 번만 하고,
  // 그 뒤에 일부러 비운 칸은 다시 채우지 않아요.
  const seeded = await pool.query("select 1 from settings where key = 'shop_sample_seeded'");
  if (!seeded.rowCount) {
    const cur = await pool.query("select value from settings where key = 'shop'");
    const shop = { ...(cur.rows[0]?.value || {}) };
    for (const [k, v] of Object.entries(SAMPLE_SHOP)) {
      const cur = String(shop[k] ?? '').trim();
      if (!cur) shop[k] = v;
    }
    await pool.query("insert into settings(key, value) values ('shop', $1) on conflict (key) do update set value = excluded.value", [JSON.stringify(shop)]);
    await pool.query("insert into settings(key, value) values ('shop_sample_seeded', 'true') on conflict (key) do nothing");
  }
}

export async function getSettings(client = pool) {
  const { rows } = await client.query('select key, value from settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

// 처음 켤 때 한 번만: 상품이 하나도 없으면 사이트에 있던 기본 상품을 넣어요. (사이즈 S·M·L·XL, 재고 각 10개)
// 관리자 화면에서 고치거나 지워도 다시 넣지 않아요. 끄려면 .env 에 SEED_PRODUCTS=false
export async function seedProducts() {
  if (!config.seedProducts) return;
  const done = await pool.query("select 1 from settings where key = 'products_seeded'");
  if (done.rowCount) return;
  const has = await pool.query('select 1 from products limit 1');
  if (!has.rowCount) {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const list = JSON.parse(fs.readFileSync(path.join(dir, '..', 'db', 'seed-products.json'), 'utf8'));
    const client = await pool.connect();
    try {
      await client.query('begin');
      for (const p of list) {
        const { rows } = await client.query(
          `insert into products(name, color, category, price, tag, front, back, detail, sort)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
          [p.name, p.color, p.category, p.price, p.tag, p.front, p.back, p.detail, p.sort]
        );
        for (const [i, size] of ['S', 'M', 'L', 'XL'].entries()) {
          const v = await client.query('insert into product_variants(product_id, size, stock, sort) values ($1,$2,10,$3) returning id', [rows[0].id, size, i]);
          await logMove(client, { variantId: v.rows[0].id, change: 10, reason: 'inbound', memo: '기본 상품 데이터', by: 'system' });
        }
      }
      await client.query('commit');
      console.log(`[seed] 기본 상품 ${list.length}개를 넣었어요. (재고는 사이즈별 10개 — 관리자 > 재고에서 실제 수량으로 맞춰 주세요)`);
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally {
      client.release();
    }
  }
  await pool.query("insert into settings(key, value) values ('products_seeded', 'true') on conflict (key) do nothing");
}
