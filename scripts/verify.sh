#!/usr/bin/env bash
set -euo pipefail

if [[ -d "$HOME/.blood/bin" ]]; then
  export PATH="$HOME/.blood/bin:$PATH"
fi

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO_ROOT"

LINT_TARGETS=(
  packages/core
  packages/testkit
  packages/file
  packages/agents
  packages/serve
  packages/verified
  packages/workers
  packages/workers/wasm
  packages/otel
  packages/search
  packages/mcp
  packages/sql
  packages/sandbox
  packages/studio
  packages/a2a
  packages/channels
  packages/voice
  packages/browser
  packages/acp
  packages/computer
  packages/identity
  examples/support-agent
  examples/durable-workflow
  examples/eval-suite
  examples/verified-coder
  examples/research-assistant
)

EXAMPLES=(
  examples/support-agent
  examples/durable-workflow
  examples/eval-suite
  examples/verified-coder
  examples/research-assistant
)

echo "==> blood --version"
blood --version

echo "==> blood check"
blood check

echo "==> blood lint"
for target in "${LINT_TARGETS[@]}"; do
  echo "--> blood lint $target"
  blood lint "$target"
done

echo "==> blood test"
blood test --timeout 180

echo "==> blood test --guard"
blood test --guard --timeout 180

echo "==> blood run examples"
for example in "${EXAMPLES[@]}"; do
  echo "--> blood run $example"
  blood run "$example"
done

echo "==> client-ts tests"
node --test packages/client-ts/tests/client.test.mjs

echo "==> node --check worker JS modules"
node --check \
  packages/workers/worker.mjs \
  packages/workers/runtime.mjs \
  packages/workers/d1.mjs \
  packages/workers/deployers/*.mjs \
  packages/workers/tests/worker_host.test.mjs

echo "==> build and probe packages/workers/wasm"
WASM_TMP="$(mktemp "${TMPDIR:-/tmp}/bloody-worker.XXXXXX.wasm")"
trap 'rm -f "$WASM_TMP"' EXIT

if [[ -z "${BLOOD_WASM_LD:-}" ]]; then
  if command -v wasm-ld >/dev/null 2>&1; then
    BLOOD_WASM_LD="$(command -v wasm-ld)"
  else
    for candidate in "$HOME"/.rustup/toolchains/stable-*/lib/rustlib/*/bin/gcc-ld/wasm-ld "$HOME"/.rustup/toolchains/*/lib/rustlib/*/bin/gcc-ld/wasm-ld; do
      if [[ -x "$candidate" ]]; then
        BLOOD_WASM_LD="$candidate"
        break
      fi
    done
  fi
fi

if [[ -z "${BLOOD_WASM_LD:-}" ]]; then
  echo "error: wasm-ld not found on PATH or under \$HOME/.rustup/toolchains/*/lib/rustlib/*/bin/gcc-ld/wasm-ld; set BLOOD_WASM_LD" >&2
  exit 1
fi
export BLOOD_WASM_LD

(
  cd packages/workers/wasm
  if [[ -n "${BLOOD_WASM_CC:-}" ]]; then
    export BLOOD_CC="$BLOOD_WASM_CC"
  elif [[ -z "${BLOOD_CC:-}" ]]; then
    for cc in /opt/homebrew/opt/llvm/bin/clang /usr/local/opt/llvm/bin/clang; do
      if [[ -x "$cc" ]]; then
        export BLOOD_CC="$cc"
        break
      fi
    done
  fi
  blood build --target wasm32-unknown-unknown --emit cdylib --opt z -o "$WASM_TMP"
)

GZIP_BYTES="$(gzip -c "$WASM_TMP" | wc -c | tr -d '[:space:]')"
echo "worker.wasm gzipped size: ${GZIP_BYTES} bytes (limit: 204800)"
if (( GZIP_BYTES > 204800 )); then
  echo "error: worker.wasm exceeds 204800-byte gzipped limit (${GZIP_BYTES} bytes)" >&2
  exit 1
fi

BLOOD_WASM_PATH="$WASM_TMP" node --test packages/workers/tests/worker_host.test.mjs

echo "==> verify.sh passed"
