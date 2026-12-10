#!/usr/bin/env bash
set -euo pipefail
umask 077

phase=$1
incoming=$2
release_id=$3
cd "${DEPLOY_PATH:?}"
[[ $release_id =~ ^[0-9]+-[0-9]+$ ]]
[[ $incoming == "/tmp/yuzhua-release-$release_id" ]]
test -f .env && test -f compose.yaml
unset YUZHUA_BACKEND_IMAGE YUZHUA_WEB_IMAGE

mkdir -p .release-snapshots
exec 9>.release-snapshots/.lock
flock -w 60 9
marker=.release-snapshots/pending
backend_repo=ghcr.io/chake111/yuzhua-backend
web_repo=ghcr.io/chake111/yuzhua-web

manifest_paths() {
    python3 - "$1" <<'PY'
import json, pathlib, re, sys

data = json.loads(pathlib.Path(sys.argv[1]).read_text())
assert data['schemaVersion'] == 1 and re.fullmatch('[0-9a-f]{40}', data['commit'])
assert re.fullmatch('[0-9a-f]{64}', data['composeSha256'])
paths = data['paths']
assert isinstance(paths, list) and 'compose.yaml' in paths
for path in paths:
    assert re.fullmatch(r'[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*', path), path
    assert all(part not in ('.', '..') for part in path.split('/')), path
    assert not path.startswith('.') and path not in ('uploads',), path
    print(path)
PY
}

verify_manifest() {
    local root=$1 manifest=$2 measured expected
    measured=$(sha256sum "$root/compose.yaml")
    expected=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["composeSha256"])' "$manifest")
    [[ ${measured%% *} == "$expected" ]]
}

smoke() {
    python3 - "${SMOKE_BASE_URL:-https://yuzhua-petclinic.top}" <<'PY'
import json, sys, urllib.request

base = sys.argv[1].rstrip('/')
for path, field, expected in [
    ('/api/actuator/health/readiness', 'status', 'UP'),
    ('/healthz', None, None),
    ('/api/client/catalog/home', 'code', 200),
]:
    with urllib.request.urlopen(base + path, timeout=15) as response:
        assert response.status == 200 and response.geturl() == base + path, path
        if field:
            assert json.load(response)[field] == expected, path
PY
}

retry_smoke() {
    local attempt
    for attempt in {1..12}; do
        if smoke; then return; fi
        sleep 5
    done
    return 1
}

valid_ref() {
    local ref=$1 repo=$2
    [[ $ref == "$repo"@sha256:* && ${ref##*@sha256:} =~ ^[0-9a-f]{64}$ ]]
}

load_refs() {
    local file=$1
    backend_ref=$(sed -n 's/^YUZHUA_BACKEND_IMAGE=//p' "$file")
    web_ref=$(sed -n 's/^YUZHUA_WEB_IMAGE=//p' "$file")
    valid_ref "$backend_ref" "$backend_repo"
    valid_ref "$web_ref" "$web_repo"
}

write_refs() {
    printf 'YUZHUA_BACKEND_IMAGE=%s\nYUZHUA_WEB_IMAGE=%s\n' "$2" "$3" > "$1"
}

compose_for() {
    local refs=$1 override=$2
    shift 2
    local options=(--env-file .env --env-file "$refs" -f compose.yaml)
    if [[ -n $override ]]; then options+=(-f "$override"); fi
    docker compose "${options[@]}" "$@"
}

running_id() {
    local service=$1
    shift
    local container
    container=$("$@" ps -q "$service")
    [[ -n $container ]]
    docker inspect --format '{{.Image}}' "$container"
}

match_images() {
    local refs=$1 override=$2 backend_id web_id actual_backend actual_web
    load_refs "$refs"
    backend_id=$(docker image inspect --format '{{.Id}}' "$backend_ref")
    web_id=$(docker image inspect --format '{{.Id}}' "$web_ref")
    actual_backend=$(running_id backend compose_for "$refs" "$override")
    actual_web=$(running_id web compose_for "$refs" "$override")
    printf '{"backend":{"expected":"%s","actual":"%s"},"web":{"expected":"%s","actual":"%s"}}\n' \
        "$backend_id" "$actual_backend" "$web_id" "$actual_web"
    [[ $backend_id == "$actual_backend" && $web_id == "$actual_web" ]]
}

running_digest() {
    local image_id=$1 repo=$2 ref pulled
    local digests
    digests=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image_id")
    while IFS= read -r ref; do
        if valid_ref "$ref" "$repo"; then
            docker pull "$ref" >&2
            pulled=$(docker image inspect --format '{{.Id}}' "$ref")
            if [[ $pulled == "$image_id" ]]; then
                printf '%s\n' "$ref"
                return
            fi
        fi
    done <<< "$digests"
    return 1
}

copy_managed() {
    local source=$1 dest=$2 list=$3 path
    while IFS= read -r path; do
        mkdir -p "$dest/$(dirname "$path")"
        cp -a -- "$source/$path" "$dest/$path"
    done < "$list"
}

commit_pointer() {
    local snapshot=$1 tmp=".release-snapshots/link-$release_id"
    ln -sfn -- "$snapshot" "$tmp"
    mv -Tf -- "$tmp" .last-good
}

snapshot_current() {
    local dest=$1
    mkdir "$dest"
    manifest_paths .deploy-manifest.json > "$dest/paths"
    verify_manifest . .deploy-manifest.json
    copy_managed . "$dest" "$dest/paths"
    cp .deploy-manifest.json "$dest/.deploy-manifest.json"
    if [[ -f .release.env ]]; then cp .release.env "$dest/.release.env"; fi
}

initialize() {
    local baseline backend_id web_id backend_digest web_digest override images
    baseline=".release-snapshots/initial-$release_id"
    snapshot_current "$baseline"
    backend_id=$(running_id backend docker compose)
    web_id=$(running_id web docker compose)
    backend_digest=$(running_digest "$backend_id" "$backend_repo")
    web_digest=$(running_digest "$web_id" "$web_repo")
    write_refs "$baseline/refs" "$backend_digest" "$web_digest"
    override="$baseline/compose.override.yaml"
    printf 'services:\n  backend:\n    image: %s\n  web:\n    image: %s\n' "$backend_digest" "$web_digest" > "$override"
    images=$(compose_for "$baseline/refs" "$override" config --images)
    grep -qxF "$backend_digest" <<< "$images"
    grep -qxF "$web_digest" <<< "$images"
    match_images "$baseline/refs" "$override" >&2
    retry_smoke
    commit_pointer "$baseline"
}

read_marker() {
    mapfile -t pending < "$marker"
    [[ ${pending[0]} =~ ^[0-9]+-[0-9]+$ && ${pending[1]} =~ ^\.release-snapshots/(initial-)?[0-9]+-[0-9]+$ ]]
}

remove_managed() {
    local list=$1 path
    while IFS= read -r path; do
        rm -rf -- "$path"
    done < "$list"
}

rollback() {
    local baseline=${pending[1]} saved=".release-snapshots/switch-${pending[0]}"
    if [[ $(readlink .last-good) == ".release-snapshots/${pending[0]}" ]]; then
        rm -f -- "$marker"
        return
    fi
    local candidate_manifest="$saved/candidate-manifest.json"
    if [[ ! -f $candidate_manifest || ! -r $candidate_manifest ]]; then
        printf 'Cannot roll back without the saved candidate manifest: %s\n' "$candidate_manifest" >&2
        return 1
    fi
    verify_manifest "$baseline" "$baseline/.deploy-manifest.json"
    manifest_paths "$baseline/.deploy-manifest.json" > "$saved/restore-paths"
    manifest_paths "$candidate_manifest" > "$saved/candidate-paths"
    load_refs "$baseline/refs"
    docker pull "$backend_ref" >&2
    docker pull "$web_ref" >&2
    remove_managed "$saved/candidate-paths"
    remove_managed "$saved/restore-paths"
    copy_managed "$baseline" . "$saved/restore-paths"
    cp "$baseline/.deploy-manifest.json" .deploy-manifest.json
    if [[ -f $baseline/.release.env ]]; then
        cp "$baseline/.release.env" .release.env
    else
        rm -f -- .release.env
    fi
    local override=
    if [[ -f $baseline/compose.override.yaml ]]; then override="$baseline/compose.override.yaml"; fi
    compose_for "$baseline/refs" "$override" up -d --no-build --wait --wait-timeout 360 >&2
    match_images "$baseline/refs" "$override" >&2
    retry_smoke
    rm -f -- "$marker"
    printf 'Restored healthy release %s\n' "$baseline" >&2
}

case "$phase" in
activate)
    if [[ -f $marker ]]; then
        read_marker
        rollback
    fi
    if [[ ! -L .last-good ]]; then initialize; fi
    baseline=$(readlink .last-good)
    [[ $baseline =~ ^\.release-snapshots/(initial-)?[0-9]+-[0-9]+$ ]]
    verify_manifest "$baseline" "$baseline/.deploy-manifest.json"
    load_refs "$incoming/refs"
    docker pull "$backend_ref" >&2
    docker pull "$web_ref" >&2
    switch=".release-snapshots/switch-$release_id"
    mkdir -p "$switch"
    manifest_paths "$incoming/manifest.json" > "$switch/candidate-paths"
    cmp "$switch/candidate-paths" "$incoming/paths"
    cp "$incoming/manifest.json" "$switch/candidate-manifest.json"
    printf '%s\n%s\n' "$release_id" "$baseline" > "$switch/pending"
    mv -Tf -- "$switch/pending" "$marker"
    bash "$incoming/deploy-sync.sh" "$incoming/bundle.tgz" "$incoming/paths" \
        "$incoming/compose.sha256" "$incoming/manifest.json" "$IMAGE_TAG" >&2
    verify_manifest . .deploy-manifest.json
    cp "$incoming/refs" .release.env.next
    mv -Tf -- .release.env.next .release.env
    compose_for .release.env '' up -d --no-build --wait --wait-timeout 360 >&2
    match_images .release.env ''
    ;;
commit)
    read_marker
    [[ ${pending[0]} == "$release_id" ]]
    match_images .release.env '' >&2
    retry_smoke
    snapshot=".release-snapshots/$release_id"
    snapshot_current "$snapshot"
    cp .release.env "$snapshot/refs"
    commit_pointer "$snapshot"
    rm -f -- "$marker"
    ;;
rollback)
    if [[ -f $marker ]]; then
        read_marker
        if [[ ${pending[0]} == "$release_id" ]]; then rollback; fi
    fi
    ;;
*)
    exit 2
    ;;
esac
