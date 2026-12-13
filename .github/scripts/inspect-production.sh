#!/usr/bin/env bash
set -euo pipefail
umask 077

[[ $DEPLOY_PATH =~ ^/[a-zA-Z0-9_/-]+$ ]]
tmp=$(mktemp -d)
trap 'rm -f -- "$tmp/key" "$tmp/hosts" "$tmp/report"; rmdir "$tmp"' EXIT
printf '%s\n' "${SSH_PRIVATE_KEY:?}" > "$tmp/key"
printf '%s\n' "${SSH_KNOWN_HOSTS:?}" > "$tmp/hosts"
unset SSH_PRIVATE_KEY SSH_KNOWN_HOSTS

# 在同一把共享锁内核对发布快照、运行镜像和数据库。远端原始输出只留在临时目录。
probe() {
    cat tools/lib/read-release.sh
    cat <<'REMOTE'

df -Pk . | awk 'NR==2 {print int($4 / 1024)}'
awk '/^MemAvailable:/ {print int($2 / 1024)}' /proc/meminfo
compose=(docker compose --env-file .env --env-file .release.env -f compose.yaml)
# bash -s 从 SSH 标准输入继续读取 SQL 和末尾的发布锁检查。
"${compose[@]}" exec -T web grep -Eo '/assets/index-[A-Za-z0-9_-]+\.js' /usr/share/nginx/html/index.html </dev/null
"${compose[@]}" exec -T db sh -ec \
    'MYSQL_PWD="$MYSQL_PASSWORD" exec mysql --batch --skip-column-names -u "$MYSQL_USER" "$MYSQL_DATABASE"' <<'SQL'
START TRANSACTION READ ONLY;
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()
    AND table_name IN ('appointment','sys_user','consult_session');
SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=DATABASE()
    AND table_name IN ('clinic','payment_order','refund_order','file_object');
SELECT COALESCE(CEIL(SUM(data_length+index_length)/1048576),0)
    FROM information_schema.tables WHERE table_schema=DATABASE();
COMMIT;
SQL
test ! -e .release-snapshots/pending
REMOTE
}

probe | ssh -T -i "$tmp/key" -o UserKnownHostsFile="$tmp/hosts" -o StrictHostKeyChecking=yes \
    -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10 "${SSH_USER:?}@${SSH_HOST:?}" \
    "bash -s -- '$DEPLOY_PATH'" > "$tmp/report" 2>/dev/null || {
    echo '远程核对失败，请检查连接、发布锁和当前快照。' >&2
    exit 1
}
mapfile -t row < "$tmp/report"
[[ ${#row[@]} == 13 ]] || { echo '远程返回的汇总字段数量异常' >&2; exit 1; }
trap 'echo "汇总字段校验失败，已隐藏原始内容" >&2' ERR
[[ ${row[0]} =~ ^[0-9a-f]{40}$ ]]
for i in 1 2 3 4 5 6; do [[ ${row[i]} =~ ^sha256:[0-9a-f]{64}$ ]]; done
for i in 7 8 10 11 12; do [[ ${row[i]} =~ ^[0-9]+$ ]]; done
[[ ${row[9]} =~ ^/assets/index-[a-zA-Z0-9_-]+\.js$ ]]

trap - ERR
printf '### 生产环境只读核对\n\n'
printf -- '- 发布提交 `%s`\n- 容器首页入口 `%s`\n' "${row[0]}" "${row[9]}"
printf -- '- 发布目录所在磁盘可用 %s MiB，主机可用内存 %s MiB\n' "${row[7]}" "${row[8]}"
printf -- '- 数据库约 %s MiB，基础表 %s/3，多院区相关表 %s/4\n' "${row[12]}" "${row[10]}" "${row[11]}"
if [[ ${row[2]} != "${row[3]}" || ${row[5]} != "${row[6]}" ]]; then
    echo '- 运行镜像与发布清单不一致'
    exit 1
fi
echo '- 前后端运行镜像均与发布清单一致'
[[ ${row[10]} == 3 && ( ${row[11]} == 0 || ${row[11]} == 4 ) ]]
