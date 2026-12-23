#!/usr/bin/env bash
# Builds tonuino-dienst, the backend without a window for the native surfaces
# (GTK; Windows and macOS on the same core), as a release: details in docs/BUILD.md.
#
# Usage: scripts/build-dienst.sh [target file]
# Optional environment:
#   CARGO_TARGET_DIR  where cargo writes build output (default: src-tauri/target)
#   CARGO_BUILD_JOBS  number of parallel compiler jobs
#   DIENST_TARGET     cargo target, e.g. x86_64-pc-windows-gnu (default: this computer)
set -Eeuo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR/src-tauri"
# shellcheck source=lib/common.sh
source ../scripts/lib/common.sh
require_rust

CONF=tauri.dienst.conf.json
[[ -d dienst-dist ]] || die 'Der Ordner src-tauri/dienst-dist fehlt.'
OUT="${CARGO_TARGET_DIR:-target}${DIENST_TARGET:+/$DIENST_TARGET}/release/tonuino-dienst"
[[ "${DIENST_TARGET:-}" == *windows* ]] && OUT+=.exe

step 'Dienst bauen'
# custom-protocol: without it the program is a development build that loads its page from the
# dev server (localhost:5173) instead of the empty one in dienst-dist. TAURI_CONFIG takes the same
# address out of the app's own configuration, which the library brings along.
TAURI_CONFIG="$(cat "$CONF")" cargo build --release --features tauri/custom-protocol,dienst --bin tonuino-dienst \
  ${DIENST_TARGET:+--target "$DIENST_TARGET"}

step 'Ergebnis prüfen'
if grep -aq 'localhost:5173' "$OUT"; then
  die "$OUT ist eine Entwicklungsfassung (sucht localhost:5173)."
fi
if [[ -n "${1:-}" ]]; then
  # A new file, not new contents: a service that runs from the old one goes on.
  mkdir -p -- "$(dirname -- "$1")"
  cp -- "$OUT" "$1.neu"
  mv -f -- "$1.neu" "$1"
  OUT="$1"
fi
printf '%s: %s Bytes\n' "$OUT" "$(stat -c %s -- "$OUT" 2>/dev/null || stat -f %z -- "$OUT")"
