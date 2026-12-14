#!/usr/bin/env bash
set -euo pipefail

phase=$1
release_id="$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
[[ $release_id =~ ^[0-9]+-[0-9]+$ ]]
incoming="/tmp/yuzhua-release-$release_id"
key="$RUNNER_TEMP/yuzhua-deploy-key"
known_hosts="$RUNNER_TEMP/yuzhua-known-hosts"
target="$SSH_USER@$SSH_HOST"
options=(-i "$key" -o UserKnownHostsFile="$known_hosts" -o StrictHostKeyChecking=yes
    -o IdentitiesOnly=yes -o BatchMode=yes -o ConnectTimeout=10)
ssh_command=(ssh "${options[@]}" "$target")
remote_config=$(printf '%q' "$incoming/.docker")
remote_env=$(printf 'export DEPLOY_PATH=%q IMAGE_TAG=%q DOCKER_CONFIG=%s' "$DEPLOY_PATH" "$IMAGE_TAG" "$remote_config")

if [[ $phase == preflight ]]; then
    "${ssh_command[@]}" "bash -s -- $(printf '%q' "$DEPLOY_PATH")" < .github/scripts/release-preflight.sh
    exit
fi
if [[ $phase == activate ]]; then
    "${ssh_command[@]}" "umask 077; mkdir -p -- '$incoming/.docker'"
    scp "${options[@]}" \
        "$RUNNER_TEMP/yuzhua-release"/{bundle.tgz,paths,compose.sha256,manifest.json,refs} \
        .github/scripts/{deploy-release.sh,deploy-sync.sh} "$target:$incoming/"
    if [[ -n ${SHOWCASE_EVIDENCE:-} ]]; then
        test -z "${ARCHIVE_RECIPIENT:-}"
        jq -e --arg sha "$IMAGE_TAG" '.candidate.commit == $sha and .candidate.runtime.YUZHUA_SHOWCASE_ENABLED == "true"
            and .candidate.runtime.YUZHUA_PAYMENT_CHANNEL == "MOCK" and .hq == ["1:admin"]
            and (.rollbackCommit | test("^[0-9a-f]{40}$"))' <<< "$SHOWCASE_EVIDENCE" >/dev/null
        printf '%s\n' "$SHOWCASE_EVIDENCE" > "$RUNNER_TEMP/showcase.json"
        scp "${options[@]}" "$RUNNER_TEMP/showcase.json" "$target:$incoming/"
    fi
    if [[ -n ${ARCHIVE_RECIPIENT:-} ]]; then
        umask 077
        assets=.github/sample-release
        test -n "${SAMPLE_HASHES:?}"
        printf '%s' "$ARCHIVE_RECIPIENT" | base64 -d | openssl x509 -inform DER -out "$RUNNER_TEMP/recipient.pem"
        (cd "$RUNNER_TEMP" && sha256sum -c -) < "$assets/recipient.sha256"
        printf '%s\n' "$SAMPLE_HASHES" > "$RUNNER_TEMP/hashes"
        unset SAMPLE_HASHES
        scp "${options[@]}" "$RUNNER_TEMP"/{recipient.pem,hashes} "$assets"/{proof.json,rollback-images} \
            .github/scripts/{sample-release.sh,sample-settings.py} "$target:$incoming/"
        rm -f -- "$RUNNER_TEMP/hashes"
    fi
    printf '%s\n' "$GHCR_PULL_TOKEN" |
        "${ssh_command[@]}" "$remote_env; docker login ghcr.io -u chake111 --password-stdin"
fi >&2
if [[ $phase == cleanup ]]; then
    trap 'rm -f -- "$key" "$known_hosts"' EXIT
    if [[ -f $key ]]; then
        "${ssh_command[@]}" "if test -d '$incoming'; then \
            DOCKER_CONFIG=$remote_config docker logout ghcr.io; rm -rf -- '$incoming'; fi"
    fi
elif [[ $phase != rollback || -f $key ]]; then
    "${ssh_command[@]}" "if test -f '$incoming/deploy-release.sh'; then \
        $remote_env; bash '$incoming/deploy-release.sh' '$phase' '$incoming' '$release_id'; \
        else test '$phase' = rollback; fi"
    if [[ $phase == activate && -n ${ARCHIVE_RECIPIENT:-} ]]; then
        scp "${options[@]}" "$target:$incoming/backup.cms" "$RUNNER_TEMP/backup.cms"
        openssl cms -inform DER -in "$RUNNER_TEMP/backup.cms" -cmsout -noout
    fi
fi
