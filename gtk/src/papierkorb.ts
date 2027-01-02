// Gelöschtes zurückholen: Vor dem Löschen kommt eine geprüfte Kopie in den Cache dieses
// Computers; die Meldung danach hat „Rückgängig“, später steht im Menü der Box „Gelöschtes zurückholen …“.
// Aufheben, Grenzen (30 Tage, 2 GB) und Zurückholen stehen im Kern (core/tonuino/trash.ts, features/box/trashRun.ts);
// hier sind Ort, Rückfragen, Meldungen und Dialog.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import { effect, signal } from '@preact/signals';
import { card, openCardKey, plat } from '../../src/app/state';
import type { TrashEntry } from '../../src/core/tonuino/trash';
import { deleteFolders, deletedHere, onlyTrashFailed, putBackOnCard, startTrash, trashRoom } from '../../src/features/box/trashRun';
import { Bridge } from '../../src/platform/tauri/bridge';
import { TauriDir } from '../../src/platform/tauri/fs';
import type { Dir } from '../../src/platform/types';
import { dialog } from './fachdialoge';
import { kartenNeu } from './kartenstand';
import type { CardChange } from '../../src/core/tonuino/movetracks';
import { aufgabe, type Aufgabe } from './hintergrund';
import type { Fenster } from './main';

const nr2 = (n: number) => String(n).padStart(2, '0');
const zahl = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`;
const satz = (e: any) => { const t = String(e?.message ?? e).trim(); return /[.!?]$/.test(t) ? t : `${t}.`; };
const abgebrochen = (stop: AbortController, e: any) => stop.signal.aborted || e?.name === 'AbortError';
export const prozent = (n: number, von: number) => (von ? Math.min(100, Math.floor((n / von) * 100)) : 0);

/** Der Papierkorb liegt im Cache. Den Ordner öffnet der Dienst, damit auch große Dateien das Fenster nicht aufhalten. */
let ordner: Promise<Dir> | null = null;
function oeffne(): Promise<Dir> {
  return (ordner ??= (async () => {
    const pfad = GLib.build_filenamev([GLib.get_user_cache_dir(), 'tonuino-studio-gtk', 'papierkorb']);
    if (GLib.mkdir_with_parents(pfad, 0o700)) throw new Error(`Der Ordner ${pfad} lässt sich nicht anlegen.`);
    const bruecke = new Bridge((globalThis as any).__ipc, 'linux');
    await bruecke.call('dialog', 'dienst_pick_folder', { path: pfad, purpose: 'card', extensions: null });
    return new TauriDir(bruecke, pfad);
  })().catch((e) => { ordner = null; throw e; }));
}

/** Einmal beim Start. `eintrag` blendet den Menüeintrag ein und aus. */
export function papierkorbStarten(eintrag: (da: boolean) => void) {
  startTrash({ dir: oeffne, freeBytes: async () => (await plat().folderInfo?.(await oeffne()))?.freeBytes }, (e) => printerr(`papierkorb: ${(e as Error)?.stack ?? e}`));
  effect(() => eintrag(deletedHere.value.length > 0));
}

/** Warum es diesmal kein „Rückgängig“ gibt, oder null. */
export async function warumEndgueltig(bytes: number): Promise<string | null> {
  const raum = await trashRoom(bytes);
  return raum === 'ok' ? null : raum === 'size' ? 'Mehr als 2 GB lassen sich nicht zurückholen.' : raum === 'space' ? 'Auf dem Computer ist nicht genug Platz, um es zum Zurückholen aufzuheben.' : 'Zurückholen geht nicht: Auf dem Computer lässt sich der Ordner dafür nicht anlegen.';
}
/** Die Kopie ging schief: trotzdem löschen? */
export const trotzdemLoeschen = (f: Fenster, was: string, e: unknown): Promise<boolean> =>
  f.frage(`${was} endgültig löschen?`, `Noch ist nichts gelöscht. Die Kopie zum Zurückholen hat nicht geklappt: ${satz(e)}`, 'Endgültig löschen', Adw.ResponseAppearance.DESTRUCTIVE);

/** Zeigt beim Kopieren, wie weit es ist; danach lässt sich nichts mehr anhalten. */
export const kopierStand = (hinten: Aufgabe) => ({
  onProgress: (n: number, von: number) => hinten.stand(von ? n / von : null, `Kopie zum Zurückholen … ${prozent(n, von)} %`),
  onKept: () => hinten.ohneAnhalten(),
});

/**
 * Löscht Ordner. Lassen sie sich zurückholen, ohne Rückfrage; sonst sagt die Rückfrage „endgültig“.
 * `weg` nimmt sie aus dem Regal und liefert die Anzeige in der Kopfleiste und wie es danach wieder stimmt.
 */
export async function ordnerLoeschen(f: Fenster, was: { number: number; name: string; title: string; folder?: { totalBytes: number } }[], weg: (anhalten: () => void) => { hinten: Aufgabe; zeigeWieder: () => void }) {
  const key = openCardKey();
  const name = was.length === 1 ? `„${was[0].title}“` : `${was.length} Ordner`;
  const grund = await warumEndgueltig(was.reduce((n, s) => n + (s.folder?.totalBytes ?? 0), 0));
  let keep = !grund;
  if (grund) {
    const namen = was.length > 1 ? `${was.slice(0, 5).map((s) => `„${s.title}“`).join(', ')}${was.length > 5 ? ` und ${was.length - 5} weitere` : ''}\n\n` : '';
    const wen = was.length === 1 ? `Ordner ${was[0].name} mit allen Titeln wird` : 'Die Ordner mit allen Titeln werden';
    if (!(await f.frage(`${name} endgültig löschen?`, `${namen}${wen} von der SD-Karte gelöscht. ${grund} Karten, die darauf zeigen, spielen danach nichts mehr.`, 'Endgültig löschen', Adw.ResponseAppearance.DESTRUCTIVE))) return;
  }
  for (;;) {
    const stop = new AbortController();
    const { hinten, zeigeWieder } = weg(() => stop.abort());
    if (!keep) hinten.ohneAnhalten();
    let fehler: any;
    try {
      const r = await deleteFolders(was.map((s) => s.number), { key, keep, signal: stop.signal, ...kopierStand(hinten) });
      fehler = r.error;
      zeigeWieder();
      const rueck = r.kept.length ? { aktion: { label: 'Rückgängig', run: () => void zurueckholen(f, r.kept) } } : {};
      if (fehler) { logError(fehler); f.meldung(`Löschen hat nicht geklappt: ${satz(fehler)}`, { fehler: true, ...rueck }); }
      else f.meldung(`${name} gelöscht`, rueck);
      return;
    } catch (e) { fehler = e; }
    zeigeWieder();
    if (abgebrochen(stop, fehler)) { f.meldung(`Nichts gelöscht: ${name} ${was.length === 1 ? 'ist' : 'sind'} noch da`, { fehler: false }); return; }
    if (!keep || !onlyTrashFailed(fehler)) { logError(fehler); f.meldung(`Löschen hat nicht geklappt: ${satz(fehler)}`, { fehler: true }); return; }
    if (!(await trotzdemLoeschen(f, name, fehler))) return;
    keep = false;
  }
}

/* ---------- zurückholen ---------- */

/** Was gerade zurückkommt: wie weit, und womit es anhält. */
const holt = signal<{ id: string; text: string; anhalten: () => void } | null>(null);
const nameVon = (e: TrashEntry) => (e.kind === 'folder' ? `„${e.title}“` : e.titles.length === 1 ? `„${e.titles[0]}“` : `${e.trackCount} Titel`);

/** `still`: wer ruft, kümmert sich selbst um die Karten. Liefert, welche weitergerückt sind; null: nichts kam zurück. */
export async function zurueckholen(f: Fenster, eintraege: readonly TrashEntry[], o: { still?: boolean } = {}): Promise<CardChange[] | null> {
  if (holt.peek()) { f.meldung('Gerade wird schon etwas zurückgeholt.'); return null; }
  // Der offene Ordner bekäme andere Nummern, während seine neue Reihenfolge noch wartet.
  if (eintraege.some((e) => e.kind === 'tracks' && e.folder === f.offenesFach) && f.seitenleiste.get_child_by_name('fach')?._haengt?.()) { f.meldung('Erst die Änderungen im offenen Ordner speichern oder verwerfen.'); return null; }
  if (eintraege.some((e) => f.wartet(e.folder))) return null;
  const key = openCardKey();
  const stop = new AbortController();
  const wer = eintraege.length === 1 ? nameVon(eintraege[0]) : `${eintraege.length} Ordner`;
  const viele = eintraege.length > 1 || (eintraege[0].kind === 'tracks' && eintraege[0].trackCount > 1);
  const hinten = aufgabe(`${wer} ${viele ? 'werden' : 'wird'} zurückgeholt`, { anhalten: () => stop.abort() });
  const hinweise: string[] = [];
  const karten: CardChange[] = [];
  let fertig = 0;
  try {
    for (const [i, e] of eintraege.entries()) {
      const zeige = (p: number) => { holt.value = { id: e.id, text: `Wird zurückgeholt … ${p} %`, anhalten: () => stop.abort() }; };
      zeige(0);
      const nummern = e.kind === 'tracks' ? [e.folder] : [];
      f.ruhe(nummern, true);
      try {
        const r = await putBackOnCard(e, { key, signal: stop.signal, onProgress: (n, von) => { zeige(prozent(n, von)); hinten.stand((i + (von ? n / von : 0)) / eintraege.length, eintraege.length > 1 ? `Ordner ${i + 1} von ${eintraege.length}` : `${prozent(n, von)} %`); } });
        fertig++;
        if (!r.same) hinweise.push(`${eintraege.length > 1 ? `${nameVon(e)} liegt` : 'Liegt'} jetzt in Ordner ${nr2(r.folder)}, Ordner ${nr2(e.folder)} ist belegt.`);
        if (r.error) hinweise.push(r.error);
        if (r.cards) karten.push(...r.cards);
      } finally { f.ruhe(nummern, false); }
    }
    f.meldung([`${wer} zurückgeholt${hinweise.length ? '.' : ''}`, ...hinweise].join(' '), { fehler: false });
    if (!o.still) void kartenNeu(f, karten);
  } catch (e) {
    const rest = eintraege.length > 1 ? ` ${fertig} von ${eintraege.length} Ordnern sind zurück.` : '';
    if (abgebrochen(stop, e)) f.meldung(`Zurückholen angehalten.${rest}`, { fehler: false });
    else { logError(e); f.meldung(`Zurückholen hat nicht geklappt: ${satz(e)}${rest}`, { fehler: true }); }
  } finally { holt.value = null; hinten.fertig(); }
  return fertig ? karten : null;
}

function wann(ms: number): string {
  const d = new Date(ms), heute = new Date(), tag = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const vor = Math.round((tag(heute) - tag(d)) / 86400e3);
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return vor === 0 ? `heute, ${uhr}` : vor === 1 ? `gestern, ${uhr}` : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
}

/** „Gelöschtes zurückholen …“: die Liste, neueste oben. */
export function zurueckholenDialog(f: Fenster) {
  if (!card.peek()?.catalog || !deletedHere.peek().length) return;
  const k = dialog(f, 'Gelöschtes zurückholen', 560);
  const g = k.gruppe({ description: 'Bleibt 30 Tage auf diesem Computer, höchstens 2 GB.' });
  let zeilen: { e: TrashEntry; r: Adw.ActionRow; b: Gtk.Button; unter: string }[] = [];
  const beschrifte = () => {
    const h = holt.value;
    for (const z of zeilen) {
      const dran = h?.id === z.e.id;
      z.r.subtitle = dran ? h.text : z.unter;
      z.b.label = dran ? 'Anhalten' : 'Zurückholen';
      z.b.sensitive = !h || dran;
    }
  };
  const listeAus = effect(() => {
    const da = deletedHere.value;
    if (!da.length) { if (k.d.get_root()) k.d.force_close(); return; }
    if (da.length === zeilen.length && da.every((e, i) => e.id === zeilen[i].e.id)) return;
    for (const z of zeilen) g.remove(z.r);
    zeilen = da.map((e) => {
      const titel = e.kind === 'folder' ? e.title : e.titles.length === 1 ? e.titles[0] : `${e.trackCount} Titel aus „${e.title}“`;
      const unter = e.kind === 'folder' ? `Ordner ${nr2(e.folder)} · ${zahl(e.trackCount, 'Titel', 'Titel')} · ${wann(e.deletedAt)}`
        : e.titles.length === 1 ? `Titel aus „${e.title}“ · ${wann(e.deletedAt)}`
        : `${e.titles.slice(0, 3).join(', ')}${e.titles.length > 3 ? ' …' : ''} · ${wann(e.deletedAt)}`;
      const r = new Adw.ActionRow({ title: titel, subtitle: unter, title_lines: 2, subtitle_lines: 2, use_markup: false });
      const b = new Gtk.Button({ label: 'Zurückholen', valign: Gtk.Align.CENTER });
      b.connect('clicked', () => { const h = holt.peek(); if (h?.id === e.id) { b.sensitive = false; h.anhalten(); } else void zurueckholen(f, [e]); });
      r.add_suffix(b);
      g.add(r);
      return { e, r, b, unter };
    });
    beschrifte();
  });
  const standAus = effect(beschrifte);
  k.d.connect('closed', () => { listeAus(); standAus(); });
  k.zeige();
}
