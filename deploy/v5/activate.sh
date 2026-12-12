#!/usr/bin/env bash
set -euo pipefail
umask 077
commit=${1:?candidate commit required}
current=${2:?database version required}
[[ $current == 4 || $current == 5 ]]
[[ $commit =~ ^[0-9a-f]{40}$ ]]
state=.release-snapshots
compose=(docker compose --env-file .env --env-file .release.env -f compose.yaml -f compose.v5.yaml)
proof="$state/v5-$commit.json"
python3 deploy/v5/gate.py check "$commit" "$proof"
grep -qxF "$commit" "$state/v5-sealed"
sha256sum --quiet --check "$state/v5-backup.sha256"
test ! -f "$state/v5-migrating"
"${compose[@]}" pull db redis rabbitmq seaweedfs
if [[ ! -f "$state/v5-live" ]]; then
    # 每一步都在封写期内。DDL 部分提交后必须停在维护状态，防止重放同一条 ALTER。
    printf '%s\n' "$commit" > "$state/v5-migrating"
    "${compose[@]}" stop backend
    "${compose[@]}" up -d --no-build --wait --wait-timeout 360 db redis rabbitmq seaweedfs
    for part in a b c d; do
        migration="sql/migrations/20261212_v5_$part.sql"
        if [[ $current == 4 ]]; then
            "${compose[@]}" exec -T db sh -ec 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --default-character-set=utf8mb4 -u "$MYSQL_USER" "$MYSQL_DATABASE"' < "$migration"
        fi
        sha256sum "$migration" >> "$state/v5-$commit-applied.sha256"
    done
    "${compose[@]}" run -T --rm --no-deps --entrypoint java backend \
        -cp 'application.jar:lib/*' com.yuzhua.service.LegacyFileMigration migrate
    mv -T "$state/v5-migrating" "$state/v5-live"
else
    first=$(cat "$state/v5-live")
    [[ $first =~ ^[0-9a-f]{40}$ ]]
    sha256sum --quiet --check "$state/v5-$first-applied.sha256"
fi
