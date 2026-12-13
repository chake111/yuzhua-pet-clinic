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
SELECT COUNT(*) FROM (
    SELECT index_name FROM information_schema.statistics
    WHERE table_schema=DATABASE() AND table_name='medical_record' AND non_unique=0
    GROUP BY index_name HAVING COUNT(*)=1 AND MAX(column_name)='appointment_id'
) AS unique_record;
SELECT COUNT(*) FROM (
    SELECT appointment_id FROM medical_record GROUP BY appointment_id HAVING COUNT(*)>1
) AS duplicates;
SELECT COUNT(*) FROM admin_user WHERE deleted=0 AND status=1;
SELECT COUNT(*) FROM sys_user WHERE deleted=0 AND status=1;
SELECT COUNT(*) FROM admin_user WHERE deleted=0 AND status=1 AND role='ADMIN'
    AND doctor_id IS NULL AND username<>'service01';
SELECT COUNT(*) FROM appointment WHERE deleted=0 AND status IN (0,1) AND pay_status=0;
SELECT COUNT(*) FROM appointment WHERE deleted=0 AND status IN (0,1) AND pay_status=1;
SELECT COUNT(*) FROM appointment WHERE deleted=0 AND status=3 AND pay_status=1;
-- 与升级脚本相同的已知样本值，仅统计需要停用或更新的启用账号总数。
SELECT COUNT(*) FROM (
    SELECT password FROM admin_user WHERE deleted=0 AND status=1
    UNION ALL
    SELECT password FROM sys_user WHERE deleted=0 AND status=1
) AS active_accounts
WHERE SHA2(password,256)='1acc9b5c70c0ca22902f5e50c798d8ee2c152402f68b631867b2f1948c36804e';
COMMIT;
SQL
for service in backend web; do
    id=$("${compose[@]}" ps -q "$service" </dev/null)
    ref=$(docker inspect --format '{{.Config.Image}}' "$id" </dev/null)
    if [[ $ref =~ ^ghcr\.io/chake111/yuzhua-$service:([a-f0-9]{40})$ ]]; then
        echo "${BASH_REMATCH[1]}"
    else
        echo '-'
    fi
done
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
[[ ${#row[@]} == 24 ]] || { echo '远程返回的汇总字段数量异常' >&2; exit 1; }
trap 'echo "汇总字段校验失败，已隐藏原始内容" >&2' ERR
[[ ${row[0]} =~ ^[0-9a-f]{40}$ ]]
for i in 1 2 3 4 5 6; do [[ ${row[i]} =~ ^sha256:[0-9a-f]{64}$ ]]; done
for i in 7 8 {10..21}; do [[ ${row[i]} =~ ^[0-9]+$ ]]; done
[[ ${row[9]} =~ ^/assets/index-[a-zA-Z0-9_-]+\.js$ ]]

for i in 22 23; do [[ ${row[i]} =~ ^([a-f0-9]{40}|-)$ ]]; done
trap - ERR
printf '### 生产环境只读核对\n\n'
printf -- '- 发布提交 `%s`\n- 容器首页入口 `%s`\n' "${row[0]}" "${row[9]}"
printf -- '- 发布目录所在磁盘可用 %s MiB，主机可用内存 %s MiB\n' "${row[7]}" "${row[8]}"
printf -- '- 数据库约 %s MiB，基础表 %s/3，多院区相关表 %s/4\n' "${row[12]}" "${row[10]}" "${row[11]}"
# 标签可能缺失或被重用，使用运行镜像 ID 的短前缀辅助核对构建记录。
for i in 0 1; do
    name=后端
    if (( i == 1 )); then name=前端; fi
    status=一致
    if [[ ${row[2+i*3]} != "${row[3+i*3]}" ]]; then status=不符; fi
    printf -- '- %s镜像 ID `%s`，与清单%s，提交标签 `%s`\n' "$name" "${row[3+i*3]:7:12}" "$status" "${row[22+i]}"
done
printf -- '- 病历预约唯一索引 %s 个，重复预约组 %s 组\n' "${row[13]}" "${row[14]}"
printf -- '- 启用账号中员工 %s 个、宠主 %s 个，旧库总部候选 %s 个\n' "${row[15]}" "${row[16]}" "${row[17]}"
printf -- '- 使用初始样本凭据的启用账号 %s 个\n' "${row[21]}"
printf -- '- 待接诊或接诊中未付 %s 笔、已付 %s 笔，已取消仍显示已付 %s 笔\n' "${row[18]}" "${row[19]}" "${row[20]}"
if [[ ${row[13]} == 0 || ${row[14]} != 0 ]]; then
    echo '- 病历表需要核对唯一约束'
    exit 1
fi
if [[ ${row[2]} != "${row[3]}" || ${row[5]} != "${row[6]}" ]]; then
    echo '- 运行镜像与发布清单不一致'
    exit 1
fi
echo '- 前后端运行镜像均与发布清单一致'
[[ ${row[10]} == 3 && ( ${row[11]} == 0 || ${row[11]} == 4 ) ]]
