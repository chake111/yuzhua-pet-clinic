#!/usr/bin/env bash
set -euo pipefail
umask 077
commit=${1:?candidate commit required}
current=${2:?database version required}
[[ $current == 4 || $current == 5 ]]
[[ $commit =~ ^[0-9a-f]{40}$ ]]
state=.release-snapshots
compose=(docker compose --env-file .env --env-file .release.env -f compose.yaml -f compose.infrastructure.yaml)
proof="$state/v5-$commit.json"
demo=$(python3 deploy/upgrade/gate.py check "$commit" "$proof")
[[ $demo == false || $demo == true ]]
grep -qxF "$commit" "$state/v5-sealed"
sha256sum --quiet --check "$state/v5-backup.sha256"
test ! -f "$state/v5-migrating"
# 封写期只读核对。初次升级在写入迁移标记前拦截，避免样本账号进入共享医院。
if [[ $demo == false ]]; then
    seeded=$("${compose[@]}" exec -T db sh -ec \
        'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --batch --skip-column-names -u "$MYSQL_USER" "$MYSQL_DATABASE"' <<'SQL'
SET @seed = '1acc9b5c70c0ca22902f5e50c798d8ee2c152402f68b631867b2f1948c36804e';
SELECT (SELECT COUNT(*) FROM admin_user WHERE deleted=0 AND status=1 AND SHA2(password,256)=@seed)
     + (SELECT COUNT(*) FROM sys_user WHERE deleted=0 AND status=1 AND SHA2(password,256)=@seed);
SQL
    )
    if [[ $seeded != 0 ]]; then
        echo 'Rotate or disable accounts with the public seed password before enabling shared logins.' >&2
        exit 1
    fi
fi

# 核对工作空间 1 的显式总部名单。旧库前台在 DDL 后归属总院。
verify_hq() {
    local scope="workspace_id=1 AND clinic_id IS NULL"
    if [[ $1 == 4 ]]; then scope="doctor_id IS NULL AND username<>'service01'"; fi
    local actual
    actual=$("${compose[@]}" exec -T db sh -ec \
        'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --batch --skip-column-names -u "$MYSQL_USER" "$MYSQL_DATABASE"' \
        <<< "SELECT CONCAT(id,':',username) FROM admin_user WHERE deleted=0 AND status=1 AND role='ADMIN' AND $scope ORDER BY id")
    test -f "$state/v5-hq-$commit"
    local approved
    approved=$(cat "$state/v5-hq-$commit")
    if [[ "$actual" != "$approved" ]]; then
        echo 'Review enabled HQ accounts and assign missing reception clinic IDs before activation.' >&2
        exit 1
    fi
}
verify_hq "$current"
"${compose[@]}" pull db redis rabbitmq seaweedfs
# gate.py 已核对数据库版本 5 的四个迁移步骤。按文件名顺序执行。
migrations=(sql/migrations/20261212_0[1-4]_add_*.sql)
[[ ${#migrations[@]} == 4 ]]
if [[ ! -f "$state/v5-live" ]]; then
    # 每一步都在封写期内。DDL 部分提交后必须停在维护状态，防止重放同一条 ALTER。
    printf '%s\n' "$commit" > "$state/v5-migrating"
    "${compose[@]}" stop backend
    "${compose[@]}" up -d --no-build --wait --wait-timeout 360 db redis rabbitmq seaweedfs
    for migration in "${migrations[@]}"; do
        if [[ $current == 4 ]]; then
            "${compose[@]}" exec -T db sh -ec 'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --default-character-set=utf8mb4 -u "$MYSQL_USER" "$MYSQL_DATABASE"' < "$migration"
        fi
        sha256sum "$migration" >> "$state/v5-$commit-applied.sha256"
    done
    if [[ $current == 4 ]]; then
        "${compose[@]}" exec -T db sh -ec \
            'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql -u "$MYSQL_USER" "$MYSQL_DATABASE"' <<'SQL'
UPDATE admin_user SET clinic_id=1,token_version=token_version+1
WHERE workspace_id=1 AND role='ADMIN' AND username='service01' AND clinic_id IS NULL;
SQL
        verify_hq 5
    fi
    "${compose[@]}" run -T --rm --no-deps --entrypoint java backend \
        -cp 'application.jar:lib/*' com.yuzhua.service.LegacyFileMigration migrate
    mv -T "$state/v5-migrating" "$state/v5-live"
else
    first=$(cat "$state/v5-live")
    [[ $first =~ ^[0-9a-f]{40}$ ]]
    # 旧记录以 a 到 d 标识同一组迁移。按顺序核对全部文件和原始摘要，保留旧记录。
    applied="$state/v5-$first-applied.sha256"
    hashes=$(sha256sum "${migrations[@]}")
    if ! cmp -s "$applied" <(printf '%s\n' "$hashes"); then
        legacy=(a b c d)
        for i in "${!migrations[@]}"; do
            hashes=${hashes//"${migrations[i]}"/"sql/migrations/20261212_v5_${legacy[i]}.sql"}
        done
        cmp "$applied" <(printf '%s\n' "$hashes")
    fi
fi
