#!/usr/bin/env bash
# 가입해 둔 계정을 관리자로 지정해요.  사용법:  ./deploy/make-admin.sh 내아이디
#  - 반드시 쇼핑몰에서 그 아이디로 '먼저 회원가입'한 뒤에 실행하세요. (아이디: 영문 소문자로 시작, 영문·숫자 4~20자)
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
cd "$ROOT"
need_docker

id="${1:-}"
[[ "$id" =~ ^[a-z][a-z0-9]{3,19}$ ]] || die "사용법: ./deploy/make-admin.sh 아이디   (영문 소문자로 시작, 영문·숫자 4~20자)"
[ -f "$ENV_FILE" ] || die ".env 가 없어요. 먼저 ./deploy/up.sh 를 실행해 주세요."

cur="$(env_get ADMIN_USERS)"
case ",$cur," in
  *",local:$id,"*) say "local:$id 는 이미 관리자예요."; exit 0;;
esac
env_set ADMIN_USERS "${cur:+$cur,}local:$id"
say "관리자 목록: $(env_get ADMIN_USERS)"
D compose up -d api
say "적용됐어요. 쇼핑몰에서 로그아웃했다가 다시 로그인한 뒤 /admin 으로 들어가 보세요."
