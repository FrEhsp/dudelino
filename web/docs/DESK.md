# Dudelino für Windows und Mac (`src/desk`)

Beide Apps sind ein Tauri-Fenster (`src-tauri/`) mit den **Seiten und Abläufen der Web-Version** (`src/bs`). Nur die
Bausteine und der Rahmen kommen je System aus einem eigenen Baukasten:

| | Windows (`src/desk/win`) | Mac (`src/desk/mac`) |
|---|---|---|
| Baukasten | Fluent UI React v9 (Microsoft), läuft über preact/compat | was macOS selbst mitbringt: Bedienelemente von WebKit (`appearance: auto`), Systemfarben, SF-Schrift, SF Symbols, Menüleiste, Kontextmenüs, Seitenleisten-Material |
| Symbole | `@fluentui/react-icons` | SF Symbols über `src-tauri` (im Browser Bootstrap Icons als Ersatz) |
| Rahmen | NavDrawer links | Seitenleiste links, Symbolleiste oben, native Menüleiste |

`vite.desk.config.ts` (Umgebungsvariable `DESK=win|mac`) tauscht beim Bauen aus: `bs/main.tsx` → `desk/main.tsx`,
`bs/ui.tsx` → `desk/<os>/ui.tsx`, die Stylesheets (`desk/<os>/stile.ts`) und `desk/<os>/system.tsx` (Hülle, Leiste).
Eine Datei unter `src/desk/` bekommt mit `../../bs/ui` das Original. `rahmen` in `bs/app.tsx`: `Leiste` (links),
`Meldung` (eine Meldung unten). `__DESK__` ist `'win'`, `'mac'` oder `''` (Web).

Regeln
- `src/bs` bleibt gemeinsam mit der Web-Version: dort nur ändern, was allen dient, klein und ohne Umbauten (die
  Web-Version wird parallel weiterentwickelt, jede Änderung dort muss sich leicht zusammenführen lassen).
- Die Bausteine behalten dieselben Eigenschaften (Props) und die Klassen-Haken, die Seiten, `fenster.tsx`, `app.tsx`
  und die Klick-Tests (`scripts/bs/klick-*.mjs`) suchen (`btn`, `btn-primary`, `list-group-item`, `row-title`,
  `modal-content`, `modal-footer`, `dropdown-menu`, `dropdown-item`, `nav-page`, `scroller`, `headerbar` …), nur ohne
  das Aussehen von Bootstrap/Adwaita.
- Wie breit eine Seite ist, sagen Container-Abfragen (`seite` um den Seiteninhalt, `stickerliste`, `blatt`), nicht die
  Fensterbreite: die Leiste nimmt Platz weg. Ab welcher Fensterbreite der Ordner neben dem Regal steht, setzt der Rahmen
  mit `setzeDarueberBis` (`bs/fenster.tsx`; Windows je nach breiter oder schmaler Leiste).
- Nichts aus dem Netz laden: alles liegt im Programm.

Bauen und ansehen (im Browser läuft die Web-Platform mit der erfundenen Karte):

```sh
DESK=win LOETPLAN_GESAMT=off SOURCES_RELEASE_CHECK=off npx vite build --config vite.desk.config.ts --outDir /tmp/desk-win --emptyOutDir
DIST=/tmp/desk-win BENCH_CARD=mia node scripts/bs/foto.mjs /tmp/fotos-win regal,fach:3,sticker 1280x800,1440x900 beide
# Klick-Tests der Web-Version: der Übersetzer macht aus Reiterleiste und Hauptmenü die Seitenleiste.
BENCH_CARD=mia DESK=win DIST=/tmp/desk-win node --import ./scripts/desk/uebersetzer.mjs scripts/bs/klick-meinebox.mjs
for t in scripts/desk/klick-*.mjs; do DIST=/tmp/desk-win node $t; done
```

`scripts/desk/klick-*.mjs` prüfen die Tauri-Platform mit nachgemachtem Tauri (`falsches-tauri.mjs`: SD-Karte,
NFC-Leser, Drucker, Dateidialoge), jeweils als Windows und als Mac
(`klick-papierkorb.mjs`: Gelöschtes zurückholen; `klick-kopie-sicher.mjs`: Fälle, in denen die Arbeitskopie etwas verlieren könnte; `klick-leiste.mjs` nur Windows: Leiste, Zurück, Breiten; `klick-mac.mjs` nur Mac: Meldungen, Seitenleiste). Was es nur im Browser gibt, nimmt
`src/features/help/desktopHelp.ts` aus der Hilfe; `src/bs/desktop.tsx` ist, was nur die Desktop-App tut.

## Klick-Tests der Web-Version

Was dabei rot sein darf: Teile für Handy und Tablet, für den Browser (Adressleiste, ohne Netz, Firefox, Sicherheitsregeln)
und mit `LOETPLAN_GESAMT=off` die Gesamtpläne. Alles andere ist ein Fehler.

## Pakete und echte Rechner

`.github/workflows/windows-mac.yml` läuft bei jedem Push auf `claude/**`:
1. **Oberfläche bauen** (Linux): beide Fassungen, nur einmal. Auf Windows wird die Oberfläche nicht gebaut.
2. **Windows bauen / Mac bauen**: Installer mit WebView2 (`Dudelino_<v>_Windows.exe`), kleiner Installer, der WebView2 nur bei
   Bedarf holt (`…_klein.exe`), dmg für Apple-Chip und Intel.
3. **Starten und durchklicken** auf Windows 11, Windows Server 2025, macOS 26 und 15 (Intel und Apple-Chip), mit einer erfundenen
   SD-Karte auf einem eigenen Laufwerk. Windows über den Debug-Anschluss von WebView2 (`scripts/desk/echt-windows.*`), Mac mit einem
   Programm, das die Schritte aus `scripts/desk/echt-mac.txt` abarbeitet (`--features proben`, `src-tauri/src/proben.rs`).
   Die Fotos liegen als `bilder-<rechner>` bei den Artifacts.

Beide Pakete sind nicht signiert. Windows: „Weitere Informationen“, dann „Trotzdem ausführen“. Mac: Systemeinstellungen,
Datenschutz & Sicherheit, „Dennoch öffnen“.
