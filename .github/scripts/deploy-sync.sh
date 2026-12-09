#!/usr/bin/env bash
set -euo pipefail

if [ "$#" -ne 5 ]; then
  echo "usage: deploy-sync.sh <bundle.tgz> <paths.txt> <compose.sha256> <manifest.json> <image-tag>" >&2
  exit 2
fi

bundle_tgz=${1//\\//}
paths_file=${2//\\//}
sha_file=${3//\\//}
manifest_src=${4//\\//}
image_tag=$5
deploy_path=${DEPLOY_PATH:?DEPLOY_PATH is required}
deploy_path=${deploy_path//\\//}

if [ "${#image_tag}" -ne 40 ] || [ -n "${image_tag//[0-9a-f]/}" ]; then
  echo "invalid image tag: $image_tag" >&2
  exit 2
fi

if grep -qxF '.env' "$paths_file"; then
  echo "deploy bundle must never contain .env" >&2
  exit 2
fi

while IFS= read -r rel || [ -n "$rel" ]; do
  case "$rel" in
    ''|.|..|/*|*'\'*|*' '*|*'..'/*|*/..|*/../*)
      echo "unsafe bundle path: $rel" >&2
      exit 2
      ;;
  esac
done < "$paths_file"

staging="$deploy_path/.deploy-staging"
mkdir -p "$staging"
shopt -s dotglob nullglob
rm -rf -- "$staging"/*
shopt -u dotglob nullglob
tar --force-local -xzf "$bundle_tgz" -C "$staging"

expected_sha=$(tr -d '[:space:]' < "$sha_file")
actual_sha=$(sha256sum "$staging/compose.yaml" | cut -d' ' -f1)
if [ "$actual_sha" != "$expected_sha" ]; then
  echo "compose contract mismatch: expected=$expected_sha actual=$actual_sha" >&2
  exit 1
fi

while IFS= read -r rel || [ -n "$rel" ]; do
  if [ ! -e "$staging/$rel" ]; then
    echo "bundle path missing from archive: $rel" >&2
    exit 1
  fi
done < "$paths_file"

old_sha=$(sha256sum "$deploy_path/compose.yaml" | cut -d' ' -f1)
while IFS= read -r rel || [ -n "$rel" ]; do
  current="$deploy_path/$rel"
  if [ -L "$current" ] || [ -e "$current" ]; then
    backup="$current.bak-$old_sha"
    rm -rf -- "$backup"
    cp -a -- "$current" "$backup"
  fi
done < "$paths_file"

while IFS= read -r rel || [ -n "$rel" ]; do
  src="$staging/$rel"
  dest="$deploy_path/$rel"
  if [ -d "$src" ]; then
    mkdir -p "$dest"
    cp -a "$src/." "$dest/"
  else
    cp -- "$src" "$dest"
  fi
done < "$paths_file"

cp -- "$manifest_src" "$deploy_path/.deploy-manifest.json"
echo "[deploy-sync] commit=$image_tag compose_sha256=$actual_sha backup_suffix=$old_sha"
rm -f -- "$bundle_tgz" "$paths_file" "$sha_file" "$manifest_src" || true
