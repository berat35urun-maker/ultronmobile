#!/usr/bin/env bash
# Kullanım: scripts/eval/run.sh <python> <model.pte> <tokenizer.json> <tokenizer_config.json> [plan|chat]
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$(mktemp -d)/llm-eval.mjs"
npx --prefix "$root" esbuild "$root/scripts/eval/llm-eval.ts" --bundle --platform=node --format=esm --log-level=error \
  --alias:react-native-blob-util="$root/scripts/eval/blob-util-stub.ts" --outfile="$out"
MODEL_SERVER="$root/scripts/eval/model_server.py" node "$out" "$@"
