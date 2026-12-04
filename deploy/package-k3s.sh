#!/usr/bin/env bash
set -euo pipefail

cd -- "$(dirname -- "$0")/.."

npm run build
mkdir -p .artifacts
bundle=$(mktemp -d .artifacts/casefolk-k3s.XXXXXXXX)
trap 'rm -rf -- "$bundle"' EXIT

docker build --pull --platform linux/arm64 --iidfile "$bundle/image-id" \
  --file deploy/Dockerfile .
image_id=$(<"$bundle/image-id")
if [[ $(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$image_id") != linux/arm64 ]]; then
  printf 'Для Raspberry Pi нужен образ linux/arm64.\n' >&2
  exit 1
fi

image="docker.io/library/casefolk:arm64-${image_id#sha256:}"
docker image tag "$image_id" "$image"
docker image save --output "$bundle/casefolk-arm64.tar" "$image"
sed "s|docker.io/library/casefolk:local|$image|" deploy/k3s.yaml > "$bundle/casefolk.yaml"
rm -- "$bundle/image-id"

trap - EXIT
printf 'Комплект для K3s готов: %s/%s\n' "$PWD" "$bundle"
