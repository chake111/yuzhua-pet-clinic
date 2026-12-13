#!/usr/bin/env bash
set -euo pipefail
cd "$1"
# 与 deploy-release.sh 共用已有锁，切换期间返回 UNKNOWN。
exec 9<.release-snapshots/.lock
flock -sn 9
test ! -e .release-snapshots/pending
baseline=$(readlink .last-good)
[[ $baseline =~ ^\.release-snapshots/(initial-)?[0-9]+-[0-9]+$ ]]
cmp -s .deploy-manifest.json "$baseline/.deploy-manifest.json"
cmp -s .release.env "$baseline/refs"
unset YUZHUA_BACKEND_IMAGE YUZHUA_WEB_IMAGE YUZHUA_MOCK_GATEWAY_IMAGE
options=(--env-file .env --env-file .release.env -f compose.yaml)
if [[ -f .release-snapshots/v5-live ]]; then
    key=YUZHUA_INFRASTRUCTURE_ENABLED
    if ! grep -q "^$key=" .env; then key=YUZHUA_V5_ENABLED; fi
    grep -Eq "^$key=true[[:space:]]*$" .env
    overlay=$(python3 - <<'PY'
import json, pathlib
paths = json.loads(pathlib.Path('.deploy-manifest.json').read_text())['paths']
overlay, = [path for path in paths if path in ('compose.infrastructure.yaml', 'compose.v5.yaml')]
print(overlay)
PY
    )
    cmp -s "$overlay" "$baseline/$overlay"
    options+=(-f "$overlay")
    gateway=$(sed -n 's/^YUZHUA_MOCK_GATEWAY_IMAGE=//p' .release.env)
    [[ $gateway =~ ^ghcr\.io/chake111/yuzhua-mock-gateway@sha256:[0-9a-f]{64}$ ]]
    id=$(docker compose "${options[@]}" ps -q mock-pay-gateway)
    [[ -n $id && $id != *$'\n'* ]]
    [[ $(docker image inspect --format '{{.Id}}' "$gateway") == $(docker inspect --format '{{.Image}}' "$id") ]]
fi
python3 - <<'PY'
import hashlib, json, pathlib
manifest = json.loads(pathlib.Path('.deploy-manifest.json').read_text())
if (manifest['schemaVersion'] != 1 or 'compose.yaml' not in manifest['paths']
        or manifest['composeSha256'] != hashlib.sha256(pathlib.Path('compose.yaml').read_bytes()).hexdigest()):
    raise ValueError('Deployment manifest mismatch')
print(manifest['commit'])
PY
for service in backend web; do
    key="YUZHUA_${service^^}_IMAGE"
    ref=$(sed -n "s/^$key=//p" .release.env)
    [[ $ref =~ ^ghcr\.io/chake111/yuzhua-$service@sha256:[0-9a-f]{64}$ ]]
    echo "${ref##*@}"
    docker image inspect --format '{{.Id}}' "$ref"
    id=$(docker compose "${options[@]}" ps -q "$service")
    [[ -n $id && $id != *$'\n'* ]]
    docker inspect --format '{{.Image}}' "$id"
done
test ! -e .release-snapshots/pending
