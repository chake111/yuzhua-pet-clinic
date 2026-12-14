#!/usr/bin/env bash
# Sourced under the production lock. The old project and all its volumes stay intact.
old_mysql() {
    docker exec -i "$1" sh -ec 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql -h127.0.0.1 -uroot -BN yuzhua'
}

wait_healthy() {
    local id=$1
    for attempt in {1..90}; do
        if [[ $(docker inspect --format '{{.State.Health.Status}}' "$id") == healthy ]]; then return; fi
        sleep 2
    done
    return 1
}

prepare_sample() {
    local stage="$incoming/verify" service id image
    local old=(docker compose --env-file .env --env-file .release.env -f compose.yaml)
    mkdir "$stage"
    tar -xzf "$incoming/bundle.tgz" -C "$stage"
    cp "$incoming/refs" "$stage/.release.env"
    openssl x509 -in "$incoming/recipient.pem" -noout -checkend 0
    (
        cd "$stage"
        python3 "$incoming/sample-settings.py" settings "$incoming" "$project"
        python3 deploy/upgrade/gate.py check "$IMAGE_TAG" "$incoming/proof.json"
        test -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")"
        test -z "$(docker volume ls -q --filter "name=^$project")"
        docker compose --env-file .env --env-file .release.env -f compose.yaml -f compose.infrastructure.yaml \
            pull --policy missing db redis rabbitmq seaweedfs mock-pay-gateway
    )
    snapshot_current "$switch/old"
    cp .env "$switch/old/.env"
    for service in db backend web; do
        id=$("${old[@]}" ps -q "$service")
        [[ $id =~ ^[0-9a-f]{64}$ ]]
        image=$(docker inspect --format '{{.Image}}' "$id")
        [[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]]
        [[ $(docker inspect --format '{{.HostConfig.RestartPolicy.Name}}' "$id") == unless-stopped ]]
        wait_healthy "$id"
        printf '%s\n' "$id" >> "$switch/old-ids"
        printf '%s %s\n' "$service" "$image" >> "$switch/images"
    done
    cmp "$switch/images" "$incoming/rollback-images"
    for id in $(head -n 2 "$switch/old-ids"); do
        docker inspect --format '{{range .Mounts}}{{println .Type .Name .Destination}}{{end}}' "$id"
    done > "$switch/mounts"
    grep -Eq '^volume [^ ]+ /var/lib/mysql$' "$switch/mounts"
    grep -Eq '^volume [^ ]+ /app/uploads$' "$switch/mounts"
    retry_smoke
}

verify_backup() (
    local test_db
    test_db=$(MYSQL_ROOT_PASSWORD="$(openssl rand -hex 24)" docker run --detach --rm --network none \
        --tmpfs /var/lib/mysql -e MYSQL_ROOT_PASSWORD -e MYSQL_DATABASE=yuzhua \
        "$(docker inspect --format '{{.Image}}' "$db")" --performance-schema=OFF --innodb-buffer-pool-size=96M)
    [[ $test_db =~ ^[a-f0-9]{64}$ ]]
    trap 'docker stop "$test_db" >/dev/null' EXIT
    for attempt in {1..90}; do
        if old_mysql "$test_db" </dev/null 2>/dev/null; then break; fi
        sleep 1
    done
    old_mysql "$test_db" < "$switch/clinic.sql"
    old_mysql "$test_db" < "$switch/check.sql" | cmp - "$switch/counts"
    docker exec "$test_db" mkdir /tmp/restore
    docker cp - "$test_db:/tmp/restore" < "$switch/uploads.tar"
    docker cp "$test_db:/tmp/restore/." - | python3 "$incoming/sample-settings.py" files "$switch"
)

archive_sample() {
    local db backend web
    mapfile -t previous < "$switch/old-ids"
    db=${previous[0]}; backend=${previous[1]}; web=${previous[2]}
    docker stop "$web" "$backend"
    date -u +%FT%TZ > "$switch/sealed-at"
    docker exec "$db" sh -ec 'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysqldump -uroot --single-transaction --set-gtid-purged=OFF --no-tablespaces --hex-blob yuzhua' > "$switch/clinic.sql"
    docker cp "$backend:/app/uploads/." - > "$switch/uploads.tar"
    cat > "$switch/check.sql" <<'SQL'
SELECT (SELECT COUNT(*) FROM sys_user), (SELECT COUNT(*) FROM admin_user), (SELECT COUNT(*) FROM pet),
       (SELECT COUNT(*) FROM appointment), (SELECT COUNT(*) FROM medical_record),
       (SELECT COUNT(*) FROM consult_session), (SELECT COUNT(*) FROM consult_message);
SELECT status,pay_status,COUNT(*),SUM(amount) FROM appointment GROUP BY status,pay_status ORDER BY 1,2;
SELECT COUNT(*) FROM medical_record m LEFT JOIN appointment a ON a.id=m.appointment_id WHERE a.id IS NULL;
SQL
    old_mysql "$db" < "$switch/check.sql" > "$switch/counts"
    docker stop "$db"
    verify_backup
    sha256sum "$switch"/{clinic.sql,uploads.tar,images,mounts,counts,sealed-at} > "$switch/backup.sha256"
    tar -cf - "$switch"/{clinic.sql,uploads.tar,images,mounts,counts,sealed-at,backup.sha256} |
        openssl cms -encrypt -binary -aes-256-gcm -outform DER -out "$incoming/backup.cms" "$incoming/recipient.pem"
    test -s "$incoming/backup.cms"
    echo 'Old clinic database restored and uploads verified'
    cp "$incoming/verify/.env" "$switch/new.env"
    mv -T "$switch/new.env" .env
}
start_sample() {
    local compose=(docker compose --env-file .env --env-file .release.env -f compose.yaml -f compose.infrastructure.yaml)
    local db state=.release-snapshots
    "${compose[@]}" up -d --no-build --pull never --wait --wait-timeout 300 db
    db=$("${compose[@]}" ps -q db)
    [[ $db =~ ^[a-f0-9]{64}$ ]]
    [[ $(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$db") == "$project" ]]
    [[ $(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/mysql"}}{{.Name}}{{end}}{{end}}' "$db") == "${project}_mysql_data" ]]
    [[ $(database_version) == 5 ]]
    [[ $(old_mysql "$db" <<< 'SELECT COUNT(*) FROM clinic') == 3 ]]
    old_mysql "$db" <<< "SELECT 'admin_user',username FROM admin_user UNION ALL SELECT 'sys_user',username FROM sys_user" |
        python3 "$incoming/sample-settings.py" rotate "$incoming" | old_mysql "$db" 2>/dev/null
    cp "$incoming/proof.json" "$state/v5-$IMAGE_TAG.json"
    cp "$switch/backup.sha256" "$state/v5-backup.sha256"
    printf '1:admin\n' > "$state/v5-hq-$IMAGE_TAG"
    printf '%s\n' "$IMAGE_TAG" > "$state/v5-sealed"
    require_database "$switch/candidate-manifest.json"
    echo 'Fresh sample database verified'
}

restore_sample() {
    local saved=$1 prior_run=$2 id
    local project="yz-sample-$prior_run"
    local -a old fresh
    mapfile -t old < "$saved/old-ids"
    [[ ${#old[@]} == 3 ]]
    for id in "${old[@]}"; do [[ $id =~ ^[a-f0-9]{64}$ ]]; done
    mapfile -t fresh < <(docker ps -q --filter "label=com.docker.compose.project=$project")
    if ((${#fresh[@]})); then docker stop "${fresh[@]}"; fi
    cp -a "$saved/old/." .
    for flag in .release-snapshots/v5-*; do
        if [[ -f $flag ]]; then mv "$flag" "$saved/"; fi
    done
    for id in "${old[@]}"; do
        docker start "$id"
        wait_healthy "$id"
    done
    retry_smoke
    rm -f -- "$marker"
    echo 'Restored the original clinic containers and volumes'
}