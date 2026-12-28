# INJESUSNAME 서버 스크립트 공통 함수 (직접 실행하지 말고 up.sh 등에서 불러 써요)
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="$ROOT/.env"

say()  { printf '\n▶ %s\n' "$*"; }
warn() { printf '⚠ %s\n' "$*" >&2; }
die()  { printf '✖ %s\n' "$*" >&2; exit 1; }

# docker 를 sudo 없이 못 쓰는 서버도 있어서, 안 되면 sudo 로 실행해요.
D() {
  if docker info >/dev/null 2>&1; then docker "$@"; else sudo docker "$@"; fi
}

need_docker() {
  command -v docker >/dev/null 2>&1 || die "docker 가 없어요. 먼저 설치해 주세요:  curl -fsSL https://get.docker.com | sudo sh"
  D compose version >/dev/null 2>&1 || die "docker compose 가 없어요. 'sudo apt-get install -y docker-compose-plugin' 으로 설치한 뒤 다시 실행해 주세요."
}

# .env 에서 KEY=값 읽기 (없으면 빈 값)
env_get() { [ -f "$ENV_FILE" ] && grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true; }

# .env 에 KEY=값 쓰기 (있으면 그 줄만 바꾸고, 없으면 끝에 추가)
env_set() {
  local k="$1" v="$2" tmp
  tmp="$(mktemp)"
  if grep -qE "^$k=" "$ENV_FILE"; then
    awk -v k="$k" -v v="$v" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' "$ENV_FILE" > "$tmp"
  else
    cat "$ENV_FILE" > "$tmp"; printf '%s=%s\n' "$k" "$v" >> "$tmp"
  fi
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"
}

# 이 서버의 바깥 IP — 구글 클라우드·AWS 안내 서버에 차례로 물어봐요. 직접 정하려면 IJN_PUBLIC_IP=1.2.3.4 로 실행하세요.
public_ip() {
  if [ -n "${IJN_PUBLIC_IP:-}" ]; then printf '%s' "$IJN_PUBLIC_IP"; return; fi
  local ip tok
  ip="$(curl -fsS --max-time 3 -H 'Metadata-Flavor: Google' \
    'http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip' 2>/dev/null || true)"
  if [ -z "$ip" ]; then
    tok="$(curl -fsS --max-time 3 -X PUT 'http://169.254.169.254/latest/api/token' -H 'X-aws-ec2-metadata-token-ttl-seconds: 60' 2>/dev/null || true)"
    [ -n "$tok" ] && ip="$(curl -fsS --max-time 3 -H "X-aws-ec2-metadata-token: $tok" 'http://169.254.169.254/latest/meta-data/public-ipv4' 2>/dev/null || true)"
  fi
  printf '%s' "$ip"
}

# 접속 주소 만들기: 80 번 포트는 주소에 번호를 붙이지 않아요 (브라우저가 http://IP 로 접속하므로 PUBLIC_URL 도 똑같아야 해요)
url_for() { if [ "$2" = "80" ]; then printf 'http://%s' "$1"; else printf 'http://%s:%s' "$1" "$2"; fi; }

rand_hex() { openssl rand -hex "$1" 2>/dev/null || head -c "$1" /dev/urandom | od -An -tx1 | tr -d ' \n'; }

port_busy() { ss -ltn 2>/dev/null | awk '{print $4}' | grep -qE "[:.]$1\$"; }
