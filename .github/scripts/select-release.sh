#!/usr/bin/env bash
set -euo pipefail

commit=${INPUT_TAG:-$GITHUB_SHA}
[[ $GITHUB_REF == refs/heads/main && $commit =~ ^[0-9a-f]{40}$ ]]
root="repos/$GITHUB_REPOSITORY/actions"
destination=$1

if [[ -z ${INPUT_TAG:-} ]]; then
    run_id=$GITHUB_RUN_ID
    attempt=${BUILD_ATTEMPT:?}
    artifact_id=${BUILD_ARTIFACT_ID:?}
else
    runs=$(gh api --method GET --paginate "$root/workflows/deploy.yml/runs" \
        -f branch=main -f event=push -f status=success -f head_sha="$commit" -F per_page=100 |
        jq -sr --arg repo "$GITHUB_REPOSITORY" --arg commit "$commit" '
            [.[].workflow_runs[]
                | select(.head_sha == $commit and .head_branch == "main" and .event == "push"
                    and .conclusion == "success" and .head_repository.full_name == $repo)]
            | sort_by(.created_at, .id) | reverse | .[] | [.id, .run_attempt] | @tsv')
    artifact_id=''
    while IFS=$'\t' read -r run_id attempt; do
        [[ -n $run_id ]] || continue
        name="release-$run_id-$attempt"
        artifact_id=$(gh api --method GET --paginate "$root/runs/$run_id/artifacts" -f name="$name" |
            jq -sr --arg name "$name" '
                [.[].artifacts[] | select(.name == $name and .expired == false)]
                | if length == 1 then .[0].id else empty end')
        if [[ -n $artifact_id ]]; then break; fi
    done <<< "$runs"
fi

[[ $run_id =~ ^[0-9]+$ && $attempt =~ ^[0-9]+$ && $artifact_id =~ ^[0-9]+$ ]] || {
    echo "::error::No complete release manifest for $commit"; exit 1;
}

gh api "$root/artifacts/$artifact_id/zip" > "$destination/release.zip"
unzip -p "$destination/release.zip" release.json > "$destination/release.json"
jq -e --arg commit "$commit" --arg run "$run_id" --arg attempt "$attempt" '
    .commit == $commit and .run_id == $run and .run_attempt == $attempt
    and (.backend | test("^sha256:[a-f0-9]{64}$"))
    and (.web | test("^sha256:[a-f0-9]{64}$"))
    and (.gateway == null or (.gateway | test("^sha256:[a-f0-9]{64}$")))
' "$destination/release.json" >/dev/null

{
    printf 'commit=%s\n' "$commit"
    jq -r '"backend=" + .backend + "\nweb=" + .web' "$destination/release.json"
    jq -r 'select(.gateway) | "gateway=" + .gateway' "$destination/release.json"
} >> "$GITHUB_OUTPUT"
{
    printf '### 发布镜像\n\n'
    printf -- '- 构建提交 `%s`\n- 运行 %s，第 %s 次执行，构建清单 %s\n' "$commit" "$run_id" "$attempt" "$artifact_id"
    jq -r '"- 后端 `" + .backend + "`\n- 前端 `" + .web + "`"' "$destination/release.json"
} >> "$GITHUB_STEP_SUMMARY"
