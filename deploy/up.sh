#!/usr/bin/env bash
# INJESUSNAME 쇼핑몰을 서버에서 켜요. 처음 실행하면 .env 를 알아서 만들어요 (비밀번호·키는 서버에서 무작위로 생성).
# 다시 실행해도 안전해요: 데이터(DB·사진)는 지우지 않고, 코드가 바뀐 부분만 다시 빌드해요.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
cd "$ROOT"
need_docker

# 서버를 INJESUSNAME 전용으로 쓰면 IJN_WEB_PORT=80 ./deploy/up.sh 로 80 번 포트를 쓸 수 있어요. (기본 8082: 에덴(8081)·성경 앱과 같이 쓰는 서버용)
WEB_PORT_DEFAULT="${IJN_WEB_PORT:-8082}"

if [ ! -f "$ENV_FILE" ]; then
  say ".env 새로 만들기"
  ip="$(public_ip)"
  [ -n "$ip" ] || die "이 서버의 바깥 IP 를 알아내지 못했어요. 'IJN_PUBLIC_IP=서버IP ./deploy/up.sh' 처럼 IP 를 직접 알려 주세요."
  cp .env.example "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  env_set COMPOSE_PROJECT_NAME ijn
  env_set WEB_PORT "$WEB_PORT_DEFAULT"
  env_set PUBLIC_URL "$(url_for "$ip" "$WEB_PORT_DEFAULT")"
  env_set DB_PASSWORD "$(rand_hex 16)"
  env_set SESSION_SECRET "$(rand_hex 32)"
  # 시연용: 진짜 도메인(HTTPS)이 아직 없어서 가짜 결제를 켜요. 돈은 오가지 않아요. 실서비스 전에 반드시 끄세요.
  env_set INICIS_MODE mock
  env_set ALLOW_MOCK_PAY true
  env_set TRUST_PROXY 1
  env_set IJN_AUTO_URL true
  echo "  → .env 를 만들었어요 (권한 600). 안의 내용은 채팅에 올리지 마세요."
fi

# IP 가 바뀌는 서버(임시 IP)면 접속 주소도 같이 맞춰야 로그인·주문이 막히지 않아요.
if [ "$(env_get IJN_AUTO_URL)" = "true" ]; then
  ip="$(public_ip)"
  if [ -n "$ip" ]; then
    port="$(env_get WEB_PORT)"; port="${port:-$WEB_PORT_DEFAULT}"
    want="$(url_for "$ip" "$port")"
    if [ "$(env_get PUBLIC_URL)" != "$want" ]; then
      say "접속 주소를 $want 로 바꿔요"
      env_set PUBLIC_URL "$want"
    fi
  else
    warn "바깥 IP 를 확인하지 못해서 접속 주소는 그대로 뒀어요."
  fi
fi

PORT="$(env_get WEB_PORT)"; PORT="${PORT:-8080}"
# 이미 INJESUSNAME 이 쓰고 있는 포트면 괜찮고, 다른 프로그램(에덴·성경 앱 등)이 쓰는 중이면 멈춰요.
if port_busy "$PORT" && ! D ps --format '{{.Names}} {{.Ports}}' | grep -E "^ijn-web-" | grep -qE ":$PORT->"; then
  die "서버의 $PORT 번 포트를 다른 프로그램이 쓰고 있어요. .env 의 WEB_PORT 를 다른 번호(예: 8083)로 바꾼 뒤 다시 실행해 주세요. (접속 주소는 자동으로 맞춰져요)"
fi

say "이미지 만들기 (처음엔 몇 분 걸려요. 작은 서버라 한 개씩 차례로 만들어요)"
D compose build api
D compose build web
say "켜기"
D compose up -d

say "켜졌는지 확인 중 (최대 90초)"
ok=""
for _ in $(seq 1 45); do
  if curl -fsS --max-time 3 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
D compose ps
if [ -n "$ok" ]; then
  say "✅ 서버 안에서는 잘 열려요: $(env_get PUBLIC_URL)"
  echo "  바깥(내 컴퓨터 브라우저)에서 안 열리면 구글 클라우드 방화벽에서 tcp:$PORT 를 열어야 해요. (deploy/SERVER.md 3번)"
else
  warn "90초 안에 응답이 없어요. 'sudo docker compose logs --tail 60 api' 로 원인을 볼 수 있어요."
  exit 1
fi
