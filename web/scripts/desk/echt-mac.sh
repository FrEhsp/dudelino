#!/bin/bash
# Dudelino auf einem echten Mac (GitHub): aus dem dmg installieren, mit einer FAT32-Karte starten, fotografieren, dann
# mit dem Test-Programm durchklicken (src-tauri/src/proben.rs, Schritte in echt-mac.txt). Bilder nach bilder/.
set -uo pipefail
mkdir -p bilder; B="$PWD/bilder"; fehl=0
ok() { if [ "$1" = 0 ]; then echo "ok   $2"; else echo "FEHL $2"; fehl=$((fehl + 1)); fi; }
sw_vers | tee "$B/system.txt"
system_profiler SPDisplaysDataType | grep -i resolution

K="$RUNNER_TEMP/karte.dmg"
hdiutil create -size 512m -fs "MS-DOS FAT32" -volname TONUINO -layout NONE "$K" >/dev/null
hdiutil attach "$K"
tar -xf out/karte.tar -C /Volumes/TONUINO
ls /Volumes/TONUINO | head -5

mkdir -p "$RUNNER_TEMP/dmg"
hdiutil attach out/Dudelino_*_Mac.dmg -nobrowse -mountpoint "$RUNNER_TEMP/dmg"
cp -R "$RUNNER_TEMP/dmg/Dudelino.app" /Applications/; ok $? "aus dem dmg nach Programme kopiert"
open "$RUNNER_TEMP/dmg"; sleep 10; screencapture -x "$B/dmg.png"
osascript -e 'tell application "Finder" to close every window' 2>/dev/null
hdiutil detach "$RUNNER_TEMP/dmg" -force >/dev/null

/Applications/Dudelino.app/Contents/MacOS/Dudelino > "$B/app.log" 2>&1 &
pid=$!
sleep 15; screencapture -x "$B/start.png"
kill -0 $pid 2>/dev/null; ok $? "das Programm läuft"
# Die Menüleiste, wie macOS sie sieht.
osascript -e 'tell application "System Events" to tell process "Dudelino" to get name of every menu bar item of menu bar 1' 2>&1 | tee "$B/menueleiste.txt"
osascript -e 'tell application "System Events" to tell process "Dudelino" to get name of every menu item of every menu of every menu bar item of menu bar 1' 2>&1 | tee -a "$B/menueleiste.txt"
osascript -e 'tell application "System Events" to tell process "Dudelino" to click menu bar item 4 of menu bar 1' 2>&1 | head -2; sleep 1; screencapture -x "$B/menue.png"
osascript -e 'tell application "System Events" to key code 53' 2>/dev/null
osascript -e 'tell application "Dudelino" to quit' 2>&1; sleep 4
if kill -0 $pid 2>/dev/null; then ok 1 "Beenden beendet das Programm"; screencapture -x "$B/beenden.png"; kill $pid; else ok 0 "Beenden beendet das Programm"; fi
cat "$B/app.log" | head -20

ditto -x -k out/proben.zip "$RUNNER_TEMP/proben"
sed "s#@B@#$B#; s#@APP@#$RUNNER_TEMP/proben/Dudelino.app#" scripts/desk/echt-mac.txt > "$RUNNER_TEMP/schritte.txt"
DUDELINO_PROBE="$RUNNER_TEMP/schritte.txt" "$RUNNER_TEMP/proben/Dudelino.app/Contents/MacOS/Dudelino" > "$B/proben.log" 2>&1 &
pid=$!
for i in $(seq 1 240); do kill -0 $pid 2>/dev/null || break; sleep 1; done
kill -0 $pid 2>/dev/null && { ok 1 "das Durchklicken wird fertig"; kill $pid; }
wait $pid; ende=$?
grep PROBE "$B/proben.log" | cut -c1-400
if [ "$ende" != 0 ]; then echo "Das Programm endete mit $ende"; sleep 5; for f in ~/Library/Logs/DiagnosticReports/Dudelino*; do [ -f "$f" ] && cp "$f" "$B/" && head -c 6000 "$f"; done; fi
grep -q 'PROBE done' "$B/proben.log"; ok $? "alle Schritte"
! grep -E 'FEHLER|KEINE ANTWORT|panicked' "$B/proben.log"; ok $? "ohne Fehler der Seite"
grep -q 'Testname ä' /Volumes/TONUINO/tonuino-studio.json; ok $? "der neue Name steht auf der Karte"
hdiutil detach /Volumes/TONUINO -force >/dev/null 2>&1
echo "$fehl Fehler"
[ "$fehl" = 0 ]
