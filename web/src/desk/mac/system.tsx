// Das Fenster der Mac-App: Seitenleiste links (mit dem Material von macOS, src-tauri/tauri.macos.conf.json), oben die
// Symbolleiste, in der man das Fenster anfasst, und die Menüleiste (src-tauri/src/mac_menue.rs schickt ihre Klicks).
// Im Browser (Vorschau, Klick-Tests) dieselbe Oberfläche in Vollfarbe, ohne Menüleiste.
import type { ComponentChildren } from 'preact';
import { effect, signal } from '@preact/signals';
import { useLayoutEffect } from 'preact/hooks';
import type { Platform } from '../../platform/types';
import { card, shownMemory } from '../../app/state';
import { setShelfView, shelfView, type ShelfView } from '../../features/box/shelfView';
import { TABS, auswerfen, kannAuswerfen, rahmen, tastenkuerzel, ueber } from '../../bs/app';
import { dialoge, karteBereit, obersteZu, oeffnen, offenesFach, seiten, setzeDarueberBis, tab, toasts, zeigeEinstellungen, zeigeHilfe, zeigeKarteEinrichten, zeigeWerkzeug, type Tab } from '../../bs/fenster';
import { dateienHinzufuegen } from '../../bs/kartenteil';
import { sortierung, type Sortierung } from '../../bs/regalsuche';
import { Icon, Knopf } from './ui';
import { NATIV, rufe } from './nativ';
import { ladeSymbole } from './symbole';

void ladeSymbole();
// Auch im schmalsten Fenster (900 px, tauri.macos.conf.json) hat das Regal neben dem Ordner noch Platz.
setzeDarueberBis(899);

// ---------- Wechseln ----------
const warte = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
/**
 * Alle Unterseiten zu, jede über ihren eigenen Zurück-Knopf: steht dort Ungespeichertes, fragt sie wie sonst auch.
 * false: eine ist geblieben („Weiter bearbeiten“, etwas läuft noch).
 */
async function seitenZu(): Promise<boolean> {
  // Eine Seite mit Schritten geht mit jedem Mal einen zurück; keine hat mehr als ein paar.
  for (let n = 0; seiten.peek().length && n < 30; n++) {
    const vorher = dialoge.peek().length;
    if (!obersteZu()) return false;
    if (dialoge.peek().length > vorher) {
      const da = seiten.peek().length;
      while (dialoge.peek().length > vorher) await warte(50);
      await warte();
      if (seiten.peek().length >= da) return false;
    }
  }
  return !seiten.peek().length;
}
let unterwegs = false;
/** Ein Klick in die Seitenleiste oder die Menüleiste: erst alles zu, was darüber liegt, dann dorthin. */
async function gehe(hin: () => void) {
  if (unterwegs || dialoge.peek().length) return;
  unterwegs = true;
  try { if (await seitenZu()) hin(); } finally { unterwegs = false; }
}
const zuReiter = (t: Tab) => gehe(() => { tab.value = t; });
/** Die Seite, zu der ein Punkt der Leiste gehört. Einstellungen (über ⌘,) können auch über der Hilfe liegen. */
const oben = () => (seiten.value.find((s) => s.tag === 'einstellungen') ?? seiten.value.at(0))?.tag;
const hilfe = () => void gehe(() => zeigeHilfe());
const einstellungen = () => void gehe(zeigeEinstellungen);

// ---------- Seitenleiste ----------
const LEISTE_AUS = 'tonuino-studio:mac-seitenleiste-aus';
const leisteDa = signal((() => { try { return !localStorage.getItem(LEISTE_AUS); } catch { return true; } })());
effect(() => {
  const da = leisteDa.value;
  document.documentElement.classList.toggle('ohne-leiste', !da);
  try { if (da) localStorage.removeItem(LEISTE_AUS); else localStorage.setItem(LEISTE_AUS, '1'); } catch { /* nur für dieses Mal */ }
});

/** Ein Halt für Tab in der ganzen Leiste: der Punkt, der gilt. Pfeile gehen zum nächsten, die Seite wechselt mit. */
function Punkt({ icon, text, an, tun }: { icon: string; text: string; an?: boolean; tun: () => void }) {
  return (
    <button type="button" class={`btn btn-flat mac-punkt${an ? ' active' : ''}`} tabIndex={an ? 0 : -1} aria-current={an ? 'page' : undefined} onClick={tun}>
      <Icon name={icon} /><span>{text}</span>
    </button>
  );
}

function pfeile(e: KeyboardEvent) {
  const alle = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('.mac-punkt')];
  const i = alle.indexOf(e.target as HTMLElement), d = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (i < 0 || !d || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  e.preventDefault();
  const ziel = alle[i + d];
  if (!ziel) return;
  ziel.focus();
  ziel.click();
  // Eine neue Seite nimmt sich den Fokus, manche lädt erst: danach zurück auf den Punkt, damit der nächste Pfeil weitergeht.
  void (async () => {
    for (let n = 0; n < 40 && ziel.getAttribute('aria-current') !== 'page'; n++) await warte(50);
    await warte(50);
    if (ziel.getAttribute('aria-current') === 'page' && !dialoge.peek().length) ziel.focus();
  })();
}

/** Die Spalte, an deren Fuß eine Meldung steht: das Regal (nie der Ordner daneben), das Sticker-Blatt, sonst die ganze Seite. */
const meldungsSpalte = () => [...document.querySelectorAll<HTMLElement>('.nav-page:not([hidden])')].at(-1)
  ?? document.querySelector<HTMLElement>('.app-body > :not([hidden]) :is(.regal-split:not(.collapsed) > .split-content, .sticker-split .blatt-bereich)')
  ?? document.querySelector<HTMLElement>('.app-body');
/**
 * Eine Meldung mit Knopf und eine, die stehen bleibt, bekommen unten in ihrer Spalte eine eigene Zeile (stil.css). Kurze ohne
 * Knopf stehen unten in der Seitenleiste, wo nichts ist; ohne Seitenleiste auch in dieser Zeile.
 */
function useMeldungsPlatz() {
  const da = !dialoge.value.length && toasts.value.some((t) => t.fehler || t.knopf || !leisteDa.value);
  useLayoutEffect(() => {
    const el = da ? document.querySelector<HTMLElement>('.toast-stack') : null;
    if (!el) return;
    let spalte: HTMLElement | null = null;
    const weg = () => { spalte?.style.removeProperty('--mac-meldung'); delete spalte?.dataset.macMeldung; };
    const setze = () => {
      const neu = meldungsSpalte();
      if (neu !== spalte) {
        weg();
        if (spalte) ro.unobserve(spalte);
        spalte = neu;
        if (neu) { neu.dataset.macMeldung = ''; ro.observe(neu); }
      }
      if (!spalte) return;
      const r = spalte.getBoundingClientRect();
      el.style.setProperty('--links', `${r.left}px`);
      el.style.setProperty('--breite', `${r.width}px`);
      el.style.setProperty('--unten', `${innerHeight - r.bottom}px`);
      spalte.style.setProperty('--mac-meldung', `${el.offsetHeight}px`);
    };
    const ro = new ResizeObserver(setze);
    ro.observe(el);
    // Ordner auf und zu, eine andere Seite: die Spalte ist dann eine andere.
    const mo = new MutationObserver(setze);
    mo.observe(document.querySelector('.desk-inhalt')!, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
    setze();
    return () => { ro.disconnect(); mo.disconnect(); weg(); };
  }, [da]);
}

function Leiste() {
  useMeldungsPlatz();
  const c = card.value;
  const seite = oben();
  const imReiter = seite !== 'hilfe' && seite !== 'einstellungen';
  const titel = TABS.find((t) => t.id === tab.value)?.titel;
  const zu = dialoge.value.length > 0;
  return (
    <>
      <aside class="mac-seitenleiste" inert={zu} onKeyDown={pfeile}>
        <div class="mac-griff" />
        <nav class="view-switcher" aria-label="Seiten">
          {TABS.map((t) => <Punkt key={t.id} icon={t.icon} text={t.titel} an={imReiter && tab.value === t.id} tun={() => void zuReiter(t.id)} />)}
        </nav>
        <nav class="mac-mehr" aria-label="Weiteres">
          <Punkt icon="question-circle" text="Hilfe" an={seite === 'hilfe'} tun={hilfe} />
          <Punkt icon="sliders" text="Einstellungen" an={seite === 'einstellungen'} tun={einstellungen} />
        </nav>
        {c && kannAuswerfen(c) ? (
          <section class="mac-karte" aria-label="SD-Karte">
            <h2>SD-Karte</h2>
            <div class="mac-karte-zeile">
              <Icon name="sd-card" /><span class="text-truncate">{c.volume.label || 'SD-Karte'}</span>
              <Knopf art="flat" icon="eject" label="SD-Karte auswerfen" onClick={() => void auswerfen()} />
            </div>
          </section>
        ) : null}
      </aside>
      {/* Titel des Reiters. „Meine Box“ hat mit Karte ihren eigenen Kopf (.regal-kopf), der hier die Symbolleiste ist. */}
      <header class={`mac-leiste${tab.value === 'box' ? ' fuer-box' : ''}`} inert={zu}><span class="window-title">{titel}</span></header>
    </>
  );
}

// ---------- Fenster anfassen ----------
/** Die Symbolleiste: hier zieht man das Fenster, ein Doppelklick vergrößert es (wie data-tauri-drag-region). */
const GRIFF = '.mac-griff, .mac-leiste, .regal-kopf, .blatt-leiste, .headerbar:not(.modal-header)';
const BEDIENT = 'button, a, input, select, textarea, label, summary, [role=menu], [role=dialog], [contenteditable]';
function fensterGriff() {
  let zoom: { x: number; y: number } | null = null;
  document.addEventListener('mousedown', (e) => {
    const t = e.target as Element | null;
    zoom = null;
    // `.app-window` selbst ist nur der schmale Rand um die Seitenleiste von macOS 26.
    if (e.button !== 0 || !(t?.closest?.(GRIFF) || t?.matches?.('.app-window')) || t.closest(BEDIENT)) return;
    e.preventDefault();
    if (e.detail === 1) void rufe('plugin:window|start_dragging').catch(() => undefined);
    else if (e.detail === 2) zoom = { x: e.clientX, y: e.clientY };
  });
  document.addEventListener('mouseup', (e) => {
    if (zoom && e.detail === 2 && e.clientX === zoom.x && e.clientY === zoom.y) void rufe('plugin:window|internal_toggle_maximize').catch(() => undefined);
    zoom = null;
  });
}

// ---------- Menüleiste ----------
/** Eine ⌘-Taste, als hätte man sie gedrückt: src/bs hat für jede schon, was sie wo tut. true: jemand nahm sie. */
function drueckeCmd(key: string, shift = false): boolean {
  const e = new KeyboardEvent('keydown', { key, metaKey: true, shiftKey: shift, bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}
/** Widerrufen und Co.: erst die Seite (Sticker-Blatt, Titel-Liste, Zuschneiden), sonst das Textfeld. */
const bearbeiten = (key: string, befehl: string, shift = false) => { if (!drueckeCmd(key, shift)) document.execCommand(befehl); };
const MENUE: Record<string, () => void> = {
  ueber, kuerzel: tastenkuerzel, hilfe, einstellungen,
  oeffnen: () => void oeffnen(),
  hinzufuegen: () => dateienHinzufuegen(),
  karte: () => void gehe(() => zeigeKarteEinrichten()),
  speichern: () => void drueckeCmd('s'),
  auswerfen: () => void auswerfen(),
  drucken: () => { if (!drueckeCmd('p')) void zuReiter('sticker'); },
  suchen: () => void drueckeCmd('f'),
  widerrufen: () => bearbeiten('z', 'undo'),
  wiederholen: () => bearbeiten('z', 'redo', true),
  alles: () => bearbeiten('a', 'selectAll'),
  seitenleiste: () => (leisteDa.value = !leisteDa.value),
};
function menueBefehl(id: string) {
  const [art, name] = id.split(':');
  if (art === 'reiter') void zuReiter(name as Tab);
  else if (art === 'ansicht') setShelfView(name as ShelfView);
  else if (art === 'sortieren') {
    sortierung.value = name as Sortierung;
    document.querySelector('.regal-kopf')?.closest('.scroller')?.scrollTo({ top: 0 });
  } else if (art === 'werkzeug') void gehe(() => zeigeWerkzeug(name, true));
  else MENUE[id]?.();
}
/** Was gerade nicht geht (`aus`), ist in der Menüleiste grau, was gilt (`an`), hat einen Haken. Unter einem Dialog geht nur, was zum Bearbeiten gehört. */
function menueStand(): { aus: string[]; an: string[] } {
  const c = card.value, da = karteBereit.value;
  const imDialog = dialoge.value.length > 0;
  const aus = new Set<string>();
  if (imDialog) for (const id of ['ueber', 'einstellungen', 'oeffnen', 'hinzufuegen', 'karte', 'werkzeuge', 'auswerfen', 'drucken', 'reiter', 'hilfe', 'kuerzel']) aus.add(id);
  if (!da) aus.add('hinzufuegen');
  if (!kannAuswerfen(c)) aus.add('auswerfen');
  if (imDialog || tab.value !== 'box' || offenesFach.value === null || seiten.value.length) aus.add('speichern');
  // Ansicht und Reihenfolge gibt es, wo das Regal zu sehen ist.
  if (imDialog || tab.value !== 'box' || seiten.value.length || !(da || shownMemory.value)) { aus.add('ansicht'); aus.add('sortieren'); }
  return { aus: [...aus], an: [`ansicht:${shelfView.value === 'liste' ? 'liste' : 'sticker'}`, `sortieren:${sortierung.value}`, ...(leisteDa.value ? ['seitenleiste'] : [])] };
}
async function menueleiste() {
  const { listen } = await import('@tauri-apps/api/event');
  await listen<string>('mac-menue', (e) => menueBefehl(e.payload));
  let alt = '';
  effect(() => {
    const stand = menueStand(), neu = JSON.stringify(stand);
    if (neu !== alt) { alt = neu; void rufe('mac_menue_stand', stand).catch((e) => console.error(e)); }
  });
}

// ---------- Trackpad und Maus ----------
/** Die Zoomflächen (Lötplan, Sticker-Blatt, Wellenbild) hören auf Strg+Mausrad: ⌘+Mausrad und zwei Finger ebenso. */
const alsRad = (ziel: EventTarget | null, x: number, y: number, deltaY: number, deltaMode = 0) =>
  ziel?.dispatchEvent(new WheelEvent('wheel', { ctrlKey: true, deltaY, deltaMode, clientX: x, clientY: y, bubbles: true, cancelable: true }));
function zoomen() {
  window.addEventListener('wheel', (e) => {
    if (!e.metaKey || e.ctrlKey) return;
    e.preventDefault();
    e.stopPropagation();
    alsRad(e.target, e.clientX, e.clientY, e.deltaY, e.deltaMode);
  }, { passive: false, capture: true });
  type Geste = Event & { scale: number; clientX: number; clientY: number };
  let vorher = 1;
  window.addEventListener('gesturestart', (e) => { e.preventDefault(); vorher = 1; });
  window.addEventListener('gesturechange', (e) => {
    const g = e as Geste;
    e.preventDefault();
    if (!(g.scale > 0)) return;
    // 15 % je 100 Einheiten, wie eine Raste am Mausrad (ZoomBild).
    alsRad(g.target, g.clientX, g.clientY, (-100 * Math.log(g.scale / vorher)) / Math.log(1.15));
    vorher = g.scale;
  });
}

// ---------- Tasten ----------
/** Vor der Seite (src/bs/app.tsx): was am Mac anders ist als im Browser. */
function tasten() {
  window.addEventListener('keydown', (e) => {
    if (!e.metaKey) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey) {
      // ⌃⌘F (Vollbild) ist nicht ⌘F: die Seite bekommt diese Tasten nicht, die Menüleiste schon.
      e.stopImmediatePropagation();
      if (k === 's') { e.preventDefault(); if (!e.repeat) MENUE.seitenleiste(); }
      return;
    }
    if (e.altKey || dialoge.peek().length || (e.shiftKey && k !== '?' && k !== 'ß')) return;
    if (k === ',') einstellungen();
    // ⌘? ist am Mac überall die Hilfe.
    else if (k === '?' || (k === 'ß' && e.shiftKey)) hilfe();
    // ⌘O öffnet gleich den Dateidialog; ohne SD-Karte öffnet die Seite damit eine.
    else if (k === 'o' && karteBereit.peek()) dateienHinzufuegen();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
}
const HALT = 'a[href], button, input, select, textarea, summary, [tabindex]';
/** Tab bleibt im obersten Dialog (und den Meldungen darüber): nach dem letzten Feld kommt das erste, nicht nichts. */
function tabImDialog() {
  document.addEventListener('keydown', (e) => {
    const d = [...document.querySelectorAll<HTMLElement>('.modal-content')].at(-1), a = document.activeElement;
    if (e.key !== 'Tab' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || !d || a?.closest('.dropdown-menu')) return;
    const alle = [...d.querySelectorAll<HTMLElement>(HALT), ...document.querySelectorAll<HTMLElement>('.toast-stack button')]
      .filter((x) => x.tabIndex >= 0 && !x.matches(':disabled') && !x.closest('[inert]') && x.getClientRects().length);
    if (e.shiftKey) alle.reverse();
    const drin = () => { const x = document.activeElement; return !!x && (d.contains(x) || !!x.closest('.toast-stack')); };
    if (!alle.length || a === alle.at(-1) || !drin() || (e.shiftKey && a === d)) { e.preventDefault(); (alle[0] ?? d).focus(); return; }
    // Das Letzte war es doch (WebKit überspringt Knöpfe je nach Systemeinstellung, eine Gruppe Auswahlpunkte ist ein Halt).
    setTimeout(() => { if (d.isConnected && !drin()) alle[0].focus(); }, 0);
  });
}

export function Huelle({ children }: { children: ComponentChildren }) {
  return <>{children}</>;
}

/** Vor dem ersten Zeichnen: hängt den Rahmen in die App. */
export function starteRahmen(_p: Platform): void {
  rahmen.Leiste = Leiste;
  const h = document.documentElement;
  // Im Hintergrund werden Auswahl und Hauptknopf grau wie in jedem Mac-Programm.
  const aktiv = () => h.classList.toggle('inaktiv', NATIV && !document.hasFocus());
  window.addEventListener('focus', aktiv);
  window.addEventListener('blur', aktiv);
  aktiv();
  zoomen();
  tasten();
  tabImDialog();
  if (!NATIV) return;
  fensterGriff();
  void menueleiste().catch((e) => console.error('Menüleiste', e));
  // „Neu laden“ und Ähnliches aus WebKits Kontextmenü gehört in kein Programm; in Textfeldern und über Markiertem bleibt es.
  window.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented || (e.target as Element).closest?.('input, textarea') || getSelection()?.toString()) return;
    e.preventDefault();
  });
}
