// 환경변수를 한 곳에서 읽습니다. (.env → docker-compose → 여기)
const env = process.env;

const list = (v) => (v || '').split(',').map((s) => s.trim()).filter(Boolean);

const publicUrl = (env.PUBLIC_URL || 'http://localhost:8080').replace(/\/+$/, '');
const publicHost = new URL(publicUrl).hostname;
export const isLocal = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(publicHost);

export const config = {
  port: Number(env.PORT || 3000),
  nodeEnv: env.NODE_ENV || 'development',
  publicUrl,
  isLocal,
  databaseUrl: env.DATABASE_URL || 'postgres://ijn:ijn@localhost:5432/ijn',
  sessionSecret: env.SESSION_SECRET || '',
  cookieSecure: env.COOKIE_SECURE ? env.COOKIE_SECURE === 'true' : publicUrl.startsWith('https://'),
  uploadDir: env.UPLOAD_DIR || '/data/uploads',

  admins: list(env.ADMIN_USERS || env.ADMIN_EMAILS),

  google: { id: env.GOOGLE_CLIENT_ID || '', secret: env.GOOGLE_CLIENT_SECRET || '' },
  kakao: {
    id: env.KAKAO_REST_API_KEY || '',
    secret: env.KAKAO_CLIENT_SECRET || '',
    requestEmail: env.KAKAO_REQUEST_EMAIL === 'true',
  },
  // 로컬(localhost)에서만 켜지는 개발용 로그인 (구글/카카오 키 없이 화면 확인용)
  devLogin: isLocal && env.DEV_LOGIN !== 'false',

  inicis: {
    // mock: 가짜 결제창(로컬 테스트용) / stage: 이니시스 테스트 서버 / prod: 실서비스
    mode: (env.INICIS_MODE || 'mock').toLowerCase(),
    mid: env.INICIS_MID || '',
    signKey: env.INICIS_SIGNKEY || '',
    mobileHashKey: env.INICIS_MOBILE_HASHKEY || '',
    allowMock: isLocal || env.ALLOW_MOCK_PAY === 'true',
  },

  // 서버 앞에 거치는 프록시 개수 (nginx 1개 = 1, Caddy+nginx = 2). 접속자 IP 계산에 쓰입니다.
  trustProxy: Math.max(0, Number(env.TRUST_PROXY ?? 1) || 0),

  // 비밀번호 재설정 메일을 보내는 SMTP (Gmail/네이버 등). 비워 두면 localhost 에서는 서버 로그에 링크만 찍고,
  // 실제 도메인에서는 '비밀번호 찾기'가 꺼집니다.
  smtp: {
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 465),
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : Number(env.SMTP_PORT || 465) === 465,
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.MAIL_FROM || (env.SMTP_USER ? `"INJESUSNAME" <${env.SMTP_USER}>` : ''),
  },

  kakaoChannelUrl: env.KAKAO_CHANNEL_URL || '',
  pendingMinutes: Number(env.PENDING_ORDER_MINUTES || 30),
  // 처음 켤 때 상품이 하나도 없으면 사이트에 있던 기본 상품(재고 사이즈별 10개)을 넣어요. 끄려면 false
  seedProducts: env.SEED_PRODUCTS !== 'false',
};

export function assertConfig() {
  const problems = [];
  if (!config.sessionSecret || config.sessionSecret.length < 16) {
    problems.push('SESSION_SECRET 이 없거나 너무 짧습니다 (16자 이상 아무 문자열).');
  }
  const m = config.inicis.mode;
  if (!['mock', 'stage', 'prod'].includes(m)) problems.push('INICIS_MODE 는 mock, stage, prod 중 하나여야 합니다.');
  if (m === 'mock' && !config.inicis.allowMock) {
    problems.push(
      'INICIS_MODE=mock(가짜 결제)는 localhost 주소에서만 켤 수 있습니다. 실제 도메인에서는 INICIS_MODE=stage 또는 prod 로 바꾸고 MID/SIGNKEY 를 넣어 주세요.'
    );
  }
  if (m !== 'mock' && (!config.inicis.mid || !config.inicis.signKey)) {
    problems.push('INICIS_MID, INICIS_SIGNKEY 가 필요합니다.');
  }
  if (problems.length) {
    throw new Error('설정 오류:\n - ' + problems.join('\n - '));
  }
}
