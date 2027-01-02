#!/bin/bash
# Probiert update-einspielen auf dem System, auf dem es läuft (als root, Dudelino ist installiert): nimmt es nur an, was
# es soll, und installiert es das dann auch? Mit eigenem Schlüssel für die Probe, der echte ist nicht hier.
#
#   update-probe.sh NEUES-PAKET FASSUNG      z. B. update-probe.sh Dudelino-Fedora.rpm 99.0.0
set -uo pipefail
paket=$(realpath "$1"); v=$2; art=$(cat /usr/lib/dudelino/paketart)
datei=$(case $art in deb) echo Dudelino-Linux.deb ;; rpm) echo Dudelino-Fedora.rpm ;; arch) echo Dudelino-Arch.pkg.tar.zst ;; esac)
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; cd "$t"
fassung() { case $art in deb) dpkg-query -W -f '${Version}' dudelino ;; rpm) rpm -q --qf '%{VERSION}' dudelino ;; arch) pacman -Q dudelino | sed 's/.* //; s/-.*//' ;; esac; }
alt=$(fassung); fehl=0
openssl genpkey -algorithm ed25519 -out geheim.pem
sed "s#^MCowBQYDK2VwAyEA.*#$(openssl pkey -in geheim.pem -pubout | sed -n 2p)#" /usr/lib/dudelino/update-einspielen > einspielen
grep -q "$(openssl pkey -in geheim.pem -pubout | sed -n 2p)" einspielen || { echo 'FEHL im Skript steht kein Schlüssel'; exit 1; }
unterschrift() { printf '%s' "$1" > l; openssl pkeyutl -sign -inkey geheim.pem -rawin -in l | base64 -w0; }
# pruefe WAS ERWARTETES-ENDE FASSUNG-DANACH SKRIPT LISTE UNTERSCHRIFT PAKET
pruefe() {
  local ende=0 da; sh "$4" "$5" "$6" < "$7" > aus 2>&1 || ende=$?; da=$(fassung)
  if [ "$ende" = "$2" ] && [ "$da" = "$3" ]; then echo "ok   $1"; else echo "FEHL $1: Ende $ende statt $2, installiert ist $da"; tail -n 20 aus; fehl=1; fi
}
summe=$(sha256sum "$paket" | cut -d' ' -f1)
gut="Dudelino $v"$'\n'"$summe  $datei"$'\n'
head -c 1000000 "$paket" > halb; { cat "$paket"; printf x; } > laenger
pruefe 'mit fremdem Schlüssel unterschrieben' 3 "$alt" /usr/lib/dudelino/update-einspielen "$gut" "$(unterschrift "$gut")" "$paket"
pruefe 'ohne Unterschrift' 3 "$alt" einspielen "$gut" '' "$paket"
pruefe 'Liste nachträglich geändert' 3 "$alt" einspielen "${gut/"$v"/99.9.9}" "$(unterschrift "$gut")" "$paket"
pruefe 'anderes Paket' 3 "$alt" einspielen "$gut" "$(unterschrift "$gut")" laenger
pruefe 'halbes Paket' 3 "$alt" einspielen "$gut" "$(unterschrift "$gut")" halb
for f in "$alt" 0.0.1; do l="Dudelino $f"$'\n'"$summe  $datei"$'\n'; pruefe "nicht neuer ($f)" 4 "$alt" einspielen "$l" "$(unterschrift "$l")" "$paket"; done
l="Dudelino $v"$'\n'"$summe  Anderes.deb"$'\n'; pruefe 'steht nicht in der Liste' 3 "$alt" einspielen "$l" "$(unterschrift "$l")" "$paket"
( flock 9; sleep 4 ) 9> /run/dudelino-update.lock & sleep 1
pruefe 'läuft schon' 7 "$alt" einspielen "$gut" "$(unterschrift "$gut")" "$paket"; wait
pruefe 'richtig unterschrieben' 0 "$v" einspielen "$gut" "$(unterschrift "$gut")" "$paket"
[ -z "$(ls -d /var/tmp/dudelino-update.* 2>/dev/null)" ] || { echo 'FEHL in /var/tmp bleibt etwas liegen'; fehl=1; }
exit $fehl
