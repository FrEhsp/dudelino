// Das Fenster: Kopfleiste mit Logo, Umschalter (Meine Box, Sticker drucken, Werkstatt, Entdecken), Auswerfen und
// Hauptmenü; am Handy und wo oben kein Platz ist, der Umschalter unten. Darüber die Unterseiten, Dialoge und Meldungen.
// Wie main.ts der GTK-App. Unter dem obersten Dialog oder der obersten Unterseite ist alles „inert“ (keine Tab-Taste,
// kein Klick); jede Ebene hat eine Fehlergrenze, damit ein Fehler (z. B. SD-Karte gezogen) nicht das Fenster zerlegt.
import { Component, type ComponentChildren, type VNode } from 'preact';
import { effect, signal } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { card, ejectCard, platform } from '../app/state';
import { useAutoRefresh } from '../app/autoRefresh';
import { route } from '../app/router';
import { writeGuard } from '../app/writeguard';
import logoHell from './bilder/dudelino-logo.svg';
import logoDunkel from './bilder/dudelino-logo-dunkel.svg';
import { CoverLogo, startCoverWaehlen } from './startcover';
import { auswurf, EbenenKontext, brauchtKarte, dialog, dialoge, druckAktion, ebeneZu, fachFragtErst, fachTaste, push, fehlerText, karteBereit, ladeTeil, laedt, leisteOffen, meldung, nachladen, neuLaden, obersteZu, offenesFach, oeffnen, reiterPassen, reiterUnten, schmal, seiten, starteVerlauf, tab, toasts, toastWeg, wiedergabeAnhalten, zeigeEinstellungen, zeigeFach, zeigeHilfe, zeigeKarteEinrichten, zeigeZuTun, type Ebene, type Tab, type Toast, meldeFehler, flach, leisteVoll } from './fenster';
import { PROBEN, fotoLader, fotoModus, fotoModusVon } from './foto';
import { Dialog, Group, HeaderBar, Icon, Knopf, KontextMenue, Menu, Page, Progress, Spinner, StatusPage, setzeHauptmenue } from './ui';
import { RegalSeite, boxUmbenennen } from './regal';
import { BeispielMarke, BeispielZeile, NeueVersion } from './regalextras';
import { fensterDrop, hinzufuegen, ziehtDrueber } from './kartenteil';
import zeichen from './bilder/dudelo-icon.svg';

// Das Cover der Logo-Karte wird einmal beim Laden gewählt (startcover.tsx).
if (typeof window !== 'undefined') startCoverWaehlen();

/**
 * Der Rahmen der Windows- und der Mac-App (src/desk/): statt Kopfleiste und Umschalter steht links ihre eigene Leiste,
 * der Inhalt (Reiter, Unterseiten) daneben. Im Web leer.
 */
export const rahmen: { Leiste?: () => VNode | null; /** eine Meldung unten (sonst .toast-adw) */ Meldung?: (p: { t: Toast }) => VNode; /** Überschrift über einem Reiter, der im Web keine hat */ Titel?: (p: { children: string }) => VNode } = {};

/** Das Dudelino-Logo mit Schriftzug (Frank 14.11.); im Dunkelmodus mit weißem Schriftzug. Seitenverhältnis 291,7 : 57. */
export function Logo({ hoehe, cover }: { hoehe: number; cover?: boolean }) {
  const breite = Math.round((hoehe * 291.71) / 57);
  if (cover) return <CoverLogo hoehe={hoehe} alt={<Logo hoehe={hoehe} />} />;
  return (
    <span class="dudelo-logo" style={{ width: `${breite}px`, height: `${hoehe}px` }}>
      <img class="logo-hell" src={logoHell} alt="Dudelino" width={breite} height={hoehe} />
      <img class="logo-dunkel" src={logoDunkel} alt="Dudelino" width={breite} height={hoehe} />
    </span>
  );
}

export const TABS: { id: Tab; titel: string; kurz?: string; icon: string }[] = [
  { id: 'box', titel: 'Meine Box', icon: 'collection-play' },
  { id: 'sticker', titel: 'Sticker drucken', kurz: 'Sticker', icon: 'printer' },
  { id: 'werkstatt', titel: 'Werkstatt', icon: 'tools' },
  // Entdecken als letzter Reiter, er ist der unwichtigste (Frank 26.11.2026, GTK 0.4.94).
  { id: 'entdecken', titel: 'Entdecken', icon: __DESK__ === 'mac' ? 'bookshelf' : 'download' },
];

function Umschalter({ unten }: { unten?: boolean }) {
  return (
    <nav class={unten ? 'view-switcher-bar' : 'view-switcher'} aria-label="Seiten">
      {TABS.map((t) => (
        <button key={t.id} type="button" class={`btn btn-flat${tab.value === t.id ? ' active' : ''}`} aria-current={tab.value === t.id ? 'page' : undefined} onClick={() => (tab.value = t.id)}>
          <Icon name={t.icon} />
          <span>{(unten || flach.value) && t.kurz ? t.kurz : t.titel}</span>
        </button>
      ))}
    </nav>
  );
}

/** Auswerfen geht nur, wo die Plattform es kann (Desktop-App); im Browser wirft man über den Computer aus (wie 0.7.4). */
export function kannAuswerfen(c = card.value): boolean {
  return !!c && c.status === 'ready' && c.volume.access !== 'snapshot' && c.volume.canEject !== false && !!platform.value?.capabilities.eject;
}

export async function auswerfen() {
  // Ungespeichertes im offenen Ordner: erst fragen, danach auswerfen.
  if (fachFragtErst(() => void auswerfen())) return;
  // Im Hintergrund kommt noch etwas auf die Karte (Ansagen, Cover): erst fertig werden lassen.
  if (writeGuard.running.peek().includes('workcopy')) { meldung('Noch nicht möglich, die Arbeitskopie wird gerade geschrieben.'); return; }
  if (writeGuard.running.peek().some((k) => !['firmware', 'downloads', 'selection'].includes(k))) { meldung('Noch nicht möglich, auf die SD-Karte wird gerade geschrieben.'); return; }
  // Ein Titel, der gerade spielt, hielte seine Datei auf der Karte fest.
  wiedergabeAnhalten(true);
  auswurf.laeuft = true;
  try {
    const n = await ejectCard();
    meldung(n ?? 'SD-Karte ausgeworfen.');
  } catch (e) {
    meldeFehler(`Auswerfen nicht möglich: ${fehlerText(e)}`);
  } finally {
    auswurf.laeuft = false;
  }
}

// ---------- Hauptmenü und Tastenkürzel ----------
export const ueber = () => void nachladen(() => import('./ueber')).then((m) => m?.ueber());
const strg = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Strg';

/** Die Kürzel wie in der GTK-App (Strg+Q und Strg+W gehören hier dem Browser), nach dem Ort, an dem sie gelten (GG6).
 *  Die Reihenfolge füllt vier und auch drei etwa gleich hohe Spalten (.kuerzel-spalten). */
const KUERZEL: [string, [string[], string][]][] = [
  ['Überall', [
    [[strg, 'O'], 'Titel hinzufügen'], [[strg, 'P'], 'Sticker drucken'], [[strg, 'F'], 'Suchen'], [[strg, ','], 'Einstellungen'],
    [['F1'], 'Hilfe'], [[strg, '?'], 'Tastenkürzel'], [['Esc'], 'Schließen, zurück'], ...(__DESK__ === 'win' ? [[['Alt', '←'], 'Zurück'] as [string[], string]] : []), [['Eingabe'], 'In einem Dialog: übernehmen'],
  ]],
  ['Ordner in „Meine Box“', [
    [[strg, 'Klick'], 'Ordner dazu wählen'], [['Umschalt', 'Klick'], 'Alle bis hierher'], [[strg, 'A'], 'Alle wählen'],
    [[strg, 'Leertaste'], 'Mit den Pfeiltasten: dazu wählen'],
    [['F2'], 'Umbenennen'], [['Entf'], 'Löschen'], [[strg, 'Z'], 'Rückgängig'], [['Esc'], 'Auswahl aufheben'],
  ]],
  ['Sticker-Liste', [
    [['↑', '↓'], 'Zeile davor, danach'], [['Leertaste'], 'Haken setzen, wegnehmen'], [['Umschalt', 'Klick'], 'Alle bis hierher'],
    [[strg, 'A'], 'Alle wählen'], [[strg, 'Umschalt', 'A'], 'Keine wählen'],
  ]],
  ['Titel in einem Ordner', [
    [[strg, 'Klick'], 'Titel dazu wählen'], [['Umschalt', 'Klick'], 'Alle bis hierher'], [[strg, 'A'], 'Alle wählen'],
    [['↑', '↓'], 'Titel davor, danach'], [['Umschalt', '↑ ↓'], 'Auswahl erweitern'], [['Eingabe'], 'Abspielen'],
    [['Entf'], 'Gewählte Titel löschen'], [['Esc'], 'Auswahl aufheben'], [[strg, 'S'], 'Änderungen speichern'],
    [[strg, 'Z'], 'Rückgängig'], [[strg, 'Umschalt', 'Z'], 'Wiederherstellen'],
  ]],
  ['Bilder und Lötplan', [
    [['+', '−', '0'], 'Größer, kleiner, ganz'], [['←', '→'], 'Schritt davor, danach'],
  ]],
  ['Sticker-Blatt', [
    [['Entf'], 'Sticker vom Blatt nehmen'], [[strg, 'Z'], 'Rückgängig'],
    [['←', '→', '↑', '↓'], 'Sticker verschieben'], [['Eingabe'], 'Sticker anpassen, beim Verschieben ablegen'],
    [['Esc'], 'Verschieben abbrechen'], [['Bild ↑', 'Bild ↓'], 'Beim Verschieben: voriges, nächstes Blatt'], [[strg, 'Mausrad'], 'Größer, kleiner'],
  ]],
  ['Titel zuschneiden', [
    [['Leertaste'], 'Abspielen, anhalten'], [['←', '→'], 'Eine Sekunde zurück, vor'], [['Umschalt', '← →'], 'Zehntelsekunde zurück, vor'],
    [[strg, 'Z'], 'Rückgängig'], [[strg, 'Y'], 'Wiederherstellen'], [[strg, 'Mausrad'], 'Größer, kleiner'],
  ]],
];
/** Am Mac dieselben Wörter und Tasten wie in seiner Menüleiste (src-tauri/src/mac_menue.rs). */
const MAC_WORT: Record<string, string> = { 'Rückgängig': 'Widerrufen', 'Wiederherstellen': 'Wiederholen', 'Name ändern': 'Umbenennen', 'Tastenkürzel': 'Dudelino-Hilfe' };
const kuerzelHier: typeof KUERZEL = __DESK__ !== 'mac' ? KUERZEL : KUERZEL.map(([wo, liste]) => [wo, liste.filter(([tasten]) => tasten[0] !== 'F1').map(([tasten, was]) => [
  was === 'Wiederherstellen' ? ['Umschalt', strg, 'Z'] : tasten[0] === strg && tasten[1] === 'Umschalt' ? ['Umschalt', strg, ...tasten.slice(2)] : tasten, MAC_WORT[was] ?? was,
])]);
export function tastenkuerzel() {
  void dialog((zu) => (
    <Dialog titel="Tastenkürzel" zu={() => zu()} groesse="xl" rollbar>
      <div class="kuerzel-spalten">
      {kuerzelHier.map(([wo, liste]) => (
        <Group key={wo} title={wo}>
          {liste.map(([tasten, was]) => (
            <div key={was} class="list-group-item row-item">
              <span class="row-text">{was}</span>
              <span class="row-suffix">{tasten.map((t) => <kbd key={t} class="kbd-adw">{t}</kbd>)}</span>
            </div>
          ))}
        </Group>
      ))}
      </div>
    </Dialog>
  ));
}

/** Nur ein Finger, keine Maus: am Handy und Tablet ohne Tastatur sagen die Kürzel nichts (Bewertung Web 22.12.2026, Nr. 6). */
const nurFinger = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;

/** Das GNOME-Hauptmenü wie in der GTK-App: alle Werkzeuge stehen in der Werkstatt. Auch auf jeder Unterseite. */
function Hauptmenue() {
  // Mit eigenem Rahmen (Windows, Mac) stehen diese Punkte in dessen Seitenleiste und Menüleiste.
  if (rahmen.Leiste) return null;
  return (
    <Menu
      icon="list"
      label="Hauptmenü"
      items={[
        { label: 'Karte einrichten', onClick: () => zeigeKarteEinrichten() },
        { divider: true },
        { label: 'Einstellungen', onClick: zeigeEinstellungen },
        ...(nurFinger() ? [] : [{ label: 'Tastenkürzel', onClick: tastenkuerzel }]),
        { label: 'Hilfe', onClick: () => zeigeHilfe() },
        { label: 'Über Dudelino', onClick: ueber },
      ]}
    />
  );
}
setzeHauptmenue(Hauptmenue);

const SUCHFELD = 'input[type=search]:not(:disabled), input[type=text][aria-label*="suchen"]:not(:disabled)';
const zeige = (f: HTMLInputElement) => { f.focus(); f.select(); };
/**
 * Strg+F (wie win.suchen der GTK-App): auf einer Unterseite oder in einem Dialog dessen Suchfeld; hat die oberste Ebene
 * keins, sucht der Browser (Audit 2, Nr. 13). Ohne Ebene: im Regal das Suchfeld, in „Entdecken“ dessen Suche, auf
 * „Sticker drucken“ das der Sticker-Liste, sonst nach „Entdecken“ und dort ins Suchfeld. Liefert false, wenn die Taste
 * dem Browser bleibt.
 */
function suchen(): boolean {
  const d = dialoge.peek(), s = seiten.peek();
  if (d.length || s.length) {
    const oben = d.length ? [...document.querySelectorAll<HTMLElement>('.modal-content')].at(-1) : document.querySelector<HTMLElement>(`.nav-page[data-ebene="${s.at(-1)!.id}"]`);
    const f = oben?.querySelector<HTMLInputElement>(SUCHFELD);
    if (!f) return false;
    zeige(f);
    return true;
  }
  const hier = document.querySelector('.app-body')?.querySelector<HTMLInputElement>(SUCHFELD);
  if (hier && tab.peek() !== 'werkstatt') { zeige(hier); return true; }
  if (tab.peek() === 'sticker') return !!stickerSeite.modul.peek()?.suchenTaste();
  tab.value = 'entdecken';
  let n = 0;
  const feld = () => {
    const f = document.querySelector<HTMLInputElement>('.app-body input[type=search]');
    if (f) zeige(f); else if (n++ < 20) setTimeout(feld, 100);
  };
  setTimeout(feld, 0);
  return true;
}

/**
 * Strg+P: der eigene Druck einer Seite (Lötplan, Sticker drucken); mit SD-Karte sonst zu „Sticker drucken“. Gibt es
 * nichts davon (Unterseite ohne eigenen Druck, keine SD-Karte), druckt der Browser (Audit 2, Nr. 31). Liefert false,
 * wenn die Taste dem Browser bleibt.
 */
function drucken(): boolean {
  const eigen = druckAktion();
  if (eigen) { eigen(); return true; }
  if (seiten.peek().length) return false;
  // Sticker drucken: der eigene Druck der Seite (mit der Frage nach fehlenden Covern).
  if (tab.peek() === 'sticker') { void stickerSeite.holen().then((m) => m?.druckenTaste()); return true; }
  if (!karteBereit.peek()) return false;
  tab.value = 'sticker';
  return true;
}

/** Von Hand getippt (nicht vorbelegt): Escape leert dann zuerst das Feld (Audit 2, Nr. 32). */
const getippt = new WeakSet<EventTarget>();
if (typeof window !== 'undefined') window.addEventListener('input', (e) => { if (e.isTrusted && e.target) getippt.add(e.target); }, true);

function taste(e: KeyboardEvent) {
  if (e.defaultPrevented) return;
  if (e.key === 'Escape') {
    // Ein Suchfeld mit getipptem Text leert erst sich selbst (nicht jeder Browser tut das von sich aus); ein vorbelegtes
    // (Cover-Suche mit dem Namen des Fachs) schließt gleich.
    const t = e.target as HTMLInputElement | null;
    if (t?.matches?.('input[type=search]') && t.value && getippt.has(t)) {
      e.preventDefault();
      t.value = '';
      getippt.delete(t);
      t.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (fachTaste(e) || obersteZu()) e.preventDefault();
    return;
  }
  const strgF = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f';
  // Strg+S nie an den Browser („Seite speichern unter“): im Ordner speichert es, sonst gibt es nichts zu speichern.
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') e.preventDefault();
  if (fachTaste(e)) { e.preventDefault(); return; }
  // Unter einem Dialog keine Kürzel: der Dialog ist dran. Nur Strg+F nimmt sein Suchfeld.
  if (dialoge.peek().length) { if (strgF && suchen()) e.preventDefault(); return; }
  if (e.key === 'F1') { e.preventDefault(); zeigeHilfe(); return; }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'o') { e.preventDefault(); if (karteBereit.peek()) hinzufuegen(); else void oeffnen(); }
  else if (k === 'p') { if (drucken()) e.preventDefault(); }
  else if (k === 'f') { if (suchen()) e.preventDefault(); }
  else if (k === ',') { e.preventDefault(); zeigeEinstellungen(); }
  else if (k === '?' || (k === 'ß' && e.shiftKey)) { e.preventDefault(); tastenkuerzel(); }
}

// ---------- Brücke zur App: „Titel hinzufügen“ ----------
// Die Logik (Controller von Entdecken, eine Aufnahme im Fach) springt mit navigate() zu „Titel hinzufügen“: hier wird
// daraus der Dialog, wie bruecke() in der GTK-App. Hier und nicht in entdecken.tsx, das erst mit seinem Reiter lädt (P7).
{
  let ersterLauf = true;
  effect(() => {
    const r = route.value;
    if (ersterLauf) { ersterLauf = false; return; }
    if (r.page !== 'add' && r.page !== 'musik') return;
    // Die Adresse wieder leeren, damit derselbe Sprung beim nächsten Mal wieder ankommt.
    try { history.replaceState(history.state, '', location.pathname + location.search); } catch { /* egal */ }
    setTimeout(() => hinzufuegen(r.page === 'add' ? r.folder : undefined), 0);
  });
}

// ---------- Reiter, die erst bei Bedarf laden ----------
function spaeter<M>(laden: () => Promise<M>) {
  const modul = signal<M | null>(null);
  const fehler = signal(false);
  let laeuft: Promise<M | null> | null = null;
  // ladeTeil(): beim zweiten Versuch mit neuer Adresse, der Browser fragt eine gescheiterte sonst nie wieder an (Nr. 24).
  const holen = () => (laeuft ??= ladeTeil(laden).then((m) => { modul.value = m; fehler.value = false; return m; }, () => { fehler.value = true; laeuft = null; return null; }));
  return { modul, fehler, holen };
}
const stickerSeite = spaeter(() => import('./sticker'));
const werkstattSeite = spaeter(() => import('./werkstatt'));
// Entdecken lädt wie Sticker und Werkstatt erst mit seinem Reiter: der Start lädt nur, was das Regal braucht (P7).
const entdeckenSeite = spaeter(() => import('./entdecken'));
fotoLader(stickerSeite.holen);
fotoLader(werkstattSeite.holen);
fotoLader(entdeckenSeite.holen);
// Die Werkzeuge laden erst mit ihrer Zeile (werkstatt.tsx): ihre Foto-Modi kommen mit diesen Ladern (nur im Test-Build).
if (PROBEN) {
  for (const f of [
    () => import('./hilfe'), () => import('./karte'), () => import('./einstellungen'), () => import('./ueber'), () => import('./ansagen'), () => import('./aufbauen'),
    () => import('./bastler'), () => import('./boxeinstellen'), () => import('./boxpruefen'), () => import('./firmware'), () => import('./gesundheit'),
    () => import('./inhaltsliste'), () => import('./kopieren'), () => import('./leser'), () => import('./loetplan'), () => import('./paket'),
    () => import('./spezialkarten'), () => import('./teile'), () => import('./usbhilfe'), () => import('./zettel'), () => import('./druck'),
  ]) fotoLader(f);
}

function Spaeter<M>({ teil, zeige }: { teil: ReturnType<typeof spaeter<M>>; zeige: (m: M) => VNode }) {
  useEffect(() => { void teil.holen(); }, []);
  const m = teil.modul.value;
  if (m) return zeige(m);
  if (teil.fehler.value) {
    return (
      <StatusPage icon="wifi-off" title={navigator.onLine === false ? 'Keine Verbindung zum Internet' : 'Ein Teil der App ließ sich nicht laden'}>
        <div class="d-flex flex-wrap gap-2 justify-content-center">
          <Knopf pill onClick={() => void teil.holen()}>Noch einmal versuchen</Knopf>
          <Knopf pill art="flat" onClick={() => neuLaden()}>Neu laden</Knopf>
        </div>
      </StatusPage>
    );
  }
  return <StatusPage title=""><Spinner gross /></StatusPage>;
}

// ---------- Ebenen mit Fehlergrenze ----------
/**
 * Ein Fehler in einer Ebene: ein fester deutscher Satz; der Text des Programms (oft Englisch) nur unter „Einzelheiten“
 * (Audit 2, Nr. 23).
 */
function FehlerAnzeige({ e, fehler }: { e: Ebene; fehler: unknown }) {
  const c = card.value;
  const weg = !!e.vol && (!c || c.status !== 'ready' || c.volume.id !== e.vol);
  const titel = weg ? 'SD-Karte nicht mehr da.' : 'Hat nicht geklappt';
  // Hier der Originaltext des Programms (fehlerText() machte daraus „Fehler im Programm.“).
  const roh = weg ? '' : String((fehler as { message?: unknown })?.message ?? fehler);
  const satz = weg ? undefined : 'Diese Ansicht ließ sich nicht zeigen.';
  const einzelheiten = roh ? <details class="caption dim-label text-start mt-2"><summary>Einzelheiten</summary><p class="text-break mb-0 mt-1">{roh}</p></details> : null;
  const zu = () => ebeneZu(e);
  if (e.art === 'seite') {
    return <Page titel={e.titel} zurueck={zu}><StatusPage icon="exclamation-triangle" title={titel} desc={satz}><Knopf pill onClick={zu}>Schließen</Knopf>{einzelheiten}</StatusPage></Page>;
  }
  return <Dialog titel={titel} zu={zu} groesse="sm" footer={<Knopf onClick={zu}>Schließen</Knopf>}>{satz ? <p>{satz}</p> : null}{einzelheiten}</Dialog>;
}

class Fehlergrenze extends Component<{ e: Ebene; children?: ComponentChildren }, { fehler: unknown }> {
  override state = { fehler: null as unknown };
  static override getDerivedStateFromError(fehler: unknown) { return { fehler: fehler ?? 'Fehler' }; }
  override componentDidCatch(f: unknown) { console.error(f); }
  override render() {
    return this.state.fehler == null ? this.props.children : <FehlerAnzeige e={this.props.e} fehler={this.state.fehler} />;
  }
}

function EbeneZeigen({ e }: { e: Ebene }) {
  return <EbenenKontext.Provider value={e}><Fehlergrenze e={e}><e.inhalt /></Fehlergrenze></EbenenKontext.Provider>;
}

const tippen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
/** Fokus in eine neue Unterseite, beim Schließen dorthin zurück, wo er vorher war. */
function useSeitenFokus() {
  const vorher = useRef(new Map<number, HTMLElement | null>());
  const ids = seiten.value.map((s) => s.id);
  useLayoutEffect(() => {
    const m = vorher.current;
    const neu = ids.filter((id) => !m.has(id));
    const weg = [...m.keys()].filter((id) => !ids.includes(id));
    for (const id of neu) m.set(id, document.activeElement as HTMLElement | null);
    if (neu.length) {
      // Ein Feld mit autofocus (Hilfe durchsuchen) bekommt ihn, außer am Finger (die Tastatur ginge auf; Nr. 33).
      const seite = document.querySelector<HTMLElement>(`.nav-page[data-ebene="${ids[ids.length - 1]}"]`);
      const feld = tippen() ? null : seite?.querySelector<HTMLElement>('[autofocus]:not(:disabled)');
      if (!dialoge.peek().length) (feld ?? seite)?.focus({ preventScroll: true });
    } else if (weg.length) {
      const ziel = m.get(Math.min(...weg));
      if (!dialoge.peek().length && ziel?.isConnected) ziel.focus({ preventScroll: true });
    }
    for (const id of weg) m.delete(id);
  }, [ids.join()]);
}

/**
 * Meldungen über einer festen Fußzeile (Sticker drucken, Box einstellen): die Fußzeile ist, was in der obersten Ebene
 * nach ihrem rollenden Inhalt (.scroller) kommt. Der Stapel steht so hoch, dass er ihren Hauptknopf nicht verdeckt
 * (Audit 2, Nr. 22). Liefert den Abstand vom unteren Rand in px oder null (dann gilt die CSS).
 */
function fussHoehe(): number | null {
  const s = seiten.peek();
  const oben = s.length ? document.querySelector<HTMLElement>(`.nav-page[data-ebene="${s.at(-1)!.id}"]`) : document.querySelector<HTMLElement>('.app-body');
  if (!oben) return null;
  let top = Infinity;
  for (const sc of oben.querySelectorAll<HTMLElement>('.scroller')) {
    for (let n = sc.nextElementSibling as HTMLElement | null; n; n = n.nextElementSibling as HTMLElement | null) {
      const r = n.getBoundingClientRect();
      // Eine Fußzeile steht in der unteren Hälfte (darunter kann noch die Reiterleiste liegen).
      if (r.height > 0 && r.top > innerHeight / 2 && r.top < top) top = r.top;
    }
  }
  // „Sticker drucken“: die Fußleiste steht neben dem ganzen Teil, nicht neben der Rollfläche.
  const sticker = oben.querySelector<HTMLElement>('.sticker-fuss')?.getBoundingClientRect();
  if (sticker?.height) top = Math.min(top, sticker.top);
  return top === Infinity ? null : Math.round(innerHeight - top + 12);
}
/**
 * Toasts while a dialog is open (like AdwToastOverlay inside the dialog): never over its header (title, buttons on top)
 * and never over its footer. With room below the dialog they stand there, else at the bottom of the dialog right above
 * its footer (Audit 1b C7, K3, S11). Returns the distance from the bottom edge in px, or null without an open dialog.
 */
function ueberDialogFuss(stapel: HTMLElement): number | null {
  const stapelHoehe = stapel.offsetHeight;
  stapel.classList.remove('im-fuss');
  const alle = document.querySelectorAll<HTMLElement>('.modal .modal-content');
  const d = alle[alle.length - 1];
  if (!d) return null;
  // Where the dialog comes to rest: on a phone it still slides in from 40 px below (sheet-in), and the toast would stay
  // over its main button (Bewertung Web 3, Rest 2).
  const v = getComputedStyle(d.parentElement!).transform;
  const y = v === 'none' ? 0 : new DOMMatrixReadOnly(v).m42;
  const r = { bottom: d.getBoundingClientRect().bottom - y };
  if (innerHeight - r.bottom >= stapelHoehe + 24) return 24;
  const fuss = d.querySelector<HTMLElement>(':scope > .modal-footer');
  const g = fuss?.getBoundingClientRect(), f = g && { height: g.height, top: g.top - y };
  // In Windows eine eigene Zeile über den Knöpfen (stil.css), so breit wie der Dialog: nichts liegt darunter.
  if (__DESK__ === 'win') {
    stapel.classList.add('im-fuss');
    stapel.style.setProperty('--dialog-breite', `${d.offsetWidth}px`);
    return Math.round(innerHeight - (f?.height ? f.top : r.bottom - 1));
  }
  // Bei wenig Höhe stehen die Knöpfe oben neben dem Titel (mobil.css): dann unten im Dialog.
  return Math.round(innerHeight - (f && f.height > 0 && f.top > innerHeight / 2 ? f.top - 4 : r.bottom - 12));
}
/**
 * Eine Fehlermeldung bleibt stehen, bis man sie schließt: was sie unten verdeckt, bekommt der rollende Inhalt darunter
 * als Platz am Ende dazu, damit sich auch die letzte Zeile über die Meldung rollen lässt.
 */
function platzUnterMeldung(stapel: HTMLElement) {
  const oben = [...document.querySelectorAll<HTMLElement>('.modal-content')].at(-1) ?? document;
  const s = stapel.querySelector(stapel.classList.contains('im-fuss') ? '.toast-adw' : '.toast-adw.fehler') ? stapel.getBoundingClientRect() : null;
  for (const el of document.querySelectorAll<HTMLElement>('.scroller, .modal-body')) {
    const r = s && oben.contains(el) ? el.getBoundingClientRect() : null;
    const h = s && r && r.height > 0 && r.left < s.right && r.right > s.left && r.top < s.top ? Math.ceil(r.bottom - s.top + 12) : 0;
    if (h > 0) { el.style.setProperty('--meldung-platz', `${h}px`); el.dataset.meldungPlatz = ''; }
    else if (el.dataset.meldungPlatz !== undefined) { el.style.removeProperty('--meldung-platz'); delete el.dataset.meldungPlatz; }
  }
}
function useMeldungenUeberFuss() {
  const ref = useRef<HTMLDivElement>(null);
  const n = toasts.value.length;
  const dlg = dialoge.value.length;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const setze = () => { stelle(); platzUnterMeldung(el); };
    const stelle = () => {
      if (dlg) {
        const h = ueberDialogFuss(el);
        el.style.bottom = h === null ? '' : `${h}px`;
        return;
      }
      const h = fussHoehe();
      // Nur höher als die CSS (über der Reiterleiste unten), nie tiefer.
      el.style.bottom = h && h > parseFloat(getComputedStyle(el).bottom || '0') ? `${h}px` : '';
    };
    el.style.bottom = '';
    el.classList.remove('im-fuss');
    if (n) setze(); else platzUnterMeldung(el);
    window.addEventListener('resize', setze);
    // The dialog changes its height (hits arrive, another tab): follow it.
    const ro = dlg && n ? new ResizeObserver(setze) : null;
    const d = ro ? [...document.querySelectorAll<HTMLElement>('.modal .modal-content')].at(-1) : undefined;
    // Its body too: a footer that comes later (Karte einrichten) only makes the body smaller, not the dialog.
    if (ro && d) for (const x of [d, d.querySelector(':scope > .modal-body')]) if (x) ro.observe(x);
    const rahmen = d?.parentElement;
    rahmen?.addEventListener('animationend', setze);
    if (ro) ro.observe(el);
    return () => { window.removeEventListener('resize', setze); rahmen?.removeEventListener('animationend', setze); ro?.disconnect(); };
  }, [n, toasts.value.some((t) => t.fehler), offenesFach.value, leisteOffen.value, seiten.value.length, tab.value, dlg]);
  return ref;
}

/** Wie breit die vier Reiter oben sind, auch solange sie unten stehen: einmal unsichtbar gezeichnet. */
function reiterBreite(): number {
  const nav = document.createElement('nav');
  nav.className = 'view-switcher';
  nav.setAttribute('aria-hidden', 'true');
  nav.style.cssText = 'position:absolute;top:0;left:0;width:max-content;visibility:hidden';
  for (const t of TABS) {
    const b = nav.appendChild(document.createElement('span'));
    b.className = 'btn btn-flat';
    b.appendChild(document.createElement('i')).className = `bi bi-${t.icon}`;
    b.appendChild(document.createElement('span')).textContent = t.titel;
  }
  document.body.appendChild(nav);
  const w = nav.getBoundingClientRect().width;
  nav.remove();
  return w;
}

/**
 * Passen die vier Reiter oben neben Logo und Menü? Verglichen wird, was Logo, Reiter und Menü selbst brauchen, mit der
 * Breite der Kopfleiste; das Ergebnis hängt nicht davon ab, wo die Reiter gerade stehen. So kommen sie auch wieder hoch.
 */
function useReiterPlatz(inhalt: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const messen = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    const hb = ref.current?.querySelector<HTMLElement>('.headerbar');
    const anfang = hb?.querySelector<HTMLElement>('.hb-start'), ende = hb?.querySelector<HTMLElement>('.hb-end');
    if (!hb || !anfang || !ende) return;
    // Breite des Inhalts, nicht der Spalte: die füllt den Platz bis an die Reiter und sagt nichts.
    const breit = (el: HTMLElement) => {
      const k = [...el.children].map((x) => x.getBoundingClientRect()).filter((r) => r.width);
      return k.length ? Math.max(...k.map((r) => r.right)) - Math.min(...k.map((r) => r.left)) : 0;
    };
    messen.current = () => {
      const st = getComputedStyle(hb);
      const platz = hb.getBoundingClientRect().width - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight);
      // 12 px Abstand zu Logo und Menü; ein Pixel Toleranz, weil der Browser Breiten rundet.
      reiterPassen.value = breit(anfang) + 12 + reiterBreite() + 12 + breit(ende) <= platz + 1;
    };
    messen.current();
    const ro = new ResizeObserver(() => messen.current());
    ro.observe(hb);
    // Schrift geladen oder größer gestellt: das Logo mit „für TonUINO“ ändert seine Breite.
    for (const el of anfang.children) ro.observe(el);
    void document.fonts?.ready.then(() => messen.current());
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => messen.current(), [inhalt]);
  return ref;
}

export function App() {
  const Leiste = rahmen.Leiste;
  const unten = !Leiste && reiterUnten.value;
  const c = card.value;
  // Ganz oben im Fenster steht, wo man ist: Titel der Unterseite oder Name der App.
  useEffect(() => {
    const oben = seiten.value[seiten.value.length - 1];
    document.title = oben ? `${oben.titel} · Dudelino` : 'Dudelino für TonUINO';
  }, [seiten.value]);
  const oben = seiten.value;
  const offen = dialoge.value;
  // Dateien aufs Fenster gezogen: „Titel hinzufügen“ geht auf und nimmt sie (der Browser würde sie sonst selbst öffnen).
  useEffect(() => fensterDrop(), []);
  // Zurück im Browser, Adressen von 0.7.4, Escape und die Kürzel.
  useEffect(() => { starteVerlauf(); window.addEventListener('keydown', taste); return () => window.removeEventListener('keydown', taste); }, []);
  // Wieder im Fenster: die SD-Karte neu einlesen (eine außerhalb kopierte Datei erscheint von selbst).
  useAutoRefresh();
  useSeitenFokus();
  const kopf = useReiterPlatz(kannAuswerfen(c));
  const stapel = useMeldungenUeberFuss();
  // Eine Meldung mit der Tastatur geschlossen: der Fokus geht dorthin zurück, wo er davor war.
  const vorMeldung = useRef<HTMLElement | null>(null);
  const meldungZu = (id: number) => {
    const drin = stapel.current?.contains(document.activeElement);
    toastWeg(id);
    if (drin && vorMeldung.current?.isConnected) vorMeldung.current.focus({ preventScroll: true });
  };
  const unterDialog = offen.length > 0;
  const zugedeckt = unterDialog || oben.length > 0;
  const name = TABS.find((t) => t.id === tab.value)!.titel;
  const titel = rahmen.Titel ? <rahmen.Titel>{name}</rahmen.Titel> : <h1 class="visually-hidden">{name}</h1>;
  const mitte = (
    <>
      <main class="app-body" inert={zugedeckt}>
        <div class="d-flex flex-column flex-grow-1 min-w-0" hidden={tab.value !== 'box'}><RegalSeite /></div>
        {tab.value === 'entdecken' ? <div class="d-flex flex-column flex-grow-1 min-w-0">{titel}<Spaeter teil={entdeckenSeite} zeige={(m) => <m.EntdeckenSeite />} /></div> : null}
        {tab.value === 'sticker' ? <div class="d-flex flex-column flex-grow-1 min-w-0">{titel}<Spaeter teil={stickerSeite} zeige={(m) => <m.StickerSeite />} /></div> : null}
        {tab.value === 'werkstatt' ? <div class="d-flex flex-column flex-grow-1 min-w-0">{titel}<Spaeter teil={werkstattSeite} zeige={(m) => <m.WerkstattSeite />} /></div> : null}
      </main>
      {unten ? <div class="d-contents" inert={zugedeckt}><Umschalter unten /></div> : null}
      {oben.map((s, i) => (
        <section key={s.id} data-ebene={s.id} tabIndex={-1} class={`nav-page${i === oben.length - 1 ? ' anim' : ''}`} aria-label={s.titel} hidden={i < oben.length - 1} inert={unterDialog || i < oben.length - 1}>
          <EbeneZeigen e={s} />
        </section>
      ))}
    </>
  );
  return (
    <div class={`app-window${unten ? ' has-bottom-bar' : ''}${Leiste ? ' desk' : ''}`}>
      {Leiste ? <><Leiste /><div class="desk-inhalt"><div class="d-contents" inert={zugedeckt}><NeueVersion /><BeispielZeile /></div>{mitte}</div></> : (
        <>
          <div ref={kopf} class="d-contents" inert={zugedeckt || leisteVoll.value}>
            <HeaderBar
              start={/* Logo oben links führt zu „Meine Box“, wie auf Webseiten üblich (Frank 01.12.2026). */
                <button type="button" class="btn btn-flat kopf-logo d-inline-flex align-items-center gap-2" aria-label="Dudelino für TonUINO, zu „Meine Box“" title="Meine Box" onClick={() => (tab.value = 'box')}>{schmal.value && flach.value ? <img src={zeichen} alt="" height={28} /> : <Logo hoehe={26} cover />}{schmal.value || flach.value ? null : <span class="caption dim-label fuer-tonuino">für TonUINO</span>}</button>}
              title={unten ? undefined : <Umschalter />}
              end={
                <>
                  <BeispielMarke />
                  {kannAuswerfen(c) ? <Knopf art="flat" icon="eject" label="SD-Karte auswerfen" onClick={auswerfen} /> : null}
                  <Hauptmenue />
                </>
              }
            />
            <NeueVersion />
            <BeispielZeile />
          </div>
          {mitte}
        </>
      )}
      {ziehtDrueber() ? <div class="fenster-drop" aria-hidden="true"><Icon name="folder-plus" /><span class="title-3">Loslassen zum Hinzufügen</span></div> : null}
      {offen.map((d, i) => <div key={d.id} class="d-contents" inert={i < offen.length - 1}><EbeneZeigen e={d} /></div>)}
      {/* With a dialog open: above its footer or below it (useMeldungenUeberFuss), never over its header or main button. */}
      {/* Ein Teil lädt länger als 300 ms (Hilfe, Karte einrichten beim ersten Mal): eine Leiste oben (Nr. 26). */}
      <KontextMenue />
      {laedt.value ? <div class="lade-leiste"><Progress label="Wird geladen" /></div> : null}
      <div ref={stapel} class={`toast-stack${unterDialog ? ' im-dialog' : ''}`} aria-live="polite" onFocusIn={(e) => { const a = e.relatedTarget as HTMLElement | null; if (!stapel.current?.contains(a)) vorMeldung.current = a; }}>
        {toasts.value.map((t) => rahmen.Meldung ? <rahmen.Meldung key={t.id} t={t} /> : (
          <div key={t.id} data-toast={t.id} class={`toast-adw${t.fehler ? ' fehler' : t.knopf ? '' : ' kurz'}`} role={t.fehler ? 'alert' : 'status'}>
            <span class="toast-text">{t.text}</span>
            {t.knopf ? <button type="button" class="btn btn-flat" onClick={() => { meldungZu(t.id); t.knopf!.tun(); }}>{t.knopf.label}</button> : null}
            <Knopf art="flat" circular icon="x-lg" label="Schließen" onClick={() => meldungZu(t.id)} />
          </div>
        ))}
      </div>
    </div>
  );
}

fotoModus('regal', () => undefined);
fotoModus('oeffnen', () => oeffnen());
fotoModus('menue', () => (document.querySelector('[aria-label="Hauptmenü"]') as HTMLElement)?.click());
fotoModus('boxmenue', () => (document.querySelector('[aria-label="Mehr zur Box"]') as HTMLElement)?.click());
fotoModus('zutun', () => zeigeZuTun());
fotoModus('fach', (a) => zeigeFach(Number(a || 9)));
fotoModus('sticker', () => (tab.value = 'sticker'));
// Entdecken lädt erst mit dem Reiter und meldet dann seinen eigenen Modus an (mit quelle=…): an den weitergeben.
const entdeckenFoto = async (a: string) => {
  tab.value = 'entdecken';
  if (!a) return;
  await entdeckenSeite.holen();
  await new Promise((r) => setTimeout(r, 0));
  if (fotoModusVon('entdecken') !== entdeckenFoto) await fotoModusVon('entdecken')?.(a);
};
fotoModus('entdecken', entdeckenFoto);
fotoModus('werkstatt', () => (tab.value = 'werkstatt'));
fotoModus('kuerzel', () => tastenkuerzel());
fotoModus('umbenennen', () => void boxUmbenennen());
// Für Klick-Tests der Fehlergrenze und von brauchtKarte(): ein Dialog, der card.value liest wie die Dialoge des Fachs.
// Nur im Test-Build (Nr. 63).
if (PROBEN) {
  const Kaputt = () => <Dialog titel="Probe" zu={() => dialoge.peek().at(-1)?.zu()}><p>{card.value!.volume.label}</p></Dialog>;
  const MitKarte = () => { const da = brauchtKarte(); return <Dialog titel="Probe mit Karte" zu={() => dialoge.peek().at(-1)?.zu()}><p>{da ? card.value!.volume.label : ''}</p></Dialog>; };
  fotoModus('probe-fehler', () => void dialog(() => <Kaputt />));
  fotoModus('probe-karte', () => void dialog(() => <MitKarte />));
  fotoModus('probe-meldung', (a) => meldung(a));
  fotoModus('probe-fehlermeldung', (a) => meldung(a, undefined, 0));
  fotoModus('probe-seite', (a) => push(a || 'Probe', () => <Page titel={a || 'Probe'}><p>Probe</p></Page>));
}
