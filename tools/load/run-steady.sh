#!/usr/bin/env bash
set -euo pipefail

PROJECT=yuzhuaperf
export COMPOSE_FILE=compose.yaml
export YUZHUA_MYSQL_VOLUME="${PROJECT}_mysql_data"
export YUZHUA_UPLOADS_VOLUME="${PROJECT}_uploads_data"
export YUZHUA_BACKEND_IMAGE="${PROJECT}-backend:local"
NETWORK="${PROJECT}_default"
BASE_URL=http://backend:8081/api

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"
LOAD_DIR="${ROOT_DIR}/tools/load"
EVIDENCE_DIR="${EVIDENCE_DIR:-${ROOT_DIR}/docs/test-evidence/$(date +%Y%m%d)-observability}"

strip_setup_data() {
  node -e '
const fs = require("fs");
const file = process.argv[1];
const data = JSON.parse(fs.readFileSync(file, "utf8"));
delete data.setup_data;
fs.writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
' "$1"
}

RATE="${RATE:-30}"
DURATION="${DURATION:-3m}"
PRE_VUS="${PRE_VUS:-30}"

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
  if [[ "${KEEP:-1}" == "1" ]]; then
    echo "KEEP=1: 保留 ${PROJECT} 的容器与卷供截图"
    echo "  Grafana:    http://127.0.0.1:${GRAFANA_HOST_PORT:-${YUZHUA_GRAFANA_PORT:-3000}}"
    echo "  Prometheus: http://127.0.0.1:${PROM_HOST_PORT:-${YUZHUA_PROM_PORT:-9090}}/targets"
    echo "  清理: COMPOSE_FILE=compose.yaml YUZHUA_MYSQL_VOLUME=$YUZHUA_MYSQL_VOLUME YUZHUA_UPLOADS_VOLUME=$YUZHUA_UPLOADS_VOLUME docker compose -p ${PROJECT} --profile observability down -v"
  else
    echo "清理 ${PROJECT} 的容器与卷..."
    docker compose -p "$PROJECT" --profile observability down -v --remove-orphans || true
  fi
  exit "$rc"
}
trap cleanup EXIT

if ! docker compose -p "$PROJECT" config 2>/dev/null | grep -q "name: ${NETWORK}"; then
  echo "错误: compose 网络名不是 ${NETWORK}, 请先检查 docker compose -p ${PROJECT} config" >&2
  exit 1
fi

echo "==> 启动 db + backend + prometheus + grafana (项目 ${PROJECT}, profile observability)"
docker compose -p "$PROJECT" --profile observability up -d --build --wait --wait-timeout 420 \
  db backend prometheus grafana

PROM_HOST_PORT="$(docker compose -p "$PROJECT" port prometheus 9090 2>/dev/null | sed 's/.*://' | tr -d '\r' || true)"
PROM_HOST_PORT="${PROM_HOST_PORT:-${YUZHUA_PROM_PORT:-9090}}"
GRAFANA_HOST_PORT="$(docker compose -p "$PROJECT" port grafana 3000 2>/dev/null | sed 's/.*://' | tr -d '\r' || true)"
GRAFANA_HOST_PORT="${GRAFANA_HOST_PORT:-${YUZHUA_GRAFANA_PORT:-3000}}"

echo "==> 导入 fixture.sql"
docker compose -p "$PROJECT" exec -T db \
  sh -c 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql -uroot yuzhua' \
  < "${LOAD_DIR}/fixture.sql" 2>&1 | tee "${EVIDENCE_DIR}/fixture.log"
echo "fixture.sql 导入完成: schedule 9001=100 号, 9002=20 号, pet 90001..90100" \
  | tee -a "${EVIDENCE_DIR}/fixture.log"

echo "==> 稳态压测: RATE=${RATE} DURATION=${DURATION} PRE_VUS=${PRE_VUS}"
echo "Grafana 面板: http://127.0.0.1:${GRAFANA_HOST_PORT} (压测结束后选择覆盖 3 分钟的窗口)"

SUMMARY_NAME="summary-steady.json"
rm -f "${LOAD_DIR}/${SUMMARY_NAME}" "${EVIDENCE_DIR}/${SUMMARY_NAME}" \
  "${EVIDENCE_DIR}/steady.log" "${EVIDENCE_DIR}/prometheus-targets.json"
echo "k6 steady: RATE=${RATE} DURATION=${DURATION} PRE_VUS=${PRE_VUS}" \
  | tee "${EVIDENCE_DIR}/steady.log"

k6_rc=0
set +e
MSYS_NO_PATHCONV=1 docker run --rm --network "$NETWORK" \
  -v "${LOAD_DIR_DOCKER}:/scripts" \
  -e BASE_URL="$BASE_URL" \
  -e RATE="$RATE" \
  -e DURATION="$DURATION" \
  -e PRE_VUS="$PRE_VUS" \
  grafana/k6 run "--summary-export=/scripts/${SUMMARY_NAME}" /scripts/api-mix.js \
  2>&1 | tee -a "${EVIDENCE_DIR}/steady.log"
k6_rc=${PIPESTATUS[0]}
set -e
if [[ -f "${LOAD_DIR}/${SUMMARY_NAME}" ]]; then
  cp -f "${LOAD_DIR}/${SUMMARY_NAME}" "${EVIDENCE_DIR}/${SUMMARY_NAME}"
  if ! strip_setup_data "${EVIDENCE_DIR}/${SUMMARY_NAME}"; then
    echo "错误: 无法从 ${SUMMARY_NAME} 删除 setup_data，证据可能带 token" >&2
    exit 1
  fi
  rm -f "${LOAD_DIR}/${SUMMARY_NAME}"
fi

echo "==> 抓取 Prometheus targets"
targets_rc=0
set +e
curl -fsS "http://127.0.0.1:${PROM_HOST_PORT}/api/v1/targets" \
  > "${EVIDENCE_DIR}/prometheus-targets.json"
targets_rc=$?
set -e
if [[ "$targets_rc" -ne 0 ]]; then
  echo "错误: 抓取 http://127.0.0.1:${PROM_HOST_PORT}/api/v1/targets 失败" >&2
else
  if ! node -e '
const fs = require("fs");
const data = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
const up = (data.data && data.data.activeTargets || []).some(
  (t) => t.labels && t.labels.job === "yuzhua-backend" && t.health === "up");
process.exit(up ? 0 : 1);
' "${EVIDENCE_DIR}/prometheus-targets.json"; then
    echo "错误: Prometheus 没有健康的 yuzhua-backend target" >&2
    targets_rc=1
  fi
fi

final_rc=0
if [[ "$k6_rc" -ne 0 ]]; then
  echo "错误: 稳态压测未通过 (k6 exit ${k6_rc})" >&2
  final_rc=$k6_rc
elif [[ "$targets_rc" -ne 0 ]]; then
  final_rc=1
fi

if [[ "$final_rc" -eq 0 ]]; then
  echo "稳态压测通过: summary=${EVIDENCE_DIR}/${SUMMARY_NAME}"
else
  echo "稳态压测失败, 详见 ${EVIDENCE_DIR}" >&2
fi
exit "$final_rc"