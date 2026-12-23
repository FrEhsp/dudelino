// „Meine Box“: Regal mit allen Fächern; rechts die Seitenleiste mit dem offenen Fach oder „Noch zu tun“.
// Wie baueRegal()/zeige() in main.ts der GTK-App 0.4.9: „Noch zu tun“ ist ein flacher Knopf über dem Regal,
// die Seitenleiste ist zu, bis ein Fach oder „Noch zu tun“ offen ist (auch im breiten Fenster).
import { effect } from '@preact/signals';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, coverUrlFor, hasCover, openCardKey, openVolume, platform, shownMemory, updateCatalog, type CardState } from '../app/state';
import { buildShelf, folderFingerprint, type ShelfItem } from '../core/tonuino/catalog';
import { isAutoFixable } from '../core/tonuino/repair';
import { todoGroups, type TodoGroup, type TodoItem } from '../core/tonuino/todo';
import { CATALOG_FILE, helperFolders } from '../core/tonuino/sd';
import { formatBytes } from '../app/format';
import { autoCovers, openProposals } from '../features/covers/autoCoverState';
import { canFixOn, writeNoticeKind } from '../features/box/writeAccess';
import { auswerfen, kannAuswerfen } from './app';
import { ausListe, auswurf, beispielOffen, beispielZu, dialoge, fachFragtErst, flach, frage, leisteOffen, meldung, minuten, nachladen, nr2, offenesFach, oeffnen, ordnerDarueber, schmal, schreibe, seiten, seitenleiste, tab, toasts, zeigeZuTun } from './fenster';
import { Aufklapp, HeaderBar, Icon, Knopf, Menu, Spinner, StatusPage, EntryRow, Group, Row, useKontext, zeigeKontextMenue, type MenuItem } from './ui';
import { CoverSuche, Einrichten, ansagenKommen, GemerktesRegal, Hinweise, MerkZeile, OhneKarte, aendern, freiText, mussEingerichtetWerden, paketWartetAufKarte, useSuche } from './regalextras';
import { snapshotOfCard } from '../app/pending';
import { timeOfDay } from '../features/box/packageTexts';
import { abStartSpielen, angabenAuf, coverAendern, FachSeite, fachSchliessen, fachWechseln, gesundheit, gibtGeloeschtes, hinzufuegen, hinzuStand, infosNeuSuchen, karteAufbauen, listenAnpassen, ohneCover, ordnerBenennen, ordnerLoeschen, paket, reihePacken, zurueckholenDialog } from './kartenteil';
import { fest, stickerFuer, zeigeKarteEinrichten, vonHand, wegSatz } from './fenster';
import { grundFuer } from './kartenwechsel';
import { regalLang, regalWahl, regalWahlWeg, regalWahlMenue } from './regalwahl';
import { Coverbild } from './coverbild';
import { chooseCardFolder } from '../app/pending';
import { fotoModus } from './foto';
import { kopieLaufwerk } from './kopiezustand';

export const FARBEN = ['#c0392b', '#2e86c1', '#d68910', '#239b56', '#7d3c98', '#ca6f1e', '#17a589', '#a93226'];
export const kantenFarbe = (s: ShelfItem) => s.entry?.color ?? FARBEN[s.number % FARBEN.length];

/** Die Nummer eines Ordners: in der weißen Pille wie auf dem Sticker, auf jeder Farbe gut zu lesen. */
export const OrdnerNr = ({ nr }: { nr: number }) => <span class="ordner-nr badge rounded-pill bg-white text-dark numeric">{nr2(nr)}</span>;
/** Schrift auf einer Ordnerfarbe: weiß oder dunkel, was besser zu lesen ist (immer mindestens 4,5:1). */
export function schriftAuf(farbe: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => { const v = parseInt(farbe.slice(i, i + 2), 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000' : '#fff';
}

/**
 * „Noch zu tun“ (Kern: todo.ts): Fehler zuerst, gleiche Befunde in einer Gruppe. Fehlende Systemansagen und eine unlesbare
 * Namensliste stehen als Banner über dem Regal. Ein Rest von „Titel hinzufügen“ (SD-Karte beim Übertragen gezogen) zählt
 * wie die Marke eines abgebrochenen Kopierens; seine Zeile führt zu „Rest übertragen“ (Audit 2, Nr. 19).
 */
function zuTunGruppen(regal: readonly ShelfItem[], c: CardState | null, mitBericht = true): TodoGroup[] {
  const rest = regal.filter((s) => s.folder && restWartet(s.number)).map((s) => s.number);
  return todoGroups(regal, mitBericht ? c?.report : undefined, { interrupted: [...(c?.scan?.interruptedTransfers ?? []), ...rest], namesUnreadable: c?.unreadable?.includes(CATALOG_FILE), busy: new Set(c?.scan?.tempDirs.flatMap(helperFolders)) });
}
/** Was bei einem Ordner noch zu tun ist, in einem kurzen Satz (für die Zeilen im Regal). Leer: nichts. */
export function zuTun(s: ShelfItem): string | null {
  const [g] = zuTunGruppen([s], card.peek(), false);
  return g ? [g.title, g.items[0].detail].filter(Boolean).join(' · ') : null;
}

/** Wartet ein Rest der letzten Übertragung für Ordner `nr`? */
export function restWartet(nr: number): boolean {
  const sess = hinzuStand();
  return sess?.phase === 'done' && !!sess.result?.rest.some((a) => a.target === nr);
}

/** Das Regal zur Karte (für andere Seiten, z. B. Fach, Karte einrichten). */
export function regalVon(c: CardState | null): ShelfItem[] {
  return c?.scan ? buildShelf(c.scan, c.catalog ?? null) : [];
}

/** Ein Feld in der Leiste des Ordners suchen, sobald sie da ist, und hineinspringen (Rechtsklick „Umbenennen“). */
function feldInLeiste(titel: string, versuche = 30) {
  angabenAuf.value = offenesFach.peek();
  const label = [...document.querySelectorAll<HTMLLabelElement>('.split-sidebar .entry-row label')].find((l) => l.textContent === titel);
  const feld = label ? document.getElementById(label.htmlFor) as HTMLInputElement | null : null;
  if (feld) { feld.focus(); feld.select(); return; }
  if (versuche > 0) setTimeout(() => feldInLeiste(titel, versuche - 1), 50);
}

/** „Umbenennen“ (Menü, F2): das Feld in der Leiste. */
export const nameInLeiste = () => feldInLeiste('Name');

/** Rechtsklick auf ein Album: was in seiner Leiste geht (Frank 14.11., wie GTK 0.4.38). Die Leiste geht dabei auf. */
export function albumMenue(s: ShelfItem, x: number, y: number, el: HTMLElement) {
  const nr = s.number;
  // Steckt inzwischen eine andere SD-Karte, meint die Nummer dort einen anderen Ordner.
  const key = openCardKey();
  // Ein anderer Tab kann die Nummer inzwischen vergeben haben, auch während im offenen Ordner noch gefragt wird.
  const war = s.folder && offenesFach.peek() !== nr ? folderFingerprint(s.folder) : undefined;
  const jetzt = () => { const f = card.peek()?.scan?.folders.find((x) => x.number === nr); return f && folderFingerprint(f); };
  const hier = (tun: () => void) => () => { const grund = grundFuer(key) ?? (war && war !== jetzt() ? `Ordner ${nr2(nr)} hat sich geändert.` : null); if (grund) meldung(grund); else tun(); };
  const auf = (tun: () => void) => hier(() => fachWechseln(nr, hier(tun)));
  const items: MenuItem[] = [
    { label: 'Abspielen', onClick: auf(() => (abStartSpielen.value = nr)) },
    { divider: true },
    { label: 'Umbenennen', kuerzel: 'F2', onClick: auf(() => feldInLeiste('Name')) },
    { label: 'Interpret ändern', onClick: auf(() => feldInLeiste('Interpret oder Autor')) },
    { label: 'Cover ändern …', onClick: auf(() => coverAendern(s)) },
    { label: 'Infos neu suchen …', onClick: auf(() => infosNeuSuchen(nr)) },
    { divider: true },
    { label: 'Karte einrichten …', onClick: auf(() => zeigeKarteEinrichten(nr)) },
    { label: 'Sticker drucken', onClick: auf(() => stickerFuer(nr)) },
    { divider: true },
    { label: 'Löschen', kuerzel: 'Entf', danger: true, onClick: auf(() => void ordnerLoeschen(s, key)) },
  ];
  zeigeKontextMenue(x, y, items, el);
}

/** Rechtsklick und langes Drücken an einer Kachel oder Zeile des Regals. `gewaehlt`: die gewählten Ordner, soweit zu sehen. */
export function useOrdnerKontext(s: ShelfItem, gewaehlt: ShelfItem[]) {
  // Das Menü nur auf der eingesteckten SD-Karte: eine gemerkte Box (ohne Karte) lässt sich nicht bearbeiten.
  return useKontext((x, y, el) => {
    if (card.peek()?.status !== 'ready' || s.state === 'missing') return;
    // Auf einer von mehreren gewählten: was die Leiste unten kann, für alle (wie bei den Titeln im Ordner).
    const alle = gewaehlt.length > 1 && gewaehlt.some((g) => g.number === s.number);
    if (alle) { regalWahlMenue(gewaehlt, x, y, el); return; }
    if (regalWahl.peek().nrn.size > 1) regalWahlWeg();
    albumMenue(s, x, y, el);
  }, () => regalLang(s));
}

/** Ein Fach im Regal: Kante mit Nummer, Cover (sonst ein graues Feld mit Symbol), Name, Interpret, Länge. */
export function Fach({ s, aktiv, gewaehlt, halt, onClick }: { s: ShelfItem; aktiv: boolean; gewaehlt: ShelfItem[]; /** der eine Tab-Halt des Regals */ halt: boolean; onClick: (e: MouseEvent) => void }) {
  const cover = !!s.entry?.cover && hasCover(s.number);
  const kontext = useOrdnerKontext(s, gewaehlt);
  const meta = s.state === 'missing' ? 'Fehlt auf der SD-Karte' : [s.trackCount === 1 ? '1 Titel' : `${s.trackCount} Titel`, minuten(s.durationSec)].filter(Boolean).map(fest).join(' · ');
  return (
    <button type="button" class={`card shelf-card${aktiv ? ' selected' : ''}`} tabIndex={halt ? 0 : -1} aria-label={[`${nr2(s.number)} ${s.title}`, s.entry?.artist, meta].filter(Boolean).join(', ')} aria-pressed={aktiv} data-ordner={s.number} {...kontext} onClick={onClick}>
      <span class="edge" style={{ background: kantenFarbe(s) }}><OrdnerNr nr={s.number} /></span>
      {cover ? <Coverbild class="cover" nr={s.number} /> : <span class="cover leer" aria-hidden="true"><Icon name="collection-play" /></span>}
      <span class="text">
        <span class={`name${s.entry?.artist ? ' zwei' : ''}`}>{s.title}</span>
        {s.entry?.artist ? <span class="artist caption">{s.entry.artist}</span> : null}
        <span class="meta caption dim-label">{meta}</span>
      </span>
    </button>
  );
}

export async function boxUmbenennen() {
  const c = card.value;
  if (!c?.catalog) return;
  let name = c.catalog.name;
  const key = openCardKey();
  const Feld = () => { const [v, setV] = useState(name); return <div class="list-group boxed"><EntryRow title="Name der Box" value={v} autoFocus onInput={(x) => { setV(x); name = x; }} /></div>; };
  if ((await frage({ titel: 'Box umbenennen', ja: 'Speichern', extra: () => <Feld /> }, { karte: true })) && name.trim() && card.peek()?.status === 'ready')
    await schreibe(() => updateCatalog((k) => { k.name = name.trim(); }, { key }));
}

/** Aufgeklappte Zeilen in „Noch zu tun“: bleiben auf, wenn es von einem Ordner zurück zur Liste geht. */
const zuTunAuf = new Set<string>();

function ZuTunListe({ regal, gruppen }: { regal: ShelfItem[]; gruppen: TodoGroup[] }) {
  const [laeuft, setLaeuft] = useState(false);
  const von = (nr?: number) => regal.find((x) => x.number === nr);
  // Ein Ordner ohne Namen heißt „Ordner 48“, nicht „48 Ordner 48“.
  const ordnerTitel = (nr: number) => { const t = von(nr)?.title; return !t || t === `Ordner ${nr2(nr)}` ? `Ordner ${nr2(nr)}` : `${nr2(nr)} ${t}`; };
  // Zum Ordner, wenn dort steht, was zu tun ist; sonst gleich zur Reparatur. Auch ein fehlender Ordner geht auf: dort lässt er sich
  // aus der Liste nehmen (Audit 1, Nr. 44).
  const auf = ({ folder, issue }: TodoItem) => {
    const s = von(folder);
    if (s && !issue && restWartet(s.number)) hinzufuegen(hinzuStand()?.forFolder);
    // Lücken schließt der Ordner selbst, mit den Namen seiner Titel; jede andere Reparatur geht gleich auf.
    else if (s && (!issue?.fix || (s.state === 'changed' && issue.fix.kind === 'close-gaps'))) { ausListe.value = s.number; fachWechseln(s.number); }
    else gesundheit(issue?.fix ? issue : undefined);
  };
  const zeichen = (g: TodoGroup) => <Icon name={g.severity === 'error' ? 'exclamation-octagon' : 'exclamation-triangle'} class={g.severity === 'error' ? 'text-danger-adw' : 'text-warning-adw'} label={g.severity === 'error' ? 'Fehler' : 'Hinweis'} />;
  const mach = async (tun: (nummern: number[]) => Promise<unknown>, g: TodoGroup) => { setLaeuft(true); try { await tun(g.items.map((i) => i.folder!)); } finally { setLaeuft(false); } };
  return (
    <div class="scroller">
      <div class="clamp" style={{ paddingTop: 6 }}>
        <Group>
          {!gruppen.length ? <Row title="Alles erledigt" icon="check-circle" iconTone="success" /> : null}
          {gruppen.map((g) => {
            const [x] = g.items;
            if (g.items.length === 1) {
              return x.folder === undefined ? <Row key={g.kind} prefix={zeichen(g)} title={g.title} subtitle={x.detail || undefined} chevron onClick={() => auf(x)} />
                : <Row key={g.kind} prefix={zeichen(g)} title={ordnerTitel(x.folder)} subtitle={[g.title, x.detail].filter(Boolean).join(' · ')} chevron onClick={() => auf(x)} />;
            }
            const reparieren = g.items.map((i) => i.issue).filter((i): i is NonNullable<typeof i> => !!i && isAutoFixable(i));
            const alle = g.kind === 'changed' ? <Knopf disabled={laeuft} onClick={() => void mach(listenAnpassen, g)}>Alle anpassen</Knopf>
              // Mit einem anderen Programm kopiert, ohne Namen: aus den Titel-Infos der Dateien.
              : g.kind === 'unknown' ? <Knopf disabled={laeuft} title="Namen aus den Titel-Infos der Dateien" onClick={() => void mach(ordnerBenennen, g)}>Alle benennen</Knopf>
              : reparieren.length > 1 ? <Knopf onClick={() => gesundheit(undefined, reparieren)}>Alle reparieren</Knopf> : undefined;
            return (
              <Aufklapp key={g.kind} prefix={zeichen(g)} title={g.title} subtitle={`${g.items.length} Ordner`} knopf={alle} offen={zuTunAuf.has(g.kind)} onAuf={(o) => void (o ? zuTunAuf.add(g.kind) : zuTunAuf.delete(g.kind))}>
                {g.items.map((i, k) => <Row key={k} title={i.folder === undefined ? g.title : ordnerTitel(i.folder)} subtitle={i.detail || undefined} chevron onClick={() => auf(i)} />)}
              </Aufklapp>
            );
          })}
        </Group>
      </div>
    </div>
  );
}

/** „N noch zu tun“ über dem Regal (GTK: zutunZeile). Tippen öffnet die Liste in der Seitenleiste, noch einmal tippen schließt sie. */
function ZuTunKnopf({ zahl }: { zahl: number }) {
  if (!zahl) return null;
  const offen = leisteOffen.value && seitenleiste.value === 'zutun';
  const tippen = () => {
    if (offen) { fachSchliessen(); return; }
    if (offenesFach.peek() !== null) fachSchliessen(() => zeigeZuTun());
    else zeigeZuTun();
  };
  return (
    <button type="button" class="btn btn-flat mb-3 px-2 d-inline-flex align-items-center gap-2" aria-expanded={offen} onClick={tippen}>
      <Icon name="exclamation-triangle" class="text-warning-adw" />
      <span class="heading">{zahl}<span class="was"> noch zu tun</span></span>
      <Icon name="chevron-right" />
    </button>
  );
}

/** Neu einlesen; eine eingelesene Kopie (Firefox, Safari) wird von der Karte neu eingelesen, wie in 0.7.4. */
async function neuEinlesen(c: CardState) {
  if (fachFragtErst(() => void neuEinlesen(c))) return;
  if (c.volume.access !== 'snapshot') { void openVolume(c.volume); return; }
  if (await frage({ titel: 'SD-Karte neu einlesen?', text: 'Änderungen, die noch nicht als Paket auf der SD-Karte sind, gehen verloren.', ja: 'Neu einlesen' }))
    chooseCardFolder('card');
}

/** Fehlende Cover suchen (GTK: win.alle_cover). `nur`: nur diese Ordner. Der Dialog kommt mit „Sticker drucken“ erst bei Bedarf. */
async function fehlendeCover(nur?: readonly number[]) {
  const ziele = await ohneCover(nur);
  if (!ziele) return;
  if (!ziele.length) { meldung('Alle Ordner haben ein Cover.'); return; }
  void nachladen(() => import('./stickerdialoge')).then((m) => m?.coverFuerAlle(ziele));
}

/** Das Box-Menü ⋮ wie in main.ts der GTK-App 0.4.9 (3 Abschnitte); was die SD-Karte als Ganzes betrifft, steht in der Werkstatt. */
function BoxMenue({ c, regal }: { c: CardState; regal: ShelfItem[] }) {
  const paketWeg = c.volume.access === 'snapshot';
  const ordner = regal.filter((s) => s.folder && s.state !== 'missing').length;
  const beispiel = beispielOffen.value;
  return (
    <Menu
      icon="three-dots-vertical"
      label="Mehr zur Box"
      circular
      end={false}
      items={[
        // Am Desktop gibt es kein Hauptmenü, in dem es sonst steht.
        ...(__DESK__ ? [{ label: 'Karte einrichten …', onClick: () => zeigeKarteEinrichten() }, { divider: true }] : []),
        { label: 'Box umbenennen …', onClick: boxUmbenennen },
        { label: 'Neu einlesen', onClick: () => void neuEinlesen(c) },
        { divider: true },
        ...(!paketWeg && !beispiel ? [{ label: 'SD-Karte sichern …', onClick: () => karteAufbauen('backup') }] : []),
        { label: 'SD-Karte prüfen …', onClick: () => gesundheit() },
        ...(gibtGeloeschtes() ? [{ label: 'Gelöschtes zurückholen …', onClick: zurueckholenDialog }] : []),
        ...(ordner > 0 ? [{ label: 'Fehlende Cover suchen …', onClick: () => void fehlendeCover() }] : []),
        ...(ordner > 1 ? [{ label: 'Reihe in einen Ordner packen …', onClick: () => aendern(() => reihePacken(regalVon(card.peek()), { nr: offenesFach.peek() ?? undefined })) }] : []),
        { divider: true },
        ...(paketWeg ? [{ label: 'Paket für die SD-Karte …', onClick: () => paket() }] : []),
        beispiel ? { label: 'Beispiel schließen', onClick: beispielZu } : { label: 'Andere SD-Karte …', onClick: oeffnen },
        ...(kannAuswerfen(c) ? [{ label: 'SD-Karte auswerfen', onClick: auswerfen }] : []),
      ]}
    />
  );
}

/**
 * Wann zuletzt ein Fach oder „Noch zu tun“ auf- oder zuging. Das Regal rückt dabei zusammen (4 auf 3 Spalten) oder das
 * Fach liegt am Handy über allem: Der zweite Klick eines Doppelklicks träfe sonst eine andere Kachel oder „Titel
 * hinzufügen“ im Fach. Er tut in den ersten 700 ms nichts, wie in Dialogen (Audit 2, Nr. 8).
 */
let leisteGeaendert = 0;
// Only real changes count, not the first run while the app loads: else the first click on a folder right after the
// start was lost (Audit 1b K15).
let ersterLauf = true;
effect(() => {
  offenesFach.value; seitenleiste.value; leisteOffen.value;
  if (ersterLauf) { ersterLauf = false; return; }
  leisteGeaendert = Date.now();
});
/** Die letzten zwei Drücke eines Zeigers auf das Regal: wann, wo, ob mit Maus. */
type Druck = { at: number; x: number; y: number; maus: boolean };
let gedrueckt: Druck = { at: 0, x: -99, y: -99, maus: false };
let vorher: Druck = gedrueckt;
const zeigerRunter = (e: PointerEvent) => { vorher = gedrueckt; gedrueckt = { at: Date.now(), x: e.clientX, y: e.clientY, maus: e.pointerType === 'mouse' }; };
const doppelklickWeg = (e: MouseEvent) => {
  const seit = Date.now() - leisteGeaendert;
  if (e.detail === 0) return;
  // Mit der Maus: weg ist der zweite Klick eines Doppelklicks (vom Browser gezählt, oder an derselben Stelle wie der
  // Klick, der eben auf- oder zumachte) und ein Klick, dessen Druck vor dem Umrücken kam (er zielte auf das alte Regal).
  // Ein neuer Klick an anderer Stelle öffnet die Kachel, auch gleich nach dem Schließen (P8). Tasten (detail 0) zielen
  // nicht. Am Finger zählt das Tippen nicht sicher: dort 300 ms.
  const nochmal = vorher.at <= leisteGeaendert && Math.abs(vorher.x - gedrueckt.x) < 8 && Math.abs(vorher.y - gedrueckt.y) < 8;
  const zuFrueh = gedrueckt.maus ? gedrueckt.at <= leisteGeaendert || nochmal : true;
  if ((e.detail > 1 && seit < 700) || (zuFrueh && seit < 300)) { e.preventDefault(); e.stopPropagation(); }
};

/** Doppelklick auf eine Kachel: der erste Klick hat das Fach geöffnet, das spielt den Ordner ab dem ersten Titel (Frank 14.11.). */
const ordnerSpielen = (e: MouseEvent) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey || regalWahl.peek().modus || !(e.target as Element | null)?.closest?.('.shelf-card')) return;
  const n = offenesFach.peek();
  if (n !== null && n !== undefined) abStartSpielen.value = n;
};

/** Bewegung reduziert (Einstellung des Geräts): die Leiste erscheint und geht ohne Gleiten. */
const ruhig = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLEITEN_MS = 200;

/**
 * Die Leiste gleitet weich ein und aus (Frank 14.11.: „sehr ruppig“, wie GTK 0.4.38). Breit gleitet sie erst über das
 * Regal und liegt dann daneben: so bricht das Regal einmal um statt in jedem Bild. Beim Schließen gleitet der letzte
 * Inhalt hinaus: dieselbe Leiste bleibt so lange stehen, statt noch einmal aufgebaut zu werden. `ein`: die Klasse für
 * .split; `aus`: was hinausgleitet.
 */
function useGleiten(offen: boolean, bereit: boolean, was: Leiste | null) {
  const vorher = useRef(offen);
  const letzte = useRef<Leiste | null>(null);
  const [ein, setEin] = useState(false);
  const [, neu] = useState(0);
  if (offen) letzte.current = was;
  else if (!bereit) letzte.current = null;
  const aus = offen || ruhig() ? null : letzte.current;
  useLayoutEffect(() => {
    if (offen === vorher.current) return;
    vorher.current = offen;
    if (ruhig()) { letzte.current = null; return; }
    setEin(offen);
    const uhr = setTimeout(() => { setEin(false); if (!offen) { letzte.current = null; neu((n) => n + 1); } }, GLEITEN_MS);
    return () => clearTimeout(uhr);
  }, [offen]);
  return { ein, aus };
}

/** Was in der Seitenleiste steht: ein Ordner oder „Noch zu tun“. */
type Leiste = { fach?: ShelfItem };

export function RegalSeite() {
  const c = card.value;
  const eng = schmal.value;
  const eingeklappt = ordnerDarueber.value;
  const regal = useMemo(() => regalVon(c), [c?.scan, c?.catalog, c?.unreadable]);
  const bereit = !!c && c.status === 'ready', leiste = leisteOffen.value;
  const fach = offenesFach.value !== null ? regal.find((s) => s.number === offenesFach.value) : undefined;
  const gleiten = useGleiten(leiste && bereit, bereit, { fach: seitenleiste.value === 'fach' ? fach : undefined });
  const suche = useSuche(regal, offenesFach.value, (s) => fachWechseln(s.number));

  // Ohne Karte: die gemerkte Box, wenn eine offen ist, sonst die Startseite.
  if (!c) return shownMemory.value ? <GemerktesRegal /> : <OhneKarte />;
  if (c.status === 'scanning') {
    return (
      <StatusPage title="SD-Karte wird gelesen …">
        <Spinner gross />
        <span class="dim-label">{c.progress ? `${c.progress.done} von ${c.progress.total} Ordnern` : ''}</span>
      </StatusPage>
    );
  }
  if (c.status === 'error') {
    return (
      <StatusPage icon="exclamation-triangle" title="SD-Karte nicht lesbar" desc={c.error ?? ''}>
        {c.volume.access === 'snapshot'
          ? <Knopf pill onClick={() => chooseCardFolder('card')}>Neu einlesen</Knopf>
          : <Knopf pill onClick={() => openVolume(c.volume)}>Noch einmal versuchen</Knopf>}
        <Knopf pill onClick={oeffnen}>Andere SD-Karte …</Knopf>
      </StatusPage>
    );
  }

  const einrichten = mussEingerichtetWerden(c);
  // Beim Einrichten gibt es noch nichts zu tun und kein Fach: ohne Seitenleiste.
  if (einrichten) return <div class="d-flex flex-column flex-grow-1" style={{ minHeight: 0 }}><Einrichten key={c.volume.id} leer={einrichten === 'leer'} /></div>;

  const name = c.catalog?.name || c.volume.label;
  const sachen = regal.filter((s) => s.state !== 'missing');
  // Kommen die Systemansagen gerade (Karte einrichten), steht ihr Fortschritt oben, nicht „fehlen“ in „Noch zu tun“.
  // Fehlen sie ganz, steht das als Banner über dem Regal.
  const zuTunListe = zuTunGruppen(regal, c.report && ansagenKommen(c.volume.id) ? { ...c, report: { ...c.report, issues: c.report.issues.filter((i) => !(i.id.startsWith('system-') || i.fix?.kind === 'install-system-sounds')) } } : c);
  const paketWeg = c.volume.access === 'snapshot';
  const eingelesen = snapshotOfCard.value;
  // Darf die App nichts schreiben (Schreibschutz, keine Rechte), ist „Titel hinzufügen“ gesperrt und nicht lila (Nr. 66).
  const gesperrt = !!writeNoticeKind(c, canFixOn(platform.value));
  // Wartet etwas aufs Paket, ist dessen Knopf der lila (wie 0.7.4).
  const titelArt = gesperrt || paketWartetAufKarte() ? 'default' : 'suggested';
  const titelDazu = () => aendern(() => hinzufuegen());
  const frei = !paketWeg && c.info.freeBytes !== undefined ? ` · ${formatBytes(c.info.freeBytes)} frei` : '';
  // An empty card says so once, in the middle („SD-Karte leer“), not again under the name (audit 1, E13).
  const andereDateien = !!(c.scan?.rootOthers.length || c.scan?.invalidFolders.length);
  const zahl = sachen.length ? `${sachen.length} Ordner` : '';

  const inhalt = (
    <>
      <Hinweise />
      <div class="scroller">
        {/* Name, Suche und „Titel hinzufügen“ bleiben beim Rollen stehen, wie in der GTK-App. */}
        <div class="regal-kopf">
          <div class="d-flex align-items-center gap-3">
            <div class="flex-grow-1 min-w-0">
              <div class="d-flex align-items-center gap-1">
                <h1 class={`title-1 ${__DESK__ ? 'text-truncate' : 'text-break'}`} title={__DESK__ ? name : undefined}>{name}</h1>
                <BoxMenue c={c} regal={regal} />
                {sachen.length ? suche.knoepfe : null}
                {__DESK__ === 'win' && kannAuswerfen(c) ? <Knopf art="flat" icon="eject" label="SD-Karte auswerfen" onClick={() => void auswerfen()} /> : null}
                {!eng && sachen.length ? suche.filter : null}
              </div>
              <div class="dim-label d-flex flex-wrap column-gap-2 align-items-center">
                <span>{`${zahl}${freiText(regal)}${frei}${eingelesen ? ` · eingelesen um ${timeOfDay(eingelesen.takenAt)}` : ''}`.replace(/^ · /, '')}</span>
                {eng && sachen.length ? suche.filter : null}
                <CoverSuche />
                {flach.value ? <ZuTunKnopf zahl={zuTunListe.length} /> : null}
              </div>
            </div>
            {(!eng || flach.value) && sachen.length ? <Knopf art={titelArt} pill disabled={gesperrt} onClick={titelDazu}>Titel hinzufügen</Knopf> : null}
          </div>
          {sachen.length ? suche.leiste : null}
        </div>
        <div class="regal-inhalt">
          {flach.value ? null : <ZuTunKnopf zahl={zuTunListe.length} />}
          <MerkZeile />
          {sachen.length ? suche.inhalt : (
            <StatusPage compact={eng} icon="collection-play" title={andereDateien ? 'Noch keine Titel' : 'SD-Karte leer'}>
              <Knopf art={titelArt} pill disabled={gesperrt} onClick={titelDazu}>Titel hinzufügen</Knopf>
              {!paketWeg ? <Knopf art="flat" onClick={() => karteAufbauen('restore')}>Sicherung zurückspielen …</Knopf> : null}
              {andereDateien ? <Knopf art="flat" onClick={() => gesundheit()}>Andere Dateien auf der SD-Karte ansehen</Knopf> : null}
            </StatusPage>
          )}
        </div>
      </div>
      {/* Liegt das Fach darüber, wäre der Knopf zu sehen, aber nicht bedienbar (inert): dann weg. */}
      {suche.auswahl}
      {eng && !flach.value && sachen.length && !leiste && !suche.auswahl ? <div class="px-3 pb-2 pt-1 fuss-sicher"><Knopf art={titelArt} pill disabled={gesperrt} class="w-100" onClick={titelDazu}>Titel hinzufügen</Knopf></div> : null}
    </>
  );

  // Liegt die Seitenleiste über dem Regal (schmal), ist das Regal darunter nicht bedienbar (Tab, Vorlesen). Am Desktop schon:
  // dort bleibt immer ein Teil zu sehen, und ein Klick auf einen anderen Ordner wechselt zu ihm.
  const verdeckt = eingeklappt && leiste && !__DESK__;
  const zeigt = leiste ? { fach: seitenleiste.value === 'fach' ? fach : undefined } : gleiten.aus;
  return (
    <div class={`split regal-split${eingeklappt ? ' collapsed' : ''}${eng ? ' full-sidebar' : ''}${gleiten.ein ? ' gleitet-ein' : ''}`} onPointerDownCapture={zeigerRunter} onClickCapture={doppelklickWeg} onDblClick={ordnerSpielen}>
      <div class="split-content" inert={verdeckt} aria-hidden={verdeckt || undefined}>{inhalt}</div>
      {verdeckt ? <div class="split-dim" onClick={() => fachSchliessen()} /> : null}
      {zeigt ? (
        <aside class={`split-sidebar${leiste ? '' : ' gleitet-aus'}`} aria-label={zeigt.fach ? `Nr. ${zeigt.fach.name}` : 'Noch zu tun'} aria-hidden={!leiste || undefined} inert={!leiste}>
          {zeigt.fach ? <FachSeite key={`${c.volume.id}|${c.catalog?.id}|${zeigt.fach.number}`} s={zeigt.fach} /> : (
            <>
              <HeaderBar flat title="Noch zu tun" end={<Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => fachSchliessen()} />} />
              <ZuTunListe regal={regal} gruppen={zuTunListe} />
            </>
          )}
        </aside>
      ) : null}
    </div>
  );
}

// ---------- Was im Hintergrund passiert ----------

// Der Ton kommt nur, wenn eine SD-Karte eingesteckt und gelesen ist (Frank 14.11., wie GTK 0.4.38), nicht bei jedem Erfolg
// und nicht beim Start der App (dann liest sie die Karte von selbst). Nicht für ein eingelesenes Paket oder eine gemerkte Box oder das Beispiel.
{
  const gestartet = Date.now();
  let zuletzt: string | null = null;
  effect(() => {
    const c = card.value;
    const id = c?.status === 'ready' && c.volume.access !== 'snapshot' && !c.volume.example ? c.volume.id : null;
    if (id && id !== zuletzt && id !== kopieLaufwerk.peek() && Date.now() - gestartet > 5000) void import('../ui/sound').then((m) => m.playDoneSound('card')).catch(() => undefined);
    if (!c || id) zuletzt = id;
  });
}

// SD-Karte im Leerlauf weg (gezogen, ausgeworfen): sagen, statt still zur Startseite zu springen (Audit 1, Nr. 79).
// Schließt die App sie selbst (Andere SD-Karte), kommt nichts; ist ein Dialog offen, meldet fenster.tsx oder er selbst.
{
  let vorher: string | null = null;
  effect(() => {
    const c = card.value;
    const jetzt = c?.status === 'ready' ? c.volume.id : c ? vorher : null;
    // Bei offenem Dialog oder offener Seite meldet es fenster.tsx (auch wenn nichts zuging), ebenso nimmt es die Meldung
    // wieder weg, wenn die SD-Karte wieder eingelesen ist (Audit 2, Nr. 17 und 18).
    if (!c && vorher && Date.now() > vonHand.bis && !auswurf.laeuft && !dialoge.peek().length && !seiten.peek().length) {
      // Auswerfen meldet sich gleich danach selbst: nicht doppelt.
      setTimeout(() => { if (!card.peek() && !toasts.peek().some((t) => /ausgeworfen|Auswerfen/.test(t.text))) meldung(wegSatz()); }, 0);
    }
    vorher = jetzt;
  });
}

// Cover-Suche im Hintergrund (Einstellung „Fehlende Cover selbst suchen“): Treffer, die sie nicht selbst speichert, bietet
// eine Meldung an wie in der GTK-App (Audit 1, Nr. 13). Antwortet kein Dienst, steht das einmal da.
{
  let gemeldet = 0;
  // Einmal je Sitzung, auch über ein Neuladen hinweg (Schlussprüfung 23.12.2026, Nr. 6).
  const GESAGT = 'dudelino-cover-ohne-netz';
  let ohneNetz = false;
  try { ohneNetz = !!sessionStorage.getItem(GESAGT); } catch { /* gesperrt: dann einmal je Laden */ }
  effect(() => {
    const st = autoCovers.value;
    const vorschlaege = openProposals(st, (f) => !!coverUrlFor(f)).map((p) => p.folder), n = vorschlaege.length;
    // Offer nothing while a dialog is open: the toast would lie over it, and „Ansehen“ opened a second one (Audit 1b C7,
    // CG5). Once it closes, the toast comes with the number of then.
    // Und nur auf „Meine Box“: dort steht, worum es geht; beim Zurückkommen ist sie wieder da.
    const woanders = tab.value !== 'box' || !!seiten.value.length;
    if (dialoge.value.length || woanders) {
      const stand = toasts.peek().some((t) => t.art === 'cover');
      // Auch der Satz ohne Netz geht: er läge über dem Fuß des Dialogs.
      if (toasts.peek().some((t) => t.art === 'cover' || t.art === 'cover-netz')) toasts.value = toasts.peek().filter((t) => t.art !== 'cover' && t.art !== 'cover-netz');
      gemeldet = stand && woanders ? 0 : Math.min(gemeldet, n);
      return;
    }
    if (n > gemeldet && !snapshotOfCard.peek()) {
      // Eine neue Zahl ersetzt die alte Meldung (art 'cover'), statt drei übereinander (Audit 2, Nr. 21).
      // Übernommen wird erst in „Ansehen“ (Bewertung 22.12.2026, E).
      meldung(n === 1 ? 'Cover-Vorschlag gefunden' : `Cover-Vorschläge für ${n} Ordner gefunden`, { label: 'Ansehen', tun: () => { if (!dialoge.peek().length) void fehlendeCover(vorschlaege); } }, 10, 'cover');
    }
    gemeldet = n;
    if (st.unreachable && !ohneNetz) {
      ohneNetz = true;
      try { sessionStorage.setItem(GESAGT, '1'); } catch { /* gesperrt */ }
      meldung('Cover-Suche: keine Verbindung zum Internet.', undefined, 8, 'cover-netz');
    }
  });
}

// ---------- Foto-Modi ----------

/** Für Fotos und Klick-Tests: Cover-Treffer der Hintergrundsuche, als hätte sie welche gefunden. */
fotoModus('covertreffer', async () => {
  const ziele = ((await ohneCover()) ?? []).slice(0, 3);
  const proposals = new Map(ziele.map((t) => [t.folder, { folder: t.folder, title: t.title, candidates: [{ id: `x${t.folder}`, title: t.title, artist: '', thumbUrl: coverUrlFor(1) ?? '', source: 'itunes' } as any] }]));
  autoCovers.value = { ...autoCovers.value, proposals };
});
fotoModus('ohnenetz', () => (autoCovers.value = { ...autoCovers.value, unreachable: true }));
/** Eine SD-Karte ohne Ordner, aber eingerichtet (Nr. 12). */
fotoModus('leerekarte', () => {
  const c = card.peek();
  if (c?.scan && c.catalog) card.value = { ...c, scan: { ...c.scan, folders: [] }, catalog: { ...c.catalog, folders: {} }, report: undefined };
});
