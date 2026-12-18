#!/usr/bin/env bash
set -euo pipefail

PROJECT=yuzhuaload
export COMPOSE_FILE=compose.yaml
export YUZHUA_MYSQL_VOLUME="${PROJECT}_mysql_data"
export YUZHUA_UPLOADS_VOLUME="${PROJECT}_uploads_data"
export YUZHUA_BACKEND_IMAGE="${PROJECT}-backend:local"
NETWORK="${PROJECT}_default"
BASE_URL=http://backend:8081/api

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
LOAD_DIR="${ROOT_DIR}/tools/load"
EVIDENCE_DIR="${EVIDENCE_DIR:-${ROOT_DIR}/docs/test-evidence/$(date +%Y%m%d)-it-load}"

strip_setup_data() {
  node -e '
const fs = require("fs");
const file = process.argv[1];
const data = JSON.parse(fs.readFileSync(file, "utf8"));
delete data.setup_data;
fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
' "$1"
}

cd "$ROOT_DIR"
mkdir -p "$EVIDENCE_DIR"

export YUZHUA_MYSQL_ROOT_PASSWORD="${YUZHUA_MYSQL_ROOT_PASSWORD:-k6-root-password}"
export YUZHUA_DB_PASSWORD="${YUZHUA_DB_PASSWORD:-k6-db-password}"
export YUZHUA_JWT_SECRET="${YUZHUA_JWT_SECRET:-k6-load-test-jwt-secret-0123456789abcdef}"

if command -v cygpath >/dev/null 2>&1; then
  LOAD_DIR_DOCKER="$(cygpath -m "${LOAD_DIR}")"
else
  LOAD_DIR_DOCKER="${LOAD_DIR}"
fi

cleanup() {
  local rc=$?
  if [[ "${KEEP:-0}" == "1" ]]; then
    echo "KEEP=1: 保留 ${PROJECT} 的容器与卷"
    echo "  清理: COMPOSE_FILE=compose.yaml YUZHUA_MYSQL_VOLUME=$YUZHUA_MYSQL_VOLUME YUZHUA_UPLOADS_VOLUME=$YUZHUA_UPLOADS_VOLUME docker compose -p ${PROJECT} down -v"
  else
    echo "清理 ${PROJECT} 的容器与卷..."
    docker compose -p "$PROJECT" down -v --remove-orphans || true
  fi
  exit "$rc"
}
trap cleanup EXIT

if ! docker compose -p "$PROJECT" config 2>/dev/null | grep -q "name: ${NETWORK}"; then
  echo "错误: compose 网络名不是 ${NETWORK}, 请先检查 docker compose -p ${PROJECT} config" >&2
  exit 1
fi

echo "==> 启动 db + backend (项目 ${PROJECT})"
docker compose -p "$PROJECT" up -d --build --wait --wait-timeout 300 db backend

echo "==> 导入 fixture.sql"
docker compose -p "$PROJECT" exec -T db \
  sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot yuzhua' \
  < "${LOAD_DIR}/fixture.sql" 2>&1 | tee "${EVIDENCE_DIR}/fixture.log"
echo "fixture.sql 导入完成: schedule 9001=100 号, 9002=20 号, pet 90001..90100" \
  | tee -a "${EVIDENCE_DIR}/fixture.log"

run_k6() {
  local scenario="$1"
  local summary="summary-${scenario}.json"
  rm -f "${LOAD_DIR}/${summary}" "${EVIDENCE_DIR}/${summary}"
  local rc
  set +e
  MSYS_NO_PATHCONV=1 docker run --rm --network "$NETWORK" \
    -v "${LOAD_DIR_DOCKER}:/scripts" \
    -e BASE_URL="$BASE_URL" \
    -e SCENARIO="$scenario" \
    grafana/k6 run "--summary-export=/scripts/${summary}" /scripts/booking-race.js \
    2>&1 | tee "${EVIDENCE_DIR}/${scenario}.log"
  rc=${PIPESTATUS[0]}
  set -e
  if [[ -f "${LOAD_DIR}/${summary}" ]]; then
    cp -f "${LOAD_DIR}/${summary}" "${EVIDENCE_DIR}/${summary}"
    if ! strip_setup_data "${EVIDENCE_DIR}/${summary}"; then
      echo "错误: 无法从 ${summary} 删除 setup_data，证据可能带 token" >&2
      return 1
    fi
    rm -f "${LOAD_DIR}/${summary}"
  fi
  return "$rc"
}

echo "==> race: 100 个号 / 100 VU"
race_rc=0
run_k6 race || race_rc=$?

echo "==> oversell: 20 个号 / 100 VU"
oversell_rc=0
run_k6 oversell || oversell_rc=$?

echo "==> 执行 verify.sql"
verify_rc=0
set +e
docker compose -p "$PROJECT" exec -T db \
  sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot yuzhua' \
  < "${LOAD_DIR}/verify.sql" 2>&1 | tee "${EVIDENCE_DIR}/verify.log"
verify_rc=${PIPESTATUS[0]}
set -e

final_rc=0
if [[ "$race_rc" -ne 0 ]]; then
  echo "错误: race 场景未通过 (k6 exit ${race_rc})" >&2
  final_rc=1
fi
if [[ "$oversell_rc" -ne 0 ]]; then
  echo "错误: oversell 场景未通过 (k6 exit ${oversell_rc})" >&2
  final_rc=1
fi
if [[ "$verify_rc" -ne 0 ]]; then
  echo "错误: verify.sql 执行失败" >&2
  final_rc=1
fi
if grep -q 'FAIL' "${EVIDENCE_DIR}/verify.log"; then
  echo "错误: verify.sql 存在 FAIL 行" >&2
  final_rc=1
fi

if [[ "$final_rc" -eq 0 ]]; then
  echo "压测通过: race + oversell + 号源守恒校验全部 PASS"
else
  echo "压测失败, 详见 ${EVIDENCE_DIR}" >&2
fi
exit "$final_rc"