#!/bin/bash
# check.sh            alles prüfen: Typen (Kern, GTK), Signalnamen, Tests des Kerns, Bau, Privates im Programm
# check.sh schnell    dasselbe ohne die Tests des Kerns
# check.sh box        alles und dazu die nachgebaute Box (echte Firmware, einige Minuten, braucht gcc und libsimavr-dev)
# Beim ersten Fehler ist Schluss, mit Status 1. Vor jedem Zusammenführen und vor jeder Fassung laufen lassen.
set -uo pipefail
cd "$(dirname "$(realpath "$0")")"
schnell= box=; case "${1:-}" in '') ;; schnell) schnell=1 ;; box) box=1 ;; *) sed -n 2,5p "$0"; exit 2 ;; esac
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
tsc=$PWD/../node_modules/.bin/tsc

rot() { echo "ROT: $1"; [ -s "$tmp/aus" ] && tail -n "${2:-40}" "$tmp/aus"; exit 1; }
schritt() { # schritt NAME befehl…
  local name=$1 ab=$SECONDS; shift
  : > "$tmp/aus"; "$@" > "$tmp/aus" 2>&1 || rot "$name"
  echo "ok   $name ($((SECONDS - ab)) s)"
}

[ -x "$tsc" ] || rot 'Im Kern fehlen die Pakete: npm ci im Hauptordner'
[ -d node_modules/@girs/gtk-4.0 ] || rot 'Hier fehlen die GTK-Typen: npm ci in gtk'

kern() { (cd .. && "$tsc" --noEmit -p .); }

oberflaeche() {
  # Ausnahmen für ganze Dateien oder Zeilen verstecken Fehler.
  if grep -nE '@ts-(nocheck|ignore|expect-error)' src/*.ts typen/*.ts; then echo 'Bitte den Typ beheben, nicht die Prüfung abschalten.'; return 1; fi
  # Jede Datei aus src muss dabei sein (ausgenommen die Werkzeuge aus tsconfig.json).
  "$tsc" -p . --listFilesOnly > "$tmp/dateien" || { cat "$tmp/dateien"; return 1; }
  local f; for f in src/*.ts; do case $f in src/probe*|src/vergleich*) continue ;; esac; grep -qE "(^|/)$f\$" "$tmp/dateien" || { echo "$f wird nicht geprüft"; return 1; }; done
  local st=0; "$tsc" -p . --pretty false > "$tmp/gtk" || st=$?
  # Der Kern läuft hier mit lockereren Regeln mit; für ihn zählt der Schritt davor.
  if grep 'error TS' "$tmp/gtk" | grep -v '^\.\./src/'; then return 1; fi
  [ $st = 0 ] || grep -q '^\.\./src/.*error TS' "$tmp/gtk" || { cat "$tmp/gtk"; echo "tsc endete mit $st"; return 1; }
}

bauen() { node baue.mjs src/main.ts "$tmp/app/tonuino-studio.js" && [ "$(stat -c %s "$tmp/app/tonuino-studio.js")" -gt 1000000 ] && [ -s "$tmp/app/encoder-arbeiter.js" ] && [ -s "$tmp/app/lp-zeichnen.js" ]; }

privat() { node privat.mjs "$tmp"/app/*.js; }

schritt 'Typen Kern' kern
schritt 'Typen Oberfläche' oberflaeche
schritt 'Signalnamen' env LANG=C.UTF-8 gjs -m signale.js
schritt 'Bau' bauen
schritt 'Nichts Privates im Programm' privat
if [ -n "$schnell" ]; then echo 'Grün, aber ohne die Tests des Kerns.'; exit 0; fi
# 60 s je Test statt 5: auf einem ausgelasteten Rechner waren sonst zehn Tests rot, die allein grün sind.
# LABOR=1: auch SD-Karten, Drucker, NFC und schlechtes Internet nachgebildet (mit mtools, dosfstools, xvfb; was fehlt, wird übersprungen).
schritt 'Tests Kern' env -C .. LABOR=1 node_modules/.bin/vitest run --reporter=dot --testTimeout=60000
grep -E '^ *(Test Files|Tests) ' "$tmp/aus"
[ -z "$box" ] || schritt 'Nachgebaute Box' env -C .. node scripts/firmware/boxsim-run.mjs
echo 'Alles grün.'
