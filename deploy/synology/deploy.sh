#!/bin/sh
# 在群晖 SSH 的 sudo 会话内，从离线镜像包重建服务。
set -eu
umask 077
DOCKER=/usr/local/bin/docker
base=/volume1/docker/momo-canvas
cd "$(dirname "$0")"
archive=${1:-./momo-canvas-nas.tar}
if [ "$(id -u)" != 0 ]; then
  echo "请用 sudo sh deploy.sh 部署。" >&2
  exit 1
fi
[ -x "$DOCKER" ] && [ -r "$archive" ] && [ -r ./docker-compose.yml ] || {
  echo "缺少群晖 Docker、镜像包或 docker-compose.yml。" >&2
  exit 1
}
compose() {
  "$DOCKER" compose -p momo-canvas -f ./docker-compose.yml "$@"
}
dump() {
  echo "部署失败，以下为管理员诊断日志，请妥善保管。" >&2
  compose ps -a >&2 || true
  compose logs --no-color --tail=120 nas-server >&2 || true
}
trap 'code=$?; if [ "$code" -ne 0 ]; then dump; fi' EXIT
compose config -q
"$DOCKER" load -i "$archive"
arch=$("$DOCKER" image inspect --format '{{.Os}}/{{.Architecture}}' momo-canvas-nas:stage3)
[ "$arch" = linux/amd64 ] || { echo "镜像必须是 linux/amd64。" >&2; exit 1; }
for dir in "$base/db" "$base/storage" "$base/mirrors"; do
  [ ! -L "$dir" ] || { echo "请使用实际的数据目录。" >&2; exit 1; }
  mkdir -p "$dir"
  chown -R 1000:1000 "$dir"
done
compose up -d --force-recreate --no-build --pull never
container=$(compose ps -q nas-server)
i=0
while [ "$i" -lt 60 ]; do
  state=$("$DOCKER" inspect --format '{{.State.Status}}/{{.State.Health.Status}}' "$container")
  case "$state" in
    running/healthy) echo "MOMO 服务健康检查通过。"; exit 0 ;;
    exited/*|dead/*|*/unhealthy) break ;;
  esac
  i=$((i+1))
  sleep 2
done
echo "容器未在 120 秒内通过健康检查。" >&2
exit 1
