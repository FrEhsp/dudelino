// Der Reiter „Werkstatt“ wie baueWerkstatt() und sichernSeite() in main.ts der GTK-App 0.4.9: die schlanke Fassung
// (Frank 12.11.: „wirkt überladen“), 12 Zeilen in 4 Gruppen, ohne Untertitel. Links „Die Box“ und „Bauen und testen“,
// rechts „SD-Karte“ und „Drucken“; unter etwa 760 px untereinander. Zeilen, die die SD-Karte brauchen, sind ohne
// offene SD-Karte ausgegraut. Die Seite lädt erst, wenn man den Reiter öffnet (app.tsx), jedes Werkzeug erst mit seiner Zeile.
// Was doppelt war, steht nur an einer Stelle: Einzeltests unter „Box testen“, „Gründlich prüfen“ unter „SD-Karte prüfen“,
// „Zahlen und Bytes“ unter „Viele Karten“, Sichern, Umziehen und Kopieren auf der Unterseite „Sichern und umziehen“.
import { plat, platform } from '../app/state';
import { karteBereit, push, zeigeWerkzeug } from './fenster';
import { fotoModus } from './foto';
import { Group, Page, Row } from './ui';

// Jedes Werkzeug lädt erst, wenn seine Zeile gedrückt wird (zeigeWerkzeug() in fenster.tsx, mit Adresse
// #/werkstatt/<name>): der Reiter selbst lädt nur diese Datei, nicht die ganze Werkstatt-Logik (Audit 2, Nr. 64).
const wz = (name: string) => () => zeigeWerkzeug(name);

/**
 * Eine Zeile: Titel, Symbol, was sie öffnet; `karte`: geht nur mit offener SD-Karte; `sd`: braucht einen Weg zur
 * SD-Karte (Ordnerzugriff oder Einlesen), `ordner`: braucht Ordnerzugriff (Sicherung zurückspielen schreibt auf eine
 * SD-Karte, die noch nicht offen ist). Im Handy-Browser gibt es beides nicht: dann grau wie „SD-Karte prüfen“ (G1).
 */
interface Zeile { t: string; u?: string; i: string; tun: () => unknown; karte?: boolean | 'sd' | 'ordner'; nur?: () => boolean }
const Z = (t: string, i: string, tun: () => unknown, karte: Zeile['karte'] = false, u?: string, nur?: () => boolean): Zeile => ({ t, i, tun, karte, u, nur });

/** Ob die Zeile gerade gesperrt ist. */
function gesperrt(z: Zeile, da: boolean): boolean {
  const p = platform.value;
  const ordner = !!p?.capabilities.sd;
  if (z.karte === 'ordner') return !ordner;
  if (z.karte === 'sd') return !ordner && !p?.cardSnapshot;
  return !!z.karte && !da;
}

function Zeilen({ zeilen }: { zeilen: Zeile[] }) {
  const da = karteBereit.value;
  return (
    <>
      {zeilen.filter((z) => !z.nur || z.nur()).map((z) => (
        <Row key={z.t} title={z.t} subtitle={z.u} icon={z.i} chevron disabled={gesperrt(z, da)} onClick={() => void z.tun()} />
      ))}
    </>
  );
}

/** Eine Unterseite mit einigen Zeilen, die je ein Werkzeug öffnen (zeilenSeite() der GTK-App). */
function zeilenSeite(titel: string, zeilen: Zeile[], tag: string) {
  push(titel, () => <Page titel={titel}><Group><Zeilen zeilen={zeilen} /></Group></Page>, tag);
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
    Z('SD-Karte sichern', 'floppy', wz('karte-sichern'), true, undefined, () => !plat().cardSnapshot),
    Z('SD-Karte neu aufbauen', 'arrow-clockwise', wz('neu-aufbauen'), true, 'Sichern, formatieren, zurückspielen'),
    Z('Auf eine neue SD-Karte umziehen', 'sd-card', wz('umziehen'), true),
    Z('Sicherung zurückspielen', 'arrow-counterclockwise', wz('zurueckspielen'), 'ordner'),
    // Eine eingelesene Kopie (Firefox, Safari) lässt sich nicht kopieren, wie in 0.7.4.
    Z('Auf eine andere SD-Karte kopieren', 'copy', wz('kopieren'), true, 'Gleiche Ordner für eine zweite Box', () => !plat().cardSnapshot),
    // Nur im Browser ohne Schreibzugriff (Firefox, Safari): das Paket von Hand auf die SD-Karte bringen.
    Z('Paket auf die SD-Karte bringen', 'box-seam', wz('paket'), false, undefined, () => !!plat().cardSnapshot),
  ], 'sichern');
}

const LINKS: [string, Zeile[]][] = [
  ['Die Box', [
    Z('Box einstellen', 'sliders', wz('einstellen')),
    Z('Systemansagen', 'volume-up', wz('ansagen'), 'sd'),
    Z('Spezialkarten', 'star', wz('spezialkarten')),
    Z('Tasten beschriften', 'grid-3x3-gap', wz('beschriften')),
  ]],
  ['Bauen und testen', [
    Z('Lötplan', 'diagram-3', wz('loetplan')),
    Z('Firmware aufspielen', 'cpu', wz('firmware')),
    Z('Box testen', 'check2-circle', wz('testen')),
  ]],
];
const RECHTS: [string, Zeile[]][] = [
  ['SD-Karte', [
    Z('SD-Karte prüfen', 'sd-card', wz('pruefen'), true),
    Z('Sichern und umziehen', 'floppy', wz('sichern')),
  ]],
  ['Drucken', [
    Z('Viele Karten auf einmal', 'card-list', wz('viele')),
    Z('Inhaltsliste', 'file-earmark-text', wz('inhaltsliste'), true),
    Z('Drucker einrichten', 'printer', wz('drucker')),
  ]],
];

function Spalte({ gruppen }: { gruppen: [string, Zeile[]][] }) {
  return (
    <div class="werkstatt-spalte">
      {gruppen.map(([titel, zeilen]) => <Group key={titel} title={titel}><Zeilen zeilen={zeilen} /></Group>)}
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
