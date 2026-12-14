#!/usr/bin/env bash
# Check the actual rollback targets before scheduling maintenance. Never print environment files.
set -euo pipefail
cd "${1:?}"
exec 9<.release-snapshots/.lock
flock -sn 9
test ! -e .release-snapshots/pending
test ! -e .release-snapshots/v5-migrating
test -w . && test -w .release-snapshots
compose=(docker compose --env-file .env --env-file .release.env -f compose.yaml)
for service in db backend web; do
    id=$("${compose[@]}" ps -q "$service" </dev/null)
    [[ -n $id && $id != *$'\n'* ]]
    image=$(docker inspect --format '{{.Image}}' "$id")
    [[ $image =~ ^sha256:[a-f0-9]{64}$ ]]
    [[ $(docker image inspect --format '{{.Id}}' "$image") == "$image" ]]
    [[ $(docker inspect --format '{{.State.Health.Status}}' "$id") == healthy ]]
    printf 'rollback %s %s healthy\n' "$service" "$image"
done
for executable in python3 openssl tar sha256sum; do command -v "$executable" >/dev/null; done
"${compose[@]}" exec -T db sh -ec 'command -v mysqldump >/dev/null' </dev/null
echo 'backup tools ready'
if [[ -f .release-snapshots/v5-live ]]; then echo 'multi-clinic active'; fi
if [[ $(id -u) == 0 ]]; then
    nginx=(nginx)
else
    nginx=(sudo -n nginx)
fi
# Only report the routes managed by this project, never the full server configuration.
if config=$("${nginx[@]}" -T 2>/dev/null </dev/null); then
    printf '%s\n' "$config" | awk '
    /^[[:space:]]*server[[:space:]]*\{/ {inside=1; host=api=ws=storage=pay=proxy=0}
    inside && /server_name.*yuzhua-petclinic[.]top/ {host=1}
    inside && /location.*\/api\// {api++}
    inside && /location.*\/api\/ws\// {ws++}
    inside && /location.*\/storage\// {storage++}
    inside && /location.*\/pay-mock\// {pay++}
    inside && /proxy_pass.*127[.]0[.]0[.]1:8088/ {proxy++}
    /^}/ && inside {if (host) printf "nginx site upstream=%d api=%d ws=%d storage=%d checkout=%d\n",proxy,api,ws,storage,pay; inside=0}'
    echo 'nginx test passed'
else
    echo 'nginx test unavailable'
fi
df -Pk . | awk 'NR==2 {print "available MiB " int($4 / 1024)}'
