// Gelöschtes zurückholen wie papierkorb.ts der Linux-App: Vor dem Löschen kommt eine geprüfte
// Kopie in den Speicher des Browsers (OPFS), die Meldung danach hat „Rückgängig“, später steht im Menü der Box
// „Gelöschtes zurückholen …“. Aufheben, Grenzen und Zurückholen stehen im Kern (core/tonuino/trash.ts,
// features/box/trashRun.ts); hier sind Ort, Rückfragen, Meldungen und Dialog. Nicht für Karten aus dem Paket (Firefox,
// Safari): dort ist das Original bis zum Herunterladen ohnehin noch auf der SD-Karte.
import { signal, type Signal } from '@preact/signals';
import { useEffect, useState } from 'preact/hooks';
import { openCardKey } from '../../../src/app/state';
import type { CardKey } from '../../../src/app/cardkey';
import { plural } from '../../../src/app/format';
import { isAbortError } from '../../../src/core/stickers/image';
import { folderName } from '../../../src/core/tonuino/sd';
import type { TrashEntry } from '../../../src/core/tonuino/trash';
import { deletedHere, deleteFolders, onlyTrashFailed, putBackOnCard, startTrash, trashRoom, type DeleteOutcome } from '../../../src/features/box/trashRun';
import type { Dir, Platform } from '../../../src/platform/types';
import { FsaDir } from '../../../src/platform/web/fsa';
import { kartenNeu } from './kartenneu';
import type { CardChange } from '../../../src/core/tonuino/movetracks';
import { dialog, fachFragtErst, fehlerText, frage, meldeFehler, meldung, offenesFach } from './fenster';
import { AnhaltenKnopf, bleibDran, Fortschritt, imOrdner, stoppeWenn, verpackt } from './fachdialoge';
import { grundFuer, useKey } from './kartenwechsel';
import { Dialog, Group, Knopf, Row } from './ui';

const satz = (e: unknown) => { const t = fehlerText(e); return /[.!?]$/.test(t) ? t : `${t}.`; };
const abgebrochen = (stop: AbortController, e: unknown) => stop.signal.aborted || isAbortError(e);
const prozent = (n: number, von: number) => (von ? Math.min(100, Math.floor((n / von) * 100)) : 0);

/** Die Windows- und die Mac-App: in einem eigenen Ordner auf diesem Computer, geöffnet beim Start (desktop.tsx). */
export function papierkorbStarten(p: Platform): void {
  const { trash } = p.volumes;
  if (!trash) { imBrowser(); return; } // die Klick-Tests der Web-Version am Desktop-Bau
  let ordner: Promise<Dir> | null = null;
  const dir = () => (ordner ??= trash.call(p.volumes).catch((e) => { ordner = null; throw e; }));
  startTrash({ dir, freeBytes: async () => (await p.folderInfo?.(await dir()))?.freeBytes }, (e) => console.error('Papierkorb:', e));
}
/** Im privaten Speicher der Seite, wo ihn der Browser hat und dort schreiben kann. */
function imBrowser(): void {
  if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory || typeof FileSystemFileHandle === 'undefined' || !('createWritable' in FileSystemFileHandle.prototype)) return;
  let ordner: Promise<FsaDir> | null = null;
  startTrash({
    dir: () => (ordner ??= navigator.storage.getDirectory().then((r) => r.getDirectoryHandle('papierkorb', { create: true })).then((h) => new FsaDir(h)).catch((e) => { ordner = null; throw e; })),
    freeBytes: async () => { const e = await navigator.storage.estimate(); return e.quota === undefined || e.usage === undefined ? undefined : e.quota - e.usage; },
  }, (e) => console.error('Papierkorb:', e));
}
if (!__DESK__) imBrowser();

/** Warum es diesmal kein „Rückgängig“ gibt, oder null. */
export async function warumEndgueltig(bytes: number): Promise<string | null> {
  const raum = await trashRoom(bytes);
  return raum === 'ok' ? null : raum === 'size' ? 'Mehr als 2 GB lassen sich nicht zurückholen.' : raum === 'space' ? `${__DESK__ ? 'Auf dem Computer ist' : 'Der Browser hat'} nicht genug Platz, um es zum Zurückholen aufzuheben.` : `Zurückholen geht ${__DESK__ ? 'gerade' : 'in diesem Browser'} nicht.`;
}
/** Die Kopie ging schief: trotzdem löschen? */
export const trotzdemLoeschen = (was: string, e: unknown): Promise<boolean> => frage({
  titel: `${was} endgültig löschen?`,
  // „Die SD-Karte ist voll“ meint hier den Speicher des Browsers (platform/web/fsa.ts).
  text: `Noch ist nichts gelöscht. Die Kopie zum Zurückholen hat nicht geklappt: ${satz(e).replace(/^.*(Die SD-Karte ist voll|SD-Karte voll)\.$/, `${__DESK__ ? 'Die Festplatte' : 'Der Speicher des Browsers'} ist voll.`)}`,
  ja: 'Endgültig löschen', art: 'destructive',
}, { karte: true });

// ---------- Fortschritt ----------
export interface Lauf { text: string; wert?: number; /** fehlt: jetzt nicht mehr anzuhalten */ anhalten?: () => void }
/** Zeigt, wie weit es ist, sobald es länger dauert als einen Augenblick; `null` schließt. */
export function laufDialog(titel: string, stand: Signal<Lauf | null>): () => void {
  const uhr = setTimeout(() => void dialog((zu) => <LaufDialog titel={titel} stand={stand} zu={zu} />), 400);
  return () => { clearTimeout(uhr); stand.value = null; };
}
function LaufDialog({ titel, stand, zu }: { titel: string; stand: Signal<Lauf | null>; zu: () => void }) {
  const [letzter, setLetzter] = useState<Lauf>({ text: '' });
  const s = stand.value;
  useEffect(() => { if (s) setLetzter(s); else zu(); }, [s]);
  const { text, wert, anhalten } = s ?? letzter;
  return (
    <Dialog titel={titel} groesse="sm" zu={() => anhalten?.()} fest={!anhalten} footer={anhalten ? <AnhaltenKnopf onClick={anhalten} /> : undefined}>
      <Fortschritt text={text} wert={wert} />
    </Dialog>
  );
}
/** Was beim Aufheben gerade geschieht; danach lässt sich nichts mehr anhalten. */
export function kopierLauf(titel: string) {
  const stop = new AbortController();
  const stand = signal<Lauf | null>({ text: 'Kopie zum Zurückholen …', wert: 0, anhalten: () => stop.abort() });
  const ende = laufDialog(titel, stand);
  return {
    stop, ende,
    signal: stop.signal,
    onProgress: (n: number, von: number) => { stand.value = { text: `Kopie zum Zurückholen … ${prozent(n, von)} %`, wert: von ? n / von : undefined, anhalten: () => stop.abort() }; },
    onKept: () => { stand.value = { text: `Wird gelöscht … ${bleibDran()}` }; },
  };
}

// ---------- Ordner löschen ----------
let loescht = false;
/**
 * Löscht Ordner. Lassen sie sich zurückholen, ohne Rückfrage; sonst sagt die Rückfrage „endgültig“. `beginnt`: ab jetzt
 * gehen sie von der SD-Karte. Liefert, ob alles weg ist.
 */
export async function ordnerWeg(was: readonly { number: number; name: string; title: string; folder?: { totalBytes: number } }[], beginnt: () => void, key: CardKey | undefined): Promise<boolean> {
  if (loescht || !was.length) return false;
  const grund = grundFuer(key);
  if (grund) { meldeFehler(`Löschen hat nicht geklappt: ${grund}`); return false; }
  loescht = true;
  try { return await loesche(was, beginnt, key); } finally { loescht = false; }
}
async function loesche(was: Parameters<typeof ordnerWeg>[0], beginnt: () => void, key: CardKey | undefined): Promise<boolean> {
  const eins = was.length === 1, paket = verpackt();
  const name = eins ? `„${was[0].title}“` : `${was.length} Ordner`;
  const grund = paket ? 'Rückgängig nur vor dem Herunterladen: SD-Karte neu einlesen.' : await warumEndgueltig(was.reduce((n, s) => n + (s.folder?.totalBytes ?? 0), 0));
  let keep = !grund;
  if (grund) {
    const namen = eins ? '' : `${was.slice(0, 5).map((s) => `„${s.title}“`).join(', ')}${was.length > 5 ? ` und ${was.length - 5} weitere` : ''}\n\n`;
    const wen = `${eins ? `Ordner ${was[0].name}` : 'Die Ordner'} mit allen Titeln ${paket ? `${eins ? 'kommt' : 'kommen'} mit dem nächsten Paket von der SD-Karte.` : `${eins ? 'wird' : 'werden'} von der SD-Karte gelöscht.`}`;
    if (!(await frage({ titel: paket ? `${name} löschen?` : `${name} endgültig löschen?`, text: `${namen}${wen} ${grund}\n\nKarten, die darauf zeigen, spielen danach nichts mehr.`, ja: paket ? 'Löschen' : 'Endgültig löschen', art: 'destructive' }, { karte: true }))) return false;
  }
  for (;;) {
    const lauf = kopierLauf(`${name} löschen`);
    const los = () => { lauf.onKept(); beginnt(); };
    let r: DeleteOutcome;
    try { r = await deleteFolders(was.map((s) => s.number), { key, keep, signal: lauf.signal, onProgress: lauf.onProgress, onKept: los }); }
    catch (e) {
      lauf.ende();
      if (abgebrochen(lauf.stop, e)) { meldung(`Nichts gelöscht: ${name} ${eins ? 'ist' : 'sind'} noch da`, undefined, 5); return false; }
      if (!keep || !onlyTrashFailed(e)) { console.error(e); meldeFehler(`Löschen hat nicht geklappt: ${satz(e)}`); return false; }
      if (!(await trotzdemLoeschen(name, e))) return false;
      keep = false;
      continue;
    }
    lauf.ende();
    const rueck = r.kept.length ? { label: 'Rückgängig', tun: () => void zurueckholen(r.kept, { key }) } : undefined;
    if (r.error) { console.error(r.error); meldeFehler(`Löschen hat nicht geklappt: ${satz(r.error)}`, rueck); return false; }
    meldung(paket ? `${name} ${eins ? 'kommt' : 'kommen'} mit dem nächsten Paket weg` : `${name} gelöscht`, rueck, rueck ? 10 : undefined);
    return true;
  }
}

// ---------- Zurückholen ----------
/** Was gerade zurückkommt: wie weit, und womit es anhält. */
const holt = signal<{ id: string; text: string; anhalten: () => void } | null>(null);
const nameVon = (e: TrashEntry) => (e.kind === 'folder' ? `„${e.title}“` : e.titles.length === 1 ? `„${e.titles[0]}“` : `${e.trackCount} Titel`);

/**
 * `imDialog`: der Dialog mit der Liste zeigt schon, wie weit es ist. `still`: wer ruft, kümmert sich selbst um die Karten.
 * Liefert, welche weitergerückt sind; null: nichts kam zurück.
 */
export async function zurueckholen(eintraege: readonly TrashEntry[], o: { key?: CardKey; imDialog?: boolean; still?: boolean } = {}): Promise<CardChange[] | null> {
  if (holt.peek()) { meldung('Gerade wird schon etwas zurückgeholt'); return null; }
  // Der offene Ordner bekäme andere Nummern, während seine neue Reihenfolge noch wartet.
  if (eintraege.some((e) => e.kind === 'tracks' && e.folder === offenesFach.peek()) && fachFragtErst(() => void zurueckholen(eintraege, o))) return null;
  const key = o.key ?? openCardKey();
  const stop = new AbortController();
  const anhalten = () => stop.abort();
  const wer = eintraege.length === 1 ? nameVon(eintraege[0]) : `${eintraege.length} Ordner`;
  const stand = signal<Lauf | null>({ text: 'Wird zurückgeholt …', wert: 0, anhalten });
  const ende = o.imDialog ? () => undefined : laufDialog(`${wer} zurückholen`, stand);
  const hinweise: string[] = [];
  const karten: CardChange[] = [];
  let fertig = 0;
  try {
    for (const [i, e] of eintraege.entries()) {
      const zeige = (n: number, von: number) => {
        const text = `Wird zurückgeholt … ${eintraege.length > 1 ? `Ordner ${i + 1} von ${eintraege.length}` : `${prozent(n, von)} %`}`;
        holt.value = { id: e.id, text, anhalten };
        stand.value = { text, wert: (i + (von ? n / von : 0)) / eintraege.length, anhalten };
      };
      zeige(0, 1);
      stoppeWenn(imOrdner(e.folder));
      const r = await putBackOnCard(e, { key, signal: stop.signal, onProgress: zeige });
      fertig++;
      if (!r.same) hinweise.push(`${eintraege.length > 1 ? `${nameVon(e)} liegt` : 'Liegt'} jetzt in Ordner ${folderName(r.folder)}, Ordner ${folderName(e.folder)} ist belegt.`);
      if (r.error) hinweise.push(r.error);
      if (r.cards) karten.push(...r.cards);
    }
    meldung([`${wer} zurückgeholt${hinweise.length ? '.' : ''}`, ...hinweise].join(' '), undefined, hinweise.length ? 10 : 5);
    if (!o.still) void kartenNeu(karten);
  } catch (e) {
    const rest = eintraege.length > 1 ? ` ${fertig} von ${eintraege.length} Ordnern sind zurück.` : '';
    if (abgebrochen(stop, e)) meldung(`Zurückholen angehalten.${rest}`);
    else { console.error(e); meldeFehler(`Zurückholen hat nicht geklappt: ${satz(e)}${rest}`); }
  } finally { holt.value = null; ende(); }
  return fertig ? karten : null;
}

function wann(ms: number): string {
  const d = new Date(ms), tag = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const vor = Math.round((tag(new Date()) - tag(d)) / 86400e3);
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return vor === 0 ? `heute, ${uhr}` : vor === 1 ? `gestern, ${uhr}` : d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' });
}

export const gibtGeloeschtes = () => !verpackt() && deletedHere.value.length > 0;

/** „Gelöschtes zurückholen …“: die Liste, neueste oben. */
export function zurueckholenDialog() {
  if (deletedHere.peek().length) void dialog((zu) => <ZurueckholenDialog zu={zu} />, { karte: true });
}
function ZurueckholenDialog({ zu }: { zu: () => void }) {
  const key = useKey();
  const da = deletedHere.value, h = holt.value;
  useEffect(() => { if (!da.length && !h) zu(); }, [da.length, !h]);
  return (
    <Dialog titel="Gelöschtes zurückholen" zu={zu}>
      <Group desc={__DESK__ ? 'Liegt höchstens 30 Tage auf diesem Computer, zusammen bis zu 2 GB.' : 'Liegt höchstens 30 Tage in diesem Browser, zusammen bis zu 2 GB. Löscht der Browser seine Daten, ist es früher weg.'}>
        {da.map((e) => {
          const dran = h?.id === e.id;
          const titel = e.kind === 'folder' ? e.title : e.titles.length === 1 ? e.titles[0] : `${e.trackCount} Titel aus „${e.title}“`;
          const unter = e.kind === 'folder' ? `Ordner ${folderName(e.folder)} · ${plural(e.trackCount, 'Titel', 'Titel')} · ${wann(e.deletedAt)}`
            : e.titles.length === 1 ? `Titel aus „${e.title}“ · ${wann(e.deletedAt)}`
            : `${e.titles.slice(0, 3).join(', ')}${e.titles.length > 3 ? ' …' : ''} · ${wann(e.deletedAt)}`;
          return <Row key={e.id} title={titel} subtitle={dran ? h!.text : unter} suffix={<Knopf disabled={!!h && !dran} onClick={() => (dran ? h!.anhalten() : void zurueckholen([e], { key, imDialog: true }))}>{dran ? 'Anhalten' : 'Zurückholen'}</Knopf>} />;
        })}
      </Group>
    </Dialog>
  );
}
