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
sed "s#@B@#$B#; s#@APP@#$RUNNER_TEMP/proben/Dudelino.app#" web/scripts/desk/echt-mac.txt > "$RUNNER_TEMP/schritte.txt"
node web/scripts/desk/probe-cd.mjs "$RUNNER_TEMP/cd"
vorher=$(ls -d /Volumes/TONUINO/[0-9][0-9] | wc -l)
DUDELINO_CD_PROBE="$RUNNER_TEMP/cd" DUDELINO_PROBE="$RUNNER_TEMP/schritte.txt" "$RUNNER_TEMP/proben/Dudelino.app/Contents/MacOS/Dudelino" > "$B/proben.log" 2>&1 &
pid=$!
for i in $(seq 1 240); do kill -0 $pid 2>/dev/null || break; sleep 1; done
kill -0 $pid 2>/dev/null && { ok 1 "das Durchklicken wird fertig"; kill $pid; }
wait $pid; ende=$?
grep PROBE "$B/proben.log" | cut -c1-400
if [ "$ende" != 0 ]; then echo "Das Programm endete mit $ende"; sleep 5; for f in ~/Library/Logs/DiagnosticReports/Dudelino*; do [ -f "$f" ] && cp "$f" "$B/" && head -c 6000 "$f"; done; fi
grep -q 'PROBE done' "$B/proben.log"; ok $? "alle Schritte"
! grep -E 'FEHLER|KEINE ANTWORT|panicked' "$B/proben.log"; ok $? "ohne Fehler der Seite"
grep -q 'Testname ä' /Volumes/TONUINO/tonuino-studio.json; ok $? "der neue Name steht auf der Karte"
neu=$(ls -td /Volumes/TONUINO/[0-9][0-9] | head -1)
[ "$(ls -d /Volumes/TONUINO/[0-9][0-9] | wc -l)" -eq $((vorher + 1)) ] && [ "$(ls "$neu" | grep -c '^00[1-4]\.mp3$')" = 4 ]; ok $? "vier Titel von der CD liegen in $neu"

# „Jetzt aktualisieren“: das Test-Programm liegt in „Programme“, das dmg dieser Fassung gilt als „neueste“. Gestartet wie
# mit dem Finder (open), damit macOS es als eigenes Programm sieht und nicht als Teil dieses Skripts.
P=/Applications/Dudelino.app/Contents/MacOS/Dudelino
richtig=$(shasum -a 256 "$P" | cut -d' ' -f1)
rm -rf /Applications/Dudelino.app; ditto "$RUNNER_TEMP/proben/Dudelino.app" /Applications/Dudelino.app
node web/scripts/desk/update-server.mjs "$(ls out/Dudelino_*_Mac.dmg)" "$(node -p 'require("./package.json").version')" > "$B/update-server.txt" & server=$!
KEY=$(node web/scripts/desk/update-server.mjs schluessel)
sed "s#@B@#$B#" web/scripts/desk/echt-mac-update.txt > "$RUNNER_TEMP/update.txt"
open /Applications/Dudelino.app --env DUDELINO_PROBE="$RUNNER_TEMP/update.txt" --env DUDELINO_UPDATE=http://127.0.0.1:8123 --env DUDELINO_UPDATE_VON=0.6.0 --env DUDELINO_UPDATE_KEY="$KEY" --stderr "$B/update.log"
sleep 5; alt=$(pgrep -f "^$P" | head -1); neu=
for i in $(seq 1 150); do
  neu=$(pgrep -f "^$P" | head -1)
  [ "$(shasum -a 256 "$P" 2>/dev/null | cut -d' ' -f1)" = "$richtig" ] && [ -n "$neu" ] && [ "$neu" != "$alt" ] && break
  sleep 1
done
sleep 8; screencapture -x "$B/61-nach-update.png"
grep PROBE "$B/update.log" | cut -c1-400; cat "$B/update-server.txt"
! grep -E 'FEHLER|KEINE ANTWORT|panicked' "$B/update.log"; ok $? "Update: Schritte ohne Fehler"
[ "$(shasum -a 256 "$P" | cut -d' ' -f1)" = "$richtig" ]; ok $? "Update: das Programm ist jetzt das aus dem dmg"
[ -n "$neu" ] && [ "$neu" != "$alt" ]; ok $? "Update: Dudelino startet von selbst neu ($alt, $neu)"
codesign --verify --deep --strict /Applications/Dudelino.app; ok $? "Update: das Programm ist heil"
[ -z "$(ls -A /Applications | grep '^\.Dudelino')" ]; ok $? "Update: nichts Altes bleibt liegen"
osascript -e 'tell application "Dudelino" to quit' 2>/dev/null; sleep 4

# Von selbst: leise geladen, beim Beenden getauscht, ohne neu zu starten.
rm -rf /Applications/Dudelino.app; ditto "$RUNNER_TEMP/proben/Dudelino.app" /Applications/Dudelino.app
curl -s http://127.0.0.1:8123/modus/gut
sed "s#@B@#$B#" web/scripts/desk/echt-mac-schliessen.txt > "$RUNNER_TEMP/schliessen.txt"
open /Applications/Dudelino.app --env DUDELINO_PROBE="$RUNNER_TEMP/schliessen.txt" --env DUDELINO_UPDATE=http://127.0.0.1:8123 --env DUDELINO_UPDATE_VON=0.6.0 --env DUDELINO_UPDATE_KEY="$KEY" --stderr "$B/schliessen.log"
for i in $(seq 1 120); do [ "$(shasum -a 256 "$P" 2>/dev/null | cut -d' ' -f1)" = "$richtig" ] && break; sleep 1; done
sleep 6
grep PROBE "$B/schliessen.log" | cut -c1-400
! grep -E 'FEHLER|KEINE ANTWORT|panicked|update on closing' "$B/schliessen.log"; ok $? "Von selbst: Schritte ohne Fehler"
[ "$(shasum -a 256 "$P" | cut -d' ' -f1)" = "$richtig" ]; ok $? "Von selbst: beim Beenden installiert"
[ -z "$(pgrep -f "^$P")" ]; ok $? "Von selbst: Dudelino startet nicht neu"
codesign --verify --deep --strict /Applications/Dudelino.app; ok $? "Von selbst: das Programm ist heil"
[ -z "$(ls -A /Applications | grep '^\.Dudelino')" ]; ok $? "Von selbst: nichts Altes bleibt liegen"
kill $server

hdiutil detach /Volumes/TONUINO -force >/dev/null 2>&1
echo "$fehl Fehler"
[ "$fehl" = 0 ]
