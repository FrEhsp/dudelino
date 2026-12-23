#!/bin/bash
# Fensterbilder vom Mac für die Startseite auf GitHub (.github/workflows/bilder.yml), nach bilder/.
set -uo pipefail
mkdir -p bilder; B="$PWD/bilder"
K="$RUNNER_TEMP/karte.dmg"
hdiutil create -size 512m -fs "MS-DOS FAT32" -volname TONUINO -layout NONE "$K" >/dev/null
hdiutil attach "$K"
tar -xf out/karte.tar -C /Volumes/TONUINO
ditto -x -k out/proben.zip "$RUNNER_TEMP/proben"
# Nur das Fenster, mit seinen runden Ecken: die Nummer des Fensters weiß CoreGraphics.
cat > "$RUNNER_TEMP/fenster.swift" <<'S'
import CoreGraphics
let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]
for w in l where (w["kCGWindowOwnerName"] as? String) == "Dudelino" && (w["kCGWindowLayer"] as? Int) == 0 { print(w["kCGWindowNumber"] as! Int); break }
S
swiftc -o "$RUNNER_TEMP/fenster" "$RUNNER_TEMP/fenster.swift"
cat > "$RUNNER_TEMP/foto.sh" <<S
#!/bin/bash
n="\$("$RUNNER_TEMP/fenster")"; echo "Fenster \$n"
/usr/sbin/screencapture -x -o -l"\$n" "$B/\$1.png"
S
chmod +x "$RUNNER_TEMP/foto.sh"
sed "s#@B@#$B#; s#@F@#$RUNNER_TEMP/foto.sh#" scripts/desk/bilder-mac.txt > "$RUNNER_TEMP/schritte.txt"
DUDELINO_PROBE="$RUNNER_TEMP/schritte.txt" "$RUNNER_TEMP/proben/Dudelino.app/Contents/MacOS/Dudelino" > "$B/proben.log" 2>&1 &
pid=$!
for i in $(seq 1 180); do kill -0 $pid 2>/dev/null || break; sleep 1; done
kill $pid 2>/dev/null
grep PROBE "$B/proben.log" | cut -c1-300
ls -l "$B"
grep -q 'PROBE done' "$B/proben.log"
