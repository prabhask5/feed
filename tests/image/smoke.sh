#!/usr/bin/env bash
# Runs a built image the way a host would and checks what spec 18 asks of it: it runs as a
# user other than root, passes its own health check, serves the health endpoint, keeps /data
# across a restart, and in demo-only mode sends every page to the demo.
#
#   tests/image/smoke.sh <image> [platform]     e.g. feed-lite:ci-arm64 linux/arm64
#   tests/image/smoke.sh                        builds the full image for this machine first
set -euo pipefail
cd "$(dirname "$0")/../.."

image=${1:-}
platform=${2:-}
if [[ -z $image ]]; then
  image=feed:smoke
  docker build --target full -t "$image" .
fi
run=(docker run -d)
[[ -n $platform ]] && run+=(--platform "$platform")

id="feed-smoke-$$"
cleanup() {
  docker rm -f "$id" "$id-demo" >/dev/null 2>&1 || true
  docker volume rm "$id" >/dev/null 2>&1 || true
}
trap cleanup EXIT

fail() {
  echo "✗ $*" >&2
  docker logs "$id" 2>&1 | tail -20 >&2 || true
  exit 1
}

# The body of a URL on the container's published port, once the server answers.
get() {
  local name=$1 path=$2 port
  port=$(docker port "$name" 3000/tcp | head -1 | sed 's/.*://')
  for _ in $(seq 1 60); do
    if curl -fsS -o /dev/null "http://127.0.0.1:$port/api/v1/health" 2>/dev/null; then
      curl -sS -i "http://127.0.0.1:$port$path"
      return 0
    fi
    sleep 1
  done
  return 1
}

healthy() {
  for _ in $(seq 1 90); do
    [[ $(docker inspect -f '{{.State.Health.Status}}' "$1") == healthy ]] && return 0
    sleep 1
  done
  return 1
}

"${run[@]}" --name "$id" -v "$id:/data" -p 127.0.0.1::3000 "$image" >/dev/null

[[ $(docker exec "$id" id -u) != 0 ]] || fail "the server runs as root"
get "$id" /api/v1/health | grep -q '"status":"ok"' || fail "the health endpoint does not say ok"
get "$id" /api/v1/health | grep -q '"mode":"journal"' || fail "the instance is not a journal"
healthy "$id" || fail "the image's own health check does not pass"

docker exec "$id" sh -c 'echo kept > /data/marker' || fail "/data is not writable by the server's user"
docker restart "$id" >/dev/null
get "$id" /api/v1/health | grep -q '"status":"ok"' || fail "the server did not come back after a restart"
[[ $(docker exec "$id" cat /data/marker) == kept ]] || fail "/data did not survive the restart"

"${run[@]}" --name "$id-demo" -e FEED_DEMO_ONLY=true -p 127.0.0.1::3000 "$image" >/dev/null
get "$id-demo" /api/v1/health | grep -q '"mode":"demo"' || fail "FEED_DEMO_ONLY did not turn on demo mode"
get "$id-demo" /setup | grep -qi '^location: .*/demo' || fail "demo mode does not send /setup to the demo"

echo "ok  $image${platform:+ ($platform)}"
