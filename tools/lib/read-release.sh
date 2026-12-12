#!/usr/bin/env bash
set -euo pipefail
cd "$1"
test ! -e .release-snapshots/pending
unset YUZHUA_BACKEND_IMAGE YUZHUA_WEB_IMAGE
python3 - <<'PY'
import hashlib, json, pathlib
manifest = json.loads(pathlib.Path('.deploy-manifest.json').read_text())
assert manifest['schemaVersion'] == 1
assert manifest['composeSha256'] == hashlib.sha256(pathlib.Path('compose.yaml').read_bytes()).hexdigest()
print(manifest['commit'])
PY
for service in backend web; do
    key="YUZHUA_${service^^}_IMAGE"
    ref=$(sed -n "s/^$key=//p" .release.env)
    [[ $ref == "ghcr.io/chake111/yuzhua-$service@sha256:"* ]]
    echo "${ref##*@}"
    docker image inspect --format '{{.Id}}' "$ref"
    id=$(docker compose --env-file .env --env-file .release.env -f compose.yaml ps -q "$service")
    docker inspect --format '{{.Image}}' "$id"
done
test ! -e .release-snapshots/pending
