// Ein Fach (Ordner) in der Seitenleiste, wie fach.ts der Linux-App: Cover, Name,
// Interpret, was drin ist, wie die Karte spielt, die Titel (anhören, umbenennen, verschieben, löschen, Infos,
// zuschneiden, zusammenfügen), Folgen einer Reihe und das Menü „…“ (Cover, Sticker, Lautstärke, Kleiner machen,
// Titelansagen, Reihe packen, Nummer ändern, Ordner löschen). Die Dialoge liegen in fachdialoge.tsx.
import './fach.css';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, coverUrlFor, hasCover, healthContext, openCardKey, plat, profile, recordingOffered, runRepair, settings, updateCatalog, selection, revealPicked } from '../../../src/app/state';
import { isCard, type CardKey } from '../../../src/app/cardkey';
import { canChangeCard } from '../../../src/app/pending';
import { formatBytes, plural } from '../../../src/app/format';
import { folderChangeText, issueTitle, TODO_TITLES } from '../../../src/core/tonuino/todo';
import { CONTENT_KINDS, folderChanges, folderFingerprint, trackRows, type CatalogFolder, type FolderCard, type FolderOrigin, type ShelfItem } from '../../../src/core/tonuino/catalog';
import { formatDay, privateOnly, sourcesListText } from '../../../src/core/sources/origin';
import { originsIntro } from '../../../src/features/sources/labels';
import { foldersInRowAfter, modeByCode, modesFor, QUIZ_VARIANTS } from '../../../src/core/tonuino/modes';
import { planReorder } from '../../../src/core/tonuino/repair';
import { CATALOG_FILE, folderName, helperFolders, MAX_TRACKS, type SdFolder } from '../../../src/core/tonuino/sd';
import { allBack, cardsAfterUndo, cardsStillSo, undoCardChanges } from '../../../src/core/tonuino/movetracks';
import { kartenNeu } from './kartenneu';
import { detectEpisodes, episodeCards, episodeLabels, episodeModeFor, episodeModesFor, episodeProblems, folderRoom, mergeWithPrevious, moveStart, rangeName, renameEpisode, sameEpisodes, splitEpisode, splitPoint, type Episode, type EpisodeTrack } from '../../../src/core/tonuino/episodes';
import { artistInFront, cleanTitles, type CleanTitle } from '../../../src/core/library/cleantitles';
import { looksBrokenTitleCase, recase, tidyName } from '../../../src/core/library/tidy';
import { lookupAlbumTracks, titlesFromMatch } from '../../../src/core/library/tracklookup';
import { buildFolderQuery, isPlaceholderTitle, lookupFailureMessage, OFFLINE_MESSAGE } from '../../../src/core/stickers/bulkcover';
import { isAbortError } from '../../../src/core/stickers/image';
import { applyFolderCard, keepsFolderCard, trackChoices, extraSelection, addExtraCards, extras, newCards, sameCard, partialDuplicateNote } from '../../../src/features/cards/items';
import { modeName } from '../../../src/features/cards/single';
import { albumsToShow, otherAlbum } from '../../../src/core/library/albumrows';
import { rowsWithTags, useTrackInfo, type TrackRow } from '../../../src/features/cards/trackTitles';
import { applyShownRows, emptyEntry } from '../../../src/features/box/shownRows';
import { isMp3, readFolderTags } from '../../../src/features/box/tagWrite';
import { levelNote, levelOffsetOf, formatOffset } from '../../../src/features/box/levelOffset';
import { planJoin } from '../../../src/features/box/trackEdit';
import { klangDa, klangDialog } from './klang';
import { soundIntoFolder } from '../../../src/features/box/soundFolder';
import { coverFetch } from '../../../src/features/box/CoverSearch';
import { abStartSpielen, angabenAuf, gesundheit, titelAuf } from './kartenteil';
import { ausListe, dialog, fachFertig, fachZu, fest, flach, frage, KARTE_WEG, meldeFehler, meldung, meldungZuruecknehmen, minuten, nachladen, nr2, offenesFach, zeigeZuTun, schmal, schreibe, seitenZu, stickerFuer, tab, zeigeFach, zeigeKarteEinrichten, zeit, fehlerText, popZu, setzeFachTasten, setzeFachWaechter, setzeVorNeuladen, useAuswahlSchritt, useNeuladenFrage } from './fenster';
import { fotoModus } from './foto';
import { Coverbild } from './coverbild';
import { infosNeuSuchen, interpretPruefen } from './infosneu';
import { aendereMitRueckgaengig, setzeSchrittMerker } from './ruecknahme';
import { Callout, CheckRow, ComboRow, Dialog, EntryRow, ExpanderRow, Group, HeaderBar, Icon, Knopf, Menu, Progress, Row, SpinRow, StatusPage, useKontext, zeigeKontextMenue, type MenuItem, type RowProps } from './ui';
import { useKey } from './kartenwechsel';
import { keepTracks, onlyTrashFailed } from '../../../src/features/box/trashRun';
import { kopierLauf, ordnerWeg, trotzdemLoeschen, warumEndgueltig, zurueckholen } from './papierkorb';
import { kantenFarbe, nameInLeiste, regalVon, schriftAuf } from './regal';
import { hinzufuegen } from './hinzufuegen';
import {
  ansageDialog, aufnahmeDialog, coverDialog, darfAendern, hoeren, infoDialog, kannAufnehmen, lueckenDialog, namenDialog, nummerDialog, reihePacken, schnittDialog,
  SpielKnopf, spiele, type SpielOpts, spieltGerade, stoppe, stoppeWenn, imOrdner, tonDialog, verpackt, vorherGross, verschiebeDialog, zusammenfuegenDialog,
} from './fachdialoge';

// Fehler bleiben stehen, auch wenn der Text nicht nach Fehler klingt.
// SD-Karte weg: one message with the state and what did not happen, not a second one beside „SD-Karte nicht mehr da.“.
const fehlerMeldung = (was: string, sonst = 'Nicht gespeichert.') => (e: unknown) => {
  const t = fehlerText(e);
  meldeFehler(t === KARTE_WEG ? `${KARTE_WEG} ${sonst}` : `${was}: ${t}`);
};
/** Die ersten Namen in Anführungszeichen und wie viele es noch sind. */
function einigeNamen(n: string[]): string {
  const vorn = n.slice(0, 3).map((x) => `„${x}“`).join(', ');
  return n.length > 3 ? `${vorn} und ${n.length - 3} weitere` : vorn;
}
const spielKey = (nr: number, file: string) => `fach|${nr}|${file}`;

// ---------- Ein Titel aus dem Ordner in der Abspielleiste ----------
/** Der offene Ordner mit seinen Titeln, wie er sie zeigt (auch eine noch nicht gespeicherte Reihenfolge). */
let offeneListe: { nr: number; titel: readonly TrackRow[] } | null = null;
/** Die Titel eines Ordners; ist er nicht offen, wie die SD-Karte und die Übersicht sie nennen. */
function titelVon(nr: number): readonly TrackRow[] {
  if (offeneListe?.nr === nr) return offeneListe.titel;
  const c = card.peek(), f = c?.scan?.folders.find((x) => x.number === nr);
  return f ? rowsWithTags(f, c?.catalog?.folders[folderName(nr)], new Map()) : [];
}
const ladeTitel = (nr: number, file: string) => async () => {
  const c = card.peek();
  if (!c) throw new Error('SD-Karte nicht mehr da.');
  return (await c.volume.root.dir(folderName(nr))).source(file);
};
const titelOpts = (nr: number, r: TrackRow): SpielOpts => ({
  name: r.file,
  titel: r.title,
  dauer: r.durationSec,
  stueck: () => {
    const e = card.value?.catalog?.folders[folderName(nr)];
    const titel = e?.tracks?.find((t) => t.file === r.file)?.title ?? r.title;
    return {
      titel, unter: [e?.artist, e?.title ?? `Ordner ${folderName(nr)}`].filter((x) => x && x !== titel).join(' · '),
      bild: () => (e?.cover && hasCover(nr) ? <Coverbild key={e.cover} nr={nr} /> : null),
      oeffnen: () => void zumTitel(nr, r.file), tipp: 'Ordner öffnen',
    };
  },
  weiter: () => {
    const l = titelVon(nr), n = l[l.findIndex((x) => x.file === r.file) + 1];
    return n ? { key: spielKey(nr, n.file), laden: ladeTitel(nr, n.file), opts: titelOpts(nr, n) } : null;
  },
});
/** Von überall zum Ordner, der gerade spielt. */
async function zumTitel(nr: number, file: string) {
  if (!(await seitenZu())) return;
  tab.value = 'box';
  fachWechseln(nr, () => { titelAuf.value = { nr, file }; });
}
/** Welche Dateien mit welcher Größe im Ordner liegen, ohne Reihenfolge: ändert sich das, passt eine gemerkte Reihe nicht mehr. */
export const dateiStand = (rows: readonly { file: string; size?: number }[]) => rows.map((r) => `${r.file.toLowerCase()}:${r.size ?? ''}`).sort().join('|');

/** Wie die Karte spielt, wenn man nichts einstellt: so, wie es zum Inhalt passt. */
function standardFuer(mode: number, nummern: readonly number[]): FolderCard {
  const p = modeByCode(mode)?.params;
  const da = trackChoices(nummern);
  if (p === 'track') return { mode, special: da[0], special2: 0 };
  if (p === 'range') return { mode, special: da[0], special2: da[da.length - 1] };
  if (p === 'quiz') return { mode, special: 4, special2: 1 };
  return { mode, special: 0, special2: 0 };
}
const zahlen = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);

// ====================================================================== Name ändern, Ordner löschen

/** Name und Interpret in einem kleinen Dialog (wie nameAendern in main.ts der Linux-App). */
export async function nameAendern(s: ShelfItem) {
  let titel = s.entry?.title ?? s.title;
  let wer = s.entry?.artist ?? '';
  const key = openCardKey();
  const Felder = () => {
    const [t, setT] = useState(titel);
    const [w, setW] = useState(wer);
    return (
      <div class="list-group boxed">
        <EntryRow title="Name" value={t} autoFocus onInput={(x) => { setT(x); titel = x; }} />
        <EntryRow title="Interpret oder Autor" value={w} onInput={(x) => { setW(x); wer = x; }} />
      </div>
    );
  };
  if (!(await frage({ titel: 'Name ändern', ja: 'Speichern', extra: () => <Felder /> }, { karte: true })) || !titel.trim()) return;
  await schreibe(() => updateCatalog((c) => {
    const e = c.folders[s.name] ?? (c.folders[s.name] = emptyEntry(s.number));
    e.title = titel.trim();
    e.artist = wer.trim() || undefined;
    e.updatedAt = Date.now();
  }, { touchFolders: s.entry ? [] : [s.number], key }));
}

/** Ordner mit allen Titeln löschen (papierkorb.tsx). Das offene Fach dazu geht zu, sobald er von der SD-Karte geht.
 *  `key`: die Karte, von der `was` stammt, wenn seitdem schon etwas offen war (ein Menü): eine andere bleibt unberührt. */
export async function ordnerLoeschenMehrere(was: readonly ShelfItem[], key = openCardKey()): Promise<boolean> {
  if (!darfAendern()) return false;
  const kacheln = () => [...document.querySelectorAll<HTMLElement>('.regal-inhalt [data-ordner]')];
  const stelle = kacheln().findIndex((k) => was.some((s) => s.number === Number(k.dataset.ordner)));
  const weg = await ordnerWeg(was, () => {
    for (const s of was) stoppeWenn(imOrdner(s.number));
    if (was.some((s) => s.number === offenesFach.peek())) { verlassenFrage = null; fachZu(); }
  }, key);
  // Der Fokus geht auf den Ordner, der nachrückt, statt an den Anfang der Seite zu fallen (wie bei den Titeln).
  if (weg) setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    const l = kacheln();
    (l[Math.min(Math.max(stelle, 0), l.length - 1)] ?? document.querySelector<HTMLElement>('.regal-inhalt button'))?.focus();
  }, 50);
  return weg;
}
export const ordnerLoeschen = (s: ShelfItem, key?: CardKey): Promise<boolean> => ordnerLoeschenMehrere([s], key);

// ====================================================================== Fach wechseln und schließen

/** Ungespeicherte Reihenfolge im offenen Fach: erst fragen, dann `weiter` (wie _verlassen in fach.ts der Linux-App). */
let verlassenFrage: ((weiter: () => void) => boolean) | null = null;
setzeFachWaechter((weiter) => !!verlassenFrage?.(weiter));

/**
 * Ein anderes Fach zeigen, danach `dann` (z. B. der Punkt aus seinem Menü); steht im offenen Fach noch etwas
 * Ungespeichertes, kommt erst die Frage, und beides nach der Antwort.
 */
export function fachWechseln(nr: number, dann?: () => void) {
  const hin = () => { if (!dann || offenesFach.peek() !== nr) zeigeFach(nr); if (dann) setTimeout(dann, 0); };
  if (offenesFach.peek() !== nr && verlassenFrage?.(hin)) return;
  hin();
}
/** Das Fach schließen (Knopf, Klick daneben, „Noch zu tun“), mit derselben Frage; danach `dann`. */
export function fachSchliessen(dann?: () => void) {
  const weiter = () => { fachZu(); dann?.(); };
  if (offenesFach.peek() !== null && verlassenFrage?.(weiter)) return;
  weiter();
}

/** Ein Schritt für Strg+Z im Ordner: die vorgemerkte Reihenfolge davor und danach, oder ein Name in der Liste der SD-Karte. */
type Schritt = { reihe: [string[] | null, string[] | null] } | { /** `zurueck`: der alte Name, sonst wieder der neue. false: inzwischen anders, nichts getan */ name: (zurueck: boolean) => Promise<boolean> };

/** Name und Interpret im offenen Fach, noch nicht gespeichert: jetzt speichern. */
let offeneDaten: (() => Promise<void>) | null = null;
/**
 * Vor dem Neuladen der App (neue Version): Getipptes im Fach speichern und bei ungespeicherter Reihenfolge erst
 * fragen. Erfüllt sich, wenn neu geladen werden darf; bleibt die Wahl „Zurück“, erfüllt es sich nie.
 */
export async function vorDemNeuladen(): Promise<void> {
  (document.activeElement as HTMLElement | null)?.blur?.();
  await offeneDaten?.().catch(() => undefined);
  await new Promise<void>((weiter) => { if (offenesFach.peek() === null || !verlassenFrage?.(weiter)) weiter(); });
}
// Jedes „Neu laden“ (neue Version, ein Teil ließ sich nicht laden) geht über neuLaden() in fenster.tsx und damit hierüber.
setzeVorNeuladen(vorDemNeuladen);

/** Geänderte Folgen im offenen Fach speichern (Strg+S). */
let offeneFolgen: (() => Promise<unknown>) | null = null;
/** Am Mac heißt die Entf-Taste Backspace. */
const istEntf = (e: KeyboardEvent) => e.key === 'Delete' || (e.key === 'Backspace' && /Mac|iPhone|iPad/.test(navigator.platform));
/** In einem Textfeld gehören Entf, Strg+A und Pfeile dem Feld. */
const imTextfeld = (t: EventTarget | null) => t instanceof Element && t.matches('input:not([type=range], [type=checkbox], [type=radio]), textarea, select');
const strgName = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Strg';
const tippen = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

/** Speichern, Verwerfen oder im Fach bleiben. */
function verlassenDialog(text: string, ja?: string): Promise<'speichern' | 'verwerfen' | undefined> {
  return dialog<'speichern' | 'verwerfen'>((zu) => (
    <Dialog titel="Nicht gespeichert" groesse="sm" zu={() => zu()} footer={<><Knopf onClick={() => zu()}>Zurück</Knopf><Knopf art={ja ? 'default' : 'destructive'} onClick={() => zu('verwerfen')}>Verwerfen</Knopf><Knopf art={ja ? 'destructive' : 'suggested'} onClick={() => zu('speichern')}>{ja ?? 'Speichern'}</Knopf></>}>
      <p class="mb-0">{text}</p>
    </Dialog>
  ), { karte: true });
}

// ====================================================================== Was die Dateien sagen

/** Merkt im Katalog, was die Dateien über einen bekannten Ordner sagen. */
function useBefunde(name: string, f: SdFolder | undefined, entry: CatalogFolder | undefined, rows: TrackRow[], done: boolean, artist: string | undefined, karte: CardKey | undefined) {
  const gemerkt = useRef<string | null>(null);
  useEffect(() => {
    const s = card.value;
    if (!f || !done || !entry || !s || s.volume.access === 'snapshot' || !canChangeCard()) return;
    if (s.scan?.tempDirs.some((t) => helperFolders(t).includes(f.number))) return;
    const neu = new Map<string, { title?: string; titleAuto?: boolean; durationSec?: number; exact?: boolean; album?: string }>();
    for (const r of rows) {
      const k = entry.tracks.find((x) => x.file.toLowerCase() === r.file.toLowerCase());
      if (!k || (k.size !== undefined && k.size !== r.size)) continue;
      const ch: { title?: string; titleAuto?: boolean; durationSec?: number; exact?: boolean; album?: string } = {};
      if ((!k.title || k.title !== r.title) && !r.untitled && r.title) { ch.title = r.title; if (r.titleAuto) ch.titleAuto = true; }
      if (r.durationSec !== undefined && (k.durationSec === undefined || Math.abs(k.durationSec - r.durationSec) >= 0.5)) ch.durationSec = r.durationSec;
      if (r.durationExact && !k.durationExact) ch.exact = true;
      // Beim nächsten Öffnen liest niemand die Dateien mehr: das Album steht dann nur noch hier.
      const album = otherAlbum(r.album, entry.title);
      if (album && !k.album) ch.album = album;
      if (Object.keys(ch).length) neu.set(k.file, ch);
    }
    const neuerWer = artist !== (entry.artist || undefined) ? artist : undefined;
    const werWeg = !artist && !!entry.artist;
    const key = `${name}|${[...neu.keys()].join(',')}|${neuerWer ?? ''}|${werWeg}`;
    if ((!neu.size && !neuerWer && !werWeg) || gemerkt.current === key) return;
    gemerkt.current = key;
    void updateCatalog((c) => {
      const e = c.folders[name];
      if (!e) return;
      for (const t of e.tracks) {
        const ch = neu.get(t.file);
        if (!ch) continue;
        if (ch.title !== undefined) { t.title = ch.title; if (ch.titleAuto) t.titleAuto = true; else delete t.titleAuto; }
        if (ch.durationSec !== undefined) t.durationSec = ch.durationSec;
        if (ch.exact && t.durationSec !== undefined) t.durationExact = true;
        if (ch.album) t.album = ch.album;
      }
      if (neuerWer) e.artist = neuerWer;
      if (werWeg) delete e.artist;
    }, { key: karte }).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, rows, artist]);
}

/** Titelnamen aus dem Internet: bei iTunes und MusicBrainz nach dem Album suchen. */
function Nachschlagen({ name, title, artist, rows }: { name: string; title: string; artist?: string; rows: TrackRow[] }) {
  const karte = useKey();
  const [busy, setBusy] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const ohne = rows.filter((r) => r.untitled).length;
  /** Passt kein Album: die Titel ohne Namen (sonst alle) am Klang erkennen. Die Namen kommen wie die gefundenen in die Übersicht. */
  const amKlang = (hinweis?: string) => {
    const s = card.peek();
    const dran = ohne ? rows.filter((r) => r.untitled) : rows;
    if (!klangDa() || !s || !dran.length) return false;
    klangDialog({
      hinweis,
      titel: dran.map((r) => ({ file: r.file, durationSec: r.durationSec, quelle: async () => (await s.volume.root.dir(name)).source(r.file) })),
      entwurf: { artist: { value: artist ?? '' }, tracks: rows.map((r) => ({ file: r.file, number: r.number, writable: true, guessed: !!r.titleAuto, title: { value: r.untitled ? '' : r.title }, track: { value: '' }, artist: null, album: null })) },
      uebernehmen: (l) => void updateCatalog((cat) => {
        const e = cat.folders[name];
        if (!e) return;
        soundIntoFolder(e, l, rows);
        e.updatedAt = Date.now();
      }, { key: karte }).then(() => meldung(`${plural(l.length, 'Titelname', 'Titelnamen')} am Klang erkannt`), (e) => meldeFehler(`Die Namen ließen sich nicht speichern: ${fehlerText(e)}`)),
    });
    return true;
  };
  const los = async () => {
    if (navigator.onLine === false) { meldung(OFFLINE_MESSAGE); return; }
    ctrl.current?.abort();
    const c = (ctrl.current = new AbortController());
    setBusy(true);
    try {
      // Ohne Namen gleich am Klang: Die Albumsuche hätte nichts zum Suchen.
      if (isPlaceholderTitle(title) && amKlang()) return;
      const found = await lookupAlbumTracks({ album: title, artist, durations: rows.map((r) => r.durationSec) }, { fetchFn: coverFetch, signal: c.signal });
      if (c.signal.aborted) return;
      if (!found && amKlang(`iTunes und MusicBrainz kennen kein passendes Album „${tidyName(title) ?? title}“.`)) return;
      if (!found) { meldung(`Kein Album „${tidyName(title) ?? title}“ mit ${rows.length} Titeln in passender Länge gefunden`); return; }
      const namen = titlesFromMatch(rows, found);
      const album = recase(tidyName(title) ?? title, found.album);
      await updateCatalog((cat) => {
        const e = cat.folders[name];
        if (!e) return;
        for (const n of namen) {
          const row = rows.find((r) => r.file === n.file);
          const t = e.tracks.find((x) => x.file.toLowerCase() === n.file.toLowerCase());
          if (t) { t.title = n.title; t.titleAuto = true; } else e.tracks.push({ file: n.file, title: n.title, titleAuto: true, durationSec: row?.durationSec });
        }
        if (album !== e.title) e.title = album;
        if (!e.artist && found.artist) e.artist = tidyName(found.artist);
        e.updatedAt = Date.now();
      }, { key: karte });
      meldung(namen.length ? `${namen.length === 1 ? 'Ein Titelname' : `${namen.length} Titelnamen`} von ${found.source} übernommen` : album !== title ? `Der Ordner heißt jetzt „${album}“` : 'Die Namen passen schon');
    } catch (e) {
      if (c.signal.aborted || isAbortError(e) || amKlang('iTunes und MusicBrainz antworten nicht.')) return;
      meldung(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`);
    } finally { if (ctrl.current === c) setBusy(false); }
  };
  return (
    <Group>
      <Row
        icon="search"
        title={ohne ? (ohne === rows.length ? 'Die Titel haben keine Namen' : ohne === 1 ? 'Ein Titel hat keinen Namen' : `${ohne} Titel haben keinen Namen`) : 'Name sieht falsch geschrieben aus'}
        subtitle="Bei iTunes und MusicBrainz nachsehen"
        suffix={<Knopf busy={busy} onClick={() => void los()}>Suchen</Knopf>}
      />
    </Group>
  );
}

// ====================================================================== Das Fach

/** Eine Titelzeile mit Menü bei Rechtsklick; langes Drücken am Finger ruft `beiLang` (wie an den Kacheln in „Meine Box“). */
function TitelZeile({ menue, beiLang, attrs, ...rest }: RowProps & { menue: (x: number, y: number, el: HTMLElement) => void; beiLang: () => void }) {
  const k = useKontext(menue, beiLang);
  return <Row {...rest} attrs={{ ...attrs, ...k, onPointerDown: (e) => { if (!(e.target as Element).closest('button, input, a, .zieh-griff')) k.onPointerDown(e); } }} />;
}

/**
 * Wie viele Zeilen einer langen Liste schon ganz gebaut werden: erst die sichtbaren, die übrigen gleich danach.
 * 120 Zeilen auf einmal hielten einen langsamen Rechner über eine halbe Sekunde fest, bevor etwas zu sehen war.
 */
function useZeilenBis(liste: number, anzahl: number, gleichAlle: boolean): number {
  const [stand, setStand] = useState({ liste, bis: ZEILEN_ZUERST });
  const bis = gleichAlle ? Infinity : stand.liste === liste ? stand.bis : ZEILEN_ZUERST;
  const fehlen = anzahl > bis;
  useEffect(() => {
    if (gleichAlle) setStand({ liste, bis: Infinity });
    if (!fehlen) return;
    // Nach dem Zeichnen: erst steht der Anfang da. In zwei Schritten, denn jeder rechnet die ganze Liste durch.
    let danach: ReturnType<typeof setTimeout> | undefined;
    const bild = requestAnimationFrame(() => { danach = setTimeout(() => setStand({ liste, bis: Infinity })); });
    return () => { cancelAnimationFrame(bild); clearTimeout(danach); };
  }, [liste, bis, fehlen, gleichAlle]);
  return bis;
}
const ZEILEN_ZUERST = 24;

export function FachSeite({ s }: { s: ShelfItem }) {
  const karte = useKey();
  const c = card.value;
  const nr = s.number, name = folderName(nr);
  const f = c?.scan?.folders.find((x) => x.number === nr);
  const entry = c?.catalog?.folders[name];
  const { rows, done, artist } = useTrackInfo(f, entry);
  useBefunde(name, f, entry, rows, done, artist, karte);
  const [reihe, setReiheRoh] = useState<string[] | null>(null);
  const [speichert, setSpeichert] = useState<number | null>(null);
  const [wahl, setWahl] = useState<Set<string> | null>(null);
  // Gewählte Titel wie in Musikprogrammen: Klick, Strg- und Umschalt-Klick, Strg+A. `auswaehlen`: mit Kästchen vor
  // jeder Zeile, ein Klick wählt dazu (am Finger gibt es weder Strg noch Umschalt). `anker`: von hier an wählt Umschalt.
  const [gewaehlt, setGewaehlt] = useState<ReadonlySet<string>>(new Set());
  const [auswaehlen, setAuswaehlen] = useState(false);
  const anker = useRef<string | null>(null);
  const auswahlWeg = () => { setGewaehlt(new Set()); setAuswaehlen(false); };
  useAuswahlSchritt(auswaehlen && offenesFach.value === nr, auswahlWeg);
  // Andere Dateien (gespeichert, hinzugefügt, von außen geändert): die Namen der Auswahl meinen vielleicht andere Titel.
  const dateien = dateiStand(rows);
  useEffect(() => { auswahlWeg(); anker.current = null; schritteWeg(); }, [dateien]);
  // Stand der Dateien, aus dem die ungespeicherte Reihenfolge gebaut ist (wie basisNamen in fach.ts der Linux-App).
  const basis = useRef<string | null>(null);
  const amSpeichern = useRef(false);
  const setReihe = (l: string[] | null) => {
    if (l && basis.current === null) basis.current = dateiStand(rows);
    if (!l) basis.current = null;
    setReiheRoh(l);
  };
  // Strg+Z und Strg+Umschalt+Z: was sich sicher zurücknehmen lässt. Die Reihenfolge und das Entfernen vor dem Speichern,
  // dazu Namen (sie stehen nur in der Liste der SD-Karte). Nach dem Speichern heißen die Dateien anders: dann ist alles davor weg.
  const zurueckSchritte = useRef<Schritt[]>([]);
  const vorSchritte = useRef<Schritt[]>([]);
  const schritteWeg = () => { zurueckSchritte.current = []; vorSchritte.current = []; };
  const merkeSchritt = (s: Schritt) => { zurueckSchritte.current = [...zurueckSchritte.current, s].slice(-100); vorSchritte.current = []; };
  // „Namen aufräumen“ und die anderen Sammeländerungen melden ihren Schritt hier an (ruecknahme.ts).
  useEffect(() => { setzeSchrittMerker({ nr, merke: (name) => merkeSchritt({ name }) }); return () => setzeSchrittMerker(null); }, []);
  const reiheJetzt = useRef(reihe);
  reiheJetzt.current = reihe;
  /** Neue Reihenfolge vormerken (null: verwerfen), mit einem Schritt für Strg+Z. */
  const aendereReihe = (l: string[] | null) => { merkeSchritt({ reihe: [reiheJetzt.current, l] }); setReihe(l); };
  // Dateien inzwischen anders (Titel hinzugefügt, umbenannt, von außen kopiert): eine alte Reihenfolge würde Titel
  // löschen, die niemand entfernt hat. Sie wird verworfen, mit Meldung wie in der Linux-App.
  useEffect(() => {
    if (!reihe || amSpeichern.current || basis.current === null || dateiStand(rows) === basis.current) return;
    setReihe(null);
    stand.current = null;
    meldeFehler(`Ordner ${name} hat sich geändert. Ungespeicherte Änderungen verworfen.`);
  }, [rows]);
  // Warum sich das zum Löschen Vorgemerkte nicht zurückholen lässt (papierkorb.tsx), null: es geht.
  const [endgueltig, setEndgueltig] = useState<string | null>(null);
  const wegGroesse = reihe ? rows.filter((r) => !reihe.includes(r.file)).reduce((n, r) => n + r.size, 0) : 0;
  useEffect(() => {
    if (!wegGroesse || verpackt()) { setEndgueltig(null); return; }
    let an = true;
    void warumEndgueltig(wegGroesse).then((g) => { if (an) setEndgueltig(g); });
    return () => { an = false; };
  }, [wegGroesse]);
  // Ein leerer oder fehlender Ordner hat nichts zu spielen: der Merker geht weg, statt später von selbst loszuspielen.
  useEffect(() => { if (abStartSpielen.value === nr && !f?.tracks.length) abStartSpielen.value = null; }, [abStartSpielen.value, nr]);
  // Wechsel in ein anderes Fach oder Schließen mit ungespeicherter Reihenfolge: erst fragen (fachWechseln, fachSchliessen).
  const stand = useRef<{ text: string; ja?: string; speichern: (gefragt?: boolean) => Promise<boolean> } | null>(null);
  useEffect(() => {
    const f = (weiter: () => void) => {
      const st = stand.current;
      if (!st) return false;
      void verlassenDialog(st.text, st.ja).then(async (w) => {
        if (w === 'verwerfen') { stand.current = null; aendereReihe(null); weiter(); }
        else if (w === 'speichern' && (await st.speichern(true))) weiter();
      });
      return true;
    };
    verlassenFrage = f;
    return () => { if (verlassenFrage === f) verlassenFrage = null; };
  }, []);

  // Neu laden mit ungespeicherter Reihenfolge oder mitten im Speichern: der Browser fragt nach.
  useNeuladenFrage(() => !!stand.current || amSpeichern.current);

  // Vor dem ersten return: der Hook gilt auch, solange der Ordner auf der SD-Karte fehlt.
  const tasten = useRef<(e: KeyboardEvent) => boolean>(() => false);
  useEffect(() => {
    const f = (e: KeyboardEvent) => tasten.current(e);
    setzeFachTasten(f);
    return () => setzeFachTasten(null);
  }, []);
  const scroller = useRef<HTMLDivElement>(null);
  // Arrow buttons: the focus stays on the moved title (on the other arrow at the end of the list).
  const fokusNach = useRef<{ stelle: number; pfeil?: 'hoch' | 'runter' } | null>(null);
  // Picking titles to join: the list keeps the clicked title where it was.
  const wahlAnker = useRef<{ stelle: number; top: number } | null>(null);
  const zeileAn = (i: number) => scroller.current?.querySelectorAll<HTMLElement>('.titel-liste > .list-group > .list-group-item')[i];
  useLayoutEffect(() => {
    const sc = scroller.current;
    const f = fokusNach.current;
    if (sc && f) {
      fokusNach.current = null;
      const zeile = zeileAn(f.stelle);
      if (!f.pfeil) { zeile?.focus({ preventScroll: true }); zeile?.scrollIntoView({ block: 'nearest' }); }
      const knopf = (n: string) => zeile?.querySelector<HTMLButtonElement>(`.zeilen-pfeile button[aria-label="${n}"]:not(:disabled)`);
      const k = !f.pfeil ? null : f.pfeil === 'hoch' ? knopf('Nach oben') ?? knopf('Nach unten') : knopf('Nach unten') ?? knopf('Nach oben');
      k?.focus({ preventScroll: true });
      k?.scrollIntoView({ block: 'nearest' });
    }
    const a = wahlAnker.current;
    if (sc && a) {
      wahlAnker.current = null;
      const zeile = zeileAn(a.stelle);
      if (zeile) sc.scrollTop += zeile.getBoundingClientRect().top - a.top;
    }
  });
  /** The first title row in view, kept in its place when the list changes its form. */
  const merkeOben = () => {
    const sc = scroller.current;
    if (!sc) return;
    const oben = sc.getBoundingClientRect().top;
    const alle = [...sc.querySelectorAll<HTMLElement>('.titel-liste > .list-group > .list-group-item')];
    const i = alle.findIndex((z) => z.getBoundingClientRect().bottom > oben);
    if (i >= 0) wahlAnker.current = { stelle: i, top: alle[i].getBoundingClientRect().top };
  };
  /** Before the list turns into checkboxes: remember where the title stands on screen. */
  const merkeStelle = (i: number) => {
    const zeile = zeileAn(i);
    if (zeile) wahlAnker.current = { stelle: i, top: zeile.getBoundingClientRect().top };
  };

  // Der Name des Ordners steht im Kopf, auch wenn die Liste gerollt ist; darunter die Nummer, wenn der Name sie nicht schon nennt.
  const title = entry?.title ?? `Ordner ${name}`;
  // Handy hochkant: Cover, Name und Zahlen in der Kopfzeile, die Angaben zugeklappt, damit die Titel zu sehen sind.
  const kompakt = schmal.value && !flach.value;
  useEffect(() => () => { if (angabenAuf.peek() === nr) angabenAuf.value = null; }, []);
  // Aus „Noch zu tun“ geöffnet: von hier geht es zur Liste zurück.
  const zurListe = ausListe.value === nr ? <Knopf art="flat" icon="arrow-left" label="Zurück zu „Noch zu tun“" onClick={() => fachSchliessen(zeigeZuTun)} /> : null;
  const kopf = (items: MenuItem[] | null, vorn?: { bild: ComponentChildren; zahlen: ComponentChildren }) => vorn ? (
    <HeaderBar
      flat
      class="fach-titel fach-kompakt"
      start={<>{zurListe}{vorn.bild}<span class="titel-zwei"><span class="window-title">{title}</span><span class="caption dim-label numeric">{vorn.zahlen}</span></span></>}
      end={<>{items ? <Menu icon="three-dots" label="Mehr für diesen Ordner" items={items} /> : null}<Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => fachSchliessen()} /></>}
    />
  ) : (
    <HeaderBar
      flat
      class="fach-titel"
      start={zurListe}
      title={<span class="titel-zwei"><span class="window-title">{title}</span>{title === `Ordner ${name}` ? null : <span class="caption dim-label numeric">Ordner {name}</span>}</span>}
      end={
        <>
          {items ? <Menu icon="three-dots" label="Mehr für diesen Ordner" items={items} /> : null}
          <Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => fachSchliessen()} />
        </>
      }
    />
  );

  if (!c || !f) {
    stand.current = null;
    tasten.current = () => false;
    return (
      <>
        {kopf(null)}
        <div class="scroller d-flex flex-column">
          <StatusPage compact icon="exclamation-triangle" title={entry ? `„${entry.title}“ fehlt auf der SD-Karte` : `Ordner ${name} gibt es nicht`} desc={entry ? 'Gelöscht oder umbenannt. Karten dafür spielen nichts mehr.' : undefined}>
            {entry ? <Knopf art="destructive" pill onClick={() => void schreibe(async () => { await updateCatalog((k) => { delete k.folders[name]; }, { key: karte }); fachFertig(nr); meldung(`„${entry.title}“ aus der Übersicht entfernt`); })}>Aus der Übersicht entfernen</Knopf> : null}
          </StatusPage>
        </div>
      </>
    );
  }

  const byFile = new Map(rows.map((r) => [r.file, r]));
  // Mehrere Alben im Ordner: bei jedem Titel, aus welchem er ist.
  const alben = albumsToShow(rows, entry?.title);
  const gezeigt = reihe ? reihe.map((x) => byFile.get(x)).filter((r): r is TrackRow => !!r) : rows;
  const geaendert = !!reihe && (reihe.length !== rows.length || reihe.some((x, i) => x !== rows[i]?.file));
  const weg = reihe ? rows.filter((r) => !reihe.includes(r.file)) : [];
  const leisteText = weg.length ? `${plural(weg.length, 'Titel', 'Titel')} löschen?` : 'Neue Reihenfolge noch nicht gespeichert';
  // Nur gelöscht oder auch umgeordnet? Danach heißt der Knopf.
  const umgeordnet = !!reihe && reihe.join('\n') !== rows.filter((r) => reihe.includes(r.file)).map((r) => r.file).join('\n');
  const gesamt = rows.length && rows.every((r) => r.durationSec !== undefined) ? rows.reduce((a, r) => a + (r.durationSec ?? 0), 0) : undefined;
  const mp3 = rows.some((r) => isMp3(r.file));
  const cover = coverUrlFor(nr);
  const offset = levelOffsetOf(entry);
  const nummernKarten = !!healthContext(c).foldersWithRangeCards?.has(nr);
  // Wie das Etikett „Geändert“ im Regal; Dateien einer unterbrochenen Änderung warten im Hilfsordner.
  const woanders = !!entry?.fingerprint && entry.fingerprint !== folderFingerprint(f);
  const wartet = !!c.scan?.tempDirs.some((t) => helperFolders(t).includes(nr));
  const aenderung = woanders && !wartet && entry ? folderChanges(f, entry) : null;
  const luecke = c.report?.issues.find((i) => i.id === `gap:${name}`);
  // Erst Nummern vergeben, dann Lücken schließen: sonst rücken die anderen Titel an die Stelle dieser Datei (regal 5).
  const ohneNummer = c.report?.issues.find((i) => i.id === `unnumbered:${name}`);
  const fremd = !entry && rows.length > 0 && !c.unreadable?.includes(CATALOG_FILE);
  const neu = new Set(aenderung?.added.map((x) => x.toLowerCase()));
  const getauscht = new Set(aenderung?.replaced.map((x) => x.toLowerCase()));
  const extra = settings.value;

  const darf = () => {
    if (speichert !== null) return false;
    if (geaendert) { meldung('Erst speichern oder verwerfen.'); return false; }
    return darfAendern();
  };
  // „Titel hinzufügen“ ändert die Dateien: eine ungespeicherte Reihenfolge erst speichern oder verwerfen.
  const titelDazu = () => {
    if (speichert !== null) return;
    if (geaendert && verlassenFrage?.(() => hinzufuegen(nr))) return;
    hinzufuegen(nr);
  };
  // A folder without a name searches for nothing: "Ordner 09" finds only junk.
  const ohneNamen = !entry?.title?.trim() || entry.title.trim() === `Ordner ${name}`;
  const coverAuf = () => void coverDialog(nr, buildFolderQuery({ title, artist, series: entry?.series, episode: entry?.episode }) || (ohneNamen ? '' : title));
  const zeilen = () => rows;
  const aufraeumen = useMemo(() => cleanTitles(rows, entry?.artist ?? artist), [rows, entry?.artist, artist]);
  // Der Name vor den Titeln fällt beim Aufräumen weg: ohne eingetragenen Interpret geht er sonst ganz verloren.
  const namenAuf = (l: CleanTitle[]) => { if (darf()) namenDialog(nr, l, nochOhne(entry, rows)); };
  /**
   * Was die Dateien `files` ändert: steht noch eine neue Reihenfolge aus, erst fragen (Speichern oder Verwerfen), dann
   * `tun`. Nach dem Speichern heißen die Dateien nach ihrer neuen Stelle.
   */
  const mitGespeichertem = (files: string[], tun: (files: string[], rows: TrackRow[]) => void) => {
    const st = stand.current;
    if (speichert !== null || (!geaendert && !darfAendern())) return;
    if (!geaendert || !reihe || !st) { tun(files, rows); return; }
    const stellen = files.map((x) => reihe.indexOf(x));
    void verlassenDialog(st.text, st.ja).then(async (w) => {
      if (w === 'verwerfen') { stand.current = null; aendereReihe(null); tun(files, rows); }
      else if (w === 'speichern' && (await st.speichern(true))) {
        const k = card.peek(), neu = k?.scan?.folders.find((x) => x.number === nr);
        const zeilen: TrackRow[] = neu ? trackRows(neu, k!.catalog?.folders[name]) : [];
        if (stellen.every((i) => zeilen[i])) tun(stellen.map((i) => zeilen[i].file), zeilen);
      }
    });
  };
  const inOrdner = (files: string[]) => { if (files.length) mitGespeichertem(files, (l, r) => verschiebeDialog(nr, l, r)); };
  const infos = (r?: TrackRow) => mitGespeichertem(r ? [r.file] : [], ([file], zeilen) => { stoppeWenn(imOrdner(nr)); infoDialog(nr, file, zeilen); });

  // Wie fach.ts der Linux-App: „Aufnehmen“ als Knopf über der Liste, Lautstärke und Kleiner machen als Gruppe
  // „Ton“ unten, nicht nur im Menü.
  const aufnehmen = recordingOffered() && kannAufnehmen();
  useEffect(() => { void interpretPruefen(nr); }, [nr, entry?.artist]);
  const items: MenuItem[] = [
    { label: cover ? 'Cover ändern …' : 'Cover hinzufügen …', onClick: coverAuf },
    { label: 'Sticker anpassen …', onClick: () => void nachladen(() => import('./stickerdialoge')).then((m) => m?.ordnerStickerAnpassen(nr)) },
    { label: 'Infos neu suchen …', onClick: () => { if (darf()) void infosNeuSuchen(nr); } },
    ...(extra.announceTitles && rows.length ? [
      { divider: true },
      // Titelansagen sprechen kann nur die Desktop-App (Stimme des Computers); im Browser nur entfernen.
      ...(plat().speech ? [{ label: 'Titelansagen hinzufügen …', onClick: () => darf() && ansageDialog(nr, 'add', zeilen()) }] : []),
      { label: 'Titelansagen entfernen …', onClick: () => darf() && ansageDialog(nr, 'remove', zeilen()) },
    ] : []),
    ...(aufraeumen.length ? [{ divider: true }, { label: 'Namen aufräumen …', onClick: () => namenAuf(aufraeumen) }] : []),
    { divider: true },
    { label: 'Nummer ändern oder tauschen …', onClick: () => darf() && nummerDialog(nr) },
    { label: 'Ordner löschen …', danger: true, onClick: () => { if (speichert === null) void ordnerLoeschen(s, karte); } },
  ];

  const speichere = (mutate: (e: CatalogFolder) => void) =>
    updateCatalog((k) => { const e = k.folders[name] ?? (k.folders[name] = emptyEntry(nr)); mutate(e); e.updatedAt = Date.now(); }, { touchFolders: entry ? [] : [nr], key: karte }).catch(fehlerMeldung('Speichern hat nicht geklappt'));

  /** Name oder Interpret des Ordners aus den Feldern, mit einem Schritt für Strg+Z. */
  const speichereDaten = (neuT: string, neuW: string) => {
    const alt = [entry?.title, entry?.artist] as const, neuD = [neuT, neuW || undefined] as const;
    const setze = ([t, w]: readonly [string | undefined, string | undefined]) => speichere((e) => { e.title = t ?? `Ordner ${name}`; e.artist = w; });
    merkeSchritt({ name: async (z) => {
      const e = card.peek()?.catalog?.folders[name], [t, w] = z ? neuD : alt;
      if (!e || e.title !== (t ?? `Ordner ${name}`) || (e.artist || undefined) !== (w || undefined)) return false;
      await setze(z ? alt : neuD);
      return true;
    } });
    return setze(neuD);
  };

  const uebernehmen = () =>
    aendereMitRueckgaengig([nr], (k) => { if (k.folders[name]?.tracks.length) applyShownRows(k, nr, rows, { replaced: aenderung?.replaced }); }, { touchFolders: [nr], key: karte })
      .then((rueck) => { meldung('Titelliste angepasst', rueck ?? undefined, rueck ? 10 : undefined); if (ausListe.peek() === nr && !geaendert) fachFertig(nr); }, fehlerMeldung('Speichern hat nicht geklappt'));

  /** Titel vor dem Löschen in den Speicher des Browsers kopieren. null: nicht löschen; ohne `kopie`: endgültig, so gewollt. */
  const aufheben = async (fort: TrackRow[]): Promise<{ kopie: Awaited<ReturnType<typeof keepTracks>> | null } | null> => {
    const wer = fort.length === 1 ? `„${fort[0].title}“` : `${fort.length} Titel`;
    const lauf = kopierLauf(`${wer} löschen`);
    try {
      return { kopie: await keepTracks(nr, fort.map((r) => r.file), { key: karte, rows: fort, signal: lauf.signal, onProgress: lauf.onProgress }) };
    } catch (e) {
      lauf.ende();
      if (lauf.signal.aborted) { meldung('Nichts gelöscht'); return null; }
      if (onlyTrashFailed(e)) return (await trotzdemLoeschen(wer, e)) ? { kopie: null } : null;
      fehlerMeldung('Speichern hat nicht geklappt')(e);
      return null;
    } finally { lauf.ende(); }
  };

  /** Speichert `liste` als neue Reihenfolge; was fehlt, wird gelöscht. Nach dem Zusammenfügen: `zusammen`. */
  const speichereReihe = async (liste: string[] | null = reihe, zusammen?: { anzahl: number; ohneUmwandeln: boolean; erster: string }): Promise<boolean> => {
    if (!liste) return false;
    const jetzt = card.value?.scan ?? c.scan!;
    const ff = jetzt.folders.find((x) => x.number === nr);
    if (!ff) return false;
    const fort = rows.filter((r) => !liste.includes(r.file));
    const bleibt = liste.map((x) => byFile.get(x)).filter((r): r is TrackRow => !!r);
    const plan = planReorder(ff, liste, { pureNumbers: settings.value.pureNumbers, tempDirs: jetzt.tempDirs });
    if (plan.leftovers.length) { meldung(`Speichern geht gerade nicht: ${plan.leftovers[0]}`); return false; }
    stoppe();
    setSpeichert(0);
    amSpeichern.current = true;
    // Erst die Kopie zum Zurückholen, dann das Löschen. Beim Zusammenfügen steckt der Ton schon im neuen Titel.
    let kopie: Awaited<ReturnType<typeof keepTracks>> | null = null;
    if (fort.length && !zusammen && !verpackt() && !(await warumEndgueltig(fort.reduce((n, r) => n + r.size, 0)))) {
      const k = await aufheben(fort);
      if (!k) { amSpeichern.current = false; setSpeichert(null); return false; }
      kopie = k.kopie;
    }
    try {
      const run = await runRepair(plan, { kind: 'order', key: karte, onProgress: (p) => setSpeichert(p.total ? p.done / p.total : 0), prepare: (k) => applyShownRows(k, nr, bleibt, { fill: true }), folders: () => [nr], order: { folder: nr, list: liste, merged: zusammen?.erster } });
      amSpeichern.current = false;
      setSpeichert(null);
      // Noch nichts geändert (keine Schreibrechte, SD-Karte voll): das Vorgemerkte bleibt stehen.
      const unveraendert = !!run.result.error && !zusammen && !run.done.length;
      if (!unveraendert) { setReihe(null); schritteWeg(); }
      const zurueck = await kopie?.removed();
      const rueck = zurueck?.length ? { label: 'Rückgängig', tun: () => {
        // Vorher fragen: Das Zurückholen rückt die Karten selbst schon weiter.
        const k = card.peek()?.catalog, noch = k ? cardsStillSo(k, run.cards) : [];
        void zurueckholen(zurueck, { key: karte, still: true }).then(async (weiter) => {
          if (!weiter) return;
          // Sind alle Titel wieder da, spielen auch die Karten wieder, was sie davor spielten. Eine neue Reihenfolge bleibt (auch eine von zwischendurch): dann passen die alten Nummern nicht.
          const ganz = noch.length > 0 && allBack(rows, card.peek()?.scan?.folders.find((x) => x.number === nr));
          if (ganz) await updateCatalog((k) => undoCardChanges(k, noch, true), { key: karte });
          // Die anderen Karten in der Hand passen nicht: seit dem Löschen beschrieben, oder die Titel stehen jetzt anders.
          const danach = !karte || isCard(card.peek(), karte) ? card.peek()?.catalog : null;
          if (danach) await kartenNeu(cardsAfterUndo(danach, run.cards, weiter, ganz));
        }).catch(fehlerMeldung('Speichern hat nicht geklappt'));
      } } : undefined;
      if (unveraendert) { meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(run.result.error)}`); return false; }
      const paket = verpackt();
      if (run.coverError) meldeFehler(`Die Cover ließen sich nicht neu ablegen: ${run.coverError}`);
      // Erst die Karten, dann die Meldung mit „Rückgängig“: unter der Frage liefe sie sonst ab.
      const jetzt = await kartenNeu(run.cards);
      if (!run.result.error) {
        if (zusammen) meldung(`${plural(zusammen.anzahl, 'Titel', 'Titel')} zusammengefügt${zusammen.ohneUmwandeln ? ', ohne Umwandeln' : ''}`);
        else if (fort.length) meldung(`${einigeNamen(fort.map((r) => r.title))} ${paket ? `${fort.length === 1 ? 'kommt' : 'kommen'} mit dem nächsten Paket weg` : 'gelöscht'}`, jetzt ? undefined : rueck, rueck ? 10 : undefined);
        else meldung(paket ? 'Neue Reihenfolge kommt mit dem nächsten Paket' : 'Neue Reihenfolge gespeichert');
        return true;
      }
      const geloescht = run.done.filter((x: any) => x.op === 'delete').length;
      const z = [fehlerText(run.result.error)];
      if (zusammen) z.push(`Der zusammengefügte Titel steht schon an der Stelle des ersten.${geloescht ? '' : ' Die anderen Titel sind noch da.'}`);
      else if (!run.result.completed) z.push('Auf der SD-Karte hat sich nichts geändert.');
      if (geloescht) z.push(`${plural(geloescht, 'Titel ist', 'Titel sind')} schon gelöscht.`);
      if (run.scan?.tempDirs.some((t: any) => t.folder === nr)) z.push('Die übrigen Dateien liegen im Hilfsordner.');
      meldung(`Nicht alles wurde gespeichert. ${z.join(' ')}`, rueck, 0);
      return false;
    } catch (e) { amSpeichern.current = false; setSpeichert(null); fehlerMeldung('Speichern hat nicht geklappt')(e); return false; }
  };
  /** Was das Löschen bedeutet: steht in der Leiste und in der Frage beim Verlassen, statt noch einmal in einem Dialog. */
  function wegHinweis(): string {
    const karten = !gezeigt.length ? 'Danach ist der Ordner leer. Karten für diesen Ordner spielen danach nichts.' : nummernKarten ? 'Karten mit bestimmten Titelnummern dieses Ordners danach neu einrichten.' : gezeigt.some((r, i) => r.file !== rows[i]?.file) ? 'Karten für einzelne Titel spielen danach vielleicht etwas anderes.' : '';
    return `${verpackt() ? `${weg.length === 1 ? 'Er kommt' : 'Sie kommen'} mit dem nächsten Paket von der SD-Karte.` : endgueltig ?? ''} ${karten}`.trim();
  }
  function wegKnopf(): string { return umgeordnet ? 'Löschen und speichern' : endgueltig ? 'Endgültig löschen' : 'Löschen'; }
  stand.current = geaendert && speichert === null ? { text: weg.length ? `${plural(weg.length, 'Titel ist', 'Titel sind')} zum Löschen vorgemerkt. ${wegHinweis()}` : 'Neue Reihenfolge noch nicht gespeichert.', ja: weg.length ? wegKnopf() : undefined, speichern: (gefragt = false) => fragUndSpeichere(gefragt && weg.length > 0) } : null;
  /** `gefragt`: der Knopf hieß schon „Endgültig löschen“, der Hinweis stand daneben. Strg+S fragt, wenn es kein Zurück gibt. */
  const fragUndSpeichere = async (gefragt = false): Promise<boolean> => {
    if (!darfAendern()) return false;
    if (!gefragt && (weg.length ? verpackt() || endgueltig : nummernKarten)) {
      const n = gezeigt.length;
      const nummern = n === 0 ? 'Danach ist der Ordner leer.' : n === 1 ? 'Der übrige Titel bekommt die Nummer 001.' : `Die ${weg.length ? 'übrigen ' : ''}${n} Titel bekommen die Nummern 001 bis ${String(n).padStart(3, '0')}.`;
      // An empty folder has no other titles to point at.
      const karten = n === 0 ? 'Karten für diesen Ordner spielen danach nichts.' : nummernKarten ? 'Karten mit bestimmten Titelnummern dieses Ordners danach neu einrichten.' : 'Karten für einzelne Titel oder „von … bis …“ zeigen danach vielleicht auf andere Titel.';
      const ok = await frage({
        titel: weg.length ? (weg.length === 1 ? `„${weg[0].title}“ löschen?` : `${weg.length} Titel löschen?`) : 'Neue Reihenfolge speichern?',
        text: `${weg.length ? `${weg.length === 1 ? 'Er' : einigeNamen(weg.map((r) => r.title))} ${verpackt() ? (weg.length === 1 ? 'kommt' : 'kommen') + ' mit dem nächsten Paket von der SD-Karte.' : (weg.length === 1 ? 'wird' : 'werden') + ` von der SD-Karte gelöscht. ${endgueltig}`}\n\n` : ''}${nummern} ${karten}`,
        ja: weg.length ? (verpackt() ? 'Löschen' : 'Endgültig löschen') : 'Speichern',
        art: weg.length ? 'destructive' : 'suggested',
      }, { karte: true });
      if (!ok) return false;
    }
    return speichereReihe();
  };

  /** `pfeil`: moved with the arrow buttons of the row; the focus follows the title to its new place. */
  const schiebe = (von: number, nach: number, pfeil?: 'hoch' | 'runter') => {
    const l = gezeigt.map((r) => r.file);
    const [x] = l.splice(von, 1);
    const ziel = Math.max(0, Math.min(l.length, nach));
    l.splice(ziel, 0, x);
    if (pfeil) fokusNach.current = { stelle: ziel, pfeil };
    aendereReihe(l);
  };
  // ---------- Gewählte Titel ----------
  const auswahl = gezeigt.filter((r) => gewaehlt.has(r.file)).map((r) => r.file);
  /** Klick auf Zeile `i`: nur sie; mit Strg (oder beim Auswählen) dazu oder weg; mit Umschalt alles vom Anker bis hier. */
  const waehle = (i: number, dazu: boolean, bis: boolean) => {
    const l = gezeigt.map((r) => r.file);
    const file = l[i];
    const von = anker.current ? l.indexOf(anker.current) : -1;
    if (bis && von >= 0) {
      const n = new Set(dazu ? gewaehlt : []);
      for (const x of l.slice(Math.min(von, i), Math.max(von, i) + 1)) n.add(x);
      setGewaehlt(n);
      return;
    }
    anker.current = file;
    const n = new Set(dazu ? gewaehlt : []);
    if (dazu && n.has(file)) n.delete(file); else n.add(file);
    setGewaehlt(n);
  };
  const alleWaehlen = () => setGewaehlt(new Set(gezeigt.map((r) => r.file)));
  /** Neue Reihenfolge: die Titel `files` stehen zusammen vor der Zeile `linie` der jetzigen Liste. */
  const lege = (files: string[], linie: number) => {
    const l = gezeigt.map((r) => r.file);
    const rest = l.filter((x) => !files.includes(x));
    rest.splice(l.slice(0, linie).filter((x) => !files.includes(x)).length, 0, ...files);
    aendereReihe(rest);
  };
  /** Alle gewählten Titel eine Stelle nach oben oder unten; am Rand rücken sie zusammen. */
  const geschoben = (d: -1 | 1): string[] => {
    const l = gezeigt.map((r) => r.file);
    const stellen = d < 0 ? l.map((_, i) => i) : l.map((_, i) => l.length - 1 - i);
    for (const i of stellen) {
      const j = i + d;
      if (gewaehlt.has(l[i]) && j >= 0 && j < l.length && !gewaehlt.has(l[j])) [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };
  const gehtNoch = (d: -1 | 1) => geschoben(d).some((x, i) => x !== gezeigt[i].file);
  const blickAuf = useRef<string | null>(null);
  const schiebeAuswahl = (d: -1 | 1) => {
    if (speichert !== null || !gehtNoch(d)) return;
    blickAuf.current = d < 0 ? auswahl[0] : auswahl[auswahl.length - 1];
    aendereReihe(geschoben(d));
  };
  useLayoutEffect(() => {
    const f = blickAuf.current;
    blickAuf.current = null;
    if (f) zeileAn(gezeigt.findIndex((r) => r.file === f))?.scrollIntoView({ block: 'nearest' });
  }, [reihe]);
  /** Merkt die Titel zum Löschen vor: weg sind sie erst nach „Speichern“. */
  const vormerken = (files: string[]) => {
    if (speichert !== null || !files.length) return;
    if (files.some((x) => spieltGerade(spielKey(nr, x)))) stoppe();
    const bleibt = gezeigt.map((r) => r.file).filter((x) => !files.includes(x));
    // Der Fokus geht auf den Titel, der nachrückt, wenn er in der Liste stand.
    const erste = gezeigt.findIndex((r) => files.includes(r.file));
    if (document.activeElement?.closest('.titel-zeile') && bleibt.length) fokusNach.current = { stelle: Math.min(erste, bleibt.length - 1) };
    anker.current = bleibt[Math.min(erste, bleibt.length - 1)] ?? null;
    auswahlWeg();
    aendereReihe(bleibt);
  };
  /** Strg+Z (`zurueck`) oder Strg+Umschalt+Z: einen Schritt zurück oder wieder vor; der Titel, um den es ging, rollt ins Bild. */
  const nimmtZurueck = useRef(false);
  const schritt = async (zurueck: boolean) => {
    const von = zurueck ? zurueckSchritte : vorSchritte, nach = zurueck ? vorSchritte : zurueckSchritte;
    const s = von.current.at(-1);
    if (!s && zurueck && speichert === null) { meldungZuruecknehmen(); return; }
    if (!s || speichert !== null || nimmtZurueck.current) return;
    von.current = von.current.slice(0, -1);
    if ('reihe' in s) {
      const l = s.reihe[zurueck ? 0 : 1], jetzt = gezeigt.map((r) => r.file), neu = l ?? rows.map((r) => r.file);
      blickAuf.current = neu.find((x) => !jetzt.includes(x)) ?? neu.find((x, i) => jetzt[i] !== x) ?? null;
      setReihe(l);
    } else {
      nimmtZurueck.current = true;
      try { if (!(await s.name(zurueck))) return; } finally { nimmtZurueck.current = false; }
    }
    nach.current = [...nach.current, s];
  };
  /** Pfeile, Pos1/Ende, Leertaste und Eingabe auf einer Zeile. */
  const zeilenTaste = (i: number, spielen: () => void) => (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.altKey) return;
    const letzte = gezeigt.length - 1;
    const strgAn = e.ctrlKey || e.metaKey;
    const ziel = { ArrowUp: i - 1, ArrowDown: i + 1, Home: 0, End: letzte }[e.key];
    if (ziel !== undefined) {
      e.preventDefault();
      const z = Math.max(0, Math.min(letzte, ziel));
      const zeile = zeileAn(z);
      zeile?.focus({ preventScroll: true });
      zeile?.scrollIntoView({ block: 'nearest' });
      if (e.shiftKey) { anker.current ??= gezeigt[i].file; waehle(z, false, true); }
      else if (!strgAn && !auswaehlen) waehle(z, false, false);
    } else if (e.key === ' ') { e.preventDefault(); waehle(i, true, e.shiftKey); }
    else if (e.key === 'Enter' && !strgAn && !auswaehlen) { e.preventDefault(); spielen(); }
  };
  tasten.current = (e) => {
    const strgAn = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    if (strgAn && e.key.toLowerCase() === 's') {
      // Alles, was hier noch offen ist: getippter Name, Folgen, dann die Reihenfolge und das Löschen (mit ihrer Frage).
      if (!e.repeat) void (async () => { await offeneDaten?.(); await offeneFolgen?.(); await stand.current?.speichern(); })().catch(() => undefined);
      return true;
    }
    if (e.key === 'Escape') {
      if (wahl) { merkeOben(); setWahl(null); return true; }
      if (!auswahl.length && !auswaehlen) return false;
      auswahlWeg();
      return true;
    }
    const ziel = e.target as Element | null;
    // Auch ohne Schritt: der Browser nähme sonst Getipptes in einem Feld zurück, das gar nicht mehr den Fokus hat.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z' && !wahl && !imTextfeld(ziel)) { void schritt(!e.shiftKey); return true; }
    // Eine Kachel im Regal daneben hat den Fokus: die Tasten gelten nicht den Titeln.
    if (wahl || imTextfeld(ziel) || ziel?.closest('.split-content')) return false;
    if (strgAn && e.key.toLowerCase() === 'a' && gezeigt.length) { alleWaehlen(); return true; }
    if (istEntf(e) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && auswahl.length) { vormerken(auswahl); return true; }
    return false;
  };
  // Ziehen zum Umsortieren, zusätzlich zu den Pfeilen: am Griff mit Maus oder Finger.
  // `linie`: vor welcher Zeile der Titel landet (gezeigt.length = ans Ende).
  const [zieht, setZieht] = useState<{ von: number; linie: number } | null>(null);
  const ziehStart = (i: number) => (e: PointerEvent) => {
    if (speichert !== null || e.button > 0) return;
    e.preventDefault();
    const griff = e.currentTarget as HTMLElement;
    const zeilen = [...(griff.closest('.list-group')?.querySelectorAll<HTMLElement>('.titel-zeile') ?? [])];
    const roller = griff.closest<HTMLElement>('.scroller');
    griff.setPointerCapture(e.pointerId);
    // Einer der gewählten Titel gezogen: alle gewählten kommen mit.
    const mit = gewaehlt.has(gezeigt[i].file) && auswahl.length > 1 ? auswahl : null;
    let linie = i;
    setZieht({ von: i, linie });
    const bewegt = (ev: PointerEvent) => {
      linie = zeilen.filter((z) => { const r = z.getBoundingClientRect(); return r.top + r.height / 2 < ev.clientY; }).length;
      setZieht({ von: i, linie });
      // Am Rand des Bereichs, der rollt: mitrollen.
      const b = roller?.getBoundingClientRect();
      if (roller && b) roller.scrollTop += ev.clientY < b.top + 40 ? -12 : ev.clientY > b.bottom - 40 ? 12 : 0;
    };
    const ende = (ok: boolean) => () => {
      griff.removeEventListener('pointermove', bewegt);
      griff.removeEventListener('pointerup', los);
      griff.removeEventListener('pointercancel', ab);
      setZieht(null);
      const nach = linie > i ? linie - 1 : linie;
      if (ok && mit) { if (linie !== i && linie !== i + 1) lege(mit, linie); }
      else if (ok && nach !== i) schiebe(i, nach);
    };
    const los = ende(true), ab = ende(false);
    griff.addEventListener('pointermove', bewegt);
    griff.addEventListener('pointerup', los);
    griff.addEventListener('pointercancel', ab);
  };
  const anStelle = async (i: number, r: TrackRow) => {
    let ziel = i + 1;
    const Feld = () => { const [v, setV] = useState(ziel); return <div class="list-group boxed"><SpinRow title="Neue Stelle" value={v} min={1} max={gezeigt.length} onChange={(x) => { setV(x); ziel = x; }} /></div>; };
    if (await frage({ titel: 'Verschieben', text: `„${r.title}“`, ja: 'Verschieben', extra: () => <Feld /> }, { karte: true }) && ziel - 1 !== i) schiebe(i, ziel - 1);
  };
  const umbenennen = async (r: TrackRow) => {
    let t = r.title;
    const Feld = () => { const [v, setV] = useState(t); return <div class="list-group boxed"><EntryRow title="Name des Titels" value={v} autoFocus onInput={(x) => { setV(x); t = x; }} /></div>; };
    if (!(await frage({ titel: 'Titel umbenennen', ja: 'Speichern', extra: () => <Feld /> }, { karte: true }))) return;
    const neuT = t.trim();
    if (neuT === r.title) return;
    const eintrag = (k?: { folders: Record<string, CatalogFolder> } | null) => k?.folders[name]?.tracks.find((x) => x.file.toLowerCase() === r.file.toLowerCase());
    const alt = eintrag(card.peek()?.catalog), altT = alt?.title, altAuto = alt?.titleAuto;
    const setze = (titel: string | undefined, auto?: boolean) => updateCatalog((k) => {
      const e = k.folders[name] ?? (k.folders[name] = emptyEntry(nr));
      const tr = eintrag(k);
      if (tr) { tr.title = titel; if (auto) tr.titleAuto = true; else delete tr.titleAuto; } else e.tracks.push({ file: r.file, title: titel });
    }, { touchFolders: [nr], key: karte }).then(() => true, (e) => { fehlerMeldung('Speichern hat nicht geklappt')(e); return false; });
    if (await setze(neuT || undefined)) merkeSchritt({ name: async (z) => {
      if (eintrag(card.peek()?.catalog)?.title !== (z ? neuT || undefined : altT)) return false;
      blickAuf.current = r.file;
      return z ? setze(altT, altAuto) : setze(neuT || undefined);
    } });
  };
  const zusammenfuegen = async () => {
    if (!wahl) return;
    const plan = planJoin(gezeigt, wahl);
    if (plan.problem) { meldung(plan.problem); return; }
    stoppe();
    const ohne = await zusammenfuegenDialog(nr, gezeigt, plan, title, artist, nummernKarten);
    if (ohne === undefined) return;
    setWahl(null);
    await speichereReihe(plan.order, { anzahl: plan.files.length, ohneUmwandeln: ohne, erster: plan.first });
  };

  // Die Liste spielt im nächsten Titel weiter, in der Reihenfolge, die sie zeigt.
  offeneListe = { nr, titel: gezeigt };
  const zeilenBis = useZeilenBis(nr, gezeigt.length, titelAuf.value?.nr === nr);
  useEffect(() => () => { if (offeneListe?.nr === nr) offeneListe = null; }, [nr]);
  const laden = (file: string) => ladeTitel(nr, file);
  const spielOpts = (r: TrackRow) => titelOpts(nr, r);
  useEffect(() => () => { vorherGross.value = null; }, [nr]);
  useEffect(() => {
    if (abStartSpielen.value !== nr || !gezeigt.length) return;
    abStartSpielen.value = null;
    const r = gezeigt[0];
    void spiele(spielKey(nr, r.file), laden(r.file), spielOpts(r));
  }, [abStartSpielen.value, nr, gezeigt.length]);
  useEffect(() => {
    const z = titelAuf.value;
    if (z?.nr !== nr || !gezeigt.length) return;
    titelAuf.value = null;
    const i = gezeigt.findIndex((r) => r.file.toLowerCase() === z.file.toLowerCase());
    if (i < 0) return;
    setGewaehlt(new Set([gezeigt[i].file]));
    anker.current = gezeigt[i].file;
    requestAnimationFrame(() => zeileAn(i)?.scrollIntoView({ block: 'center' }));
  }, [titelAuf.value, nr, gezeigt.length]);

  /** Das Menü einer Titelzeile (⋮ und Rechtsklick). */
  const titelMenue = (r: TrackRow, i: number): MenuItem[] => [
    { label: 'Umbenennen …', disabled: speichert !== null, onClick: () => void umbenennen(r) },
    ...(gezeigt.length > 1 ? [
      { label: 'Nach oben', disabled: i === 0 || speichert !== null, onClick: () => schiebe(i, i - 1) },
      { label: 'Nach unten', disabled: i === gezeigt.length - 1 || speichert !== null, onClick: () => schiebe(i, i + 1) },
      ...(gezeigt.length > 3 ? [{ label: 'An eine andere Stelle …', disabled: speichert !== null, onClick: () => void anStelle(i, r) }] : []),
    ] : []),
    { divider: true },
    { label: 'Titel-Infos bearbeiten …', disabled: speichert !== null, onClick: () => infos(r) },
    { label: 'Zuschneiden …', disabled: speichert !== null, onClick: () => mitGespeichertem([r.file], ([file], zeilen) => schnittDialog(nr, file, zeilen)) },
    { label: 'In anderen Ordner …', disabled: speichert !== null, onClick: () => inOrdner([r.file]) },
    ...(extra.joinTracks && gezeigt.length > 1 ? [{ label: 'Mit anderen zusammenfügen …', disabled: speichert !== null, onClick: () => mitGespeichertem([r.file], (l) => { merkeStelle(i); auswahlWeg(); setWahl(new Set(l)); }) }] : []),
    { divider: true },
    { label: 'Löschen', kuerzel: 'Entf', danger: true, disabled: speichert !== null, onClick: () => vormerken([r.file]) },
  ];
  /** Rechtsklick auf einen von mehreren gewählten Titeln: was die Leiste unten kann, für alle. */
  const auswahlMenue = (): MenuItem[] => [
    { label: 'Nach oben', disabled: !gehtNoch(-1), onClick: () => schiebeAuswahl(-1) },
    { label: 'Nach unten', disabled: !gehtNoch(1), onClick: () => schiebeAuswahl(1) },
    { divider: true },
    { label: 'In anderen Ordner …', onClick: () => inOrdner(auswahl) },
    { divider: true },
    { label: `${auswahl.length} Titel löschen`, kuerzel: 'Entf', danger: true, onClick: () => vormerken(auswahl) },
  ];
  /** Rechtsklick auf Zeile `i`: gehört sie zu mehreren gewählten, gilt das Menü für alle; sonst wählt er sie allein. */
  const zeilenKontext = (r: TrackRow, i: number) => (x: number, y: number, el: HTMLElement) => {
    if (speichert !== null) return;
    if (gewaehlt.has(r.file) && auswahl.length > 1) { zeigeKontextMenue(x, y, auswahlMenue(), el); return; }
    if (!auswaehlen) waehle(i, false, false);
    zeigeKontextMenue(x, y, titelMenue(r, i), el);
  };
  /** Langes Drücken: dieser Titel ist gewählt, ab jetzt wählt jedes Tippen. */
  const zeileLang = (r: TrackRow, i: number) => () => { if (speichert !== null || wahl || gezeigt.length < 2) return; if (!auswaehlen) merkeOben(); setAuswaehlen(true); if (!gewaehlt.has(r.file)) waehle(i, auswaehlen, false); };

  // Diese Zeile bekommt den Tab-Halt der Liste.
  const tabZeile = gezeigt.some((r) => r.file === anker.current) ? anker.current : gezeigt[0]?.file;

  const coverKnopf = (
    <button type="button" class="btn fach-cover" onClick={coverAuf} title={cover ? 'Cover ändern' : 'Cover hinzufügen'} aria-label={cover ? 'Cover ändern' : 'Cover hinzufügen'}>
      {cover ? <img src={cover} alt="" /> : <span class="leer" style={{ background: kantenFarbe(s), color: schriftAuf(kantenFarbe(s)) }}><Icon name="image" />{kompakt ? null : <span class="caption-heading">Cover hinzufügen</span>}</span>}
    </button>
  );
  const knoepfe = (
    <div class="fach-knoepfe">
      <Knopf pill onClick={() => zeigeKarteEinrichten(nr)}>Karte einrichten</Knopf>
      <Knopf pill onClick={() => stickerFuer(nr)}>Sticker drucken</Knopf>
    </div>
  );
  const art = entry?.kind ?? 'hoerspiel', wer = entry?.artist ?? artist ?? '';
  const daten = <Daten nr={nr} title={title} artist={wer} kind={art} speichere={speichere} speichereNamen={speichereDaten} eingeklappt={kompakt} />;
  // Mit Absicht leiser oder lauter gestellt: der Hinweis öffnet, wo man es eingestellt hat.
  const hinweisTon = !levelNote(offset) ? null : mp3 ? (
    <button type="button" class="btn btn-link p-0 stufe-hinweis" title={`${formatOffset(offset)} gegenüber den anderen Titeln`} onClick={() => darf() && tonDialog(nr, 'level', zeilen())}>{levelNote(offset)}</button>
  ) : <span title={`${formatOffset(offset)} gegenüber den anderen Titeln`}>{levelNote(offset)}</span>;

  // Mehrere Titel gewählt: was mit allen geht, in einer schmalen Leiste unten. Am Handy steht es in der Leiste zum
  // Speichern, wenn die schon da ist: zwei übereinander nähmen den halben Platz.
  const mitAuswahl = !wahl && speichert === null && (auswahl.length > 1 || (auswaehlen && auswahl.length > 0));
  const eineLeiste = mitAuswahl && geaendert && (schmal.value || flach.value);
  const auswahlInhalt = (
    <>
      <span class="heading flex-grow-1 min-w-0" aria-live="polite">{auswahl.length} Titel gewählt</span>
      <div class="d-flex gap-1 ms-auto">
        <Knopf art="flat" icon="arrow-up" label="Nach oben" disabled={!gehtNoch(-1)} onClick={() => schiebeAuswahl(-1)} />
        <Knopf art="flat" icon="arrow-down" label="Nach unten" disabled={!gehtNoch(1)} onClick={() => schiebeAuswahl(1)} />
        <Knopf art="flat" icon="folder-symlink" label="In anderen Ordner …" onClick={() => inOrdner(auswahl)} />
        <Knopf art="flat" class="text-danger-adw" onClick={() => vormerken(auswahl)}>Löschen</Knopf>
        <Knopf art="flat" icon="x-lg" label="Auswahl aufheben" onClick={auswahlWeg} />
      </div>
    </>
  );

  return (
    <>
      {kopf(items, kompakt ? { bild: coverKnopf, zahlen: [`Ordner ${name}`, plural(rows.length, 'Titel', 'Titel'), minuten(gesamt)].filter(Boolean).map((x) => fest(x!)).join(' · ') } : undefined)}
      <div class="scroller" ref={scroller}>
        <div class="px-3 pt-2 pb-4">
          {kompakt ? <>{knoepfe}{hinweisTon ? <p class="caption dim-label text-center mb-2">Ordner {hinweisTon}</p> : null}</> : <div class="fach-kopf">
            {coverKnopf}
            <div class="fach-zahlen">
              <span class="caption dim-label">
                {[plural(rows.length, 'Titel', 'Titel'), minuten(gesamt), formatBytes(f.totalBytes)].filter(Boolean).map(fest).join(' · ')}
                {hinweisTon ? <> · {hinweisTon}</> : null}
              </span>
              {/* Neben dem Cover statt darunter: die Titel fangen weiter oben an. Beide grau; lila ist
                  nur „Titel hinzufügen“. */}
              {knoepfe}
            </div>
          </div>}

          {wartet ? (
            <Callout tone="warning">
              <div class="d-flex flex-wrap gap-2 align-items-center">
                <span class="flex-grow-1">Änderung unterbrochen. Ein Teil der Dateien liegt im Hilfsordner.</span>
                <Knopf onClick={() => gesundheit()}>SD-Karte prüfen …</Knopf>
              </div>
            </Callout>
          ) : ohneNummer ? (
            <Callout tone="warning">
              <div class="d-flex flex-wrap gap-2 align-items-center">
                <b class="flex-grow-1">{issueTitle(ohneNummer)}</b>
                <Knopf onClick={() => darf() && gesundheit(ohneNummer)}>{ohneNummer.fixLabel}</Knopf>
              </div>
            </Callout>
          ) : aenderung || luecke ? (
            <Callout tone="warning">
              <div class="d-flex flex-wrap gap-2 align-items-center">
                <span class="flex-grow-1 min-w-0">
                  {/* Dieselben Wörter wie in „Noch zu tun“ (Kern: todo.ts). */}
                  <b>{aenderung ? TODO_TITLES.changed : issueTitle(luecke!)}</b><br />
                  {aenderung ? [folderChangeText(f, entry!), luecke ? issueTitle(luecke) : ''].filter(Boolean).join(' · ') : luecke?.detail}
                </span>
                {luecke ? <Knopf onClick={() => lueckenDialog(nr, rows, luecke, aenderung?.replaced)}>Lücken schließen</Knopf> : <Knopf onClick={() => void uebernehmen()}>Liste anpassen</Knopf>}
              </div>
            </Callout>
          ) : fremd ? (
            <Callout tone="warning">
              <div class="d-flex flex-wrap gap-2 align-items-center">
                <span class="flex-grow-1 min-w-0"><b>{TODO_TITLES.unknown}</b><br />Noch ohne Namen</span>
                <Knopf onClick={nameInLeiste}>Name eintragen</Knopf>
              </div>
            </Callout>
          ) : null}

          {kompakt ? (
            <Group class="fach-angaben">
              <ExpanderRow key={angabenAuf.value === nr ? 'auf' : 'zu'} offen={angabenAuf.value === nr} title="Angaben" subtitle={[wer, CONTENT_KINDS.find((k) => k.id === art)?.label].filter(Boolean).join(' · ')}>{daten}</ExpanderRow>
            </Group>
          ) : daten}

          {done && entry && rows.length && (rows.some((r) => r.untitled) || looksBrokenTitleCase(title)) && !geaendert && speichert === null ? <Nachschlagen name={name} title={title} artist={artist} rows={rows} /> : null}

          <Group
            title="Titel"
            class="titel-liste"
            // Titles for this folder, flat with a plus above the list. The same words as the purple button
            // above the shelf, both open the same dialog.
            suffix={auswaehlen ? (
              <div class="d-flex align-items-center gap-1 flex-none">
                <Knopf art="flat" onClick={() => (auswahl.length === gezeigt.length ? setGewaehlt(new Set()) : alleWaehlen())}>{auswahl.length === gezeigt.length ? 'Keine' : 'Alle'}</Knopf>
                <Knopf art="flat" onClick={() => { merkeOben(); auswahlWeg(); }}>Fertig</Knopf>
              </div>
            ) : <div class="d-flex align-items-center gap-1 flex-none">
              {/* Am Finger als Wort, mit der Maus als Symbol: dort gehen auch Strg- und Umschalt-Klick. */}
              {gezeigt.length > 1 && !wahl ? (tippen()
                ? <Knopf art="flat" onClick={() => { merkeOben(); setAuswaehlen(true); }}>Auswählen</Knopf>
                : <Knopf art="flat" icon="ui-checks" label="Mehrere auswählen" disabled={speichert !== null} onClick={() => { merkeOben(); setAuswaehlen(true); }} />) : null}
              {aufnehmen ? <Knopf art="flat" icon="record-circle" label="Aufnehmen" onClick={() => darf() && aufnahmeDialog(nr)} /> : null}<Knopf art="flat" icon="plus-lg" aria-label="Titel hinzufügen" onClick={titelDazu}>{kompakt || flach.value ? 'Hinzufügen' : 'Titel hinzufügen'}</Knopf>{gezeigt.length ? (
              <Menu label="Mehr zu den Titeln" items={[
                { label: 'Titel-Infos bearbeiten …', disabled: !!wahl || speichert !== null, onClick: () => infos() },
                ...(extra.joinTracks && gezeigt.length > 1 ? [{ label: 'Titel zusammenfügen …', disabled: !!wahl || speichert !== null, onClick: () => mitGespeichertem(auswahl.length > 1 ? auswahl : [], (l) => { merkeOben(); setWahl(new Set(l)); auswahlWeg(); }) }] : []),
              ]} />
            ) : null}</div>}
          >
            {!gezeigt.length && !f.unnumbered.length ? <Row title="Noch keine Titel" /> : null}
            {gezeigt.map((r, i) => {
              const k = spielKey(nr, r.file);
              const aktiv = hoeren.value?.key === k;
              const nummer = String(geaendert ? i + 1 : r.number).padStart(3, '0');
              const album = alben.get(r.file.toLowerCase());
              const etikett = neu.has(r.file.toLowerCase()) ? <span class="badge adw accent ms-1">neu</span> : getauscht.has(r.file.toLowerCase()) ? <span class="badge adw ms-1">ausgetauscht</span> : null;
              const unter = (
                <>
                  <span class="numeric tz-nr">{nummer}</span>{r.durationSec ? <span class="numeric tz-dauer"><span class="tz-punkt"> · </span>{zeit(r.durationSec)}</span> : null}{r.titleAuto || etikett || album ? <span class="tz-art">{r.titleAuto ? <><span class="tz-punkt"> · </span>automatisch erkannt</> : null}{album ? <><span class={r.titleAuto ? undefined : 'tz-punkt'}> · </span>{album}</> : null}{etikett}</span> : null}
                </>
              );
              if (wahl) {
                return <CheckRow key={r.file} title={r.title} subtitle={unter} checked={wahl.has(r.file)} onChange={(on) => { const n = new Set(wahl); if (on) n.add(r.file); else n.delete(r.file); setWahl(n); }} />;
              }
              const letzter = i === gezeigt.length - 1;
              if (i >= zeilenBis) return <Row key={r.file} class="titel-zeile titel-spaeter" title={r.title} subtitle={unter} />;
              return (
                <TitelZeile
                  key={r.file}
                  menue={zeilenKontext(r, i)}
                  beiLang={zeileLang(r, i)}
                  class={`titel-zeile${aktiv ? ' spielt' : ''}${r.title.length > 90 ? ' lang' : ''}${alben.size ? ' mit-album' : ''}${gewaehlt.has(r.file) ? ' titel-gewaehlt' : ''}${auswaehlen ? ' mit-kaestchen' : ''}${zieht && (zieht.von === i || (gewaehlt.has(r.file) && gewaehlt.has(gezeigt[zieht.von]?.file))) ? ' wird-gezogen' : ''}${zieht && zieht.linie === i && zieht.linie !== zieht.von && zieht.linie !== zieht.von + 1 ? ' zieh-linie-oben' : ''}${zieht && letzter && zieht.linie === gezeigt.length && zieht.von !== i ? ' zieh-linie-unten' : ''}`}
                  // Das Kästchen nimmt selbst keinen Klick an (fach.css): die ganze Zeile wählt, auch mit Umschalt.
                  prefix={auswaehlen ? <input class="form-check-input" type="checkbox" tabIndex={-1} aria-hidden="true" checked={gewaehlt.has(r.file)} /> : <SpielKnopf k={k} laden={laden(r.file)} opts={spielOpts(r)} name={r.title} />}
                  attrs={{
                    role: 'group',
                    title: r.title.length > 90 ? r.title : undefined,
                    'aria-label': `${nummer} ${r.title}${gewaehlt.has(r.file) ? ', gewählt' : ''}`,
                    // Ein Halt für Tab in der Liste, Pfeile gehen von Zeile zu Zeile.
                    tabIndex: r.file === tabZeile ? 0 : -1,
                    onKeyDown: zeilenTaste(i, () => { if (!spieltGerade(k)) void spiele(k, laden(r.file), spielOpts(r)); }) as any,
                    // Umschalt-Klick markierte sonst den Text der Zeilen.
                    onMouseDown: (e) => { if (e.shiftKey && !(e.target as Element).closest('button, input, a')) { e.preventDefault(); e.currentTarget.focus({ preventScroll: true, focusVisible: false } as FocusOptions); } },
                  }}
                  // Ein Klick wählt den Titel, mit Strg oder Umschalt mehrere.
                  onRowClick={(e) => { if (!(e.target as Element).closest('button, input, a, .zieh-griff')) waehle(i, auswaehlen || e.ctrlKey || e.metaKey, e.shiftKey); }}
                  // Doppelklick auf die Zeile spielt den Titel, wie der Knopf; läuft er schon, bleibt er laufen.
                  onDblClick={(e) => {
                    if (auswaehlen || e.ctrlKey || e.metaKey || e.shiftKey || (e.target as Element).closest('button, input, a, .zieh-griff, .spiel-regler')) return;
                    getSelection()?.removeAllRanges();
                    if (!spieltGerade(k)) void spiele(k, laden(r.file), spielOpts(r));
                  }}
                  title={<span title={r.title}>{r.title}</span>}
                  subtitle={
                    <>
                      {unter}
                      {aktiv && speichert === null && !geaendert ? (
                        <button type="button" class="btn btn-flat btn-sm px-2 mt-1" onClick={() => { const at = hoeren.value?.at ?? 0; if (!darf()) return; schnittDialog(nr, r.file, rows, at); }}>
                          <Icon name="scissors" /> Ab hier abschneiden
                        </button>
                      ) : null}
                    </>
                  }
                  suffix={auswaehlen ? undefined :
                    <>
                    {/* Mit der Maus nur der Griff: hoch und runter stehen im Menü und in der Leiste, der Name braucht den Platz. */}
                    {gezeigt.length > 1 ? (
                      <span class="zeilen-pfeile">
                        <span class="zieh-griff" role="presentation" title="Zum Verschieben ziehen" onPointerDown={ziehStart(i)}><Icon name="grip-vertical" /></span>
                        {tippen() ? <>
                          <Knopf art="flat" icon="arrow-up" label="Nach oben" disabled={i === 0 || speichert !== null} onClick={() => schiebe(i, i - 1, 'hoch')} />
                          <Knopf art="flat" icon="arrow-down" label="Nach unten" disabled={letzter || speichert !== null} onClick={() => schiebe(i, i + 1, 'runter')} />
                        </> : null}
                      </span>
                    ) : null}
                    <Menu label={`Mehr zu „${r.title}“`} items={titelMenue(r, i)} />
                    </>
                  }
                />
              );
            })}
            {f.unnumbered.map((e) => <Row key={`ohne-${e.name}`} class="titel-ohne-nummer" icon="question-circle" title={e.name} subtitle="ohne Nummer" />)}
            {aenderung?.missing.map((t) => (
              <Row key={`fehlt-${t.file}`} class="titel-fehlt" icon="x-circle" iconTone="danger" title={t.title || t.file} subtitle={`${t.file} · fehlt`} />
            ))}
          </Group>

          <SoSpielt nr={nr} entry={entry} rows={rows} speichere={speichere} />

          {extra.episodePlanner || new Set(entry?.tracks.map((t) => t.episode).filter(Boolean)).size > 1 ? <Folgen nr={nr} rows={rows} entry={entry} /> : null}

          {mp3 ? (
            <Group title="Ton">
              <Row title="Lautstärke anpassen" subtitle={levelNote(offset) ? `Ordner ist ${levelNote(offset)}` : undefined} chevron onClick={() => darf() && tonDialog(nr, 'level', zeilen())} />
              <Row title="Kleiner machen" subtitle={vorherGross.value?.nr === nr ? `${fest(formatBytes(f.totalBytes))} · vorher ${fest(formatBytes(vorherGross.value.bytes))}` : fest(formatBytes(f.totalBytes))} chevron onClick={() => darf() && tonDialog(nr, 'shrink', zeilen())} />
            </Group>
          ) : null}

          {entry?.origins?.length ? <Herkunft origins={entry.origins} /> : null}
        </div>
      </div>
      {mitAuswahl && !eineLeiste ? <div class="fach-leiste auswahl-leiste" role="region" aria-label="Gewählte Titel">{auswahlInhalt}</div> : null}
      {/* A fixed bar at the bottom while a change waits, as in fach.ts of the GTK app: seen at title 80 too. */}
      {speichert !== null ? (
        <div class="fach-leiste" role="region" aria-label="Speichern">
          <div class="d-flex flex-column gap-2 flex-grow-1 min-w-0"><span>Neue Reihenfolge wird gespeichert … {verpackt() ? 'Dudelino nicht schließen.' : 'SD-Karte nicht herausziehen.'}</span><Progress wert={speichert} label="Speichern" /></div>
        </div>
      ) : geaendert ? (
        <div class="fach-leiste" role="region" aria-label="Nicht gespeichert">
          {eineLeiste ? <div class="auswahl-leiste d-flex align-items-center gap-2 flex-grow-1 min-w-0" role="group" aria-label="Gewählte Titel">{auswahlInhalt}</div> : null}
          {eineLeiste && !weg.length ? null : <div class="flex-grow-1 min-w-0"><div class="heading">{leisteText}</div>{weg.length ? <div class="caption dim-label">{wegHinweis()}</div> : null}</div>}
          <div class="d-flex gap-2 ms-auto"><Knopf art="flat" icon="arrow-counterclockwise" label={`Rückgängig (${strgName}+Z)`} onClick={() => void schritt(true)} /><Knopf onClick={() => aendereReihe(null)}>Verwerfen</Knopf>{weg.length ? <Knopf art="destructive" onClick={() => void fragUndSpeichere(true)}>{wegKnopf()}</Knopf> : <Knopf art="suggested" onClick={() => void fragUndSpeichere()}>Speichern</Knopf>}</div>
        </div>
      ) : wahl ? (
        <div class="fach-leiste" role="region" aria-label="Zusammenfügen">
          <span class="heading flex-grow-1 min-w-0">Titel zum Zusammenfügen wählen{wahl.size ? ` (${wahl.size} gewählt)` : ''}</span>
          <div class="d-flex gap-2 ms-auto"><Knopf onClick={() => { merkeOben(); setWahl(null); }}>Abbrechen</Knopf><Knopf art="suggested" disabled={wahl.size < 2} onClick={() => void zusammenfuegen()}>Zusammenfügen …</Knopf></div>
        </div>
      ) : null}
    </>
  );
}

/** Der Interpret, der vor den Titeln steht und im Ordner noch fehlt. */
function nochOhne(entry: CatalogFolder | undefined, rows: TrackRow[]): string | undefined {
  const wer = entry?.artist ? undefined : artistInFront(rows);
  return wer && wer !== entry?.title ? wer : undefined;
}

/**
 * Name, Interpret und was drin ist. Speichert beim Verlassen des Felds, mit Enter oder dem Haken, und wenn das Fach
 * zugeht (Zurück, Escape, anderes Fach): in schmalen Fenstern liegt das Regal gesperrt darunter, dann kommt kein focusout.
 */
function Daten({ nr, title, artist, kind, speichere, speichereNamen, eingeklappt }: { /** in der Zeile „Angaben“, ohne eigene Gruppe */ eingeklappt?: boolean; speichereNamen: (title: string, artist: string) => Promise<unknown>; nr: number; title: string; artist: string; kind: string; speichere: (m: (e: CatalogFolder) => void) => Promise<unknown> }) {
  const [t, setT] = useState(title);
  const [w, setW] = useState(artist);
  const name = folderName(nr);
  const gesichert = useRef(`${title}|${artist}`);
  // Saved or changed elsewhere (name search, "Name ändern"): the fields follow. No new key for the group, which would
  // take the focus out of the field after Enter.
  const vorher = useRef({ title, artist });
  useLayoutEffect(() => {
    if (vorher.current.title !== title) setT(title);
    if (vorher.current.artist !== artist) setW(artist);
    vorher.current = { title, artist };
    gesichert.current = `${title}|${artist}`;
  }, [title, artist]);
  const schreibt = useRef<Promise<unknown>>(Promise.resolve());
  const sichern = async (roh = { t, w }) => {
    const nt = roh.t.trim() || `Ordner ${name}`;
    const nw = roh.w.trim();
    // Schon unterwegs (focusout kurz davor): auf dasselbe Speichern warten, nicht noch einmal schreiben.
    if ((nt === title && nw === artist) || gesichert.current === `${nt}|${nw}`) { await schreibt.current; return; }
    gesichert.current = `${nt}|${nw}`;
    await (schreibt.current = speichereNamen(nt, nw));
  };
  const sichernJetzt = useRef(sichern);
  sichernJetzt.current = sichern;
  // Getippt, aber noch nicht gespeichert (wie die erste Zeile von sichern()).
  const offen = useRef<() => boolean>(() => false);
  offen.current = () => { const nt = t.trim() || `Ordner ${name}`, nw = w.trim(); return !(nt === title && nw === artist) && gesichert.current !== `${nt}|${nw}`; };
  useEffect(() => {
    const f = () => sichernJetzt.current();
    offeneDaten = f;
    // Neu laden oder Seite schließen mit getipptem Namen: jetzt speichern, und der Browser fragt kurz nach, damit das
    // Schreiben auf die SD-Karte fertig wird, bevor die Seite geht.
    const vorDemGehen = (e: BeforeUnloadEvent) => {
      if (!offen.current() || card.peek()?.status !== 'ready') return;
      void f();
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', vorDemGehen);
    return () => {
      window.removeEventListener('beforeunload', vorDemGehen);
      if (offeneDaten === f) offeneDaten = null;
      if (card.peek()?.status === 'ready') void f();
    };
  }, []);
  // Escape beendet nur die Eingabe: alter Text zurück, nichts davon speichern, das Feld verliert den Fokus. Das Fach
  // bleibt offen, erst das nächste Escape schließt es (wie die Linux-App).
  const kasten = useRef<HTMLDivElement>(null);
  const abbruch = useRef(false);
  const taste = (e: KeyboardEvent) => {
    const feld = e.target;
    if (e.key !== 'Escape' || e.isComposing || !(feld instanceof HTMLInputElement)) return;
    e.preventDefault();
    e.stopPropagation();
    const beimNamen = kasten.current?.querySelector('input') === feld;
    const bleibt = beimNamen ? { t: title, w } : { t, w: artist };
    if (beimNamen) setT(title); else setW(artist);
    abbruch.current = true;
    const knopf = kasten.current?.closest('.scroller')?.querySelector<HTMLElement>('.fach-knoepfe .btn');
    if (knopf) knopf.focus({ preventScroll: true }); else feld.blur();
    abbruch.current = false;
    // Das andere Feld: was dort getippt war, gilt wie beim Verlassen.
    void sichern(bleibt);
  };
  const haken = (an: boolean) => (an ? <Knopf art="flat" icon="check-lg" label="Speichern" tabIndex={-1} onClick={() => void sichern()} /> : null);
  const zeilen = (
    <>
        <EntryRow title="Name" value={t} onInput={setT} onEnter={() => void sichern()} suffix={haken(t.trim() !== title && !!t.trim())} />
        <EntryRow title="Interpret oder Autor" value={w} onInput={setW} onEnter={() => void sichern()} suffix={haken(w.trim() !== artist)} />
        <ComboRow title="Was ist drin?" value={kind} options={CONTENT_KINDS.map((k) => ({ value: k.id as string, label: k.label }))} onChange={(k) => { if (k !== kind) void speichere((e) => { e.kind = k as any; }); }} />
    </>
  );
  return (
    <div ref={kasten} class={eingeklappt ? 'list-group list-group-flush' : 'fach-daten'} onKeyDown={taste} onFocusOut={() => { if (!abbruch.current) void sichern(); }}>
      {eingeklappt ? zeilen : <Group>{zeilen}</Group>}
    </div>
  );
}

/** „So spielt die Karte“: die Art und was sie braucht. */
function SoSpielt({ nr, entry, rows, speichere }: { nr: number; entry: CatalogFolder | undefined; rows: TrackRow[]; speichere: (m: (e: CatalogFolder) => void) => Promise<unknown> }) {
  const c = card.value!;
  const kv: FolderCard = entry?.card ?? { mode: CONTENT_KINDS.find((k) => k.id === (entry?.kind ?? 'hoerspiel'))?.defaultMode ?? 5 };
  const m = modeByCode(kv.mode);
  const arten = modesFor(profile.value, { advanced: settings.value.advancedModes || !!m?.advanced });
  const nummern = rows.map((r) => r.number), max = Math.max(1, ...nummern);
  const setze = (v: FolderCard) => { if (!keepsFolderCard(entry, v)) void speichere((e) => applyFolderCard(e, v)); };
  const titelWahl = (n: number) => { const t = rows.find((r) => r.number === n)?.title; return { value: n, label: t && t !== `Titel ${n}` ? `${n} · ${t}` : `Titel ${n}` }; };
  const mitTiteln = useMemo(() => new Set(c.scan?.folders.filter((x) => x.tracks.length).map((x) => x.number)), [c.scan]);
  const reihe = foldersInRowAfter(nr, mitTiteln);
  const gesp = kv.special2 ?? 0;
  const ordnerWahl = gesp > reihe ? [...zahlen(1, reihe), gesp] : zahlen(1, reihe);
  return (
    <Group title="So spielt die Karte" desc="Gilt für neu eingerichtete Karten.">
      <ComboRow title="Art" subtitle={m?.tagline} value={kv.mode} options={arten.map((a) => ({ value: a.code, label: modeName(a.code) }))} onChange={(code) => { if (code !== kv.mode) setze(standardFuer(code, nummern)); }} />
      {m?.params === 'track' ? <ComboRow title="Welcher Titel?" value={kv.special ?? 1} options={trackChoices(nummern, kv.special).map(titelWahl)} onChange={(n) => setze({ ...kv, special: n })} /> : null}
      {m?.params === 'range' ? (
        <>
          <ComboRow title="Von Titel" value={kv.special ?? 1} options={trackChoices(nummern, kv.special, kv.special2).map(titelWahl)} onChange={(n) => setze({ ...kv, special: n, special2: Math.max(n, kv.special2 ?? n) })} />
          <ComboRow title="Bis Titel" value={kv.special2 ?? max} options={trackChoices(nummern, kv.special, kv.special2).filter((n) => n >= (kv.special ?? 1) || n === kv.special2).map(titelWahl)} onChange={(n) => setze({ ...kv, special2: n })} />
        </>
      ) : null}
      {m?.params === 'folderRangeTracks' ? <ComboRow title="Titel pro Auflegen" value={(kv.special ?? 0) + 1} options={zahlen(1, 30).map((n) => ({ value: n, label: String(n) }))} onChange={(n) => setze({ ...kv, special: n - 1 })} /> : null}
      {(m?.params === 'folderRange' || m?.params === 'folderRangeTracks') && profile.value === 'tng' && ordnerWahl.length ? (
        // The same row as in „Karte einrichten“.
        <ComboRow title="Überraschungsnummer" subtitle={gesp ? 'Bei jedem Auflegen eine zufällige Nummer, eine angefangene erst zu Ende.' : undefined} value={gesp} options={[{ value: 0, label: 'Nein, nur diese Nummer' }, ...ordnerWahl.map((n) => ({ value: n, label: `Zufällig eine von ${nr2(nr)} bis ${nr2(nr + n)}${n > reihe ? ' (fehlen)' : ''}` }))]} onChange={(n) => setze({ ...kv, special2: n })} />
      ) : null}
      {m?.params === 'quiz' ? <ComboRow title="Art des Quiz" value={Math.max(0, QUIZ_VARIANTS.findIndex((q) => q.special === kv.special && q.special2 === kv.special2))} options={QUIZ_VARIANTS.map((q, i) => ({ value: i, label: q.label }))} onChange={(i) => setze({ ...kv, special: QUIZ_VARIANTS[i].special, special2: QUIZ_VARIANTS[i].special2 })} /> : null}
      {m?.requires ? (
        <Row icon="info-circle" title={m.requires === 'quiz' || m.requires === 'memory' ? 'Braucht die Firmware „5 Tasten mit allen Extras“' : 'Braucht eine selbst gebaute Firmware'} subtitle="Werkstatt › Firmware aufspielen" chevron onClick={() => void nachladen(() => import('./firmware')).then((m) => m?.firmwareAufspielen())} />
      ) : null}
    </Group>
  );
}

// ====================================================================== Folgen

/** Die Folgen, wie sie der Katalog kennt. */
function gemerkteFolgen(rows: readonly TrackRow[], entry: CatalogFolder | undefined, alben?: Map<string, string>): EpisodeTrack[] {
  const byFile = new Map((entry?.tracks ?? []).map((t) => [t.file.toLowerCase(), t]));
  const herkunft = new Map((entry?.origins ?? []).map((o) => [o.id, o.title]));
  return rows.map((r) => {
    const t = byFile.get(r.file.toLowerCase());
    return { number: r.number, episode: alben ? undefined : t?.episode, origin: t?.origin ? herkunft.get(t.origin) : undefined, album: alben?.get(r.file.toLowerCase()) };
  });
}

/** „Folgen in diesem Ordner“: welche Titel zu welcher Folge gehören, je eine Karte „von … bis …“. */
function Folgen({ nr, rows, entry }: { nr: number; rows: TrackRow[]; entry: CatalogFolder | undefined }) {
  const karte = useKey();
  const name = folderName(nr);
  const title = entry?.title ?? `Ordner ${name}`;
  const gespeichert = useMemo(() => detectEpisodes(gemerkteFolgen(rows, entry), title), [rows, entry, title]);
  const [entwurf, setRoh] = useState<Episode[]>(gespeichert);
  // Was hier bearbeitet wird, bleibt; sonst zeigt die Liste gleich, was auf der Karte und im Katalog steht.
  const angefasst = useRef(false);
  const setEntwurf = (e: Episode[]) => { angefasst.current = true; setRoh(e); };
  const geaendert = angefasst.current && !sameEpisodes(entwurf, gespeichert);
  const key = JSON.stringify(gespeichert);
  useEffect(() => { if (!angefasst.current) setRoh(gespeichert); }, [key]);
  const [liest, setLiest] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const arten = episodeModesFor(profile.value);
  const [art, setArt] = useState(() => episodeModeFor(entry?.card?.mode ?? 5));
  const letzter = rows.length ? Math.max(...rows.map((r) => r.number)) : 0;
  const platz = folderRoom(letzter);
  const probleme = episodeProblems(entwurf);
  const karten = episodeCards(nr, entwurf, art);
  const frisch = newCards(extras.value, karten);
  const gelistet = extras.value.filter((x) => x.folder === nr && karten.some((k) => sameCard(k.data, x)));
  const titelBei = (n: number) => rows.find((r) => r.number === n)?.title;

  const erkennen = async () => {
    const root = card.value?.volume.root;
    if (!root) return;
    setLiest(0);
    try {
      const dir = await root.dir(name);
      const tags = await readFolderTags(dir, rows.map((r) => r.file), { onProgress: (d: number) => setLiest(d / Math.max(1, rows.length)) });
      const alben = new Map([...tags].flatMap(([file, t]) => (t.album?.trim() ? [[file.toLowerCase(), t.album.trim()] as const] : [])));
      if (!alben.size) { meldung('In den Titel-Infos steht kein Album'); return; }
      const gefunden = detectEpisodes(gemerkteFolgen(rows, entry, alben), title);
      setEntwurf(gefunden);
      meldung(`${plural(gefunden.length, 'Folge', 'Folgen')} erkannt, noch nicht gespeichert`);
    } catch (e) { meldeFehler(`Die Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`); } finally { setLiest(null); }
  };
  const sichern = async (): Promise<boolean> => {
    const labels = episodeLabels(entwurf, rows.map((r) => r.number));
    try {
      await updateCatalog((k) => {
        const e = k.folders[name] ?? (k.folders[name] = emptyEntry(nr));
        for (const r of rows) {
          let t = e.tracks.find((x) => x.file.toLowerCase() === r.file.toLowerCase());
          if (!t) e.tracks.push((t = { file: r.file, title: r.title, durationSec: r.durationSec }));
          const l = labels.get(r.number);
          if (l) t.episode = l; else delete t.episode;
        }
        e.updatedAt = Date.now();
      }, { touchFolders: entry ? [] : [nr], key: karte });
      angefasst.current = false;
      setRoh(entwurf.map((e) => ({ ...e, title: e.title.trim().replace(/\s+/g, ' ') })));
      return true;
    } catch (e) { fehlerMeldung('Speichern hat nicht geklappt')(e); return false; }
  };
  const jetztSichern = useRef<() => Promise<unknown>>(async () => undefined);
  jetztSichern.current = async () => { if (geaendert && !probleme.length && (await sichern())) meldung('Folgen gespeichert'); };
  useEffect(() => {
    const f = () => jetztSichern.current();
    offeneFolgen = f;
    return () => { if (offeneFolgen === f) offeneFolgen = null; };
  }, []);
  const kartenDazu = async () => {
    setBusy(true);
    try {
      if (geaendert && !(await sichern())) return;
      await addExtraCards(frisch, karte);
      meldung(karten.length > frisch.length ? partialDuplicateNote(karten.length - frisch.length) : frisch.length === 1 ? 'Eine Karte steht jetzt in der Liste' : `${frisch.length} Karten stehen jetzt in der Liste`);
    } catch (e) { meldeFehler(`Die Karten ließen sich nicht hinzufügen: ${fehlerText(e)}`); } finally { setBusy(false); }
  };
  const oeffne = (wo: 'karte' | 'sticker') => {
    const karten = gelistet.map((x) => x.id);
    revealPicked.value = wo === 'karte';
    if (wo === 'sticker') { stickerFuer([], karten); return; }
    selection.value = new Set();
    extraSelection.value = new Set(karten);
    popZu();
    void nachladen(() => import('./karte')).then((m) => m?.karteFuerAuswahl());
  };

  return (
    <>
      <Group
        title="Folgen in diesem Ordner"
        desc={`${plural(entwurf.length, 'Folge', 'Folgen')} · ${platz.total} von ${MAX_TRACKS} Titeln belegt`}
        suffix={<Knopf art="flat" busy={liest !== null} disabled={!rows.length} onClick={() => void erkennen()}>Erkennen</Knopf>}
      >
        {entwurf.map((e, i) => {
          const vorher = entwurf[i - 1];
          const bei = splitPoint(e);
          const erster = titelBei(e.first);
          return (
            <EntryRow
              key={`${i}:${e.first}`}
              title={`${i + 1}. ${rangeName(e.first, e.last)}${erster ? ` · „${erster}“` : ''}`}
              value={e.title}
              placeholder="Name der Folge"
              onInput={(v) => setEntwurf(renameEpisode(entwurf, i, v))}
              suffix={
                <Menu label={`Mehr zu Folge ${i + 1}`} items={[
                  { label: bei ? `Bei Titel ${bei} teilen` : 'Teilen', disabled: !bei, onClick: () => bei && setEntwurf(splitEpisode(entwurf, i, bei)) },
                  { label: 'Mit der Folge davor zusammenlegen', disabled: !vorher, onClick: () => setEntwurf(mergeWithPrevious(entwurf, i)) },
                  { divider: true },
                  { label: 'Einen Titel früher anfangen', disabled: !vorher || e.first - 1 <= vorher.first, onClick: () => setEntwurf(moveStart(entwurf, i, e.first - 1)) },
                  { label: 'Einen Titel später anfangen', disabled: !vorher || e.first + 1 > e.last, onClick: () => setEntwurf(moveStart(entwurf, i, e.first + 1)) },
                ]} />
              }
            />
          );
        })}
        {!rows.length ? <Row title="Noch keine Titel" /> : null}
        {rows.length ? <ComboRow title="Karten spielen als" subtitle={modeByCode(art)?.goodFor} value={art} options={arten.map((a) => ({ value: a.code, label: a.name }))} onChange={setArt} /> : null}
      </Group>
      {liest !== null ? <div class="mb-3"><Progress wert={liest} label="Titel-Infos lesen" /></div> : null}
      {platz.state === 'over' ? <Callout tone="danger">Mehr als {MAX_TRACKS} Titel: Die Box spielt nur die ersten {MAX_TRACKS}.</Callout> : platz.state === 'full' ? <Callout tone="warning">Ordner voll.</Callout> : platz.state === 'near' ? <Callout tone="warning">Noch Platz für {plural(platz.free, 'Titel', 'Titel')}.</Callout> : null}
      {probleme.length ? <Callout tone="danger">{probleme.map((p) => <div key={p}>{p}</div>)}</Callout> : null}
      {rows.length ? (
        <div class="d-flex flex-wrap gap-2 mb-4">
          {geaendert ? (
            <>
              <Knopf disabled={!!probleme.length} onClick={() => void sichern().then((ok) => ok && meldung('Folgen gespeichert'))}>Folgen speichern</Knopf>
              <Knopf art="flat" onClick={() => { angefasst.current = false; setRoh(gespeichert); }}>Verwerfen</Knopf>
            </>
          ) : null}
          <Knopf busy={busy} disabled={!!probleme.length || !frisch.length} onClick={() => void kartenDazu()}>{frisch.length ? `Karten für alle Folgen (${frisch.length})` : 'Alle Karten stehen in der Liste'}</Knopf>
          {gelistet.length ? <><Knopf onClick={() => oeffne('karte')}>Karten einrichten</Knopf><Knopf onClick={() => oeffne('sticker')}>Sticker drucken</Knopf></> : null}
        </div>
      ) : null}
    </>
  );
}

// ====================================================================== Herkunft und Lizenz

/** Ein Dateiname aus dem Namen der Box: ohne Zeichen, die Dateisysteme ablehnen. */
const sichererName = (n: string) => n.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Box';
const oeffneLink = (href: string) => void plat().openExternal(href).catch((e) => meldeFehler(`Der Link ließ sich nicht öffnen: ${fehlerText(e)}`));

/** „Herkunft und Lizenz“: woher Titel aus „Entdecken“ kommen und unter welchen Bedingungen. */
function Herkunft({ origins }: { origins: FolderOrigin[] }) {
  // Manche Dateien kamen unverändert (ohne Angaben darin), manche mit den Angaben in der Datei.
  const gemischt = origins.some((o) => o.changes.includes('tags')) && origins.some((o) => !o.changes.includes('tags'));
  const speichern = async () => {
    const s = card.value;
    if (!s?.catalog) return;
    const box = s.catalog.name ?? s.volume.label;
    const text = sourcesListText(s.catalog, box, Date.now());
    try {
      if (await plat().files.save(`Quellen ${sichererName(box)}.txt`, new Blob([text], { type: 'text/plain;charset=utf-8' }))) meldung('Quellenliste gespeichert');
    } catch (e) { fehlerMeldung('Speichern hat nicht geklappt')(e); }
  };
  return (
    <Group title="Herkunft und Lizenz" desc={originsIntro(origins)}>
      {origins.map((o) => (
        <Row
          key={o.id}
          title={`„${o.title}“${o.series ? ` – ${o.series}` : ''}`}
          subtitle={
            <>
              <span class="d-block">{o.credit}</span>
              <span class="d-block">
                {o.licence.url ? <button type="button" class="btn btn-link p-0 herkunft-link" onClick={() => oeffneLink(o.licence.url!)}>{o.licence.label}</button> : o.licence.label}
                {` · Geladen am ${formatDay(o.retrievedAt)}`}
              </span>
              {privateOnly(o.licence) ? <span class="d-block">Nur für den privaten Gebrauch in der Familie, nicht zum öffentlichen Abspielen (zum Beispiel in der Kita).</span> : null}
              {gemischt && !o.changes.includes('tags') ? <span class="d-block">Unverändert auf der SD-Karte, ohne diese Angaben in der Datei.</span> : null}
            </>
          }
          suffix={<Knopf art="flat" icon="box-arrow-up-right" label="Zur Seite des Anbieters" onClick={() => oeffneLink(o.pageUrl)} />}
        />
      ))}
      <Row icon="file-earmark-text" title="Quellenliste speichern" subtitle="Alle Angaben dieser SD-Karte als Textdatei" onClick={() => void speichern()} />
    </Group>
  );
}

// ====================================================================== Fotos

/** Ein Dialog des Fachs direkt geöffnet: dlg:cover.9, dlg:nummer, dlg:lautstaerke, dlg:kleiner, dlg:ansagen, dlg:infos,
 *  dlg:schnitt, dlg:aufnehmen, dlg:loeschen, dlg:packen, dlg:name, dlg:luecken.7. */
fotoModus('dlg', async (arg) => {
  const [akt, n] = arg.split('.');
  const nr = Number(n || 9);
  zeigeFach(nr);
  const c = card.value;
  const s = regalVon(c).find((x) => x.number === nr);
  const f = c?.scan?.folders.find((x) => x.number === nr);
  if (!c || !s || !f) return;
  const entry = c.catalog?.folders[folderName(nr)];
  const rows = rowsWithTags(f, entry, new Map());
  await new Promise((r) => setTimeout(r, 300));
  const q = [entry?.title, entry?.artist].filter(Boolean).join(' ') || s.title;
  switch (akt) {
    case 'cover': return void coverDialog(nr, q);
    case 'nummer': return nummerDialog(nr);
    case 'verschieben': return verschiebeDialog(nr, rows.slice(0, Number(arg.split('.')[2] || 2)).map((r) => r.file), rows);
    case 'namen': return namenDialog(nr, cleanTitles(rows, entry?.artist), nochOhne(entry, rows));
    case 'lautstaerke': return tonDialog(nr, 'level', rows);
    case 'kleiner': return tonDialog(nr, 'shrink', rows);
    case 'ansagen': return ansageDialog(nr, 'add', rows);
    case 'infos': return infoDialog(nr, rows[0]?.file, rows);
    case 'schnitt': return schnittDialog(nr, rows[0]?.file, rows);
    case 'aufnehmen': return aufnahmeDialog(nr);
    case 'loeschen': return void ordnerLoeschen(s);
    case 'packen': return reihePacken(regalVon(c), { nr });
    case 'name': return void nameAendern(s);
    case 'luecken': { const i = c.report?.issues.find((x) => x.id === `gap:${folderName(nr)}`); if (i) lueckenDialog(nr, rows, i); return; }
    case 'menue': return (document.querySelector('[aria-label="Mehr für diesen Ordner"]') as HTMLElement)?.click();
  }
});
/** Das Fach mit allen Extras (Zusammenfügen, Folgen, Titelansagen), wie es ein Bastler sieht. */
fotoModus('fachextras', (a) => {
  settings.value = { ...settings.value, joinTracks: true, episodePlanner: true, announceTitles: true, recordAudio: true };
  zeigeFach(Number(a || 9));
});
/** Ein Fach mit Titeln aus „Entdecken“ (herkunft:9): die erfundene Karte bekommt zwei Herkünfte, eine nur privat. */
fotoModus('herkunft', async (a) => {
  const nr = Number(a || 9);
  await updateCatalog((k) => {
    const e = k.folders[folderName(nr)];
    if (!e?.tracks.length) return;
    const jetzt = Date.now();
    e.origins = [
      { id: 'o1', entry: 'beispiel', item: '1', title: 'Der kleine Igel', series: 'Gute-Nacht-Geschichten', publisher: 'Beispielverlag', pageUrl: 'https://example.org/igel', licence: { kind: 'cc', label: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/deed.de' }, credit: 'Der kleine Igel. Gelesen von Anna Beispiel. Beispielverlag, CC BY 4.0.', changes: ['converted', 'tags'], retrievedAt: jetzt },
      { id: 'o2', entry: 'beispiel', item: '2', title: 'Das Schlaflied', publisher: 'Beispielradio', pageUrl: 'https://example.org/schlaflied', licence: { kind: 'private-use', label: 'Nur privat' }, credit: 'Das Schlaflied. Beispielradio.', changes: [], retrievedAt: jetzt },
    ];
    e.tracks.forEach((t, i) => { t.origin = i % 2 ? 'o2' : 'o1'; });
  });
  zeigeFach(nr);
  await new Promise((r) => setTimeout(r, 300));
  document.querySelector('.split-sidebar .scroller')?.scrollTo(0, 1e5);
});
/** Ein Ordner, mit Absicht leiser gestellt (leiser:9): der Hinweis oben öffnet „Lautstärke anpassen“. */
fotoModus('leiser', async (a) => {
  const nr = Number(a || 9);
  await updateCatalog((k) => { const e = k.folders[folderName(nr)]; if (e) e.levelOffsetDb = -6; });
  zeigeFach(nr);
});
