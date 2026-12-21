# Dudelino im Browser

Das ist die Web-Version von Dudelino. Die Oberfläche liegt in `src/bs`, der Kern in `src/core`
und `src/features` ist eine eigene Kopie, die an einigen Stellen vom Linux-Kern im Hauptordner
abweicht.

Chrome und Edge schreiben direkt auf die SD-Karte. Firefox und Safari packen alles Neue in ein
Paket für die Karte. Karten über einen NFC-Leser am Computer gehen nur mit der Linux-Version.

Bauen:

```sh
npm ci
SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir dist-bs
```

Die Lötpläne holt der Bau aus `../gtk/paket/usr/lib/dudelino/bilder/loetplan/gesamt/`
(anderer Ort: `LOETPLAN_GESAMT=...`). Der Ordner `dist-bs` muss über einen Webserver laufen.

Lizenz und Hinweise zu Logo, Schriften, Lötplänen und Firmware: siehe [README im Hauptordner](../README.md).
