-- INJESUSNAME 쇼핑몰 스키마 (에덴 쇼핑몰과 같은 구조) (여러 번 실행해도 안전합니다)

create table if not exists users (
  id            serial primary key,
  provider      text not null check (provider in ('google','kakao','dev','local')),
  provider_id   text not null,
  email         text,
  name          text not null default '',
  phone         text not null default '',
  is_admin      boolean not null default false,
  created_at    timestamptz not null default now(),
  last_login_at timestamptz not null default now(),
  unique (provider, provider_id)
);

-- 자체 회원가입(아이디/비밀번호) 지원: 이미 만들어진 DB 도 자동으로 맞춰 줍니다.
--   provider='local' 이면 provider_id 가 로그인 아이디(소문자), email 은 비밀번호 재설정 메일 주소입니다.
alter table users add column if not exists password_hash text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'users_provider_check' and pg_get_constraintdef(oid) like '%local%') then
    alter table users drop constraint if exists users_provider_check;
    alter table users add constraint users_provider_check check (provider in ('google','kakao','dev','local'));
  end if;
end $$;
create unique index if not exists users_local_email_uniq on users (lower(email)) where provider = 'local';

create table if not exists password_resets (
  token_hash text primary key,                  -- 메일로 보낸 토큰의 sha256 (원문은 저장하지 않음)
  user_id    int not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists password_resets_user_idx on password_resets(user_id);

create table if not exists sessions (
  id         text primary key,                 -- 쿠키 토큰의 sha256
  user_id    int not null references users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists sessions_user_idx on sessions(user_id);

create table if not exists settings (
  key   text primary key,
  value jsonb not null
);

create table if not exists products (
  id          serial primary key,
  name        text not null,
  color       text not null default '',               -- 컬러웨이 이름 (예: Charcoal) — 같은 디자인도 색마다 상품을 따로 만들어요
  category    text not null default 'unisex' check (category in ('men','women','unisex')),
  price       int  not null check (price >= 0),       -- 판매가 (고객이 내는 금액)
  list_price  int  check (list_price is null or list_price >= 0), -- 정가 (할인율 표시용, 선택)
  tag         text not null default '',               -- 카드 위 작은 라벨 (NEW, DROP 001 …)
  front       text not null default '',               -- 앞면 이미지
  back        text not null default '',               -- 뒷면 이미지 (있으면 목록 카드에 먼저 보여요)
  summary     text not null default '',               -- 한 줄 설명
  detail      text not null default '',               -- 상세 설명 (여러 줄)
  detail_images jsonb not null default '[]'::jsonb,   -- 상세 설명 아래에 붙는 이미지
  sort        int  not null default 0,                -- 진열 순서 (작을수록 앞)
  is_active   boolean not null default true,          -- false면 매장에서 숨김
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists products_cat_idx on products(category) where is_active;

create table if not exists product_variants (
  id         serial primary key,
  product_id int not null references products(id) on delete cascade,
  color      text not null default '',   -- 색상 옵션 (색상 구분이 없는 상품은 빈 칸)
  size       text not null,
  stock      int  not null default 0 check (stock >= 0),
  sort       int  not null default 0
);
-- 예전 DB(사이즈만 있던 때)도 이어서 쓸 수 있게: 색상 칸을 더하고, 유일 조건을 (상품, 색상, 사이즈)로 바꿔요.
alter table product_variants add column if not exists color text not null default '';
alter table product_variants drop constraint if exists product_variants_product_id_size_key;
create unique index if not exists product_variants_uniq on product_variants(product_id, color, size);

create table if not exists orders (
  id               serial primary key,
  order_no         text not null unique,
  user_id          int references users(id) on delete set null,
  status           text not null default 'pending'
                   check (status in ('pending','paid','preparing','shipping','delivered','cancelled','failed','expired')),
  items_total      int not null,
  shipping_fee     int not null default 0,
  total            int not null,
  recipient        text not null,
  phone            text not null,
  zip              text not null default '',
  addr1            text not null,
  addr2            text not null default '',
  memo             text not null default '',
  pay_method       text not null default '',
  pg_mode          text not null default '',
  tid              text,
  paid_at          timestamptz,
  expires_at       timestamptz,
  tracking_company text not null default '',
  tracking_no      text not null default '',
  cancel_reason    text not null default '',
  admin_memo       text not null default '',          -- 관리자만 보는 메모 (CS 내용 등)
  shipped_at       timestamptz,
  delivered_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists orders_user_idx on orders(user_id, created_at desc);
create index if not exists orders_status_idx on orders(status, created_at desc);

create table if not exists order_items (
  id         serial primary key,
  order_id   int not null references orders(id) on delete cascade,
  product_id int references products(id) on delete set null,
  variant_id int references product_variants(id) on delete set null,
  name       text not null,
  color      text not null default '',
  size       text not null,
  price      int  not null,      -- 주문 당시 판매가
  qty        int  not null check (qty > 0),
  image      text not null default ''
);
alter table order_items add column if not exists color text not null default '';
create index if not exists order_items_order_idx on order_items(order_id);
create index if not exists order_items_product_idx on order_items(product_id);

create table if not exists inquiries (
  id          serial primary key,
  user_id     int references users(id) on delete set null,
  user_name   text not null default '',
  product_id  int references products(id) on delete set null,
  product_name text not null default '',
  order_no    text not null default '',
  category    text not null default '기타',
  title       text not null,
  body        text not null,
  status      text not null default 'open' check (status in ('open','answered','closed')),
  reply       text not null default '',
  replied_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists inquiries_status_idx on inquiries(status, created_at desc);
create index if not exists inquiries_user_idx on inquiries(user_id, created_at desc);

-- 상품 후기 (주문 상품 1건당 후기 1개, 배송완료 된 주문만 작성 가능)
--   status: 'visible' 매장에 보임 / 'hidden' 관리자가 숨김 (삭제하지 않고 숨길 수 있게)
--   포인트 제도를 넣게 되면 별도 장부 테이블에서 review_id 를 참조해 적립/회수하면 됩니다. (지금은 만들지 않음)
create table if not exists reviews (
  id            serial primary key,
  product_id    int not null references products(id) on delete cascade,
  user_id       int references users(id) on delete set null,
  order_item_id int references order_items(id) on delete set null,
  user_name     text not null default '',
  size          text not null default '',           -- 산 사이즈 (주문 당시)
  rating        int  not null check (rating between 1 and 5),
  fit           text not null default '' check (fit in ('','small','normal','large')),
  body          text not null,
  photos        jsonb not null default '[]'::jsonb, -- 업로드된 사진 주소 (최대 3장)
  status        text not null default 'visible' check (status in ('visible','hidden')),
  reply         text not null default '',           -- 가게 답글
  replied_at    timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists reviews_order_item_uniq on reviews(order_item_id) where order_item_id is not null;
create index if not exists reviews_product_idx on reviews(product_id, created_at desc) where status = 'visible';
create index if not exists reviews_user_idx on reviews(user_id, created_at desc);
create index if not exists reviews_new_idx on reviews(created_at desc);

-- 입출고 기록 (재고가 바뀔 때마다 한 줄씩 쌓여요)
--   reason: inbound 입고 / sale 판매 / cancel 취소 복원 / return 반품 입고 / damage 불량·분실 / adjust 실사·수정
create table if not exists stock_movements (
  id           serial primary key,
  variant_id   int references product_variants(id) on delete set null,
  product_id   int references products(id) on delete set null,
  product_name text not null default '',
  color        text not null default '',
  size         text not null default '',
  change       int  not null,
  qty_after    int  not null,
  reason       text not null check (reason in ('inbound','sale','cancel','return','damage','adjust')),
  memo         text not null default '',
  order_no     text not null default '',
  created_by   text not null default '',
  created_at   timestamptz not null default now()
);
create index if not exists stock_movements_idx on stock_movements(created_at desc);
create index if not exists stock_movements_product_idx on stock_movements(product_id, created_at desc);

-- 드롭 오픈 알림 신청 (이메일)
create table if not exists waitlist (
  id         serial primary key,
  email      text not null,
  source     text not null default '',
  created_at timestamptz not null default now()
);
create unique index if not exists waitlist_email_uniq on waitlist(lower(email));

-- ============================================================
-- 마케팅·사이트 꾸미기: 쿠폰 · 포인트 · 공지 · 이벤트 · 띠배너 · 팝업
-- ============================================================

-- 주문에 쿠폰 할인·포인트 사용/적립 기록
alter table orders add column if not exists coupon_id       int;
alter table orders add column if not exists coupon_name     text not null default '';
alter table orders add column if not exists coupon_discount int  not null default 0;
alter table orders add column if not exists points_used     int  not null default 0;
alter table orders add column if not exists points_earned   int  not null default 0;

-- 쿠폰 (손님이 코드를 입력해서 써요)
create table if not exists coupons (
  id           serial primary key,
  code         text not null,                         -- 대문자로 저장 (예: WELCOME10)
  name         text not null,                         -- 손님에게 보이는 이름
  kind         text not null check (kind in ('percent','amount')),
  value        int  not null check (value > 0),       -- percent: 1~90 (%) / amount: 원
  min_order    int  not null default 0,               -- 상품 금액이 이 이상일 때만
  max_discount int,                                   -- percent 쿠폰의 최대 할인 금액 (선택)
  starts_at    timestamptz,
  ends_at      timestamptz,
  usage_limit  int,                                   -- 전체 사용 가능 횟수 (비우면 무제한)
  per_user     int  not null default 1,               -- 한 사람이 쓸 수 있는 횟수
  active       boolean not null default true,
  created_at   timestamptz not null default now()
);
create unique index if not exists coupons_code_uniq on coupons(upper(code));

-- 쿠폰 사용 기록 (주문이 실패·만료·취소되면 자동으로 '안 쓴 것'으로 쳐요)
create table if not exists coupon_uses (
  id         serial primary key,
  coupon_id  int not null references coupons(id) on delete cascade,
  user_id    int references users(id) on delete set null,
  order_id   int not null references orders(id) on delete cascade,
  discount   int not null,
  created_at timestamptz not null default now()
);
create index if not exists coupon_uses_coupon_idx on coupon_uses(coupon_id);
create index if not exists coupon_uses_user_idx on coupon_uses(user_id);

-- 포인트 장부 (잔액 = 합계)
--   reason: earn 구매 적립 / use 결제 사용 / refund 사용 취소 환급 / revoke 적립 회수 / review 후기 적립 / admin 관리자 지급·차감
create table if not exists point_ledger (
  id         serial primary key,
  user_id    int not null references users(id) on delete cascade,
  change     int not null,
  reason     text not null check (reason in ('earn','use','refund','revoke','review','admin')),
  memo       text not null default '',
  order_no   text not null default '',
  ref        text not null default '',                -- 예: review:12 (후기 삭제 때 회수용)
  created_by text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists point_ledger_user_idx on point_ledger(user_id, created_at desc);

-- 공지사항
create table if not exists notices (
  id         serial primary key,
  title      text not null,
  body       text not null default '',
  pinned     boolean not null default false,
  published  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 이벤트
create table if not exists events (
  id         serial primary key,
  title      text not null,
  summary    text not null default '',
  body       text not null default '',
  image      text not null default '',
  link       text not null default '',                -- 눌렀을 때 이동할 주소 (선택, 예: /product/3)
  starts_at  timestamptz,
  ends_at    timestamptz,
  published  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 사이트 맨 위 띠배너
create table if not exists banners (
  id         serial primary key,
  text       text not null,
  link       text not null default '',
  tone       text not null default 'signal' check (tone in ('signal','bone','ink')),
  sort       int  not null default 0,
  starts_at  timestamptz,
  ends_at    timestamptz,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- 팝업
create table if not exists popups (
  id         serial primary key,
  title      text not null,
  body       text not null default '',
  image      text not null default '',
  link       text not null default '',
  pages      text not null default 'home' check (pages in ('home','all')),
  sort       int  not null default 0,
  starts_at  timestamptz,
  ends_at    timestamptz,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
