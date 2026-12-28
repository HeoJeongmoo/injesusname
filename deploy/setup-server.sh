#!/usr/bin/env bash
# 서버에서 딱 한 번: 작은 서버(램 1GB)에서 메모리가 모자라 멈추지 않게 swap(보조 메모리) 2GB 를 만들어요.
# 이미 swap 이 충분하면 아무것도 안 바꿔요. 파일을 지우는 동작은 없어요.
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"

say "지금 메모리 상태"
free -m
df -h / | tail -1

swap_mb=$(free -m | awk '/^Swap:/ {print $2}')
if [ "${swap_mb:-0}" -ge 1500 ]; then
  say "swap 이 이미 ${swap_mb}MB 있어서 그대로 둘게요."
  exit 0
fi

avail_gb=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
[ "${avail_gb:-0}" -ge 6 ] || die "디스크 빈 공간이 ${avail_gb}GB 뿐이라 swap 을 만들지 않았어요. 디스크를 먼저 정리하거나 늘려 주세요."
[ ! -e /swapfile ] || die "/swapfile 이 이미 있는데 swap 으로 쓰고 있지 않아요. 직접 확인해 주세요 (덮어쓰지 않았어요)."

say "swap 2GB 만들기"
sudo fallocate -l 2G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile >/dev/null
sudo swapon /swapfile
grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
free -m
say "끝났어요. 다시 켜져도 유지돼요."
