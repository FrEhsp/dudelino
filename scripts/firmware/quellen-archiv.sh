#!/bin/sh
# Packt den Quellcode aller Firmware-Bauten (Stände aus public/firmware/baukasten/manifest.json)
# in ein Archiv, für die Releases (GPL: Quellcode zu den mitgelieferten Firmware-Dateien).
#   scripts/firmware/quellen-archiv.sh <ziel.tar.gz>
set -eu
wurzel=$(cd "$(dirname "$0")/../.." && pwd)
ziel=$(realpath -m "$1")
arbeit=$(mktemp -d)
trap 'rm -rf "$arbeit"' EXIT
mkdir -p "$arbeit/repos" "$arbeit/inhalt"
node -e '
  const m = require(process.argv[1]);
  for (const [name, q] of Object.entries(m.sources)) console.log(name, q.repository, q.commit);
' "$wurzel/public/firmware/baukasten/manifest.json" | while read -r name repo commit; do
  ordner="$arbeit/repos/$(echo "$repo" | sed 's#.*/##')"
  [ -d "$ordner" ] || git clone -q "$repo" "$ordner"
  kurz=$(echo "$commit" | cut -c1-7)
  git -C "$ordner" archive --prefix="$name-$kurz/" -o "$arbeit/inhalt/$name-$kurz.tar" "$commit"
  echo "$name $kurz"
done
cp "$wurzel/public/firmware/baukasten/manifest.json" "$wurzel/scripts/firmware/build_baukasten.py" "$arbeit/inhalt/"
tar -C "$arbeit/inhalt" -czf "$ziel" .
echo "fertig: $ziel"
