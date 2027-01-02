#!/bin/sh
# Baut das Debian-Paket dudelino_<version>_amd64.deb aus diesem Quellcode.
#
#   gtk/deb-bauen.sh            # ganzes Paket: Kern, GJS-Oberfläche, Dienst (Rust)
#
# Braucht: Node.js 22 mit npm, Rust (stable) und die Entwicklerpakete für Tauri unter
# Debian/Ubuntu (siehe docs/SELBST-BAUEN.md). Das fertige Paket liegt danach in gtk/.
set -eu

wurzel=$(cd "$(dirname "$0")/.." && pwd)
gtk="$wurzel/gtk"
version=$(node -p "require('$gtk/package.json').version")

echo "== Kern (TypeScript) =="
cd "$wurzel"
npm ci --no-audit --no-fund

echo "== GJS-Oberfläche =="
cd "$gtk"
npm ci --no-audit --no-fund
node baue.mjs

echo "== Dienst (Rust, ohne Fenster) =="
cd "$wurzel/src-tauri"
# Die Einstellungen des Dienstes über die normalen legen: kein Entwicklungs-Server,
# kein sichtbares Fenster (sonst lädt das Programm localhost:5173).
TAURI_CONFIG=$(node -e '
  const c = require("./tauri.dienst.conf.json");
  delete c.$schema;
  c.build = { ...c.build, devUrl: null, beforeDevCommand: null, beforeBuildCommand: null };
  process.stdout.write(JSON.stringify(c));
')
export TAURI_CONFIG
mkdir -p dienst-dist
cargo build --release --features tauri/custom-protocol,dienst --bin tonuino-dienst
dienst="${CARGO_TARGET_DIR:-$wurzel/src-tauri/target}/release/tonuino-dienst"
if strings "$dienst" | grep -q 'localhost:5173'; then
  echo "Fehler: der Dienst enthält noch die Adresse des Entwicklungs-Servers." >&2
  exit 1
fi

echo "== Paket zusammenstellen =="
baum=$(mktemp -d)
trap 'rm -rf "$baum"' EXIT
cp -a "$gtk/paket/." "$baum/"
cp -a "$gtk/paket-update/." "$baum/"
ziel="$baum/usr/lib/dudelino"
cp "$gtk/out/tonuino-studio.js" "$gtk/out/vorab.js" "$gtk"/out/teil-*.js "$gtk/out/encoder-arbeiter.js" \
  "$gtk/out/sticker-arbeiter.js" "$gtk/out/lp-zeichnen.js" "$ziel/"
cp -r "$gtk/out/firmware" "$ziel/"
install -m 755 "$dienst" "$ziel/tonuino-dienst"
strip "$ziel/tonuino-dienst" 2>/dev/null || true
mkdir -p "$baum/usr/share/doc/dudelino"
cp "$wurzel/LICENSE" "$baum/usr/share/doc/dudelino/copyright"
cp "$wurzel/docs/LIZENZEN.md" "$baum/usr/share/doc/dudelino/"
node "$gtk/lizenztexte.mjs" "$baum/usr/share/doc/dudelino/lizenztexte.txt"
sed -i "s/^Version: .*/Version: $version/" "$baum/DEBIAN/control"
groesse=$(du -sk --exclude=DEBIAN "$baum" | cut -f1)
sed -i "s/^Installed-Size: .*/Installed-Size: $groesse/" "$baum/DEBIAN/control"

paket="$gtk/dudelino_${version}_amd64.deb"
dpkg-deb --root-owner-group -Zxz --build "$baum" "$paket"
echo "fertig: $paket"
