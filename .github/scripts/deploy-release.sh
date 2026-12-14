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
unset YUZHUA_BACKEND_IMAGE YUZHUA_WEB_IMAGE YUZHUA_MOCK_GATEWAY_IMAGE

mkdir -p .release-snapshots
exec 9>.release-snapshots/.lock
flock -w 60 9
marker=.release-snapshots/pending
backend_repo=ghcr.io/chake111/yuzhua-backend
web_repo=ghcr.io/chake111/yuzhua-web
gateway_repo=ghcr.io/chake111/yuzhua-mock-gateway

infrastructure_enabled() {
    local key=YUZHUA_INFRASTRUCTURE_ENABLED
    if ! grep -q "^$key=" .env; then key=YUZHUA_V5_ENABLED; fi
    grep -Eq "^$key=true[[:space:]]*$" .env
}

# 旧版数据库 5 快照仍引用原来的 Compose 文件名。
infrastructure_file() {
    local root=${1:-.} overlay
    overlay=$(manifest_paths "$root/.deploy-manifest.json" | grep -Ex 'compose[.](infrastructure|v5)[.]yaml') || return 1
    [[ $overlay != *$'\n'* && -f "$root/$overlay" ]] || return 1
    echo "$overlay"
}

database_version() {
    docker compose --env-file .env -f compose.yaml exec -T db sh -ec \
        'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --batch --skip-column-names -u "$MYSQL_USER" "$MYSQL_DATABASE"' <<'SQL'
SELECT CASE
  WHEN COUNT(*)=12 THEN 5
  WHEN COUNT(*)=0 AND (SELECT COUNT(*) FROM information_schema.tables
     WHERE table_schema=DATABASE() AND table_name IN ('appointment','sys_user','consult_session'))=3 THEN 4
  ELSE 0 END
FROM information_schema.columns WHERE table_schema=DATABASE() AND (table_name,column_name) IN (
  ('sys_user','workspace_id'), ('clinic','id'), ('doctor','clinic_id'), ('clinical_access_grant','id'),
  ('appointment','checked_in_at'), ('payment_order','pay_no'), ('refund_order','refund_no'), ('outbox_event','event_id'),
  ('consult_referral','id'), ('consult_message','client_message_id'),
  ('file_object','protected_etag'), ('file_object','workspace_id'));
SQL
}

require_database() {
    local manifest=$1 required
    required=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1])).get("requiredDatabaseVersion", 4))' "$manifest")
    [[ $required == 4 || $required == 5 ]] || { echo 'Unsupported database version' >&2; return 1; }
    if [[ $required == 4 ]]; then
        if infrastructure_enabled || [[ -f .release-snapshots/v5-live ]]; then
            echo 'A legacy candidate cannot replace a multi-clinic deployment' >&2
            return 1
        fi
        return
    fi
    current_db=$(database_version)
    if [[ $current_db == 5 ]]; then return; fi
    if [[ $current_db == 4 && ! -f .release-snapshots/v5-live ]] && infrastructure_enabled; then return; fi
    echo "Candidate needs database schema 5. Detected $current_db. Check the migration and maintenance state." >&2
    return 1
}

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
    gateway_ref=$(sed -n 's/^YUZHUA_MOCK_GATEWAY_IMAGE=//p' "$file")
    if [[ -n $gateway_ref ]]; then valid_ref "$gateway_ref" "$gateway_repo"; fi
}

write_refs() {
    printf 'YUZHUA_BACKEND_IMAGE=%s\nYUZHUA_WEB_IMAGE=%s\n' "$2" "$3" > "$1"
}

compose_for() {
    local refs=$1 override=$2 overlay
    shift 2
    local options=(--env-file .env --env-file "$refs" -f compose.yaml)
    if [[ -f .release-snapshots/v5-live ]]; then
        infrastructure_enabled || return 1
        overlay=$(infrastructure_file) || return 1
        options+=(-f "$overlay")
    fi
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
    if [[ -f .release-snapshots/v5-live ]]; then
        valid_ref "$gateway_ref" "$gateway_repo"
        local expected_gateway actual_gateway
        expected_gateway=$(docker image inspect --format '{{.Id}}' "$gateway_ref")
        actual_gateway=$(running_id mock-pay-gateway compose_for "$refs" "$override")
        [[ $expected_gateway == "$actual_gateway" ]]
    fi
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
    if [[ -f $saved/old-ids ]]; then
        source "$saved/sample-release.sh"
        restore_sample "$saved" "${pending[0]}" >&2
        return
    fi
    local candidate_manifest="$saved/candidate-manifest.json"
    if [[ -f .release-snapshots/v5-migrating ]]; then
        echo 'Database migration started. Keep maintenance and payment callbacks active. Restore verified snapshots only before any new writes.' >&2
        return 1
    fi
    if [[ -f .release-snapshots/v5-live ]]; then
        if ! infrastructure_enabled || ! infrastructure_file "$baseline" >/dev/null \
                || ! grep -qxF "$baseline" .release-snapshots/v5-compatible; then
            echo 'The upgraded database may have changed. An explicitly validated compatible release is required for rollback.' >&2
            return 1
        fi
    fi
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
    if infrastructure_enabled && [[ -n $gateway_ref ]]; then docker pull "$gateway_ref" >&2; fi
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

# Existing three-clinic sample site. No migration or volume replacement is allowed here.
prepare_showcase() {
    local stage="$incoming/check" state=.release-snapshots previous
    [[ $current_db == 5 && -s $state/v5-live && ! -e $state/v5-migrating ]]
    infrastructure_enabled
    grep -qxF 'YUZHUA_PAYMENT_CHANNEL=MOCK' .env
    cmp "$baseline/.deploy-manifest.json" .deploy-manifest.json
    cmp "$baseline/refs" .release.env
    previous=$(python3 - "$incoming/showcase.json" <<'PY'
import json, re, sys
evidence = json.load(open(sys.argv[1]))
previous = json.load(open(".deploy-manifest.json"))["commit"]
assert re.fullmatch("[0-9a-f]{40}", previous) and previous == evidence["rollbackCommit"]
assert evidence["hq"] == ["1:admin"] and evidence["candidate"]["runtime"]["YUZHUA_SHOWCASE_ENABLED"] == "true"
print(previous)
PY
)
    match_images "$baseline/refs" ''
    python3 deploy/upgrade/gate.py running "$previous" "$state/v5-$previous.json"
    mkdir "$stage"
    tar -xzf "$incoming/bundle.tgz" -C "$stage"
    cmp "$baseline/sql/01_schema.sql" "$stage/sql/01_schema.sql"
    diff -qr "$baseline/sql/migrations" "$stage/sql/migrations"
    printf 'YUZHUA_SHOWCASE_ENABLED=true\n' >> "$incoming/refs"
    ln -s "$PWD/.env" "$stage/.env"
    cp "$incoming/refs" "$stage/.release.env"
    (cd "$stage" && python3 deploy/upgrade/gate.py check "$IMAGE_TAG" "$incoming/showcase.json")
    cp "$incoming/showcase.json" "$state/v5-$IMAGE_TAG.json"
    printf '1:admin\n' > "$state/v5-hq-$IMAGE_TAG"
    printf '%s\n' "$baseline" >> "$state/v5-compatible"
}

seal_showcase() {
    local backend
    backend=$(compose_for .release.env '' ps -q backend)
    [[ $backend =~ ^[0-9a-f]{64}$ ]]
    compose_for .release.env '' stop web backend
    compose_for .release.env '' exec -T db sh -ec \
        'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --set-gtid-purged=OFF --no-tablespaces --hex-blob yuzhua' \
        | gzip > "$switch/clinic.sql.gz"
    gzip -t "$switch/clinic.sql.gz"
    docker cp "$backend:/app/uploads/." - > "$switch/uploads.tar"
    tar tf "$switch/uploads.tar" >/dev/null
    sha256sum "$switch"/{clinic.sql.gz,uploads.tar} > "$switch/v5-backup.sha256"
    printf '%s\n' "$IMAGE_TAG" > "$switch/v5-sealed"
}

case "$phase" in
activate)
    sample=false
    if [[ -s "$incoming/recipient.pem" ]]; then
        # This one-time conversion preserves the stopped legacy stack for rollback.
        [[ ! -e $marker && -L .last-good && $(database_version) == 4 ]]
        ! compgen -G '.release-snapshots/v5-*' >/dev/null || exit 1
        sample=true
        project="yz-sample-$release_id"
        source "$incoming/sample-release.sh"
    else
        require_database "$incoming/manifest.json"
    fi
    if [[ -f $marker ]]; then
        read_marker
        rollback
    fi
    if [[ ! -L .last-good ]]; then initialize; fi
    baseline=$(readlink .last-good)
    [[ $baseline =~ ^\.release-snapshots/(initial-)?[0-9]+-[0-9]+$ ]]
    verify_manifest "$baseline" "$baseline/.deploy-manifest.json"
    load_refs "$incoming/refs"
    if infrastructure_enabled; then
        valid_ref "$gateway_ref" "$gateway_repo"
        docker pull "$gateway_ref" >&2
    elif [[ -f .release-snapshots/v5-live ]]; then
        echo 'Database schema 5 is active. A legacy release cannot be started on the live database.' >&2
        exit 1
    fi
    docker pull "$backend_ref" >&2
    docker pull "$web_ref" >&2
    switch=".release-snapshots/switch-$release_id"
    mkdir -p "$switch"
    manifest_paths "$incoming/manifest.json" > "$switch/candidate-paths"
    cmp "$switch/candidate-paths" "$incoming/paths"
    cp "$incoming/manifest.json" "$switch/candidate-manifest.json"
    seal=.release-snapshots
    if [[ -s $incoming/showcase.json ]]; then
        prepare_showcase >&2
        seal="$switch"
    fi
    if $sample; then
        cp "$incoming/sample-release.sh" "$switch/"
        prepare_sample >&2
    fi
    printf '%s\n%s\n' "$release_id" "$baseline" > "$switch/pending"
    mv -Tf -- "$switch/pending" "$marker"
    if $sample; then archive_sample >&2; fi
    if [[ -s $incoming/showcase.json ]]; then seal_showcase >&2; fi
    bash "$incoming/deploy-sync.sh" "$incoming/bundle.tgz" "$incoming/paths" \
        "$incoming/compose.sha256" "$incoming/manifest.json" "$IMAGE_TAG" >&2
    verify_manifest . .deploy-manifest.json
    cp "$incoming/refs" .release.env.next
    mv -Tf -- .release.env.next .release.env
    if $sample; then start_sample >&2; fi
    if infrastructure_enabled; then
        bash deploy/upgrade/activate.sh "$IMAGE_TAG" "$current_db" "$seal" >&2
        [[ $(database_version) == 5 ]]
    fi
    compose_for .release.env '' up -d --no-build --wait --wait-timeout 360 >&2
    if infrastructure_enabled; then
        python3 deploy/upgrade/gate.py running "$IMAGE_TAG" ".release-snapshots/v5-$IMAGE_TAG.json" >&2
    fi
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
