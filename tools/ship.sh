#!/usr/bin/env bash
# 게임과 방 서버를 내 서버의 /opt/rally에 올리고 다시 켜요. 달리던 방은 끊겨요. 서버의 ssh 이름을 줘요: bash tools/ship.sh 이름
# 되돌리기: 서버의 /opt에서 rally를 rally.old와 바꾸고 rally 컨테이너를 다시 켜요.
set -euo pipefail
host=${1:?서버의 ssh 이름을 주세요}
cd "$(dirname "$0")/.."
[ -z "$(git status --porcelain)" ] || { echo '커밋하지 않은 것이 있어요'; exit 1; }
npx tsc --noEmit
VITE_PARTY=./party npx vite build --outDir dist-site --emptyOutDir
tar -cz package.json server/*.ts src/net/protocol.ts -C dist-site --transform 's,^index.html,dist/index.html,' index.html |
  ssh "$host" 'set -e; cd /opt; rm -rf rally.new; mkdir rally.new; tar -xz --no-same-owner -C rally.new; chmod -R a+rX rally.new
    rm -rf rally.old; [ ! -d rally ] || mv rally rally.old; mv rally.new rally
    docker compose -f stack/compose.yml up -d --force-recreate --wait rally'
echo "올렸어요: $(git rev-parse --short HEAD)"
