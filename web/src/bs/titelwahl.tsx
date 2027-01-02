// Die Titel in „Titel hinzufügen“: auswählen (Klick, Strg, Umschalt, Strg+A oder Kästchen), verschieben, weglassen.
// Bedienung wie hinzuliste.ts der Linux-App. Auf der SD-Karte liegt hier noch nichts, darum fragt „Weglassen“ nicht nach.
import { signal } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { plural } from '../../../src/app/format';
import type { DraftTrack } from '../../../src/core/library/grouping';
import type { ByteSource } from '../../../src/platform/types';
import { restoreAlbum, session, updateTracks, type ImportAlbum } from '../../../src/features/add/session';
import { frage, meldung } from './fenster';
import { EntryRow, Knopf } from './ui';

interface Wahl {
  /** Nur in einem Album ist etwas gewählt. */
  album: string;
  gewaehlt: ReadonlySet<ByteSource>;
  /** Kästchen an den Zeilen. */
  modus: boolean;
  /** Zuletzt angeklickt: von hier bis zur nächsten Zeile wählt Umschalt. */
  anker?: ByteSource;
}
const LEER: Wahl = { album: '', gewaehlt: new Set(), modus: false };
export const wahl = signal<Wahl>(LEER);
/** `ganz`: der Schritt nahm den letzten Titel; dann ist das Album samt Platz in der Liste darin. */
const schritte: { id: string; tracks: DraftTrack[]; ganz?: ImportAlbum; platz?: number }[] = [];
/** Der Titel, an dem der Zeiger nach dem nächsten Zeichnen steht (`knopf`: an diesem Pfeil). */
let fokusAuf: { source: ByteSource; knopf?: string } | null = null;

/** Neu anfangen: keine Auswahl, nichts zurückzunehmen. */
export function wahlLeeren() { wahl.value = LEER; schritte.length = 0; fokusAuf = null; }

const albumVon = (id: string) => session.peek().albums.find((a) => a.id === id);
/** Die gewählten Titel des Albums, nur die, die noch da sind. */
export const gewaehltIn = (a: ImportAlbum): Set<ByteSource> => (wahl.value.album === a.id ? new Set(a.tracks.map((t) => t.source).filter((s) => wahl.value.gewaehlt.has(s))) : new Set());
/** Was ein Knopf an der Zeile meint: alle gewählten, wenn sie dazugehört, sonst nur sie. */
export const gemeint = (a: ImportAlbum, s: ByteSource): Set<ByteSource> => { const g = gewaehltIn(a); return g.size > 1 && g.has(s) ? g : new Set([s]); };

const setze = (id: string, tracks: DraftTrack[], fokus?: typeof fokusAuf) => {
  const a = albumVon(id);
  if (!a) return;
  schritte.push({ id, tracks: a.tracks, ...(tracks.length ? {} : { ganz: a, platz: session.peek().albums.indexOf(a) }) });
  if (fokus) fokusAuf = fokus;
  updateTracks(id, () => tracks);
};

export function verschiebe(id: string, was: ReadonlySet<ByteSource>, um: -1 | 1, fokus?: ByteSource, knopf?: string) {
  const a = albumVon(id);
  if (!a) return;
  const l = [...a.tracks], n = l.length;
  let anders = false;
  for (let k = 0; k < n; k++) {
    const i = um < 0 ? k : n - 1 - k, j = i + um;
    if (!was.has(l[i].source) || j < 0 || j >= n || was.has(l[j].source)) continue;
    [l[i], l[j]] = [l[j], l[i]];
    anders = true;
  }
  if (anders) setze(id, l, fokus ? { source: fokus, knopf } : null);
}

export function weglassen(id: string, was: ReadonlySet<ByteSource>) {
  const a = albumVon(id);
  if (!a) return;
  const rest = a.tracks.filter((t) => !was.has(t.source));
  if (rest.length === a.tracks.length) return;
  // Gewählt ist danach der nächste Titel: so geht es mit Entf weiter.
  let letzter = a.tracks.length - 1;
  while (!was.has(a.tracks[letzter].source)) letzter--;
  const weiter = rest[Math.min(rest.length - 1, a.tracks.slice(0, letzter).filter((t) => !was.has(t.source)).length)]?.source;
  wahl.value = { album: id, gewaehlt: new Set(weiter ? [weiter] : []), modus: false, anker: weiter };
  setze(id, rest, weiter ? { source: weiter } : null);
  // Ohne Titel ist das Album aus der Liste, manchmal bleibt nur die Startseite: dort steht sonst nichts mehr zum Zurücknehmen.
  const schritt = schritte.at(-1);
  if (!rest.length) meldung(a.title ? `„${a.title}“ weggelassen` : 'Alle Titel weggelassen', { label: 'Rückgängig', tun: () => { if (schritte.at(-1) === schritt && session.peek().phase !== 'reading') zurueck(); } });
}

/** Strg+Z: Reihenfolge und Titel wie vor dem letzten Schritt; neue Namen und seither Dazugekommenes bleiben. */
function zurueck() {
  const s = schritte.pop(), a = s && albumVon(s.id);
  if (s?.ganz && !a) {
    wahl.value = { album: s.id, gewaehlt: new Set(s.tracks.map((t) => t.source)), modus: false, anker: s.tracks[0]?.source };
    fokusAuf = { source: s.tracks[0].source };
    restoreAlbum(s.ganz, s.platz ?? 0);
    return;
  }
  if (!s || !a) return;
  const jetzt = new Map(a.tracks.map((t) => [t.source, t]));
  const wieder = s.tracks.filter((t) => !jetzt.has(t.source)).map((t) => t.source);
  const damals = new Set(s.tracks.map((t) => t.source));
  if (wieder.length) wahl.value = { album: s.id, gewaehlt: new Set(wieder), modus: false, anker: wieder[0] };
  fokusAuf = wieder.length ? { source: wieder[0] } : null;
  updateTracks(s.id, () => [...s.tracks.map((t) => jetzt.get(t.source) ?? t), ...a.tracks.filter((t) => !damals.has(t.source))]);
}

export async function titelUmbenennen(id: string, source: ByteSource) {
  const t = albumVon(id)?.tracks.find((x) => x.source === source);
  if (!t) return;
  let neu = t.title;
  const Feld = () => { const [v, setV] = useState(neu); return <div class="list-group boxed"><EntryRow title="Name des Titels" value={v} autoFocus onInput={(x) => { setV(x); neu = x; }} /></div>; };
  if (!(await frage({ titel: 'Titel umbenennen', ja: 'Speichern', extra: () => <Feld /> }))) return;
  const n = neu.trim();
  if (n && n !== t.title) updateTracks(id, (l) => l.map((x) => (x.source === source ? { ...x, title: n, titleAuto: undefined } : x)));
}

const umschalten = (a: ImportAlbum, s: ByteSource) => {
  const g = gewaehltIn(a);
  if (!g.delete(s)) g.add(s);
  wahl.value = { ...wahl.value, album: a.id, gewaehlt: g, anker: s };
};
/** Ein Klick auf die Zeile, wie in einer Dateiliste. */
export function zeileKlick(a: ImportAlbum, s: ByteSource, e: MouseEvent) {
  if ((e.target as Element).closest('button, input, a, .zieh-griff, .spiel-regler, .dropdown-menu')) return;
  const w = wahl.value, hier = w.album === a.id;
  const von = hier && w.anker ? a.tracks.findIndex((t) => t.source === w.anker) : -1;
  if (e.shiftKey && von >= 0) {
    const bis = a.tracks.findIndex((t) => t.source === s);
    const bereich = a.tracks.slice(Math.min(von, bis), Math.max(von, bis) + 1).map((t) => t.source);
    wahl.value = { ...w, gewaehlt: new Set(e.ctrlKey || e.metaKey || w.modus ? [...gewaehltIn(a), ...bereich] : bereich) };
  } else if (e.ctrlKey || e.metaKey || (hier && w.modus)) umschalten(a, s);
  else wahl.value = { album: a.id, gewaehlt: new Set([s]), modus: false, anker: s };
  (e.currentTarget as HTMLElement).focus({ preventScroll: true });
}

// ---------------------------------------------------------------------- Tasten

const oberster = () => [...document.querySelectorAll<HTMLElement>('.modal')].at(-1);
const zeileMit = (e: Element | null) => e?.closest<HTMLElement>('.titel-zeile[data-quelle]') ?? null;
let kennung = 0;
const kennungen = new WeakMap<ByteSource, string>();
/** Schlüssel eines Titels im Dokument: derselbe, wo er in der Liste auch steht. */
export const quelleId = (s: ByteSource) => { let k = kennungen.get(s); if (!k) kennungen.set(s, (k = `t${++kennung}`)); return k; };

function taste(e: KeyboardEvent) {
  const oben = oberster();
  const ziel = e.target as HTMLElement;
  // Auf der Startseite (alles weggelassen) geht nur Strg+Z.
  if (!e.defaultPrevented && session.peek().phase === 'pick' && schritte.at(-1)?.ganz && oben?.querySelector('.ablage') && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); e.stopPropagation(); zurueck(); return; }
  if (e.defaultPrevented || session.peek().phase !== 'review' || !oben?.querySelector('.hinzu-ziel') || oben.querySelector('.dropdown-menu.show')) return;
  if (ziel !== document.body && !oben.contains(ziel)) return;
  if (ziel.matches('textarea, select, input:not([type=checkbox])')) return;
  const z = zeileMit(ziel);
  const w = wahl.peek();
  const alben = session.peek().albums;
  const a = z ? alben.find((x) => x.id === z.dataset.album) : alben.find((x) => x.id === w.album);
  const s = z && a ? a.tracks.find((t) => quelleId(t.source) === z.dataset.quelle)?.source : undefined;
  const g = a ? gewaehltIn(a) : new Set<ByteSource>();
  const was = g.size ? g : s ? new Set([s]) : undefined;
  const ohne = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey, strg = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
  const pfeil = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
  const tut = (f: () => void) => { e.preventDefault(); e.stopPropagation(); f(); };
  if (ohne && e.key === 'Escape') { if (w.modus || g.size) tut(() => (wahl.value = LEER)); return; }
  if (strg && e.key.toLowerCase() === 'z') { if (schritte.length) tut(zurueck); return; }
  if (strg && e.key.toLowerCase() === 'a') {
    // Ohne Titel unter dem Zeiger: die eine aufgeklappte Liste.
    const offen = [...new Set([...oben.querySelectorAll<HTMLElement>('.titel-zeile[data-album]')].map((x) => x.dataset.album))];
    const hier = a && offen.includes(a.id) ? a : offen.length === 1 ? alben.find((x) => x.id === offen[0]) : undefined;
    if (hier) tut(() => { wahl.value = { album: hier.id, gewaehlt: new Set(hier.tracks.map((t) => t.source)), modus: w.modus && w.album === hier.id, anker: hier.tracks[0]?.source }; });
    return;
  }
  if (!a || !was) return;
  if (ohne && (e.key === 'Delete' || (e.key === 'Backspace' && !z?.contains(ziel.closest('button'))))) tut(() => weglassen(a.id, was));
  else if (ohne && e.key === 'F2' && was.size === 1) tut(() => void titelUmbenennen(a.id, [...was][0]));
  else if (pfeil && e.altKey && !e.ctrlKey && !e.shiftKey) tut(() => verschiebe(a.id, was, pfeil, s ?? [...was][0]));
  else if (pfeil && z && s && !e.altKey && !e.ctrlKey && !e.metaKey && ziel === z) {
    const l = a.tracks.map((t) => t.source), n = l[l.indexOf(s) + pfeil];
    if (n) tut(() => {
      if (e.shiftKey) {
        const von = l.indexOf(w.album === a.id && w.anker ? w.anker : s), bis = l.indexOf(n);
        wahl.value = { ...w, album: a.id, anker: l[von], gewaehlt: new Set(l.slice(Math.min(von, bis), Math.max(von, bis) + 1)) };
      } else if (!w.modus) wahl.value = { album: a.id, gewaehlt: new Set([n]), modus: false, anker: n };
      const el = oben.querySelector<HTMLElement>(`[data-quelle="${quelleId(n)}"]`);
      el?.focus({ preventScroll: true });
      el?.scrollIntoView({ block: 'nearest' });
    });
  } else if (z && s && ziel === z && !e.altKey && !e.shiftKey && e.key === ' ') tut(() => umschalten(a, s));
}

/** In „Ansehen“: die Tasten gelten, solange es offen ist; nach einer Änderung steht der Zeiger wieder am Titel. */
export function useTitelTasten() {
  useEffect(() => { window.addEventListener('keydown', taste, true); return () => window.removeEventListener('keydown', taste, true); }, []);
  useEffect(() => {
    if (!fokusAuf) return;
    const { source, knopf } = fokusAuf;
    fokusAuf = null;
    const z = document.querySelector<HTMLElement>(`[data-quelle="${quelleId(source)}"]`);
    const k = knopf ? z?.querySelector<HTMLElement>(`button[data-pfeil="${knopf}"]:not(:disabled)`) : null;
    (k ?? z)?.focus({ preventScroll: true });
    z?.scrollIntoView({ block: 'nearest' });
  });
}

// ---------------------------------------------------------------------- Ziehen

/** Umsortieren am Griff, mit Maus oder Finger (wie im Ordner, fach.tsx); eine Auswahl geht zusammen mit. */
export function useZiehen(a: ImportAlbum) {
  const [zieht, setZieht] = useState<{ was: ReadonlySet<ByteSource>; linie: number } | null>(null);
  const jetzt = useRef(a);
  jetzt.current = a;
  const start = (s: ByteSource) => (e: PointerEvent) => {
    if (e.button > 0) return;
    e.preventDefault();
    const griff = e.currentTarget as HTMLElement;
    const zeilen = [...(griff.closest('.list-group')?.querySelectorAll<HTMLElement>('.titel-zeile') ?? [])];
    const roller = griff.closest<HTMLElement>('.modal-body');
    const was = gemeint(a, s);
    let linie = a.tracks.findIndex((t) => t.source === s), bewegt = false;
    griff.setPointerCapture(e.pointerId);
    setZieht({ was, linie });
    const bewegen = (ev: PointerEvent) => {
      bewegt = true;
      linie = zeilen.filter((z) => { const r = z.getBoundingClientRect(); return r.top + r.height / 2 < ev.clientY; }).length;
      setZieht({ was, linie });
      const b = roller?.getBoundingClientRect();
      if (roller && b) roller.scrollTop += ev.clientY < b.top + 40 ? -12 : ev.clientY > b.bottom - 40 ? 12 : 0;
    };
    const ende = (ok: boolean) => () => {
      griff.removeEventListener('pointermove', bewegen);
      griff.removeEventListener('pointerup', los);
      griff.removeEventListener('pointercancel', ab);
      setZieht(null);
      if (!ok || !bewegt) return;
      const l = jetzt.current.tracks, vor = l.slice(0, linie).filter((t) => !was.has(t.source)), nach = l.slice(linie).filter((t) => !was.has(t.source));
      const neu = [...vor, ...l.filter((t) => was.has(t.source)), ...nach];
      if (neu.some((t, i) => t !== l[i])) setze(a.id, neu, { source: s });
    };
    const los = ende(true), ab = ende(false);
    griff.addEventListener('pointermove', bewegen);
    griff.addEventListener('pointerup', los);
    griff.addEventListener('pointercancel', ab);
  };
  /** Zusatz zur Klasse der Zeile `i`: blass, solange sie gezogen wird, und die Linie, wo sie landet. */
  const klasse = (i: number, s: ByteSource) => !zieht ? '' : `${zieht.was.has(s) ? ' wird-gezogen' : ''}${zieht.linie === i ? ' zieh-linie-oben' : i === a.tracks.length - 1 && zieht.linie > i ? ' zieh-linie-unten' : ''}`;
  return { start, klasse };
}

// ---------------------------------------------------------------------- Kästchen und Leiste

/** An der Zeile „Titel“: Kästchen ein und aus, dazu „Alle“. */
export function WahlKnoepfe({ a }: { a: ImportAlbum }) {
  const an = wahl.value.modus && wahl.value.album === a.id;
  const alle = gewaehltIn(a).size === a.tracks.length;
  // Zugeklappt ist nichts gewählt, was nicht zu sehen ist.
  useEffect(() => () => { if (wahl.peek().album === a.id) wahl.value = LEER; }, []);
  if (a.tracks.length < 2) return null;
  return (
    <>
      {an ? <Knopf art="flat" onClick={() => (wahl.value = { ...wahl.value, gewaehlt: new Set(alle ? [] : a.tracks.map((t) => t.source)) })}>{alle ? 'Keine' : 'Alle'}</Knopf> : null}
      <Knopf art="flat" icon="check2-circle" class={an ? 'active' : ''} aria-pressed={an} label={an ? 'Auswahl beenden' : 'Titel auswählen'} onClick={() => (wahl.value = an ? LEER : { album: a.id, gewaehlt: gewaehltIn(a), modus: true })} />
    </>
  );
}

/** Über dem Fuß: wie viele gewählt sind und was mit ihnen geht. Nur bei Kästchen oder ab zwei Titeln. */
export function WahlLeiste() {
  const w = wahl.value;
  const a = session.value.albums.find((x) => x.id === w.album);
  if (!a) return null;
  const g = gewaehltIn(a), l = a.tracks.map((t) => t.source);
  if (!w.modus && g.size < 2) return null;
  return (
    <div class="hinzu-wahl" role="region" aria-label="Auswahl">
      <Knopf art="flat" icon="x-lg" label="Auswahl aufheben" onClick={() => (wahl.value = LEER)} />
      <b class="heading flex-grow-1" role="status">{g.size ? `${plural(g.size, 'Titel', 'Titel')} gewählt` : 'Nichts gewählt'}</b>
      <Knopf art="flat" icon="arrow-up" label="Nach oben" disabled={!l.some((x, i) => i > 0 && g.has(x) && !g.has(l[i - 1]))} onClick={() => verschiebe(a.id, g, -1)} />
      <Knopf art="flat" icon="arrow-down" label="Nach unten" disabled={!l.some((x, i) => i < l.length - 1 && g.has(x) && !g.has(l[i + 1]))} onClick={() => verschiebe(a.id, g, 1)} />
      <Knopf disabled={!g.size} onClick={() => weglassen(a.id, g)}>Weglassen</Knopf>
    </div>
  );
}
