// Der Reiter „Werkstatt“ wie baueWerkstatt() und sichernSeite() in main.ts der GTK-App 0.4.9: die schlanke Fassung
// (Frank 12.11.: „wirkt überladen“), 13 Zeilen in 5 Gruppen, Unterzeilen nur, wo der Name nicht reicht (E2). Links „Die Box“ und „Bauen und testen“,
// rechts „SD-Karte“, „Drucken“ und „Hilfe“; unter etwa 760 px untereinander. Zeilen, die die SD-Karte brauchen, sind ohne
// offene SD-Karte ausgegraut, mit dem Grund darunter. Die Seite lädt erst, wenn man den Reiter öffnet (app.tsx), jedes Werkzeug erst mit seiner Zeile.
// Was doppelt war, steht nur an einer Stelle: Einzeltests unter „Box testen“, „Gründlich prüfen“ unter „SD-Karte prüfen“,
// „Zahlen und Bytes“ unter „Viele Karten“, Sichern, Umziehen und Kopieren auf der Unterseite „Sichern und umziehen“.
import { handheldWord } from '../app/device';
import { card, plat, platform } from '../app/state';
import { beispielOffen, karteBereit, push, zeigeKarteEinrichten, zeigeWerkzeug, zeigeHilfe } from './fenster';
import { fotoModus } from './foto';
import { useZuletztGesichert } from './gesichert';
import { Group, Page, Row } from './ui';

// Jedes Werkzeug lädt erst, wenn seine Zeile gedrückt wird (zeigeWerkzeug() in fenster.tsx, mit Adresse
// #/werkstatt/<name>): der Reiter selbst lädt nur diese Datei, nicht die ganze Werkstatt-Logik (Audit 2, Nr. 64).
const wz = (name: string) => () => zeigeWerkzeug(name);

/**
 * Eine Zeile: Titel, Symbol, was sie öffnet; `karte`: geht nur mit offener SD-Karte; `sd`: braucht einen Weg zur
 * SD-Karte (Ordnerzugriff oder Einlesen), `ordner`: braucht Ordnerzugriff (Sicherung zurückspielen schreibt auf eine
 * SD-Karte, die noch nicht offen ist). Im Handy-Browser gibt es beides nicht: dann grau wie „SD-Karte prüfen“ (G1).
 */
interface Zeile { t: string; u?: string; /** Unterzeile: wann zuletzt gesichert */ gesichert?: boolean; i: string; tun: () => unknown; karte?: boolean | 'sd' | 'ordner'; nur?: () => boolean; /** schreibt auf den Computer oder eine andere SD-Karte: nicht im Beispiel */ echt?: boolean; /** braucht die Box am USB: das geht am Handy nicht */ usb?: boolean }
const Z = (t: string, i: string, tun: () => unknown, karte: Zeile['karte'] = false, u?: string, nur?: () => boolean): Zeile => ({ t, i, tun, karte, u, nur });

/** Warum die Zeile gerade gesperrt ist, oder nichts, wenn sie geht. */
function gesperrt(z: Zeile, da: boolean): string | undefined {
  if (z.echt && beispielOffen.value) return 'Im Beispiel nicht möglich';
  const p = platform.value;
  if (z.usb && p?.handheld && !p.capabilities.serial) return `Im ${handheldWord()}-Browser nicht möglich`;
  const ordner = !!p?.capabilities.sd, einlesen = !!p?.cardSnapshot;
  if (!z.karte || (z.karte === 'ordner' ? ordner : z.karte === 'sd' ? ordner || einlesen : da)) return undefined;
  if (!ordner && !einlesen) return p?.handheld ? `Im ${handheldWord()}-Browser nicht möglich` : 'In diesem Browser nicht möglich';
  if (z.karte === 'ordner') return 'Nur in Chrome oder Edge';
  return ordner ? 'Erst SD-Karte öffnen' : 'Erst SD-Karte einlesen';
}

/** Die Zeilen einer Gruppe; gilt derselbe Grund für alle grauen und sind es mehrere, steht er einmal über der Liste. */
function ZeilenGruppe({ titel, zeilen }: { titel?: string; zeilen: Zeile[] }) {
  const da = karteBereit.value;
  const gesichert = useZuletztGesichert(da ? card.value?.catalog?.id : undefined);
  const liste = zeilen.filter((z) => !z.nur || z.nur()).map((z) => ({ z, grund: gesperrt(z, da) }));
  const gruende = liste.flatMap((x) => (x.grund ? [x.grund] : []));
  const einmal = gruende.length > 1 ? gruende.find((g, i) => gruende.indexOf(g) !== i) : undefined;
  return (
    <Group title={titel} desc={einmal && (gruende.length === liste.length ? `${einmal}.` : `Graue Zeilen: ${einmal[0].toLowerCase()}${einmal.slice(1)}.`)}>
      {liste.map(({ z, grund }) => (
        <Row key={z.t} title={z.t} subtitle={grund && grund !== einmal ? grund : z.gesichert ? gesichert : z.u} icon={z.i} chevron disabled={!!grund} onClick={() => void z.tun()} />
      ))}
    </Group>
  );
}

/** Eine Unterseite mit einigen Zeilen, die je ein Werkzeug öffnen (zeilenSeite() der GTK-App). */
function zeilenSeite(titel: string, zeilen: Zeile[], tag: string) {
  push(titel, () => <Page titel={titel}><ZeilenGruppe zeilen={zeilen} /></Page>, tag);
}

/** „Tasten beschriften“: eine Auswahlseite statt einer Rückfrage (GTK 0.4.9, Layout N8). */
export function tastenBeschriften() {
  zeilenSeite('Tasten beschriften', [
    Z('Tastenzettel', 'file-earmark-text', wz('bedienkarte'), false, 'Ein Blatt mit allen Tasten'),
    Z('Tasten-Sticker', 'record-circle', wz('tastensticker'), false, 'Kleine Sticker für die Tasten'),
  ], 'tasten');
}

/** „Sichern und umziehen“: SD-Karte neu aufbauen, umziehen, zurückspielen, kopieren auf einer Seite; im Browser ohne
 * Schreibzugriff statt Kopieren „Paket auf die SD-Karte bringen“. */
export function sichernUndUmziehen() {
  zeilenSeite('Sichern und umziehen', [
    // Nur sichern (GTK 0.4.55, Frank 15.11.: „Wo mach ich hier die Sicherung“).
    { ...Z('SD-Karte sichern', 'floppy', wz('karte-sichern'), true, undefined, () => !plat().cardSnapshot), gesichert: true },
    Z('SD-Karte neu aufbauen', 'arrow-clockwise', wz('neu-aufbauen'), true, 'Sichern, formatieren, zurückspielen'),
    Z('Auf eine neue SD-Karte umziehen', 'sd-card', wz('umziehen'), true),
    Z('Sicherung zurückspielen', 'arrow-counterclockwise', wz('zurueckspielen'), 'ordner'),
    // Eine eingelesene Kopie (Firefox, Safari) lässt sich nicht kopieren, wie in 0.7.4.
    Z('Auf eine andere SD-Karte kopieren', 'copy', wz('kopieren'), true, 'Gleiche Ordner für eine zweite Box', () => !plat().cardSnapshot),
    // Nur im Browser ohne Schreibzugriff (Firefox, Safari): das Paket von Hand auf die SD-Karte bringen.
    Z('Paket auf die SD-Karte bringen', 'box-seam', wz('paket'), false, undefined, () => !!plat().cardSnapshot),
  ].map((z) => ({ ...z, echt: true })), 'sichern');
}

const LINKS: [string, Zeile[]][] = [
  ['Die Box', [
    Z('Box einstellen', 'sliders', wz('einstellen')),
    Z('Systemansagen', 'volume-up', wz('ansagen'), 'sd', 'Was die Box selbst sagt, etwa im Menü'),
    Z('Spezialkarten', 'star', wz('spezialkarten'), false, 'Schlummern, Stopptanz, Admin-Karte'),
    // Nur in der Desktop-App: der NFC-Leser hängt am Computer.
    Z('Karte lesen oder löschen', 'upc-scan', wz('karte-lesen'), false, 'Mit dem NFC-Leser am Computer', () => plat().capabilities.nfcReader),
    Z('Tasten beschriften', 'grid-3x3-gap', wz('beschriften')),
  ]],
  ['Bauen und testen', [
    Z('Lötplan', 'diagram-3', wz('loetplan')),
    { ...Z('Firmware aufspielen', 'cpu', wz('firmware'), false, 'Das Programm der Box, per USB'), usb: true },
    { ...Z('Box testen', 'check2-circle', wz('testen')), usb: true },
  ]],
];
const RECHTS: [string, Zeile[]][] = [
  ['SD-Karte', [
    Z('SD-Karte prüfen', 'sd-card', wz('pruefen'), true),
    Z('Sichern und umziehen', 'floppy', wz('sichern'), 'sd'),
  ]],
  [__DESK__ ? 'Karten und Drucken' : 'Drucken', [
    // Im Web steht das im Hauptmenü.
    Z('Karte einrichten', 'credit-card-2-front', () => zeigeKarteEinrichten(), false, undefined, () => !!__DESK__),
    Z('Viele Karten auf einmal', 'card-list', wz('viele')),
    Z('Inhaltsliste', 'file-earmark-text', wz('inhaltsliste'), true, 'Alle Ordner und Titel zum Ausdrucken'),
    Z('Drucker einrichten', 'printer', wz('drucker')),
  ]],
  ['Hilfe', [
    Z('Klappt was nicht?', 'question-circle', () => zeigeHilfe(), false, 'Box bleibt stumm, spielt falsch oder nimmt die Karte nicht'),
  ]],
];

function Spalte({ gruppen }: { gruppen: [string, Zeile[]][] }) {
  return (
    <div class="werkstatt-spalte">
      {gruppen.map(([titel, zeilen]) => <ZeilenGruppe key={titel} titel={titel} zeilen={zeilen} />)}
    </div>
  );
}

/** Der Reiter „Werkstatt“: eine rollende Seite ohne eigene Kopfleiste. */
export function WerkstattSeite() {
  return (
    <div class="scroller">
      <div class="werkstatt">
        <Spalte gruppen={LINKS} />
        <Spalte gruppen={RECHTS} />
      </div>
    </div>
  );
}

fotoModus('tasten', () => tastenBeschriften());
fotoModus('sichern', () => sichernUndUmziehen());
