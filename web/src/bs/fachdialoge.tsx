// Die Dialoge eines Fachs, wie fachdialoge.ts der Linux-App und die Dialoge: Cover (CoverDialog/CoverSearch),
// Nummer ändern oder tauschen (RenumberDialog), Lautstärke und Kleiner machen (SoundDialog), Titelansagen
// (AnnounceDialog), Titel-Infos (TagsDialog), Zuschneiden mit Stücken aus der Mitte (TrimDialog), Aufnehmen
// (RecordDialog), Titel zusammenfügen (JoinDialog), Lücken schließen und eine Reihe in einen Ordner packen
// (PackSeries). Dazu der Spieler zum Anhören (<audio> im Browser).
// Die Arbeit machen dieselben Teile und der Linux-App, hier ist nur die Oberfläche neu.
import './fach.css';
import { effect, signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, openCardKey, plat, platform, profile, rescan, runRepair, settings, updateCatalog, renumberCover, swapCover, selection, coverUrlFor, workOnCard } from '../../../src/app/state';
import { isCard, isCardGone, readingAgain, type CardKey } from '../../../src/app/cardkey';
import { setCoversAnywhere } from '../../../src/app/waiting';
import { speichereCover } from './coverspeichern';
import { writeGuard } from '../../../src/app/writeguard';
import { canChangeCard } from '../../../src/app/pending';
import { formatBytes, formatDuration, plural } from '../../../src/app/format';
import { normalizeCover } from '../../../src/ui/image';
import { extensionOf, mimeTypeOf, readTrackInfo } from '../../../src/core/library/tags';
import { LinkError, linkIn, pictureFromLink, type LinkFetch } from '../../../src/core/covers/fromLink';
import { searchCovers, downloadCoverImage, keepShownOrder, type CoverCandidate } from '../../../src/core/stickers/coversearch';
import { isAbortError } from '../../../src/core/stickers/image';
import { cleanLevelOffset, folderFingerprint, moveExtraCards, rangeCardsTouching, type ShelfItem } from '../../../src/core/tonuino/catalog';
import type { Issue } from '../../../src/core/tonuino/health';
import { checkRenumbered, checkSwapped, planFix, planRenumberFolder, planSwapFolders, renumberTargets, swapTargets, planReorder } from '../../../src/core/tonuino/repair';
import { folderName, isOutOfOrder, MAX_TRACKS } from '../../../src/core/tonuino/sd';
import { moveTargets, newMoveTarget, planMove } from '../../../src/core/tonuino/movetracks';
import { kartenNeu } from './kartenneu';
import type { CleanTitle } from '../../../src/core/library/cleantitles';
import { moveOnCard } from '../../../src/features/box/moveRun';
import { planPack, type PackPlan, type PackProgress } from '../../../src/core/tonuino/pack';
import { episodeOrder, findSeries, seriesOfTitle, type FoundSeries } from '../../../src/core/tonuino/series';
import { modeByCode } from '../../../src/core/tonuino/modes';
import type { TrimEdit } from '../../../src/core/audio/trimedit';
import type { Mp3Index } from '../../../src/core/audio/mp3frames';
import { MAX_RECORDING_SEC, levelAdvice, meterFraction, PcmRecording, peakDb, recordingFileName } from '../../../src/core/audio/recording';
import { afterRewrite, messageOf, noRoomFor, type JoinPlan, type Rewritten } from '../../../src/features/box/trackEdit';
import { isMp3, readFolderTags, writeTagChanges, failedFileLine } from '../../../src/features/box/tagWrite';
import { fileCover } from '../../../src/features/box/fileCover';
import type { PictureToWrite } from '../../../src/core/audio/id3';
import { applyShownRows, emptyEntry } from '../../../src/features/box/shownRows';
import { LEVEL_CHOICES, LEVEL_OFFSET_MAX_DB, LEVEL_OFFSET_MIN_DB, levelChoiceOf, levelNote, levelOffsetOf } from '../../../src/features/box/levelOffset';
import { announceTargets, lookForVoice, voice, voiceLabel, WEB_VOICE_TEXT } from '../../../src/features/box/voice';
import { isAccessLost, isWriteDenied } from '../../../src/features/box/writeDenied';
import { packedSeries, packOnCard, type PackOutcome } from '../../../src/features/box/packRun';
import { coverFetch } from '../../../src/features/box/CoverSearch';
import { cardItems, extraSelection } from '../../../src/features/cards/items';
import { noteWrittenTags, type TrackRow } from '../../../src/features/cards/trackTitles';
import { changedFiles, draftProblem, folderNamesAfter, noteRetagged, setFolderField, setTrackField, settled, suggestTags, withCover, withLookup } from '../../../src/core/library/tagedit';
import { lookupAlbumTracks } from '../../../src/core/library/tracklookup';
import { withSound } from '../../../src/core/library/soundlookup';
import { isPlaceholderTitle, isUnreachable, lookupFailureMessage } from '../../../src/core/stickers/bulkcover';
import { resetServiceHealth } from '../../../src/core/covers/net';
import { ARASAAC_LICENSE_URL, PICTOGRAM_CREDIT, PictogramError, type PictogramHit } from '../../../src/core/stickers/arasaac';
import { findPictograms } from '../../../src/features/stickers/pictograms';
import { pictogramCover } from '../../../src/features/stickers/pictogramCover';
import { tidyName } from '../../../src/core/library/tidy';
import { fixOrder, removeTwins } from '../../../src/features/add/session';
import { recordingBlocked, takeRecording } from '../../../src/features/add/recordingImport';
import { addCut, clockTime, commit, gripTime, moveGrip, panView, playableFrom, redo, removeCut, sameGrip, showTime, snapToPause, SNAP_PX, startHistory, undo, viewAround, wholeView, zoomView, type Grip, type History, type View } from '../../../src/features/trim/model';
import { PeakPyramid } from '../../../src/features/trim/peaks';
import { NichtGesichert, vorherAblegen, vorherFinden, vorherLesen, vorherWeg, type Vorher } from './vorher';
import type { ByteSource } from '../../../src/platform/types';
import { NativeAudio, nativePlayer } from '../../../src/ui/nativeAudio';
import { ablegen } from './ablegen';
import { aendereMitRueckgaengig } from './ruecknahme';
import { alleDialogeZu, beispielOffen, brauchtKarte, flach, dialog, fehlerText, frage, laufend, meldeFehler, meldung, nachladen, schmal, popZu, setzeSpieler, tab, useNeuladenFrage, verwerfenFrage, zeigeFach, zeigeHilfe, zeigeWerkzeug, zeit, type Laufend, type Stueck } from './fenster';
import type { CardState } from '../../../src/app/state';
import { Callout, ComboRow, Dialog, EntryRow, ExpanderRow, Group, Icon, Knopf, Progress, Row, SpinRow, Spinner, SwitchRow, CheckRow } from './ui';
import { hinzufuegen } from './hinzufuegen';
import { klangDa, klangDialog } from './klang';
import { useGrund, useKey } from './kartenwechsel';
import tapAdresse from './aufnahmetap.js?url&no-inline';

const AUTO = 'automatisch erkannt';
const SCHREIBT = 'SD-Karte nicht herausziehen, Dudelino nicht schließen.';
const PAKET = 'Dudelino nicht schließen.';
const db = (x: number) => `${Math.abs(x).toLocaleString('de-DE', { maximumFractionDigits: 1 })} dB`;
const kurz = (t: string) => (t.length > 36 ? `${t.slice(0, 34).trimEnd()} …` : t);
const namen = (rows: TrackRow[], files: string[]) => { const t = files.map((f) => `„${rows.find((r) => r.file === f)?.title ?? f}“`); return `${t.slice(0, 3).join(', ')}${t.length > 3 ? ' und weitere' : ''}`; };
export const verpackt = () => card.value?.volume.access === 'snapshot';
export const bleibDran = () => (verpackt() ? PAKET : SCHREIBT);

/**
 * Die SD-Karte für einen Dialog, der sie braucht (am Anfang der Komponente, ein Hook): solange sie da ist die jetzige,
 * danach die beim letzten Mal. Ist sie weg, schließt fenster.tsx den Dialog mit „SD-Karte nicht mehr da.“ (brauchtKarte);
 * bis dahin, und solange ein laufender Vorgang den Dialog offen hält, liest er nichts aus einer leeren Karte.
 */
export function useKarte(): CardState {
  const da = brauchtKarte();
  const zuletzt = useRef(card.peek() as CardState);
  if (da && card.value) zuletzt.current = card.value;
  return zuletzt.current;
}

/** Titel eines Dialogs in zwei Zeilen wie Adw.WindowTitle: oben das Tun, darunter der Name. */
export function ZweiTitel({ t, u }: { t: string; u?: string }) {
  return <span class="titel-zwei"><span class="window-title">{t}</span>{u ? <span class="caption dim-label">{u}</span> : null}</span>;
}

// ====================================================================== Anhören

/** Was gerade spielt: ein Titel zur Zeit in der ganzen App, wie useListen. */
export interface Hoeren { key: string; laeuft: boolean; at: number; dauer?: number; laedt?: boolean }
export const hoeren = signal<Hoeren | null>(null);
export interface Naechster { key: string; laden: () => Promise<Blob | ByteSource>; opts?: SpielOpts }
export interface SpielOpts {
  name?: string;
  /** Wie der Titel in einer Meldung heißt. */
  titel?: string;
  dauer?: number;
  /** Fängt hier an (Sekunden). */
  ab?: number;
  /** Was die Abspielleiste unten dazu zeigt: damit spielt er auf jeder Seite weiter. Ohne gehört er zu dem Dialog, in dem sein Knopf ist. */
  stueck?: () => Stueck;
  /** Der Titel danach, gefragt, wenn dieser zu Ende ist (die Liste spielt weiter wie eine CD). */
  weiter?: () => Naechster | null;
  /** Wohin es von `t` aus weitergeht (über herausgeschnittene Stücke springen); null: Schluss. */
  sprung?: (t: number) => number | null;
}
/** <audio> im Browser, der Spieler des Computers in der Desktop-App (ui/nativeAudio.ts). */
let el: HTMLAudioElement | NativeAudio | null = null;
let url = '';
let lauf = 0;
/** Der laufende Titel in der Abspielleiste. */
let inLeiste: Laufend | null = null;
/** Die SD-Karte, von der er kommt. */
let vonKarte: { vol?: string; key?: CardKey } | null = null;

async function alsBlob(q: Blob | ByteSource, name?: string): Promise<Blob> {
  if (q instanceof Blob) return q;
  if (q.blob) return q.blob;
  const typ = mimeTypeOf(name ?? q.name) ?? 'audio/mpeg';
  return new Blob([(await q.read(0, q.size)) as BlobPart], { type: typ });
}

/** Hält an und gibt die Datei frei. */
/**
 * Hält an, nur wenn der laufende Titel betroffen ist: beim Teilen und Bearbeiten läuft
 * die Musik sonst weiter. `betroffen` bekommt den Schlüssel des laufenden Titels.
 */
export function stoppeWenn(betroffen: (key: string) => boolean) {
  const k = hoeren.peek()?.key;
  if (k && betroffen(k)) stoppe();
}
/** Ein Titel aus diesem Ordner der SD-Karte. */
export const imOrdner = (nr: number) => (key: string) => key.startsWith(`fach|${nr}|`);
/** Nicht von der SD-Karte (Vorschau beim Hinzufügen, Teilen, Aufnahme). */
export const nichtAufKarte = (key: string) => !key.startsWith('fach|');

export function stoppe() {
  lauf++;
  cancelAnimationFrame(rahmen);
  if (el) { el.pause(); el.removeAttribute('src'); void el.load(); }
  if (url) URL.revokeObjectURL(url);
  el = null; url = '';
  hoeren.value = null;
  if (inLeiste && laufend.peek() === inLeiste) laufend.value = null;
  inLeiste = vonKarte = null;
}
let rahmen = 0;
setzeSpieler((freigeben) => { if (freigeben) stoppe(); else if (!inLeiste && el && !el.paused) el.pause(); });
// Die SD-Karte ist weg oder eine andere: der Titel von ihr hört auf. Neu eingelesen wird sie auch, während er läuft.
effect(() => {
  const c = card.value, von = vonKarte;
  if (!von || (c && c.volume.id === von.vol && (!von.key || isCard(c, von.key) || readingAgain(c, von.key)))) return;
  stoppe();
});
// Reparieren und Ordnen legen Dateien um, ganz gleich auf welcher Seite man gerade ist.
{
  let vorher = false;
  effect(() => {
    const jetzt = writeGuard.running.value.some((k) => k === 'repair' || k === 'order');
    if (jetzt && !vorher) stoppeWenn((k) => !nichtAufKarte(k));
    vorher = jetzt;
  });
}

/** Am Handy sagt die Zeile über dem Beispiel nichts von stillen Titeln: einmal beim ersten Abspielen. */
let stilleGesagt = false;
function stilleSagen() {
  if (stilleGesagt || !beispielOffen.peek() || !(schmal.peek() || flach.peek())) return;
  stilleGesagt = true;
  meldung('Titel im Beispiel sind still.');
}
/** Spielen und Anhalten mit einem Knopf: derselbe Titel hält an oder spielt weiter, ein anderer fängt neu an. `ausReihe`: der Titel davor ist zu Ende. */
export async function spiele(key: string, laden: () => Promise<Blob | ByteSource>, opts: SpielOpts = {}, ausReihe = false) {
  const h = hoeren.value;
  if (h && h.key === key && el && opts.ab === undefined) {
    if (h.laeuft) el.pause(); else void el.play().catch(() => undefined);
    return;
  }
  stoppe();
  // Reinhören aus „Entdecken“ hört auf.
  laufend.peek()?.zu();
  const mein = lauf;
  hoeren.value = { key, laeuft: true, at: opts.ab ?? 0, dauer: opts.dauer, laedt: true };
  if (!nichtAufKarte(key)) vonKarte = { vol: card.peek()?.volume.id, key: openCardKey() };
  if (opts.stueck) {
    laufend.value = inLeiste = {
      stueck: opts.stueck, stand: () => hoeren.value, springe, zu: stoppe,
      umschalten: () => { if (el) { if (el.paused) void el.play().catch(() => undefined); else el.pause(); } },
      pause: () => { if (el && !el.paused) el.pause(); },
      ist: (m) => m === el,
    };
  }
  try {
    const quelle = await laden();
    const rust = nativePlayer();
    const blob = rust ? null : await alsBlob(quelle, opts.name);
    if (mein !== lauf) return;
    let a: HTMLAudioElement | NativeAudio;
    if (rust) {
      // Eine Datei auf der Platte öffnet der Spieler selbst, sie geht nicht erst durch das Fenster.
      a = new NativeAudio(rust);
      a.setSource(quelle, opts.name);
      a.addEventListener('error', () => {
        if (el !== a) return;
        const text = a.error?.message;
        stoppe();
        meldeFehler(`Anhören geht gerade nicht${text ? `: ${text}` : '.'}`);
      });
    } else {
      url = URL.createObjectURL(blob!);
      a = new Audio();
    }
    el = a;
    const zeige = () => { if (el === a) hoeren.value = { key, laeuft: !a.paused, at: a.currentTime, dauer: Number.isFinite(a.duration) ? a.duration : opts.dauer }; };
    a.addEventListener('timeupdate', zeige);
    a.addEventListener('play', zeige);
    a.addEventListener('pause', zeige);
    a.addEventListener('loadedmetadata', zeige);
    a.addEventListener('ended', () => {
      if (el !== a) return;
      const n = opts.weiter?.();
      stoppe();
      if (n) void spiele(n.key, n.laden, n.opts, true);
    });
    // Eine kaputte Datei hält die Reihe nicht auf. Den Text des Browsers sieht niemand.
    a.addEventListener('error', () => {
      if (el !== a) return;
      const n = ausReihe || a.currentTime > (opts.ab ?? 0) ? opts.weiter?.() : null;
      stoppe();
      meldung(`„${kurz(opts.titel ?? opts.name ?? 'Der Titel')}“ lässt sich nicht abspielen. Datei beschädigt?`);
      if (n) void spiele(n.key, n.laden, n.opts, true);
    });
    if (a instanceof HTMLMediaElement) a.src = url;
    if (opts.ab) a.currentTime = opts.ab;
    if (opts.sprung) {
      const f = opts.sprung;
      const schau = () => {
        if (el !== a) return;
        if (!a.paused) {
          const t = f(a.currentTime);
          if (t === null) { a.pause(); a.currentTime = opts.ab ?? 0; }
          else if (t > a.currentTime + 0.05) a.currentTime = t;
        }
        rahmen = requestAnimationFrame(schau);
      };
      rahmen = requestAnimationFrame(schau);
    }
    await a.play();
    if (key.startsWith('fach|')) stilleSagen();
  } catch (e) {
    // NotSupportedError: das Ereignis „error“ meldet es, manchmal erst danach.
    if (mein !== lauf || (e as any)?.name === 'NotSupportedError') return;
    stoppe();
    if ((e as any)?.name !== 'AbortError') meldung(`Anhören geht gerade nicht: ${messageOf(e)}`);
  }
}
/** Springt im laufenden Titel. */
export function springe(sec: number) { if (el) el.currentTime = Math.max(0, sec); }
export const spieltGerade = (key: string) => hoeren.value?.key === key && hoeren.value.laeuft;

/** Spiel-Knopf für eine Zeile. */
export function SpielKnopf({ k, laden, opts, name }: { k: string; laden: () => Promise<Blob | ByteSource>; opts?: SpielOpts; name: string }) {
  const an = spieltGerade(k);
  const laedt = hoeren.value?.key === k && !el;
  return <Knopf art="flat" circular icon={an ? 'pause-fill' : 'play-fill'} busy={laedt} label={`„${name}“ ${an ? 'anhalten' : 'anhören'}`} onClick={() => void spiele(k, laden, opts)} />;
}

/** Regler unter dem Titel, der gerade spielt. */
export function SpielRegler({ k, dauer, name }: { k: string; dauer?: number; name: string }) {
  const h = hoeren.value;
  if (!h || h.key !== k) return null;
  const d = h.dauer ?? dauer ?? 0;
  return (
    <span class="d-flex align-items-center gap-2 mt-1" onClick={(e) => e.stopPropagation()}>
      <input type="range" class="form-range" min={0} max={Math.max(1, d)} step={0.1} value={h.at} aria-label={`Stelle in „${name}“`} onInput={(e) => springe(Number(e.currentTarget.value))} />
      <span class="caption numeric dim-label text-nowrap">{zeit(h.at) || '0:00'}</span>
    </span>
  );
}

// ====================================================================== Bausteine

/** Eine Zeile Fortschritt: kurzer Satz und Balken. */
export function Fortschritt({ text, wert }: { text: string; wert?: number }) {
  return (
    <div class="d-flex flex-column gap-2 my-2" role="status">
      <span class="caption">{text}</span>
      <Progress wert={wert} label={text} />
    </div>
  );
}
function Problem({ text }: { text: string | null }) {
  return text ? <Callout tone="danger">{text}</Callout> : null;
}
function Satz({ children, dim }: { children: ComponentChildren; dim?: boolean }) {
  return <p class={dim ? 'caption dim-label mb-2' : 'mb-2'}>{children}</p>;
}
/** Kartenänderung im Paket wartet (Firefox, Safari): erst die Karte prüfen. */
/**
 * „Anhalten“ steht dort, wo eben der Hauptknopf war: Klicks in den ersten 700 ms gehören noch zu dem, der die Arbeit
 * gestartet hat (Doppelklick), und halten nicht gleich wieder an.
 */
export function AnhaltenKnopf({ onClick, children = 'Anhalten', ...rest }: Parameters<typeof Knopf>[0]) {
  const seit = useRef(Date.now());
  return <Knopf {...rest} onClick={(e: any) => { if (Date.now() - seit.current >= 700) (onClick as any)?.(e); }}>{children}</Knopf>;
}

export function darfAendern(): boolean {
  if (canChangeCard()) return true;
  meldung('Paket noch nicht auf der SD-Karte', { label: 'Hilfe', tun: () => zeigeHilfe('paket') });
  return false;
}

// ====================================================================== Cover

/** Bilder, die als Cover taugen (Endungen). */
const BILDER = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp'];
const QUELLE: Record<string, string> = { itunes: 'iTunes', deezer: 'Deezer', musicbrainz: 'MusicBrainz' };
export interface CoverWahl { data: Uint8Array; mimeType: string; source: string; kind: 'cd' | 'cassette'; hit?: CoverCandidate; orientation?: 'portrait'; /** Nummer des gewählten Piktogramms */ pikto?: number }
const piktoHolen = (url: string, init?: RequestInit) => plat().fetch(url, init);
/** The first words of a title, as one searches for a pictogram (GTK: pictogramQuery). */
const piktoWort = (title: string) => title.replace(/\b(?:Folge|Teil|Nr\.?)\s*\d+\b/gi, ' ').replace(/[^\p{L}\p{N}\s-]+/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 3).join(' ');
/** A hit's name without " - Single" or " - EP" (GTK: sauber). */
export const trefferName = (t: string | undefined) => String(t ?? '').replace(/\s+/g, ' ').replace(/\s+-\s+(Single|EP)$/i, '').trim();
/** The cover search failed altogether: shown with a "Hilfe" button (web filter), as in „Cover suchen“. */
const SUCHE_KAPUTT = 'Kein Cover-Dienst hat geantwortet.';
const ohneNetz = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/**
 * „Cover auswählen“: search the web (CD, cassette, pictogram), own picture, from the files. The same dialog for the folder
 * page and for „Sticker anpassen“ (GTK: coverDialog). For a folder (`nr`) it saves right away, else it returns the picture.
 */
export function coverDialog(nr: number | undefined, query: string, opts: { titel?: string } = {}): Promise<CoverWahl | undefined> {
  return dialog<CoverWahl>((zu) => <CoverDialog nr={nr} query={query} titel={opts.titel} zu={zu} />, { karte: nr !== undefined });
}

type CoverArt = 'cd' | 'cassette' | 'pikto';
type Meldung = { text: string; hilfe?: boolean };

function CoverDialog({ nr, query, titel, zu }: { nr?: number; query: string; titel?: string; zu: (w?: CoverWahl) => void }) {
  const c = card.value;
  // Das jetzige Cover immer frisch: die Suche im Hintergrund kann inzwischen eins gespeichert haben.
  const jetzt = nr ? coverUrlFor(nr) : undefined;
  const [weg, setWeg] = useState<'suche' | 'datei' | 'tags'>('suche');
  const key = useKey();
  const [kandidat, setKandidat] = useState<CoverWahl | null>(null);
  // Vorschau des gewählten Bilds; eine ältere wird beim Wechsel freigegeben, die letzte beim Schließen.
  const [vorschau, setVorschau] = useState<string | undefined>(undefined);
  const vorschauRef = useRef<string | undefined>(undefined);
  const bild = kandidat ? vorschau : jetzt;
  const [dreht, setDreht] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [feld, setFeld] = useState(query);
  const [art, setArt] = useState<CoverArt>('cd');
  const [treffer, setTreffer] = useState<CoverCandidate[]>([]);
  const [piktos, setPiktos] = useState<PictogramHit[] | null>(null);
  // The clicked hit is marked (GTK: gewaehlt), also while its picture still loads.
  const [gewaehlt, setGewaehlt] = useState<string | null>(null);
  const [status, setStatus] = useState<Meldung | null>(null);
  const [sucht, setSucht] = useState(false);
  const [kaputt, setKaputt] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  // „Name und Interpret übernehmen“: on when the folder lacks a name or an artist. „Ordner 05“ is no name.
  const eintrag = nr ? c?.catalog?.folders[folderName(nr)] : undefined;
  // Jeder Treffer gibt seine Vorgabe, wie in der Linux-App: an, wenn der Ordner noch keinen Namen hat, oder nur der
  // Interpret fehlt und der Name gleich bleibt. Von Hand umgelegt gilt es für alle weiteren.
  const [vonHand, setVonHand] = useState<boolean | null>(null);
  const namenlos = isPlaceholderTitle(eintrag?.title);
  const vorgabe = (h: CoverCandidate) => namenlos || (!eintrag?.artist?.trim() && !!h.artist?.trim() && trefferName(h.title).toLowerCase() === (eintrag?.title ?? '').trim().toLowerCase());
  const namen = vonHand ?? (!!kandidat?.hit && vorgabe(kandidat.hit));
  const wie = useRef(0);
  const suche = useRef<AbortController | null>(null);
  const laden = useRef<AbortController | null>(null);
  const andererText = useRef<{ pikto: string | null; sonst: string | null }>({ pikto: null, sonst: null });
  useEffect(() => () => { suche.current?.abort(); laden.current?.abort(); wie.current++; if (vorschauRef.current) URL.revokeObjectURL(vorschauRef.current); }, []);

  /**
   * A new choice starts: whatever still loads no longer counts, and „Übernehmen“ waits for the new picture. So only what
   * the preview shows is saved, also when a slow hit would finish after an own picture. An own picture
   * (no `id`) takes the place of the chosen one only once it is there: a link without a picture leaves that as it is.
   */
  const neueWahl = (id: string | null) => {
    laden.current?.abort();
    laden.current = null;
    setGewaehlt(id);
    if (id) setKandidat(null);
    setProblem(null);
    setDreht(true);
    return ++wie.current;
  };
  const nimm = async (meins: number, input: Blob | Uint8Array, mime: string, source: string, kind: 'cd' | 'cassette' = 'cd', hit?: CoverCandidate, pikto?: number) => {
    try {
      const img = await normalizeCover(input, mime);
      if (meins !== wie.current) return;
      const hoch = kind === 'cassette' && img.width < img.height * 0.85 ? 'portrait' as const : undefined;
      const neu = URL.createObjectURL(new Blob([img.data as BlobPart], { type: img.mimeType }));
      if (vorschauRef.current) URL.revokeObjectURL(vorschauRef.current);
      vorschauRef.current = neu;
      setVorschau(neu);
      setKandidat({ data: img.data, mimeType: img.mimeType, source, kind, hit, orientation: hoch, pikto });
    } catch (e) {
      if (meins === wie.current) { setGewaehlt(null); setProblem(messageOf(e)); }
    } finally {
      if (meins === wie.current) setDreht(false);
    }
  };
  const fehlschlag = (meins: number, text: string) => {
    if (meins !== wie.current) return;
    setDreht(false);
    setGewaehlt(null);
    setProblem(text);
  };

  const suchen = async (k: CoverArt = art, text = feld) => {
    suche.current?.abort();
    const ctl = (suche.current = new AbortController());
    setTreffer([]);
    setPiktos(null);
    setStatus(null);
    const q = text.trim();
    if (!q) return;
    if (ohneNetz()) { setStatus({ text: 'Keine Verbindung zum Internet.' }); return; }
    // Dass gesucht wird, sieht man: Spinner in der Fläche und im Knopf.
    setSucht(true);
    const fertig = () => { if (suche.current === ctl) setSucht(false); };
    if (k === 'pikto') {
      try {
        const liste = await findPictograms(q, piktoHolen, ctl.signal);
        fertig();
        if (ctl.signal.aborted) return;
        setPiktos(liste);
        setStatus(liste.length ? null : { text: `Kein Piktogramm zu „${q}“.` });
      } catch (e) {
        fertig();
        if (!ctl.signal.aborted && !isAbortError(e)) setStatus(ohneNetz() ? { text: 'Keine Verbindung zum Internet.' } : e instanceof PictogramError ? { text: e.message } : { text: 'Piktogramm-Suche hat nicht geklappt.', hilfe: true });
      }
      return;
    }
    // Bewusst gesucht: auch Dienste fragen, die eben nicht antworteten (sonst 10 Minuten Pause, N4).
    resetServiceHealth();
    let frueh: any;
    let gezeigt: CoverCandidate[] = [];
    try {
      const r = await searchCovers({ query: q }, {
        fetchFn: coverFetch, signal: ctl.signal, kind: k,
        onProgress: (teil) => { clearTimeout(frueh); frueh = setTimeout(() => { if (!ctl.signal.aborted) { gezeigt = keepShownOrder(gezeigt, teil.candidates); setTreffer(gezeigt); } }, 700); },
      });
      clearTimeout(frueh);
      fertig();
      if (ctl.signal.aborted) return;
      gezeigt = keepShownOrder(gezeigt, r.candidates);
      setTreffer(gezeigt);
      // No service answered: one line with „Hilfe“ instead of the addresses for a web filter. One of them
      // did: say only that not all did, next to what was found.
      if (r.warnings.length) setStatus(ohneNetz() ? { text: 'Keine Verbindung zum Internet.' } : isUnreachable(r) ? { text: SUCHE_KAPUTT, hilfe: true } : { text: `${gezeigt.length ? '' : 'Nichts gefunden. '}Nicht alle Cover-Dienste haben geantwortet.`, hilfe: true });
      else if (r.notes?.length) setStatus({ text: r.notes.join('\n') });
      else setStatus(gezeigt.length ? null : { text: k === 'cassette' ? 'Keine Kassette mit Bild gefunden.' : 'Nichts gefunden.' });
    } catch (e) {
      clearTimeout(frueh);
      fertig();
      if (!isAbortError(e) && !ctl.signal.aborted) setStatus(ohneNetz() ? { text: 'Keine Verbindung zum Internet.' } : { text: SUCHE_KAPUTT, hilfe: true });
    }
  };
  useEffect(() => { if (query.trim()) void suchen(); }, []);
  const artWechseln = (k: CoverArt) => {
    const t = andererText.current;
    setArt(k);
    // For a pictogram a simple word instead of title and artist; the web is asked only on „Suchen“ (as in GTK).
    if (k === 'pikto') {
      t.sonst = feld;
      const wort = t.pikto ?? piktoWort(eintrag?.title && !isPlaceholderTitle(eintrag.title) ? eintrag.title : query);
      setFeld(wort);
      suche.current?.abort();
      setSucht(false);
      setTreffer([]);
      setPiktos(null);
      setStatus(null);
      return;
    }
    let text = feld;
    if (art === 'pikto' && t.sonst !== null) { t.pikto = feld; text = t.sonst; t.sonst = null; setFeld(text); }
    if (text.trim()) void suchen(k, text);
  };

  const waehle = async (h: CoverCandidate) => {
    const meins = neueWahl(h.id);
    const ctl = (laden.current = new AbortController());
    try {
      const blob = await downloadCoverImage(h, { fetchFn: coverFetch, signal: ctl.signal });
      if (meins === wie.current) await nimm(meins, blob, blob.type || 'image/jpeg', QUELLE[h.source] ?? h.source, h.edition ? 'cassette' : 'cd', h);
    } catch (e) {
      if (!isAbortError(e)) fehlschlag(meins, messageOf(e));
    }
  };
  const waehlePikto = async (h: PictogramHit) => {
    const meins = neueWahl(`p${h.id}`);
    const ctl = (laden.current = new AbortController());
    try {
      const blob = await pictogramCover(h.id, piktoHolen, ctl.signal);
      if (meins === wie.current) await nimm(meins, blob, blob.type || 'image/png', 'ARASAAC', 'cd', undefined, h.id);
    } catch (e) {
      if (!isAbortError(e)) fehlschlag(meins, e instanceof PictogramError ? e.message : 'Piktogramm lässt sich nicht laden.');
    }
  };
  // Bild aus einem Link, aus der Zwischenablage oder hineingezogen (Cover, die die Suche nicht kennt).
  const [link, setLink] = useState('');
  const [linkFehler, setLinkFehler] = useState<string | null>(null);
  const ausLink = async (text: string) => {
    const url = linkIn(text);
    if (!url) { setLinkFehler('Das ist kein Link (https://…).'); return; }
    setLinkFehler(null);
    const meins = neueWahl(null);
    const ctl = (laden.current = new AbortController());
    try {
      const b = await pictureFromLink(url, ((u, init) => plat().fetch(u, init)) as LinkFetch, ctl.signal);
      if (meins === wie.current) await nimm(meins, b.data, b.mimeType, 'Link');
    } catch (e) {
      if (isAbortError(e) || meins !== wie.current) return;
      setDreht(false);
      // Im Browser verbieten die meisten Seiten das Abholen (CORS): dann das Bild selbst kopieren.
      setLinkFehler(e instanceof LinkError ? e.message : 'Diese Seite gibt ihr Bild nicht heraus. Bild auf der Seite mit der rechten Maustaste kopieren und hier einfügen (Strg+V).');
    }
  };
  const ausBlob = async (b: Blob, quelle: string) => {
    setLinkFehler(null);
    const meins = neueWahl(null);
    try { await nimm(meins, b, b.type || 'image/png', quelle); }
    catch (e) { fehlschlag(meins, messageOf(e)); }
  };
  /** Ein Bild oder ein Link aus der Zwischenablage oder vom Hineinziehen. */
  const ausDaten = (d: DataTransfer | null): boolean => {
    if (!d) return false;
    const bildDatei = [...d.files].find((f) => f.type.startsWith('image/'));
    if (bildDatei) { void ausBlob(bildDatei, d.types.includes('Files') && bildDatei.name && !/^image\.\w+$/.test(bildDatei.name) ? 'Datei' : 'Eingefügt'); return true; }
    const text = d.getData('text/uri-list') || d.getData('text/plain');
    const url = linkIn(text);
    if (url) { setLink(url); void ausLink(url); return true; }
    return false;
  };
  const einfuegen = async () => {
    try {
      for (const it of await navigator.clipboard.read()) {
        const typ = it.types.find((t) => t.startsWith('image/'));
        if (typ) { await ausBlob(await it.getType(typ), 'Eingefügt'); return; }
        if (it.types.includes('text/plain')) {
          const url = linkIn(await (await it.getType('text/plain')).text());
          if (url) { setLink(url); void ausLink(url); return; }
        }
      }
      setLinkFehler('In der Zwischenablage ist kein Bild und kein Link.');
    } catch { setLinkFehler('Strg+V drücken, um ein Bild einzufügen.'); }
  };
  // Strg+V im Reiter „Eigenes“, außer im Linkfeld (dort fügt es wie gewohnt Text ein).
  useEffect(() => {
    if (weg !== 'datei') return;
    const f = (e: ClipboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('input, textarea')) return;
      if (ausDaten(e.clipboardData)) e.preventDefault();
      else setLinkFehler('In der Zwischenablage ist kein Bild und kein Link.');
    };
    document.addEventListener('paste', f);
    return () => document.removeEventListener('paste', f);
  }, [weg]);
  // Ein Bild oder Link lässt sich überall auf den Dialog ziehen, auch im Reiter „Internet“. Was von hier selbst kommt
  // (ein Treffer, markierter Text), zählt nicht.
  const [drueber, setDrueber] = useState(false);
  // Desktop-App: ein hineingezogenes Bild kommt über die Plattform, im Dialog egal wohin.
  useEffect(() => ablegen({
    nimmt: () => true,
    dateien: (q) => { const f = q.find((x) => BILDER.includes(extensionOf(x.name))); setWeg('datei'); if (f) void ausQuelle(f); else setLinkFehler('Das ist kein Bild.'); },
    drueber: setDrueber,
  }), []);
  const fallenlassen = useRef(ausDaten);
  fallenlassen.current = ausDaten;
  // Desktop-App: ein hineingezogenes Bild kommt über die Plattform, sonst über das Dokument.
  useEffect(() => {
    if (plat().onFileDrop) return;
    let eigenes = false;
    const nimmt = (e: DragEvent) => !eigenes && !!e.dataTransfer?.types.some((t) => t === 'Files' || t === 'text/uri-list');
    const los = () => { eigenes = true; };
    const ende = () => { eigenes = false; };
    const ueber = (e: DragEvent) => { if (!nimmt(e)) return; e.preventDefault(); setDrueber(true); };
    const weg = (e: DragEvent) => { if (!e.relatedTarget) setDrueber(false); };
    const fallen = (e: DragEvent) => {
      if (!nimmt(e)) return;
      e.preventDefault();
      setDrueber(false);
      setWeg('datei');
      if (!fallenlassen.current(e.dataTransfer)) setLinkFehler('Das ist kein Bild.');
    };
    const an = [['dragstart', los], ['dragend', ende], ['dragover', ueber], ['dragleave', weg], ['drop', fallen]] as [string, EventListener][];
    for (const [n, f] of an) document.addEventListener(n, f);
    return () => { for (const [n, f] of an) document.removeEventListener(n, f); };
  }, []);

  const datei = async () => {
    const [f] = await plat().pickFiles({ multiple: false, extensions: BILDER }).catch(() => []);
    if (f) await ausQuelle(f);
  };
  const ausQuelle = async (f: ByteSource) => {
    setLinkFehler(null);
    const meins = neueWahl(null);
    try { await nimm(meins, f.blob ?? (await f.read(0, f.size)), mimeTypeOf(f.name) ?? 'image/jpeg', 'Datei'); }
    catch (e) { fehlschlag(meins, messageOf(e)); }
  };
  const ausDateien = async () => {
    if (!c || !nr) return;
    const meins = neueWahl(null);
    setBusy(true);
    try {
      const f = c.scan?.folders.find((x) => x.number === nr);
      if (!f?.tracks.length) throw new Error('Der Ordner hat keine Titel.');
      const dir = await c.volume.root.dir(f.name);
      let da = false;
      for (const t of f.tracks.slice(0, 5)) {
        const info = await readTrackInfo(await dir.source(t.name));
        if (info.picture) { await nimm(meins, info.picture.data, info.picture.mimeType, 'Datei'); da = true; break; }
      }
      if (!da) throw new Error('In den Dateien steckt kein Bild.');
    } catch (e) { fehlschlag(meins, messageOf(e)); }
    setBusy(false);
  };
  const mitNamen = !!nr && !!kandidat?.hit && namen;
  const uebernehmen = async () => {
    if (!kandidat || dreht) return;
    if (!nr) { zu(kandidat); return; }
    setBusy(true);
    try {
      await speichereCover({ folder: nr, data: kandidat.data, mimeType: kandidat.mimeType, source: kandidat.source, orientation: kandidat.orientation }, key);
      const h = kandidat.hit;
      if (mitNamen && h) {
        const name = folderName(nr);
        const t = trefferName(h.title);
        const a = h.artist?.replace(/\s+/g, ' ').trim();
        // A hit without an artist keeps the folder's artist.
        if (t || a) await updateCatalog((cc) => {
          const e = cc.folders[name] ?? (cc.folders[name] = emptyEntry(nr));
          if (t) e.title = t;
          if (a) e.artist = a;
          e.updatedAt = Date.now();
        }, { touchFolders: eintrag ? [] : [nr], key });
      }
      meldung(mitNamen ? 'Cover, Name und Interpret gespeichert' : 'Cover gespeichert');
      zu(kandidat);
    } catch (e) { setProblem(`Das Cover ließ sich nicht speichern: ${messageOf(e)}`); setBusy(false); }
  };
  const entfernen = async () => {
    if (!nr) return;
    zu();
    await setCoversAnywhere([{ folder: nr, data: null }], { key }).catch((e) => meldung(`Entfernen hat nicht geklappt: ${messageOf(e)}`));
  };

  const sichtbar = treffer.filter((h) => !kaputt.has(h.thumbUrl));
  const piktoSichtbar = (piktos ?? []).filter((h) => !kaputt.has(h.thumbUrl));
  const wege = ([['suche', 'search', 'Internet'], ['datei', 'image', 'Eigenes Bild'], ...(c && nr ? [['tags', 'file-earmark-music', 'Aus den Dateien']] : [])] as [typeof weg, string, string][]);
  const quelle = dreht ? '' : kandidat ? `Quelle: ${kandidat.source}${kandidat.orientation ? '\nSticker wird hochkant.' : ''}` : bild ? 'Jetziges Cover' : nr ? 'Noch kein Cover' : 'Noch nichts gewählt';
  return (
    <Dialog
      titel={titel ?? 'Cover auswählen'}
      zu={() => zu()}
      groesse="lg"
      footer={
        <>
          {jetzt ? <Knopf art="flat" class="text-danger-adw me-auto" onClick={entfernen}>Cover entfernen</Knopf> : null}
          <Knopf onClick={() => zu()}>Abbrechen</Knopf>
          <Knopf art="suggested" disabled={!kandidat || dreht} busy={busy && !!kandidat} onClick={uebernehmen}>Übernehmen</Knopf>
        </>
      }
    >
      <div class={`cover-dialog${drueber ? ' drueber' : ''}`}>
        {/* The preview stays on top while scrolling through many hits; the row „Name und Interpret“ sits next to it, so
            nothing jumps when it appears. */}
        <div class="cover-vorschau">
          {/* Cut to a square as the folder and the shelf show it; a cassette cover upright stays whole. */}
          <div class="bild">{dreht ? <Spinner /> : bild ? <img src={bild} alt="Vorschau" style={kandidat?.orientation ? undefined : { objectFit: 'cover' }} /> : <Icon name="image" class="dim-label fs-2" />}</div>
          <div class="info">
            {quelle ? <div class="dim-label text-pre">{quelle}</div> : null}
            {nr && kandidat?.hit ? (
              <div class="list-group boxed">
                <SwitchRow title="Name und Interpret übernehmen" subtitle={[trefferName(kandidat.hit.title), kandidat.hit.artist].filter(Boolean).join(' – ')} checked={namen} onChange={setVonHand} />
              </div>
            ) : null}
          </div>
        </div>
        <Problem text={problem} />
        {/* Am Handy eine Auswahl statt der Reiter: drei Reiter brechen dort um. */}
        {schmal.value ? (
          <select class="form-select mb-3" aria-label="Woher das Bild kommt" value={weg} onChange={(e) => setWeg(e.currentTarget.value as typeof weg)}>
            {wege.map(([id, , t]) => <option key={id} value={id}>{t}</option>)}
          </select>
        ) : (
          <div class="umschalter-mitte">
            <nav class="view-switcher" aria-label="Woher das Bild kommt">
              {wege.map(([id, ic, t]) => (
                <button key={id} type="button" class={`btn btn-flat${weg === id ? ' active' : ''}`} aria-pressed={weg === id} onClick={() => setWeg(id)}><Icon name={ic} /> <span>{t}</span></button>
              ))}
            </nav>
          </div>
        )}
        {weg === 'suche' ? (
          <>
            <form class="d-flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); void suchen(); }}>
              <div class="search-entry flex-grow-1">
                <Icon name="search" />
                <input class="form-control" type="search" value={feld} placeholder={art === 'pikto' ? 'z. B. Katze' : 'Titel oder Interpret'} aria-label={art === 'pikto' ? 'Wort für das Piktogramm' : 'Cover suchen'} autocomplete="off" onInput={(e) => setFeld(e.currentTarget.value)} />
              </div>
              <button type="submit" class="btn btn-secondary d-inline-flex align-items-center gap-2" disabled={!feld.trim()}>{sucht ? <><Spinner /> Sucht …</> : 'Suchen'}</button>
            </form>
            <div class="list-group boxed mb-3">
              <ComboRow title="Was für ein Cover?" value={art} options={[{ value: 'cd', label: 'CD-Cover' }, { value: 'pikto', label: 'Piktogramm' }]} onChange={artWechseln} />
            </div>
            {sucht && !(art === 'pikto' ? piktoSichtbar.length : sichtbar.length) ? (
              <div class="text-center my-4" role="status"><Spinner gross /><p class="dim-label mt-2 mb-0">Suche läuft …</p></div>
            ) : null}
            {sucht && (art === 'pikto' ? piktoSichtbar.length : sichtbar.length) ? <p class="dim-label d-flex align-items-center gap-2" role="status"><Spinner /> Sucht weiter …</p> : null}
            {status ? (
              <p class="dim-label text-pre">
                {status.text}
                {status.hilfe ? <> <button type="button" class="btn btn-link p-0 align-baseline" onClick={() => { alleDialogeZu(); zeigeHilfe('internetfilter'); }}>Hilfe</button></> : null}
              </p>
            ) : null}
            {/* Gefunden, aber kein Bild ließ sich laden: sagen statt leer lassen. */}
            {!status && art !== 'pikto' && treffer.length && !sichtbar.length ? <p class="dim-label">Bilder lassen sich gerade nicht laden.</p> : null}
            {art !== 'pikto' && sichtbar.length ? (
              <div class={`cover-treffer${art === 'cassette' ? ' hoch' : ''}`}>
                {sichtbar.map((h) => (
                  <button key={h.id} type="button" class={`btn btn-flat${gewaehlt === h.id ? ' active' : ''}`} aria-pressed={gewaehlt === h.id} title={[h.title, h.artist].filter(Boolean).join(' – ')} onClick={() => void waehle(h)}>
                    <img src={h.thumbUrl} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setKaputt((k) => new Set(k).add(h.thumbUrl))} />
                    <span class="t">{h.title}</span>
                    <span class="a">{[h.artist, h.year].filter(Boolean).join(' · ')}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {art !== 'pikto' && sichtbar.length ? <p class="caption dim-label mt-3 mb-0">{art === 'cassette' ? 'Bilder von MusicBrainz, nur für eigene Karten.' : 'Bilder von iTunes, Deezer und MusicBrainz, nur für eigene Karten.'}</p> : null}
            {art === 'pikto' && piktoSichtbar.length ? (
              <div class="cover-treffer pikto">
                {piktoSichtbar.map((h) => (
                  <button key={h.id} type="button" class={`btn btn-flat${gewaehlt === `p${h.id}` ? ' active' : ''}`} aria-pressed={gewaehlt === `p${h.id}`} title={h.label} onClick={() => void waehlePikto(h)}>
                    <img src={h.thumbUrl} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setKaputt((k) => new Set(k).add(h.thumbUrl))} />
                    <span class="a">{h.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {art === 'pikto' && piktos ? (
              <p class="caption dim-label mt-3 mb-0">
                Piktogramme von <a href="https://arasaac.org" target="_blank" rel="noopener">ARASAAC</a>, mit „{PICTOGRAM_CREDIT}“ auf dem Sticker. Nur für eigene Karten (<a href={ARASAAC_LICENSE_URL} target="_blank" rel="noopener">Lizenz</a>). ARASAAC sieht Suchwort und IP-Adresse.
              </p>
            ) : null}
          </>
        ) : weg === 'datei' ? (
          <div class="text-center py-3 cover-eigenes">
            <p class="dim-label">Am besten quadratisch, mindestens 600 Pixel.</p>
            <Knopf pill onClick={datei}>Bild auswählen …</Knopf>
            <form noValidate class="d-flex gap-2 mt-3 mx-auto" style={{ maxWidth: '32rem' }} onSubmit={(e) => { e.preventDefault(); if (linkIn(link)) void ausLink(link); }}>
              <input class="form-control" type="url" value={link} placeholder="Link zum Bild oder zur Seite" aria-label="Link zum Bild oder zur Seite" autocomplete="off"
                onInput={(e) => { setLink(e.currentTarget.value); setLinkFehler(null); }} />
              <button type="submit" class="btn btn-secondary" disabled={!linkIn(link)}>Holen</button>
            </form>
            <Knopf art="flat" class="mt-2" title="Strg+V" onClick={() => void einfuegen()}>Bild einfügen</Knopf>
            {linkFehler ? <p class="text-danger-adw mt-2 mb-0">{linkFehler}</p> : null}
          </div>
        ) : (
          <div class="text-center py-3">
            <Knopf pill busy={busy} onClick={ausDateien}>Cover aus den Dateien holen</Knopf>
          </div>
        )}
      </div>
    </Dialog>
  );
}

// ====================================================================== Nummer ändern oder tauschen

export function nummerDialog(nr: number) {
  if (!card.value?.scan || !darfAendern()) return;
  void dialog((zu) => <NummerDialog nr={nr} zu={zu} />, { karte: true });
}

function NummerDialog({ nr, zu }: { nr: number; zu: () => void }) {
  const s = useKarte();
  const key = useKey();
  const titleOf = (n: number) => s.catalog?.folders[folderName(n)]?.title ?? `Ordner ${folderName(n)}`;
  const title = titleOf(nr);
  const frei = useMemo(() => renumberTargets(s.scan!, s.catalog), []);
  const belegt = useMemo(() => swapTargets(s.scan!, nr), []);
  const zahlen = [...frei, ...belegt].sort((a, b) => a - b);
  const erst = frei.find((n) => n < nr) ?? frei[0] ?? belegt.filter((n) => n < nr).at(-1) ?? belegt[0];
  const [to, setTo] = useState<number>(erst ?? 0);
  const [lauf, setLauf] = useState<{ text: string; wert: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  if (!zahlen.length) {
    return (
      <Dialog titel={<ZweiTitel t="Nummer ändern" u={`„${title}“`} />} zu={zu} footer={<Knopf art="suggested" onClick={zu}>Schließen</Knopf>}>
        <Satz>Alle Nummern von 01 bis 99 sind belegt.</Satz>
      </Dialog>
    );
  }
  const swap = belegt.includes(to);
  const name = folderName(nr), target = folderName(to), other = swap ? titleOf(to) : '';
  const plan = swap ? planSwapFolders(s.scan!, nr, to) : planRenumberFolder(s.scan!, nr, to, s.catalog);
  const extrasOf = (n: number) => s.catalog?.extraCards.filter((x) => x.folder === n) ?? [];
  const extras = extrasOf(nr).length + (swap ? extrasOf(to).length : 0);
  const ranges = s.catalog ? rangeCardsTouching(s.catalog, nr, to) : [];
  const extraLine = extras === 1 ? (swap ? 'Das gilt auch für die weitere Karte der beiden Ordner. ' : 'Das gilt auch für die weitere Karte dieses Ordners. ') : extras > 1 ? `Das gilt auch für die ${extras} weiteren Karten ${swap ? 'der beiden Ordner' : 'dieses Ordners'}. ` : '';
  const satz = plan.leftovers.length ? plan.leftovers.join(' ') : swap ? `Ordner ${name} wird ${target}, Ordner ${target} wird ${name}. „${title}“ liegt danach in Ordner ${target} und „${other}“ in Ordner ${name}, jeweils mit allen Titeln. Alle anderen Ordner behalten ihre Nummer.` : (plan.summary[0] ?? '');
  const warn = (swap
    ? `Karten für beide Ordner danach neu einrichten. Die alte Karte von „${title}“ spielt sonst „${other}“ ab, und umgekehrt. ${extraLine}`
    : `Karte für diesen Ordner danach neu einrichten. Alte Karten suchen weiter Ordner ${name} und spielen nichts mehr. ${extraLine}`).trimEnd()
    + ranges.map((r) => ` Die Karte von „${r.title}“ spielt zufällig einen der Ordner ${folderName(r.folder)} bis ${folderName(r.last)}.`).join('');

  const los = async () => {
    if (!plan.steps.length) return;
    stoppe();
    setProblem(null);
    const was = swap ? 'Die beiden Ordner tauschen ihre Nummern …' : 'Der Ordner bekommt seine neue Nummer …';
    setLauf({ text: `${was} ${bleibDran()}`, wert: 0 });
    const vorher = s.scan!.folders.find((f) => f.number === nr)!;
    const vorherB = swap ? s.scan!.folders.find((f) => f.number === to)! : null;
    const ids = [...extrasOf(nr), ...(swap ? extrasOf(to) : [])].map((x) => x.id);
    let moved: string[] = [];
    try {
      if (swap && s.catalog?.swap) await updateCatalog((cc) => { delete cc.swap; }, { key });
      const run = await runRepair(plan, {
        kind: 'repair',
        key,
        onProgress: (p) => setLauf({ text: `${was} ${bleibDran()}`, wert: p.total ? p.done / p.total : 0 }),
        ...(swap ? {} : { prepare: (cc: any, done: any[]) => { if (done.length) moved = moveExtraCards(cc, nr, to); } }),
        folders: (done) => (done.length ? (swap ? [nr, to] : [to]) : []),
      });
      let scan = run.scan;
      if (run.result.error) {
        if (swap && scan?.tempDirs.some((t: any) => t.swap)) {
          const fix = planFix(scan, { kind: 'recover-temp' } as any, { pureNumbers: settings.value.pureNumbers, catalog: card.value?.catalog } as any);
          if (fix.steps.length) scan = (await runRepair(fix, { kind: 'repair', key }).catch(() => undefined))?.scan;
        }
        if (!swap || !scan || scan.tempDirs.length || checkSwapped(vorher, vorherB!, scan)) {
          setProblem(swap ? (!scan || scan.tempDirs.length ? `Der Tausch wurde unterbrochen: ${run.result.error.message}` : `Ordner ${name} und ${target} haben noch ihre alten Nummern: ${run.result.error.message}`) : `Ordner ${name} hat noch seine alte Nummer: ${run.result.error.message}`);
          setLauf(null);
          return;
        }
      }
      let cover = '';
      try { if (swap) await swapCover(nr, to, key); else await renumberCover(nr, to, key); } catch (e) { cover = messageOf(e); }
      selection.value = new Set(swap ? [nr, to] : [to]);
      extraSelection.value = new Set(swap ? ids : moved);
      zu();
      zeigeFach(to);
      const p = scan ? (swap ? checkSwapped(vorher, vorherB!, scan) : checkRenumbered(vorher, scan, to)) : 'SD-Karte ließ sich danach nicht neu einlesen.';
      meldung(p ? `Ordner ${target} prüfen: ${p}` : swap ? `„${title}“ ist jetzt Ordner ${target}, „${other}“ Ordner ${name}. Karten neu einrichten.` : `„${title}“ ist jetzt Ordner ${target}. Karte neu einrichten.`);
      if (cover) meldeFehler(`${swap ? 'Die Cover ließen' : 'Das Cover ließ'} sich nicht neu ablegen: ${cover}`);
    } catch (e) { setProblem(`Das hat nicht geklappt: ${messageOf(e)}`); setLauf(null); }
  };
  return (
    <Dialog
      titel={<ZweiTitel t="Nummer ändern" u={`„${title}“`} />}
      zu={zu}
      fest={!!lauf}
      footer={<><Knopf disabled={!!lauf} onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" busy={!!lauf} disabled={!plan.steps.length} onClick={los}>{swap ? `Mit ${target} tauschen` : `Nummer ${target} geben`}</Knopf></>}
    >
      <Problem text={problem} />
      <div class="list-group boxed mb-3">
        <ComboRow title="Neue Nummer" value={to} disabled={!!lauf} options={zahlen.map((n) => ({ value: n, label: `${folderName(n)} · ${belegt.includes(n) ? `tauschen mit „${kurz(titleOf(n))}“` : 'frei'}` }))} onChange={setTo} />
      </div>
      <Satz>{satz}</Satz>
      {plan.steps.length ? <Callout tone="warning">{warn}</Callout> : null}
      <Satz dim>{swap ? 'Sticker mit Nummer: beide neu drucken.' : 'Sticker mit Nummer: neu drucken.'}</Satz>
      {lauf ? <Fortschritt text={lauf.text} wert={lauf.wert} /> : null}
    </Dialog>
  );
}

// ====================================================================== Titel in einen anderen Ordner, Namen aufräumen

/** „In anderen Ordner …“: Titel hinter die eines anderen Ordners legen, oder in einen neuen (verschiebeDialog in fachdialoge.ts der Linux-App). */
export function verschiebeDialog(nr: number, files: string[], rows: TrackRow[]) {
  if (!card.value?.scan || !files.length || !darfAendern()) return;
  void dialog((zu) => <VerschiebeDialog nr={nr} files={files} rows={rows} zu={zu} />, { karte: true });
}

function VerschiebeDialog({ nr, files, rows, zu }: { nr: number; files: string[]; rows: TrackRow[]; zu: () => void }) {
  const s = useKarte();
  const key = useKey();
  // Ziele vom Öffnen: beim Verschieben ändert sich die SD-Karte unter dem Dialog.
  const { ziele, frei } = useMemo(() => ({ ziele: moveTargets(s.scan!, s.catalog ?? null, nr), frei: newMoveTarget(s.scan!, s.catalog ?? null) }), []);
  const [to, setTo] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [suche, setSuche] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [lauf, setLauf] = useState<{ text: string; wert: number; ordnet?: boolean } | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const planFuer = (n: number) => planMove({ scan: s.scan!, catalog: s.catalog ?? null, from: nr, files, to: n, pureNumbers: settings.value.pureNumbers, freeBytes: verpackt() ? undefined : s.info?.freeBytes, clusterSize: s.info?.clusterSize });
  const plan = to !== null && !lauf ? planFuer(to) : null;
  const geht = !!plan && !plan.problem;
  const liste = useRef<HTMLDivElement>(null);
  useEffect(() => { if (to !== null && to === frei) liste.current?.querySelector<HTMLInputElement>('.entry-row input')?.focus(); }, [to]);
  const woerter = suche.trim().toLocaleLowerCase('de').split(/\s+/).filter(Boolean);
  const passt = (titel: string, n: number) => n === to || woerter.every((w) => `${titel} ${folderName(n)}`.toLocaleLowerCase('de').includes(w));
  const zeigeZiele = ziele.filter((z) => passt(z.title, z.number));
  const zeigeNeu = frei !== undefined && passt('Neuer Ordner', frei);
  const los = async () => {
    if (to === null || lauf) return;
    const p = planFuer(to);
    if (p.problem) { setProblem(p.problem); return; }
    const titel = p.created ? name.trim() || `Ordner ${folderName(to)}` : ziele.find((z) => z.number === to)!.title;
    stoppeWenn(imOrdner(nr));
    const c = (ctrl.current = new AbortController());
    setProblem(null);
    setLauf({ text: `Titel werden kopiert … ${bleibDran()}`, wert: 0 });
    try {
      const aus = await moveOnCard(p, {
        rows, title: titel, signal: c.signal, key,
        onProgress: (d, t) => setLauf({ text: `Titel werden kopiert … ${formatBytes(d)} von ${formatBytes(t)}. ${bleibDran()}`, wert: t ? d / t : 0 }),
        // Ab hier sind sie im neuen Ordner: Abbrechen ließe sie doppelt liegen.
        onTidy: () => setLauf({ text: `Der alte Ordner wird neu nummeriert … ${bleibDran()}`, wert: 1, ordnet: true }),
      });
      zu();
      const karten = aus.cards ? ` ${aus.cards === 1 ? 'Eine Karte spielt' : `${aus.cards} Karten spielen`} einzelne Titel daraus: neu beschreiben.` : '';
      if (aus.error) meldeFehler(aus.error);
      else meldung(`${plural(files.length, 'Titel', 'Titel')} nach „${kurz(titel)}“ verschoben.${karten}`, { label: 'Ordner öffnen', tun: () => { popZu(); tab.value = 'box'; zeigeFach(to); } }, 8);
    } catch (e) {
      setLauf(null);
      if (c.signal.aborted) meldung('Abgebrochen. Alle Titel liegen noch im alten Ordner.');
      else setProblem(`Nichts verschoben: ${messageOf(e)}`);
    }
  };
  const zeile = (n: number, titel: string, unter: string | undefined, an: boolean) => (
    <CheckRow key={n} radio name="verschiebe-ziel" title={titel} subtitle={unter} checked={to === n} disabled={!an || !!lauf} onChange={() => { setTo(n); setProblem(null); }} suffix={<span class="dim-label numeric">{folderName(n)}</span>} />
  );
  return (
    <Dialog
      titel={files.length === 1 ? 'Titel verschieben' : `${files.length} Titel verschieben`}
      zu={zu}
      fest={!!lauf}
      enter={geht ? () => void los() : undefined}
      footer={
        <>
          {lauf ? <div class="w-100"><Fortschritt text={lauf.text} wert={lauf.wert} /></div> : null}
          <Knopf disabled={!!lauf?.ordnet} onClick={() => (lauf ? ctrl.current?.abort() : zu())}>Abbrechen</Knopf>
          <Knopf art="suggested" busy={!!lauf} disabled={!geht} onClick={() => void los()}>Verschieben</Knopf>
        </>
      }
    >
      <Problem text={problem ?? plan?.problem ?? null} />
      {ziele.length > 6 ? (
        <div class="search-entry mb-3">
          <Icon name="search" />
          <input class="form-control" type="search" placeholder="Ordner suchen" aria-label="Ordner suchen" value={suche} disabled={!!lauf} onInput={(e) => setSuche(e.currentTarget.value)}
            // Enter wählt den einzigen Treffer.
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const da = [...(zeigeNeu ? [frei!] : []), ...zeigeZiele.filter((z) => z.room >= files.length).map((z) => z.number)];
              if (da.length === 1) setTo(da[0]);
            }} />
        </div>
      ) : null}
      {zeigeNeu || zeigeZiele.length ? (
        <div class="list-group boxed mb-3" role="radiogroup" aria-label="Ordner" ref={liste}>
          {zeigeNeu ? zeile(frei!, 'Neuer Ordner', undefined, true) : null}
          {zeigeNeu && to === frei ? <EntryRow title="Name des neuen Ordners" value={name} disabled={!!lauf} onInput={setName} /> : null}
          {zeigeZiele.map((z) => zeile(z.number, z.title, z.room >= files.length ? plural(z.tracks, 'Titel', 'Titel') : z.room ? `Nur noch Platz für ${plural(z.room, 'Titel', 'Titel')}` : 'Voll', z.room >= files.length))}
        </div>
      ) : <Satz dim>Kein Ordner gefunden</Satz>}
    </Dialog>
  );
}

/** „Namen aufräumen …“: jetzt und danach je Titel, mit Haken (namenDialog in fachdialoge.ts der Linux-App). */
/** „Namen aufräumen …“. `wer`: Interpret, der vor den Titeln steht und im Ordner noch fehlt. */
export function namenDialog(nr: number, vorschlaege: CleanTitle[], wer?: string) {
  if (!vorschlaege.length || !darfAendern()) return;
  void dialog((zu) => <NamenDialog nr={nr} vorschlaege={vorschlaege} wer={wer} zu={zu} />, { karte: true });
}

function NamenDialog({ nr, vorschlaege, wer, zu }: { nr: number; vorschlaege: CleanTitle[]; wer?: string; zu: () => void }) {
  const key = useKey();
  const [mitWer, setMitWer] = useState(true);
  const [an, setAn] = useState<ReadonlySet<string>>(() => new Set(vorschlaege.map((v) => v.file)));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const los = async () => {
    const l = vorschlaege.filter((v) => an.has(v.file));
    if (!l.length || busy) return;
    setBusy(true);
    const ordner = folderName(nr);
    try {
      const rueck = await aendereMitRueckgaengig([nr], (cat) => {
        const e = cat.folders[ordner] ?? (cat.folders[ordner] = emptyEntry(nr));
        for (const v of l) {
          const t = e.tracks.find((x) => x.file.toLowerCase() === v.file.toLowerCase());
          if (t) { t.title = v.title; delete t.titleAuto; } else e.tracks.push({ file: v.file, title: v.title });
        }
        if (wer && mitWer && !e.artist) e.artist = wer;
        e.updatedAt = Date.now();
      }, { touchFolders: [nr], key });
      zu();
      meldung(`${plural(l.length, 'Name', 'Namen')} aufgeräumt`, rueck ?? undefined, rueck ? 10 : undefined);
    } catch (e) { setBusy(false); setProblem(`Speichern hat nicht geklappt: ${messageOf(e)}`); }
  };
  const alle = an.size === vorschlaege.length;
  return (
    <Dialog titel="Namen aufräumen" zu={zu} footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" busy={busy} disabled={!an.size} onClick={() => void los()}>{an.size ? `Übernehmen (${an.size})` : 'Übernehmen'}</Knopf></>}>
      <Problem text={problem} />
      {wer ? <Group><CheckRow title={wer} subtitle="Interpret für den Ordner" checked={mitWer} onChange={setMitWer} /></Group> : null}
      <Group title={plural(vorschlaege.length, 'Vorschlag', 'Vorschläge')} suffix={vorschlaege.length > 2 ? <Knopf art="flat" onClick={() => setAn(new Set(alle ? [] : vorschlaege.map((v) => v.file)))}>{alle ? 'Keine auswählen' : 'Alle auswählen'}</Knopf> : undefined}>
        {vorschlaege.map((v) => (
          <CheckRow key={v.file} title={v.title} subtitle={`Jetzt: ${v.was}`} checked={an.has(v.file)} suffix={<span class="dim-label numeric">{String(v.number).padStart(3, '0')}</span>}
            onChange={(ja) => { const n = new Set(an); if (ja) n.add(v.file); else n.delete(v.file); setAn(n); }} />
        ))}
      </Group>
    </Dialog>
  );
}

// ====================================================================== Lautstärke anpassen, Kleiner machen

export function tonDialog(nr: number, job: 'level' | 'shrink', rows: TrackRow[]) {
  if (!darfAendern()) return;
  void dialog((zu) => <TonDialog nr={nr} job={job} rows={rows} zu={zu} />, { karte: true });
}

/** Nach „Kleiner machen“: wie groß der Ordner vorher war, bis er geschlossen wird. */
export const vorherGross = signal<{ nr: number; bytes: number } | null>(null);

function TonDialog({ nr, job, rows, zu }: { nr: number; job: 'level' | 'shrink'; rows: TrackRow[]; zu: () => void }) {
  useKarte();
  const key = useKey();
  const name = folderName(nr);
  const entry = card.value?.catalog?.folders[name];
  const mp3s = rows.filter((r) => isMp3(r.file));
  const others = rows.length - mp3s.length;
  const rest = others > 0 ? ` ${plural(others, 'Datei ist', 'Dateien sind')} keine MP3 und ${others === 1 ? 'bleibt' : 'bleiben'}, wie sie ist.` : '';
  const saved = levelOffsetOf(entry);
  const [h, setH] = useState<typeof import('../../../src/features/box/folderSound') | null>(null);
  const [offset, setOffset] = useState(saved);
  const [speech, setSpeech] = useState(entry?.kind === 'hoerspiel' || entry?.kind === 'hoerbuch');
  const [level, setLevel] = useState(settings.value.normalizeLoudness);
  const [measured, setMeasured] = useState<any[] | null>(null);
  const [lauf, setLauf] = useState<{ text: string; wert: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);

  const messen = async (mod: NonNullable<typeof h>, analyze: boolean) => {
    const c = (ctrl.current = new AbortController());
    setProblem(null);
    setLauf({ text: 'Titel werden gemessen …', wert: 0 });
    try {
      return await workOnCard(key, async (root) => {
        const dir = await root.dir(name);
        const files = await Promise.all(mp3s.map(async (r) => ({ file: r.file, source: await dir.source(r.file) })));
        return mod.measureFolder(files, plat().audio, { analyze, signal: c.signal, onProgress: (f: number) => setLauf({ text: 'Titel werden gemessen …', wert: f }) });
      });
    } catch (e) { if (!c.signal.aborted) setProblem(`Die Titel ließen sich nicht lesen. ${messageOf(e)}`); return null; }
    finally { setLauf(null); }
  };
  useEffect(() => {
    // Über nachladen(): sonst hinge „Titel werden gemessen …“ für immer, wenn der Teil nicht lädt.
    void nachladen(() => import('../../../src/features/box/folderSound')).then(async (mod) => {
      if (!mod) { setProblem(job === 'level' ? 'Messen geht gerade nicht.' : 'Kleiner machen geht gerade nicht.'); return; }
      setH(mod);
      if (job === 'level') setMeasured(await messen(mod, true));
    });
  }, []);

  const merke = async (wert: number) => {
    if (levelOffsetOf(card.value?.catalog?.folders[name]) === wert) return true;
    const known = !!card.value?.catalog?.folders[name];
    try { await updateCatalog((c) => { const e = c.folders[name] ?? (c.folders[name] = emptyEntry(nr)); e.levelOffsetDb = cleanLevelOffset(wert); e.updatedAt = Date.now(); }, { touchFolders: known ? [] : [nr], key }); return true; }
    catch (e) { setProblem(`Speichern hat nicht geklappt: ${messageOf(e)}`); return false; }
  };
  const ausfuehren = async (m: any[], p: any) => {
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before || !h) { setProblem('Ordner nicht mehr auf der SD-Karte.'); return; }
    stoppe();
    const c = (ctrl.current = new AbortController());
    const result: { written: any[]; left: any[] } = { written: [], left: [] };
    let failure: unknown = null;
    const tun = job === 'level' ? 'Lautstärke wird angepasst' : 'Titel werden kleiner gemacht';
    setLauf({ text: `${tun} …`, wert: 0 });
    try {
      await writeGuard.during('tracks', () => workOnCard(key, async (root) => {
        const dir = await root.dir(name);
        try { await h.runFolderPlan(dir, m, p, { audio: plat().audio, signal: c.signal, into: result, onFile: (done: number, total: number, fraction: number) => setLauf({ text: `${tun} … ${Math.min(done + 1, total)} von ${total}. ${bleibDran()}`, wert: (done + fraction) / Math.max(1, total) }) } as any); }
        finally { await afterRewrite(dir, nr, before, result.written, key); }
      }));
    } catch (e) { failure = e; }
    setLauf(null);
    const titleOf = (f: string) => `„${rows.find((r) => r.file === f)?.title ?? f}“`;
    const left = result.left.length ? ` Unverändert geblieben: ${result.left.slice(0, 3).map((l) => `${titleOf(l.file)} (${String(l.reason).replace(/\.$/, '')})`).join(', ')}${result.left.length > 3 ? ' und weitere' : ''}.` : '';
    if (failure && !c.signal.aborted) {
      setProblem(`${messageOf(failure)}${result.written.length ? ` ${plural(result.written.length, 'Titel ist', 'Titel sind')} schon fertig.` : ' Es wurde nichts geändert.'}`);
      return;
    }
    const n = result.written.length, later = verpackt() ? ' Kommt mit dem nächsten Paket auf die SD-Karte.' : '';
    if (job === 'level' && (n || !c.signal.aborted)) await merke(p.offsetDb);
    // Der ganze Ordner, auch die Titel, die so bleiben.
    const vorher = before.totalBytes, jetzt = vorher + result.written.reduce((a, w) => a + w.size - w.oldSize, 0);
    const zuTun = p.actions.filter((a: any) => a.kind !== 'keep').length;
    if (job === 'shrink' && jetzt < vorher) vorherGross.value = { nr, bytes: vorherGross.peek()?.nr === nr ? vorherGross.peek()!.bytes : vorher };
    if (!n) meldung(`Nichts geändert. ${c.signal.aborted ? 'Angehalten, bevor ein Titel fertig war.' : 'Kein Titel ließ sich ändern.'}${left}`);
    else if (c.signal.aborted && n < zuTun) meldung(`Angehalten: ${n} von ${zuTun} Titeln fertig.${later}${left}`);
    else if (p.each) meldung(`Lautstärke angeglichen: ${plural(n, 'Titel', 'Titel')} geändert.${later}${left}`);
    else if (job === 'level') { const ch = p.gain?.convertDb ?? 0; meldung(`${p.offsetDb === 0 ? 'Lautstärke angeglichen' : p.offsetDb < 0 ? 'Ordner ist leiser gestellt' : 'Ordner ist lauter gestellt'}: ${plural(n, 'Titel ist', 'Titel sind')} jetzt ${db(ch)} ${ch > 0 ? 'lauter' : 'leiser'}.${later}${left}`); }
    else meldung(`${jetzt < vorher ? `Ordner ist kleiner: vorher ${formatBytes(vorher)}, jetzt ${formatBytes(jetzt)}` : `Kein Platz gespart: ${formatBytes(jetzt)}`}.${later}${left}`);
    zu();
  };

  let inhalt: ComponentChildren = null;
  let knopf = job === 'level' ? 'Angleichen' : 'Kleiner machen';
  let kann = false;
  let los: () => void = () => undefined;
  if (job === 'level') {
    const wahl = LEVEL_CHOICES.findIndex((x) => x.id === levelChoiceOf(offset));
    let satz = '', klein = '';
    // Beim Messen sagt es die Fortschrittszeile darunter; hier nichts doppelt.
    if (!measured || !h) satz = lauf || problem ? rest.trim() : `${plural(mp3s.length, 'Titel wird', 'Titel werden')} gemessen …${rest}`;
    else {
      const plan = h.planLevel(measured, { boostQuietMp3: settings.value.boostQuietMp3, bitrateKbps: settings.value.bitrateKbps, offsetDb: offset, groups: h.cardLoudnessGroups(measured, entry) });
      const changes = plan.actions.some((a: any) => a.kind !== 'keep');
      const keepOnly = !!plan.already && offset !== saved;
      const kept = offset ? 'Gilt auch für Titel, die später dazukommen.' : '';
      kann = changes || keepOnly;
      knopf = keepOnly && !changes ? 'Übernehmen' : plan.offsetDb === 0 || plan.each ? 'Angleichen' : (plan.gain?.convertDb ?? 0) > 0 ? 'Lauter machen' : 'Leiser machen';
      los = async () => {
        if (!changes) { if (await merke(offset)) { const note = levelNote(offset); meldung(note ? `Ordner ist ${note}. Neue Titel bekommen das auch.` : 'So laut wie die anderen. Neue Titel bekommen das auch.'); zu(); } return; }
        await ausfuehren(measured, plan);
      };
      if (plan.lufs === undefined) { satz = `Kein Titel ließ sich messen.${rest}`; kann = false; }
      else if (plan.already) {
        satz = !offset ? `Ordner hat schon die richtige Lautstärke.${saved ? ' Leiser- oder Lauterstellen wird aufgehoben.' : ''}${rest}` : `Ordner hat schon diese Lautstärke.${rest}`;
        if (offset && offset !== saved) klein = kept;
      } else {
        const n = plan.actions.filter((a: any) => a.kind !== 'keep').length;
        if (!n) satz = `${offset ? 'So laut' : 'So laut wie die anderen Titel'} geht nur mit „Leise MP3s lauter machen“ in den Einstellungen.${rest}`;
        else if (plan.each) {
          // Lieder aus verschiedenen Alben: jedes für sich, wie beim Hinzufügen.
          const lauter = plan.each.filter((e) => (e.gain?.convertDb ?? 0) > 0).reduce((x, e) => x + e.files.length, 0), um = plan.actions.filter((a: any) => a.kind === 'convert').length, fest = mp3s.length - n;
          satz = `Lieder aus verschiedenen Alben, jedes für sich: ${[lauter ? `${lauter} lauter` : '', n - lauter > 0 ? `${n - lauter} leiser` : ''].filter(Boolean).join(', ')}.${fest > 0 ? ` ${fest} ${fest === 1 ? 'bleibt, wie er ist' : 'bleiben, wie sie sind'}.` : ''}${rest}`;
          klein = [um ? `${plural(um, 'Titel wird', 'Titel werden')} neu umgewandelt, die lautesten Stellen etwas gedämpft.` : 'Ohne Qualitätsverlust.', kept].filter(Boolean).join(' ');
        } else {
          const gn = plan.gain!, louder = gn.convertDb > 0;
          satz = `${offset ? `Ziel: etwa ${db(offset)} ${offset < 0 ? 'leiser' : 'lauter'} als die anderen Titel. ` : `Ordner ist ${louder ? 'leiser' : 'lauter'} als die anderen Titel. `}${n === 1 ? 'Der Titel wird' : `Alle ${n} Titel werden`} um ${db(gn.convertDb)} ${louder ? 'lauter' : 'leiser'}.${rest}`;
          klein = [gn.boosted ? 'Die Titel werden neu umgewandelt, die lautesten Stellen etwas gedämpft.' : 'Ohne Qualitätsverlust.', gn.quietDb && gn.quietDb >= 1 ? `Bleibt etwa ${db(gn.quietDb)} leiser, sonst würde es übersteuern.` : '', kept].filter(Boolean).join(' ');
        }
      }
    }
    inhalt = (
      <>
        <div class="list-group boxed mb-3">
          <ComboRow title="Wie laut soll der Ordner sein?" value={wahl < 0 ? -1 : wahl} disabled={!!lauf} options={[...LEVEL_CHOICES.map((x, i) => ({ value: i, label: x.label })), { value: -1, label: 'Genauer eingestellt' }]} onChange={(i) => { if (i >= 0) setOffset(LEVEL_CHOICES[i].db); }} />
          <SpinRow title="Genauer" value={offset} min={LEVEL_OFFSET_MIN_DB} max={LEVEL_OFFSET_MAX_DB} disabled={!!lauf} einheit="dB" onChange={setOffset} />
        </div>
        {satz ? <Satz>{satz}</Satz> : null}
        {klein ? <Satz dim>{klein}</Satz> : null}
      </>
    );
  } else {
    let now = 0, after = 0;
    const target = h?.shrinkTarget(speech ? 'speech' : 'music', settings.value.bitrateKbps);
    if (h && target) for (const r of mp3s) { now += r.size ?? 0; const est = r.durationSec ? h.convertedSize(r.durationSec, target, 2) : (r.size ?? 0); after += est < (r.size ?? 0) * 0.85 ? est : (r.size ?? 0); }
    kann = mp3s.length > 0 && !!h;
    los = async () => {
      if (!h) return;
      const m = await messen(h, level);
      if (!m) return;
      const p = h.planShrink(m, h.shrinkTarget(speech ? 'speech' : 'music', settings.value.bitrateKbps), { level, offsetDb: saved });
      // Nothing to make smaller: the files stay as they are, also when only the loudness would change.
      if (!p.actions.some((a: any) => a.kind === 'convert')) { setProblem('Die Titel sind schon so klein.'); return; }
      await ausfuehren(m, p);
    };
    inhalt = (
      <>
        <div class="list-group boxed mb-3">
          <ComboRow title="Wofür" value={speech ? 0 : 1} disabled={!!lauf} options={[{ value: 0, label: 'Sprache (Mono)' }, { value: 1, label: 'Musik (Stereo)' }]} onChange={(v) => setSpeech(v === 0)} />
          <SwitchRow title="Dabei auch die Lautstärke angleichen" subtitle={saved ? `Wie eingestellt: ${levelNote(saved)}.` : 'So laut wie die anderen Titel.'} checked={level} disabled={!!lauf} onChange={setLevel} />
        </div>
        <Satz>Die Titel werden neu umgewandelt und brauchen weniger Platz.{rest}</Satz>
        <Satz dim>
          {speech ? 'Mono mit 64 kbit/s.' : `Stereo mit ${target?.bitrateKbps ?? settings.value.bitrateKbps} kbit/s.`}
          {now && after < now ? ` Jetzt ${formatBytes(now)}, danach etwa ${formatBytes(after)}.` : now ? ' Spart kaum Platz.' : ''} Nicht rückgängig zu machen. Bilder in den Dateien fallen weg.
        </Satz>
      </>
    );
  }
  return (
    <Dialog
      titel={job === 'level' ? 'Lautstärke anpassen' : 'Ordner kleiner machen'}
      zu={lauf ? () => ctrl.current?.abort() : zu}
      footer={lauf ? <AnhaltenKnopf onClick={() => ctrl.current?.abort()} /> : <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!kann} onClick={() => void los()}>{knopf}</Knopf></>}
    >
      <Problem text={problem} />
      {inhalt}
      {lauf ? <Fortschritt text={lauf.text} wert={lauf.wert} /> : null}
    </Dialog>
  );
}

// ====================================================================== Titelansagen

export function ansageDialog(nr: number, mode: 'add' | 'remove', rows: TrackRow[]) {
  if (!darfAendern()) return;
  void dialog((zu) => <AnsageDialog nr={nr} mode={mode} rows={rows} zu={zu} />, { karte: true });
}

function AnsageDialog({ nr, mode, rows, zu }: { nr: number; mode: 'add' | 'remove'; rows: TrackRow[]; zu: () => void }) {
  const karte = useKarte();
  const key = useKey();
  const name = folderName(nr);
  const speech = platform.value?.speech;
  const [withNumber, setWithNumber] = useState(false);
  const [probe, setProbe] = useState(0);
  const [noted, setNoted] = useState<string[] | null>(null);
  const [unlesbar, setUnlesbar] = useState(0);
  const [lauf, setLauf] = useState<{ text: string; wert: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const v = voice.value;
  useEffect(() => {
    if (mode === 'add') void lookForVoice();
    else void (async () => {
      const [announce, { readTags }] = await Promise.all([import('../../../src/core/audio/announce'), import('../../../src/core/audio/id3')]);
      const found: string[] = [];
      let nicht = 0;
      try {
        const dir = await karte.volume.root.dir(name);
        for (const r of rows) {
          if (!isMp3(r.file)) continue;
          try { if (announce.parseMark((await readTags(await dir.source(r.file))).tags.announcement)) found.push(r.file); } catch (e) { console.error(e); nicht++; }
        }
        if (nicht) setProblem(nicht === 1 ? 'Ein Titel ließ sich nicht lesen.' : `${nicht} Titel ließen sich nicht lesen.`);
      } catch (e) { nicht++; setProblem(`Der Ordner ließ sich nicht lesen: ${messageOf(e)}`); }
      setUnlesbar(nicht);
      setNoted(found);
    })();
    return () => ctrl.current?.abort();
  }, []);
  const ziele = announceTargets(rows, withNumber);
  const bereit = mode === 'add' ? v?.kind === 'ready' && ziele.length > 0 : !!noted?.length;

  const anhoeren = async () => {
    const t = ziele[probe];
    if (!t || !speech) return;
    const announce = await import('../../../src/core/audio/announce');
    void spiele(`probe-${t.file}`, async () => new Blob([(await announce.encodeAnnouncement(await speech.say(t.text), { sampleRate: 44100, channels: 1, bitrateKbps: 96 })) as BlobPart], { type: 'audio/mpeg' }), { name: 'probe.mp3' });
  };
  const los = async () => {
    stoppe();
    setProblem(null);
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before) { setProblem('Ordner nicht mehr auf der SD-Karte.'); return; }
    const announce = await import('../../../src/core/audio/announce');
    const files = mode === 'add' ? ziele.map((t) => t.file) : (noted ?? []);
    const textOf = new Map(ziele.map((t) => [t.file, t.text]));
    const written: Rewritten[] = [], skipped: string[] = [];
    let replaced = 0, failure: unknown = null, stimmeWeg = false;
    const c = (ctrl.current = new AbortController());
    const sag = (i: number) => setLauf({ text: `${mode === 'add' ? 'Ansagen werden eingesprochen' : 'Ansagen werden entfernt'} … ${i} von ${files.length}. ${bleibDran()}`, wert: i / Math.max(1, files.length) });
    sag(0);
    try {
      await writeGuard.during('tracks', () => workOnCard(key, async (root) => {
        const dir = await root.dir(name);
        for (let i = 0; i < files.length && !c.signal.aborted; i++) {
          const f = files[i];
          try {
            const src = await dir.source(f);
            if (mode === 'add') {
              const r = await announce.announceTrack(src, async () => { try { return await speech!.say(textOf.get(f)!); } catch (e) { stimmeWeg = true; throw e; } }, { signal: c.signal });
              await dir.write(f, r.blob);
              if (r.replaced) replaced++;
              written.push({ file: f, oldSize: src.size, size: r.blob.size, durationSec: r.durationSec });
            } else {
              const r = await announce.unannounceTrack(src, { signal: c.signal });
              if (!r) skipped.push(f);
              else { await dir.write(f, r.blob); written.push({ file: f, oldSize: src.size, size: r.blob.size, durationSec: r.durationSec }); }
            }
          } catch (e) {
            if (isAbortError(e)) break;
            if (stimmeWeg || isWriteDenied(e) || isAccessLost(e) || isCardGone(e)) { failure = e; break; }
            skipped.push(f);
          }
          sag(i + 1);
        }
        if (!isCardGone(failure)) await afterRewrite(dir, nr, before, written, key);
      }));
    } catch (e) { failure ??= e; }
    setLauf(null);
    if (failure && !isAbortError(failure)) { setProblem(`${messageOf(failure)}${written.length ? ` ${plural(written.length, 'Titel ist', 'Titel sind')} schon fertig.` : ' Es wurde nichts geändert.'}`); return; }
    if (mode === 'add') {
      const rest = skipped.length ? ` Unverändert, weil die Datei dafür nicht passt: ${namen(rows, skipped)}.` : '';
      const again = replaced ? ` ${plural(replaced, 'Titel hatte', 'Titel hatten')} schon eine Ansage, sie ist jetzt neu.` : '';
      meldung(written.length ? `${plural(written.length, 'Titel hat', 'Titel haben')} jetzt eine Ansage.${again}${rest}` : `Keine Ansage dazugekommen. ${c.signal.aborted ? 'Angehalten, bevor ein Titel fertig war.' : `Die Dateien passen nicht dafür.${rest}`}`);
    } else {
      const rest = skipped.length ? ` Bei ${namen(rows, skipped)} hat sich der Anfang seit der Ansage verändert, darum bleiben sie, wie sie sind.` : '';
      meldung(written.length ? `${plural(written.length, 'Ansage', 'Ansagen')} entfernt. ${written.length === 1 ? 'Der Titel ist' : 'Die Titel sind'} wieder wie vorher.${rest}` : `Nichts entfernt. ${c.signal.aborted ? 'Angehalten, bevor ein Titel fertig war.' : `Keine Ansage ließ sich sicher abschneiden.${rest}`}`);
    }
    zu();
  };

  return (
    <Dialog
      titel={mode === 'add' ? 'Titelansagen hinzufügen' : 'Titelansagen entfernen'}
      zu={lauf ? () => ctrl.current?.abort() : zu}
      footer={lauf ? <AnhaltenKnopf onClick={() => ctrl.current?.abort()} /> : <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!bereit} onClick={() => void los()}>{mode === 'add' ? 'Ansagen hinzufügen' : 'Ansagen entfernen'}</Knopf></>}
    >
      <Problem text={problem} />
      {mode === 'add' ? (
        v?.kind === 'web' ? (
          <Callout>{WEB_VOICE_TEXT}</Callout>
        ) : (
          <>
            <div class="list-group boxed mb-3">
              <Row
                title="Stimme"
                subtitle={!v || v.kind === 'looking' ? 'Stimme des Computers wird gesucht …' : v.kind === 'ready' ? `${voiceLabel(v.info)}${v.note ? `\n${v.note}` : ''}` : v.kind === 'none' ? v.text : 'Titelansagen gehen hier nicht.'}
                suffix={v?.kind === 'none' ? <Knopf onClick={() => void lookForVoice(true)}>Noch einmal suchen</Knopf> : null}
              />
              <SwitchRow title="Nummer mitsagen" subtitle={`Zum Beispiel „Titel 3. ${ziele[2]?.title ?? ziele[0]?.title ?? 'Der Hund'}“`} checked={withNumber} onChange={setWithNumber} />
              <ComboRow title="Probe mit diesem Titel" value={probe} disabled={v?.kind !== 'ready'} options={ziele.map((t, i) => ({ value: i, label: t.title }))} onChange={setProbe} />
              <Row title="Probe anhören" suffix={<Knopf art="flat" circular icon={spieltGerade(`probe-${ziele[probe]?.file}`) ? 'pause-fill' : 'play-fill'} label="Probe anhören" disabled={v?.kind !== 'ready'} onClick={() => void anhoeren()} />} />
            </div>
            <Satz dim>Vorhandene Ansagen werden ersetzt.</Satz>
          </>
        )
      ) : (
        <Satz>{noted === null ? 'Ansagen werden gesucht …' : noted.length ? `${plural(noted.length, 'Titel hat', 'Titel haben')} eine Ansage von der App.` : unlesbar ? null : 'Kein Titel hat eine Ansage von der App.'}</Satz>
      )}
      {lauf ? <Fortschritt text={lauf.text} wert={lauf.wert} /> : null}
    </Dialog>
  );
}

// ====================================================================== Titel-Infos bearbeiten

export function infoDialog(nr: number, focus: string | undefined, rows: TrackRow[]) {
  if (!card.value || !darfAendern()) return;
  void dialog((zu) => <InfoDialog nr={nr} focus={focus} rows={rows} zu={zu} />);
}

const gleicheBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Ein kleines Bild aus dem Speicher. */
function BildAus({ bild }: { bild: PictureToWrite }) {
  const [adresse, setAdresse] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([bild.data as BlobPart], { type: bild.mime }));
    setAdresse(u);
    return () => URL.revokeObjectURL(u);
  }, [bild]);
  return adresse ? <img src={adresse} alt="" /> : null;
}
/** Was von den Bildern in den Dateien schon gelesen ist: nur das erste, 255 wären zu viel Speicher. */
interface InDateien { dateien: ReadonlySet<string>; erstes: PictureToWrite | null; gleich: boolean }

/**
 * „Cover in den MP3-Dateien“: andere Programme und Player zeigen es dann auch.
 * `neu` undefined: bleibt, wie es ist; null: herausnehmen.
 */
function CoverInDateien({ da, schreibbar, ordner, neu, setze, disabled }: { da: InDateien; schreibbar: number; ordner: PictureToWrite | null; neu: PictureToWrite | null | undefined; setze: (c: PictureToWrite | null | undefined) => void; disabled: boolean }) {
  const n = da.dateien.size, offen = neu !== undefined, jetzt = offen ? neu : da.erstes;
  // Steht das Cover vom Ordner schon überall drin, gibt es nichts einzufügen.
  const schonDrin = !!da.erstes && !!ordner && n === schreibbar && da.gleich && gleicheBytes(da.erstes.data, ordner.data);
  const text = offen ? (neu ? (schreibbar === 1 ? 'Kommt in die Datei' : `Kommt in alle ${schreibbar} Dateien`) : 'Wird entfernt')
    : !n ? 'Keins' : n < schreibbar ? `In ${n} von ${schreibbar} Dateien` : da.gleich ? 'In allen Dateien' : 'In allen Dateien, verschieden';
  return (
    <Row title="Cover in den MP3-Dateien" subtitle={text} class="cover-in-dateien"
      prefix={<span class="datei-cover" aria-hidden="true">{jetzt ? <BildAus bild={jetzt} /> : <Icon name="image" />}</span>}
      suffix={offen ? <Knopf disabled={disabled} onClick={() => setze(undefined)}>Zurücknehmen</Knopf> : (
        <>
          {ordner && !schonDrin ? <Knopf disabled={disabled} onClick={() => setze(ordner)}>{n ? 'Cover vom Ordner nehmen' : 'Cover einfügen'}</Knopf> : null}
          {n ? <Knopf art="flat" icon="trash" label="Cover aus den Dateien entfernen" disabled={disabled} onClick={() => setze(null)} /> : null}
        </>
      )} />
  );
}

function InfoDialog({ nr, focus, rows, zu }: { nr: number; focus?: string; rows: TrackRow[]; zu: () => void }) {
  // Bleibt bei einem Kartenwechsel offen, damit nichts Getipptes verloren geht; nur „Speichern“ ist dann zu.
  const s = useRef(card.peek() as CardState).current;
  const key = useKey();
  const grund = useGrund();
  const name = folderName(nr);
  const entry = s.catalog?.folders[name];
  const title = entry?.title ?? `Ordner ${name}`;
  const artist = entry?.artist;
  const [lesen, setLesen] = useState<number | null>(0);
  const [lauf, setLauf] = useState<{ text: string; wert: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [draft, setDraft] = useState<any>(null);
  const [suchtNoch, setSucht] = useState(false);
  const current = useRef<Map<string, any>>(new Map());
  const start = useRef<any>(null);
  const [inDateien, setInDateien] = useState<InDateien>({ dateien: new Set(), erstes: null, gleich: true });
  const [ordnerCover, setOrdnerCover] = useState<PictureToWrite | null>(null);
  const [neuesCover, setNeuesCover] = useState<PictureToWrite | null | undefined>(undefined);
  const stop = useRef(false);
  useEffect(() => {
    const ctl = new AbortController();
    void (async () => {
      try {
        const dir = await s.volume.root.dir(name);
        const mit = new Set<string>();
        let erstes: PictureToWrite | null = null, gleich = true;
        const onCover = (datei: string, c: PictureToWrite) => { mit.add(datei); if (!erstes) erstes = c; else if (!gleicheBytes(erstes.data, c.data)) gleich = false; };
        current.current = await readFolderTags(dir, rows.map((r) => r.file), { signal: ctl.signal, onProgress: (n: number) => setLesen(n / Math.max(1, rows.length)), onCover }) as any;
        if (ctl.signal.aborted) return;
        setInDateien({ dateien: mit, erstes, gleich });
        const d = suggestTags(rows.map((r) => ({ file: r.file, number: r.number, mp3: isMp3(r.file), tags: current.current.get(r.file), title: r.title, titleAuto: r.titleAuto, untitled: r.untitled })) as any, { title, artist });
        start.current = d;
        setDraft(d);
      } catch (e) { if (!ctl.signal.aborted && !isAbortError(e)) setProblem(`Die Infos ließen sich nicht lesen. ${messageOf(e)}`); }
      setLesen(null);
    })();
    const bild = entry?.cover ? s.covers.get(entry.cover) : undefined;
    if (bild) void fileCover(bild).then((c) => { if (!ctl.signal.aborted) setOrdnerCover(c); }).catch((e) => console.error(e));
    return () => ctl.abort();
  }, []);
  /** Was „Speichern“ schreibt. */
  const aenderungen = () => {
    const infos = changedFiles(draft, current.current as any);
    return neuesCover === undefined ? infos : withCover(draft, current.current as any, infos, neuesCover, inDateien.dateien);
  };
  const schreibbar: number = draft ? draft.tracks.filter((t: any) => t.writable).length : 0;
  const titelZu = (t: string, f: any) => (f?.auto ? `${t} · ${AUTO}` : f?.mixed ? `${t} · verschieden` : t);
  const ch = draft ? aenderungen() : [];
  const dp = draft ? draftProblem(draft) : null;
  const feld = (t: string, f: any, setze: (v: string) => void, disabled?: boolean) => <EntryRow title={titelZu(t, f)} value={f?.value ?? ''} disabled={disabled || !!lauf} onInput={setze} />;

  /** Titel am Klang erkennen; was dort angehakt ist, steht danach in den Feldern. Geschrieben wird erst mit „Speichern“. */
  const amKlang = (dateien: string[], hinweis?: string) => {
    if (!klangDa() || !dateien.length) return false;
    klangDialog({
      titel: dateien.map((file) => ({ file, durationSec: rows.find((r) => r.file === file)?.durationSec, quelle: async () => (await s.volume.root.dir(name)).source(file) })),
      entwurf: draft, hinweis,
      uebernehmen: (l) => { setDraft((d: any) => withSound(d, l)); meldung(`${plural(l.length, 'Titel', 'Titel')} übernommen. Noch nicht gespeichert.`); },
    });
    return true;
  };
  // „Im Internet suchen“ geht zwei Wege: erst das ganze Album nach Namen, Titelzahl und Längen, sonst jeder Titel am Klang.
  const klangStatt = (hinweis?: string) => amKlang(draft.tracks.filter((t: any) => t.writable).map((t: any) => t.file), hinweis);
  const suchen = async () => {
    setSucht(true);
    const album = draft.album.value.trim() || title;
    try {
      // Ein Ordner ohne Namen: gleich am Klang, die Albumsuche hätte nichts zum Suchen.
      if (isPlaceholderTitle(album) && klangStatt()) return;
      const found = await lookupAlbumTracks({ album, artist: draft.artist.value.trim() || artist, durations: rows.map((r) => r.durationSec) }, { fetchFn: coverFetch });
      if (!found && klangStatt(`iTunes und MusicBrainz kennen kein passendes Album „${tidyName(album) ?? album}“.`)) return;
      if (!found) { meldung(`Kein Album „${tidyName(album) ?? album}“ mit ${rows.length} Titeln in passender Länge gefunden`); return; }
      const r = withLookup(draft, found);
      setDraft(r.draft);
      const any = r.titles || r.album || r.artist;
      meldung(`${r.titles ? `${r.titles === 1 ? 'Ein Titelname' : `${r.titles} Titelnamen`} gefunden` : any ? 'Album gefunden' : 'Album gefunden, die Infos passen schon'}. Von ${found.source}.${any ? ' Noch nicht gespeichert.' : ''}`);
    } catch (e) { if (!isAbortError(e) && !klangStatt('iTunes und MusicBrainz antworten nicht.')) setProblem(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`); }
    finally { setSucht(false); }
  };
  /** Der Ordner ging inzwischen weg (in einem anderen Tab gelöscht): sagen und schließen, statt nichts zu tun. */
  const ordnerWeg = () => {
    const c = card.peek();
    if (!c?.scan || !key || !isCard(c, key) || c.scan.folders.some((x) => x.number === nr)) return false;
    meldeFehler(`Nicht gespeichert: Ordner ${name} gibt es auf der SD-Karte nicht mehr.`);
    zu();
    return true;
  };
  const speichern = async () => {
    const changes = aenderungen();
    const before = card.value?.scan?.folders.find((x) => x.number === nr);
    if (!changes.length || ordnerWeg()) return;
    if (!before) { setProblem('Ordner nicht mehr auf der SD-Karte.'); return; }
    stoppeWenn(imOrdner(nr));
    stop.current = false; setProblem(null);
    setLauf({ text: 'Infos werden gespeichert …', wert: 0 });
    let r: any;
    try {
      r = await writeGuard.during('tags', () => workOnCard(key, async (root) => {
        const dir = await root.dir(name);
        const res = await writeTagChanges(dir, changes, { stop: () => stop.current, onProgress: (done: number, total: number) => setLauf({ text: `Infos werden gespeichert … ${done} von ${total}`, wert: done / Math.max(1, total) }) });
        if (res.written.length) {
          try {
            await removeTwins(dir, res.written.map((w: any) => w.file)).catch(() => undefined);
            let scan = await rescan(key).catch(() => undefined);
            if (!verpackt() && !isOutOfOrder(before.tracks)) { const now = scan?.folders.find((x) => x.number === nr); if (now && isOutOfOrder(now.tracks)) scan = (await fixOrder(root, scan, [nr], key).catch(() => undefined))?.scan ?? scan; }
            const after = scan?.folders.find((x) => x.number === nr);
            const sizes = new Map(res.written.map((w: any) => [w.file.toLowerCase(), w.size]));
            const afterPrint = after ? folderFingerprint(after) : folderFingerprint({ ...before, tracks: before.tracks.map((t) => ({ ...t, size: (sizes.get(t.name.toLowerCase()) as number) ?? t.size })) });
            const known = !!card.value?.catalog?.folders[name];
            // Angehalten oder nicht überall geklappt: Name und Interpret des Ordners bleiben, bis alle Dateien sie haben.
            const names = res.skipped.length || res.failed.length ? undefined : folderNamesAfter(card.value?.catalog?.folders[name]?.title, start.current, draft);
            await updateCatalog((c) => { const e = c.folders[name] ?? (c.folders[name] = emptyEntry(nr)); noteRetagged(e, res.written, { fingerprint: { before: folderFingerprint(before), after: afterPrint }, names }); }, { touchFolders: known ? [] : [nr], key });
            noteWrittenTags(s.volume.id, name, res.written.map((w: any) => ({ file: w.file, oldSize: w.oldSize, size: w.size, title: w.tags.title, artist: w.tags.artist, albumArtist: w.tags.albumArtist, album: w.tags.album })));
          } catch (e) { meldeFehler(`Die Dateien haben die neuen Infos, die Übersicht ließ sich aber nicht speichern. ${messageOf(e)}`); }
        }
        return res;
      }));
    } catch (e) { setLauf(null); if (!ordnerWeg()) setProblem(`Gespeichert wurde nichts. ${messageOf(e)}`); return; }
    setLauf(null);
    const total = r.written.length + r.failed.length + r.skipped.length;
    if (!r.failed.length) { meldung(!r.skipped.length ? `Titel-Infos gespeichert. ${plural(r.written.length, 'Datei hat', 'Dateien haben')} die neuen Infos.` : `Angehalten: ${r.written.length} von ${total} Dateien haben die neuen Infos.`); zu(); return; }
    setDraft(settled(draft, new Set(r.written.map((w: any) => w.file))));
    for (const w of r.written) current.current.set(w.file, { ...w.tags, track: w.tags.track === undefined ? undefined : String(w.tags.track), disc: w.tags.disc === undefined ? undefined : String(w.tags.disc) });
    const first = r.failed[0];
    setProblem([r.written.length ? `${r.written.length} von ${total} Dateien haben die neuen Infos.` : 'Keine Datei hat die neuen Infos bekommen.', `Nicht geklappt hat es bei ${namen(rows, r.failed.map((f: any) => f.file))}. ${failedFileLine(messageOf(first.error), r.written.length > 0, first.file)}`].join(' '));
  };
  // Getipptes und Gefundenes; wieder zurückgetippt zählt nicht.
  const inhalt = (d: any) => JSON.stringify([d.artist, d.album, d.albumArtist, d.year, d.genre].map((x) => x?.value ?? '').concat(d.tracks.flatMap((t: any) => [t.title, t.track, t.artist, t.album].map((x) => x?.value ?? ''))));
  const ab = () => void verwerfenFrage(!!draft && (inhalt(draft) !== inhalt(start.current) || neuesCover !== undefined), zu);
  const i = draft && focus ? draft.tracks.findIndex((t: any) => t.file === focus) : -1;
  return (
    <Dialog
      titel="Titel-Infos bearbeiten"
      groesse="lg"
      enter={!lauf && ch.length && !dp && !grund ? () => void speichern() : undefined}
      zu={lauf ? () => (stop.current = true) : ab}
      footer={lauf ? <AnhaltenKnopf onClick={() => { stop.current = true; }} /> : <><Knopf onClick={ab}>Abbrechen</Knopf><Knopf art="suggested" disabled={!ch.length || !!dp || !!grund} onClick={() => void speichern()}>Speichern</Knopf></>}
    >
      <Problem text={problem ?? grund ?? (dp ? (dp.field === 'year' ? 'Das Jahr ist keine Jahreszahl.' : 'Eine Nummer ist keine Zahl.') : null)} />
      {lesen !== null ? <Fortschritt text="Infos werden gelesen …" wert={lesen} /> : null}
      {draft ? (
        <>
          <Group title="Für den ganzen Ordner" suffix={<Knopf art="flat" icon="search" busy={suchtNoch} onClick={() => void suchen()}>Im Internet suchen</Knopf>}>
            {feld('Interpret', draft.artist, (v) => setDraft(setFolderField(draft, 'artist', v)))}
            {feld('Album', draft.album, (v) => setDraft(setFolderField(draft, 'album', v)))}
            <ExpanderRow title="Mehr">
              {feld('Album-Interpret', draft.albumArtist, (v) => setDraft(setFolderField(draft, 'albumArtist', v)))}
              {feld('Jahr', draft.year, (v) => setDraft(setFolderField(draft, 'year', v)))}
              {feld('Genre', draft.genre, (v) => setDraft(setFolderField(draft, 'genre', v)))}
            </ExpanderRow>
            {schreibbar && lesen === null && (inDateien.dateien.size || entry?.cover) ? <CoverInDateien da={inDateien} schreibbar={schreibbar} ordner={ordnerCover} neu={neuesCover} setze={setNeuesCover} disabled={!!lauf} /> : null}
          </Group>
          {i >= 0 ? (
            <Group title="Dieser Titel" suffix={klangDa() && draft.tracks[i].writable ? <Knopf art="flat" disabled={!!lauf} onClick={() => void amKlang([focus!])}>Am Klang erkennen</Knopf> : undefined}>
              {feld('Titel', draft.tracks[i].title, (v) => setDraft(setTrackField(draft, i, 'title', v)))}
              {feld('Nummer', draft.tracks[i].track, (v) => setDraft(setTrackField(draft, i, 'track', v)))}
              {feld('Eigener Interpret', draft.tracks[i].artist ?? { value: '' }, (v) => setDraft(setTrackField(draft, i, 'artist', v)))}
              {feld('Eigenes Album', draft.tracks[i].album ?? { value: '' }, (v) => setDraft(setTrackField(draft, i, 'album', v)))}
            </Group>
          ) : null}
          <Group title="Titel" desc="Dateinamen und Nummern bleiben, wie sie sind.">
            {draft.tracks.map((t: any, k: number) => (
              <div key={t.file}>{feld(t.writable ? String(t.number).padStart(3, '0') : `${String(t.number).padStart(3, '0')} · keine MP3, bleibt so`, t.title, (v) => setDraft(setTrackField(draft, k, 'title', v)), !t.writable)}</div>
            ))}
          </Group>
        </>
      ) : null}
      {lauf ? <Fortschritt text={lauf.text} wert={lauf.wert} /> : null}
    </Dialog>
  );
}

// ====================================================================== Zuschneiden

export interface SchnittInfo { index: Mp3Index; plan: any; untouched: boolean }

/** Ein Stück aus der Mitte: ein Achtel des Titels, höchstens 20 Sekunden (wie GTK). */
const STUECK_MAX = 20;
const AB_HIER_SPANNE = 40;
const LINEAL = 20;
const GRIFF_PX = 12;

/**
 * Zuschneiden: Wellenbild aus den Pegeln beim Durchlesen der MP3,
 * Griffe am Anfang, am Ende und an Stücken aus der Mitte zum Ziehen (rasten in Pausen ein), Klick setzt die
 * Abspielmarke, Leertaste spielt, Strg+Mausrad oder Lupen vergrößern, Strg+Z nimmt zurück. Regeln aus features/trim/model.ts.
 */
export function SchnittEditor({ source, k, initial, cutFrom, onChange, disabled, children }: { source: ByteSource; k: string; initial?: TrimEdit; cutFrom?: number; onChange: (e: TrimEdit | null, i: SchnittInfo | null) => void; disabled?: boolean; children?: ComponentChildren }) {
  const [idx, setIdx] = useState<Mp3Index | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [hist, setHist] = useState<History | null>(null);
  const [helfer, setHelfer] = useState<any>(null);
  const [welle, setWelle] = useState<{ pyramide: PeakPyramid; pausen: number[] } | null>(null);
  const [ansicht, setAnsicht] = useState<View>({ fromSec: 0, toSec: 1 });
  const [marke, setMarke] = useState(0);
  const [zug, setZug] = useState<{ griff: Grip; edit: TrimEdit } | null>(null);
  const leinwand = useRef<HTMLCanvasElement>(null);
  const [breite, setBreite] = useState(600);
  useEffect(() => {
    let lebt = true;
    void (async () => {
      try {
        // Lässt sich der Teil nicht laden, ist das kein Fehler der Datei: Meldung mit „Neu laden“.
        const teile = await nachladen(() => Promise.all([import('../../../src/core/audio/mp3frames'), import('../../../src/core/audio/trimedit'), import('../../../src/core/audio/mp3levels'), import('../../../src/core/audio/silence')]));
        if (!teile) { if (lebt) setFehler('Zuschneiden geht gerade nicht.'); return; }
        const [{ scanMp3 }, te, { FrameLevels }, { findPauses }] = teile;
        const pegel = new FrameLevels();
        const ix = await scanMp3(source, { onFrame: pegel.onFrame });
        if (!lebt) return;
        try {
          const p = pegel.power();
          if (pegel.frameSec && p.length) setWelle({ pyramide: new PeakPyramid(p, pegel.frameSec), pausen: findPauses(p, pegel.frameSec, { minPauseSec: 0.3 }).map((x) => x.cutSec) });
        } catch { /* ohne Wellenbild */ }
        setHelfer(te);
        setIdx(ix);
        const lang = ix.durationSec;
        const ganz = te.wholeTrack(lang);
        const abHier = !initial && cutFrom !== undefined && cutFrom > 1 && cutFrom < lang - 0.1;
        // „Ab hier abschneiden“: das Ende steht dort, ein Rückgängig bringt den ganzen Titel zurück.
        setHist(abHier ? commit(startHistory(ganz), { ...ganz, endSec: cutFrom! }) : startHistory(initial ?? ganz));
        setAnsicht(abHier ? viewAround(cutFrom!, Math.min(lang, AB_HIER_SPANNE), lang) : wholeView(lang));
        setMarke(abHier ? Math.max(0, cutFrom! - 5) : (initial ?? ganz).startSec);
      } catch (e) { if (lebt) setFehler(`Zuschneiden geht bei dieser Datei nicht. ${messageOf(e)}`); }
    })();
    return () => { lebt = false; if (hoeren.value?.key.startsWith(k)) stoppe(); };
  }, [source]);
  const edit = zug?.edit ?? hist?.edit;
  useEffect(() => {
    if (!idx || !hist || !helfer) { onChange(null, null); return; }
    onChange(hist.edit, { index: idx, plan: helfer.planTrimEdit(idx, hist.edit), untouched: helfer.isUntouched(hist.edit, idx.durationSec) });
  }, [hist?.edit, idx]);
  const key = `${k}-schnitt`;
  const h = hoeren.value?.key === key ? hoeren.value : null;
  const lang = idx?.durationSec ?? 1;
  const kopf = h ? h.at : marke;
  // Beim Abspielen läuft die Ansicht mit.
  useEffect(() => { if (h?.laeuft) setAnsicht((v) => showTime(v, h.at, lang)); }, [h?.at]);
  // Breite der Fläche (schmale Fenster, Drehen am Tablet).
  useEffect(() => {
    const c = leinwand.current;
    if (!c) return;
    const ro = new ResizeObserver(() => setBreite(Math.max(100, c.clientWidth)));
    ro.observe(c);
    return () => ro.disconnect();
  }, [!!idx]);
  // Zeichnen.
  useEffect(() => {
    const c = leinwand.current;
    if (!c || !edit) return;
    const dpr = window.devicePixelRatio || 1;
    const W = breite, H = 190;
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    const g = c.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const st = getComputedStyle(c);
    const ak = st.getPropertyValue('--adw-accent').trim() || '#7b3fa0';
    const griffFarbe = st.getPropertyValue('--schnitt-griff').trim() || ak;
    const fg = st.color;
    const x = (t: number) => ((t - ansicht.fromSec) / (ansicht.toSec - ansicht.fromSec)) * W;
    const oben = LINEAL, hh = H - LINEAL, mitte = oben + hh / 2;
    // Lineal
    const spanne = ansicht.toSec - ansicht.fromSec;
    const schritt = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].find((s) => (s / spanne) * W >= 80) ?? 3600;
    g.fillStyle = fg; g.globalAlpha = 0.55; g.font = '11px system-ui, sans-serif'; g.textBaseline = 'top';
    for (let s = Math.ceil(ansicht.fromSec / schritt) * schritt; s <= ansicht.toSec; s += schritt) {
      const px = x(s);
      g.fillRect(Math.round(px), LINEAL - 5, 1, 4);
      g.fillText(schritt < 1 ? clockTime(s) : clockTime(s, false), px + 3, 2);
    }
    g.globalAlpha = 1;
    const drin = (s: number) => s >= edit.startSec && s <= edit.endSec && !edit.cuts.some((q) => s >= q.fromSec && s <= q.toSec);
    const balken = 3, luecke = 1, n = Math.max(1, Math.floor(W / (balken + luecke)));
    const hoch = welle ? welle.pyramide.columns(ansicht.fromSec, ansicht.toSec, n) : null;
    for (let i = 0; i < n; i++) {
      const px = i * (balken + luecke);
      const s = ansicht.fromSec + ((px + balken / 2) / W) * spanne;
      const hb = Math.max(1, (hoch ? hoch[i] : 0.04) * (hh / 2 - 4));
      const an = drin(s);
      g.fillStyle = an ? ak : fg; g.globalAlpha = an ? 1 : 0.22;
      g.fillRect(px, mitte - hb, balken, hb * 2);
    }
    g.fillStyle = fg; g.globalAlpha = 0.06;
    const flaeche = (a: number, b: number) => { const xa = Math.max(0, x(a)), xb = Math.min(W, x(b)); if (xb > xa) g.fillRect(xa, oben, xb - xa, hh); };
    flaeche(ansicht.fromSec, edit.startSec); flaeche(edit.endSec, ansicht.toSec);
    for (const q of edit.cuts) flaeche(q.fromSec, q.toSec);
    g.globalAlpha = 1;
    const griff = (s: number, rechts: boolean, aktiv: boolean) => {
      const gx = x(s); if (gx < -GRIFF_PX || gx > W + GRIFF_PX) return;
      g.fillStyle = griffFarbe;
      g.fillRect(gx - (aktiv ? 2.5 : 1.5), oben, aktiv ? 5 : 3, hh);
      const bw = 12, bh = 34, bx = rechts ? gx - 1.5 : gx - bw + 1.5, y0 = mitte - bh / 2;
      g.beginPath(); (g as any).roundRect ? (g as any).roundRect(bx, y0, bw, bh, 4) : g.rect(bx, y0, bw, bh); g.fill();
      g.fillStyle = '#fff'; g.globalAlpha = 0.9;
      for (const d of [-5, 0, 5]) g.fillRect(bx + bw / 2 - 3, mitte + d - 0.75, 6, 1.5);
      g.globalAlpha = 1;
    };
    const ist = (gr: Grip) => !!zug && sameGrip(zug.griff, gr);
    griff(edit.startSec, true, ist({ kind: 'start' })); griff(edit.endSec, false, ist({ kind: 'end' }));
    edit.cuts.forEach((q, i) => { griff(q.fromSec, false, ist({ kind: 'from', cut: i })); griff(q.toSec, true, ist({ kind: 'to', cut: i })); });
    if (kopf >= ansicht.fromSec && kopf <= ansicht.toSec) {
      const kx = x(kopf);
      g.fillStyle = fg; g.globalAlpha = 0.95;
      g.fillRect(kx - 1, oben, 2, hh);
      g.beginPath(); g.moveTo(kx - 6, oben); g.lineTo(kx + 6, oben); g.lineTo(kx, oben + 8); g.closePath(); g.fill();
      g.globalAlpha = 1;
    }
  });
  if (fehler) return <Callout tone="warning">{fehler}</Callout>;
  if (!idx || !hist || !edit) return <Fortschritt text="Titel wird gelesen …" />;
  const spanne = ansicht.toSec - ansicht.fromSec;
  const zuSec = (clientX: number) => { const r = leinwand.current!.getBoundingClientRect(); return ansicht.fromSec + ((clientX - r.left) / Math.max(1, r.width)) * spanne; };
  const pxVon = (t: number) => ((t - ansicht.fromSec) / spanne) * breite;
  const griffBei = (clientX: number): Grip | null => {
    const r = leinwand.current!.getBoundingClientRect();
    const px = clientX - r.left;
    const alle: Grip[] = [{ kind: 'start' }, { kind: 'end' }, ...edit.cuts.flatMap((_, i) => [{ kind: 'from', cut: i } as Grip, { kind: 'to', cut: i } as Grip])];
    let best: Grip | null = null, d = GRIFF_PX;
    for (const gr of alle) { const e = Math.abs(pxVon(gripTime(edit, gr)) - px); if (e <= d) { d = e; best = gr; } }
    return best;
  };
  const neu = (e: TrimEdit | null) => { if (!e) return false; setHist(commit(hist, e)); return true; };
  const abspielen = (ab?: number) => {
    if (h && ab === undefined) { void spiele(key, async () => source); return; }
    let von = playableFrom(hist.edit, ab ?? kopf);
    if (von === null) von = hist.edit.startSec;
    setMarke(von);
    void spiele(key, async () => source, { name: source.name, dauer: lang, ab: von, sprung: (t) => playableFrom(hist.edit, t) });
  };
  const markeAuf = (t: number) => {
    const s = Math.max(0, Math.min(lang, t));
    setMarke(s);
    if (h?.laeuft) abspielen(s); else if (h) stoppe();
  };
  const zoom = (f: number, um?: number) => setAnsicht(zoomView(ansicht, f, um ?? (kopf >= ansicht.fromSec && kopf <= ansicht.toSec ? kopf : (ansicht.fromSec + ansicht.toSec) / 2), lang));
  const stueck = () => {
    let mitte = kopf;
    if (!(kopf > edit.startSec && kopf < edit.endSec)) {
      let br = -1, links = edit.startSec;
      for (const q of [...edit.cuts, { fromSec: edit.endSec, toSec: edit.endSec }]) { if (q.fromSec - links > br) { br = q.fromSec - links; mitte = (links + q.fromSec) / 2; } links = Math.max(links, q.toSec); }
    }
    const n = addCut(edit, mitte, Math.min(STUECK_MAX, Math.max(1, lang * 0.12)));
    if (!neu(n)) { meldung('Hier geht kein Stück mehr heraus.'); return; }
    const q = n!.cuts.find((x) => mitte >= x.fromSec && mitte <= x.toSec);
    if (q) { setAnsicht(showTime(showTime(ansicht, q.toSec, lang), q.fromSec, lang)); markeAuf(Math.max(edit.startSec, q.fromSec - 3)); }
  };
  const rueck = () => setHist(undo(hist));
  const wieder = () => setHist(redo(hist));
  let ab: { x: number; von: number; griff: Grip | null; bewegt: boolean } | null = null;
  const unten = (e: PointerEvent) => {
    if (disabled || e.button !== 0) return;
    const c = leinwand.current!;
    c.focus();
    c.setPointerCapture(e.pointerId);
    const r = c.getBoundingClientRect();
    const gr = e.clientY - r.top >= LINEAL - 4 ? griffBei(e.clientX) : null;
    ab = { x: e.clientX, von: ansicht.fromSec, griff: gr, bewegt: false };
    (c as any)._ab = ab;
    if (gr) setZug({ griff: gr, edit });
  };
  const bewegt = (e: PointerEvent) => {
    const c = leinwand.current!;
    const a = (c as any)._ab as typeof ab;
    if (!a) { c.style.cursor = !disabled && e.clientY - c.getBoundingClientRect().top >= LINEAL - 4 && griffBei(e.clientX) ? 'col-resize' : 'default'; return; }
    const dx = e.clientX - a.x;
    if (Math.abs(dx) > 3) a.bewegt = true;
    if (a.griff) {
      const will = zuSec(e.clientX);
      const sn = welle ? snapToPause(will, welle.pausen, (SNAP_PX / breite) * spanne) : { sec: will };
      setZug({ griff: a.griff, edit: moveGrip(hist.edit, a.griff, sn.sec, lang) });
    } else if (a.bewegt) setAnsicht(panView({ fromSec: a.von, toSec: a.von + spanne }, -(dx / breite) * spanne, lang));
  };
  const losgelassen = (e: PointerEvent) => {
    const c = leinwand.current!;
    const a = (c as any)._ab as typeof ab;
    (c as any)._ab = null;
    if (!a) return;
    if (a.griff) { if (zug) neu(zug.edit); setZug(null); }
    else if (!a.bewegt) markeAuf(zuSec(e.clientX));
  };
  const rad = (e: WheelEvent) => {
    if (e.ctrlKey) { e.preventDefault(); zoom(e.deltaY > 0 ? 1.25 : 0.8, zuSec(e.clientX)); return; }
    if (spanne >= lang - 0.01) return;
    e.preventDefault();
    setAnsicht(panView(ansicht, ((e.deltaX || e.deltaY) > 0 ? 1 : -1) * 0.08 * spanne, lang));
  };
  const taste = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey) {
      const kk = e.key.toLowerCase();
      if (kk === 'z') { e.preventDefault(); if (e.shiftKey) wieder(); else rueck(); }
      else if (kk === 'y') { e.preventDefault(); wieder(); }
      return;
    }
    if (e.key === ' ' && !/^(INPUT|TEXTAREA|BUTTON|SELECT)$/.test(t.tagName)) { e.preventDefault(); abspielen(); }
    if (t === leinwand.current && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault();
      const s = Math.max(0, Math.min(lang, kopf + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.1 : 1)));
      markeAuf(s); setAnsicht(showTime(ansicht, s, lang));
    }
  };
  const ganzZu = spanne >= lang - 0.01;
  return (
    <div class="schnitt" onKeyDown={taste}>
      <div class="card schnitt-karte">
        <canvas ref={leinwand} class="schnitt-welle" tabIndex={0} aria-label="Wellenbild des Titels" style={{ height: 190 }}
          onPointerDown={unten} onPointerMove={bewegt} onPointerUp={losgelassen} onPointerCancel={losgelassen} onWheel={rad} />
        {!ganzZu ? <input type="range" class="form-range schnitt-rollen" min={0} max={Math.max(0, lang - spanne)} step={spanne / 100} value={ansicht.fromSec} aria-label="Ausschnitt verschieben" onInput={(e) => setAnsicht(panView(ansicht, Number(e.currentTarget.value) - ansicht.fromSec, lang))} /> : null}
      </div>
      <div class="schnitt-leiste">
        <Knopf art={__DESK__ === 'mac' ? 'default' : 'suggested'} circular icon={h?.laeuft ? 'pause-fill' : 'play-fill'} label={h?.laeuft ? 'Anhalten (Leertaste)' : 'Abspielen (Leertaste)'} class="schnitt-spiel" onClick={() => abspielen()} />
        <span class="schnitt-uhr numeric">{clockTime(zug ? gripTime(zug.edit, zug.griff) : kopf)}</span>
        <span class="btn-group">
          <Knopf disabled={disabled} onClick={() => neu(moveGrip(edit, { kind: 'start' }, kopf, lang))}>Anfang hier</Knopf>
          <Knopf disabled={disabled} onClick={() => neu(moveGrip(edit, { kind: 'end' }, kopf, lang))}>Ende hier</Knopf>
        </span>
        <Knopf disabled={disabled} icon="scissors" onClick={stueck}>Stück herausschneiden</Knopf>
        <span class="schnitt-rechts">
          <span class="btn-group">
            <Knopf icon="arrow-counterclockwise" label="Rückgängig (Strg+Z)" disabled={!hist.past.length || disabled} onClick={rueck} />
            <Knopf icon="arrow-clockwise" label="Wiederherstellen (Strg+Umschalt+Z)" disabled={!hist.future.length || disabled} onClick={wieder} />
          </span>
          <span class="btn-group">
            <Knopf icon="zoom-out" label="Verkleinern (Strg+Mausrad)" disabled={ganzZu} onClick={() => zoom(2)} />
            <Knopf icon="zoom-in" label="Vergrößern (Strg+Mausrad)" disabled={spanne <= 2.01} onClick={() => zoom(0.5)} />
          </span>
        </span>
      </div>
      {edit.cuts.length ? (
        <Group title="Herausgeschnitten">
          {edit.cuts.map((q, i) => (
            <Row key={i} title={`Stück ${i + 1}`} subtitle={`${clockTime(q.fromSec)} bis ${clockTime(q.toSec)}`} onClick={() => { setAnsicht(showTime(showTime(ansicht, q.toSec, lang), q.fromSec, lang)); markeAuf(Math.max(edit.startSec, q.fromSec - 3)); }}
              suffix={<Knopf art="flat" disabled={disabled} onClick={(e: Event) => { e.stopPropagation(); neu(removeCut(edit, i)); }}>Doch behalten</Knopf>} />
          ))}
        </Group>
      ) : null}
      {children ? <Group>{children}</Group> : null}
    </div>
  );
}

export function schnittDialog(nr: number, file: string, rows: TrackRow[], ab?: number) {
  if (!darfAendern()) return;
  stoppeWenn(imOrdner(nr));
  void dialog((zu) => <SchnittDialog nr={nr} file={file} rows={rows} cutFrom={ab} zu={zu} />);
}

function SchnittDialog({ nr, file, rows, cutFrom, zu }: { nr: number; file: string; rows: TrackRow[]; cutFrom?: number; zu: () => void }) {
  // Bleibt bei einem Kartenwechsel offen, damit der Schnitt nicht verloren geht; nur „Speichern“ ist dann zu.
  const karte = useRef(card.peek() as CardState).current;
  const key = useKey();
  const grund = useGrund();
  const row = rows.find((r) => r.file === file);
  const title = row?.title || file;
  const name = folderName(nr);
  const [source, setSource] = useState<ByteSource | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [edit, setEdit] = useState<TrimEdit | null>(null);
  const [info, setInfo] = useState<SchnittInfo | null>(null);
  const [alle, setAlle] = useState(false);
  const [lauf, setLauf] = useState<{ text: string; wert: number } | null>(null);
  const [frueher, setFrueher] = useState<Vorher | null>(null);
  const stop = useRef(false);
  const andere = rows.filter((r) => isMp3(r.file)).length;
  const mitte = (edit?.cuts.length ?? 0) > 0;
  useEffect(() => {
    void (async () => {
      try {
        if (!isMp3(file)) throw new Error('Zuschneiden geht nur bei MP3-Dateien.');
        const dir = await karte.volume.root.dir(name);
        const q = await dir.source(file);
        setSource(q);
        // Schon einmal geschnitten (und seitdem unverändert): das Original zurückholen.
        setFrueher(await vorherFinden(name, file, q.size).catch(() => null));
      } catch (e) { setProblem(messageOf(e)); }
    })();
  }, []);
  const zurueckholen = async (eintraege: Vorher[]) => {
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before) throw new Error('Ordner nicht mehr auf der SD-Karte.');
    const { scanMp3 } = await import('../../../src/core/audio/mp3frames');
    const { fileSource } = await import('../../../src/core/audio/source');
    const written: Rewritten[] = [];
    await writeGuard.during('tracks', () => workOnCard(key, async (root) => {
      const dir = await root.dir(name);
      for (const e of eintraege) {
        const blob = await vorherLesen(e);
        if (!blob) throw new Error('Das Original ist nicht mehr im Browser.');
        const alt = await dir.source(e.name).catch(() => null);
        const durationSec = (await scanMp3(fileSource(blob, e.name))).durationSec;
        await dir.write(e.name, blob);
        written.push({ file: e.name, oldSize: alt?.size ?? 0, size: blob.size, durationSec });
        await vorherWeg(e);
      }
      await afterRewrite(dir, nr, before, written, key);
    }));
    return written.length;
  };
  const los = async () => {
    if (!edit || !info) return;
    stoppeWenn(imOrdner(nr));
    const s = card.value;
    const before = s?.scan?.folders.find((x) => x.number === nr);
    if (!s || !before) { setProblem('Ordner nicht mehr auf der SD-Karte.'); return; }
    const each = alle && !mitte;
    const targets = each ? rows.map((r) => r.file) : [file];
    const written: Rewritten[] = [], skipped: string[] = [], abgelegt: Vorher[] = [];
    let failure: unknown = null;
    stop.current = false;
    setProblem(null);
    setLauf({ text: `Zuschneiden … 0 von ${targets.length}. ${bleibDran()}`, wert: 0 });
    try {
      const [{ scanMp3 }, { sameEndsFor, writeTrimEdit, planTrimEdit }, { fileSource }] = await Promise.all([import('../../../src/core/audio/mp3frames'), import('../../../src/core/audio/trimedit'), import('../../../src/core/audio/source')]);
      await writeGuard.during('tracks', () => workOnCard(key, async (root) => {
        const dir = await root.dir(name);
        for (let i = 0; i < targets.length && !stop.current; i++) {
          const f = targets[i];
          try {
            if (!isMp3(f)) throw new Error('keine MP3');
            const src = await dir.source(f);
            const ix = f === file ? info.index : await scanMp3(src);
            const ed = f === file ? edit : sameEndsFor(edit, info.index.durationSec, ix.durationSec);
            const p = ix.layer === 3 ? planTrimEdit(ix, ed) : null;
            if (!p) skipped.push(f);
            else if (p.parts.length > 1 || p.parts[0].startFrame > 0 || p.parts[0].endFrame < ix.frameCount) {
              const blob = await writeTrimEdit(src, ix, ed);
              const durationSec = (await scanMp3(fileSource(blob, f))).durationSec;
              // Erst das Original sichern; geht das nicht (Speicher voll), wird nicht geschnitten.
              abgelegt.push(await vorherAblegen(name, f, await src.read(0, src.size), blob.size));
              await dir.write(f, blob);
              written.push({ file: f, oldSize: src.size, size: blob.size, durationSec });
            }
          } catch (err) { if (err instanceof NichtGesichert || isWriteDenied(err) || isAccessLost(err) || isCardGone(err)) { failure = err; break; } skipped.push(f); }
          setLauf({ text: `Zuschneiden … ${i + 1} von ${targets.length}. ${bleibDran()}`, wert: (i + 1) / targets.length });
        }
        if (!isCardGone(failure)) await afterRewrite(dir, nr, before, written, key);
      }));
    } catch (er) { failure ??= er; }
    setLauf(null);
    if (failure && !isAbortError(failure)) { setProblem(`${messageOf(failure)}${written.length ? ` ${plural(written.length, 'Titel ist', 'Titel sind')} schon geschnitten.` : ' Es wurde nichts geändert.'}`); return; }
    const rueck = abgelegt.filter((e) => written.some((w) => w.file === e.name));
    if (written.length) meldung(`${each ? `${plural(written.length, 'Titel', 'Titel')} zugeschnitten` : `„${title}“ zugeschnitten`}.${verpackt() ? ' Kommt mit dem nächsten Paket auf die SD-Karte.' : ''}${skipped.length ? ` Zu kurz oder keine MP3, darum unverändert: ${namen(rows, skipped)}.` : ''}`,
      rueck.length ? { label: 'Rückgängig', tun: () => void zurueckholen(rueck).then((n) => meldung(n > 1 ? `${n} Titel sind wieder wie vor dem Schnitt.` : `„${title}“ ist wieder wie vor dem Schnitt.`)).catch((e) => meldeFehler(`Zurückholen ging nicht: ${messageOf(e)}`)) } : undefined, rueck.length ? 10 : undefined);
    else meldung(skipped.length ? 'Nichts geschnitten: Die Titel sind zu kurz dafür oder keine MP3-Dateien.' : 'Nichts geschnitten: Es gab nichts abzuschneiden.');
    zu();
  };
  const fertig = !!info?.plan && !info.untouched;
  return (
    <Dialog
      titel={<ZweiTitel t="Zuschneiden" u={`„${title}“`} />}
      groesse="xl"
      zu={lauf ? () => (stop.current = true) : () => { stoppeWenn(nichtAufKarte); zu(); }}
      footer={lauf ? <AnhaltenKnopf onClick={() => { stop.current = true; }} /> : <><Knopf onClick={() => { stoppeWenn(nichtAufKarte); zu(); }}>Abbrechen</Knopf><Knopf art="suggested" disabled={!fertig || !!grund} onClick={() => void los()}>{fertig ? `Speichern (${formatDuration(info!.plan.durationSec)})` : 'Speichern'}</Knopf></>}
    >
      <Problem text={problem ?? grund ?? (info && !info.plan ? 'Vom Titel bliebe fast nichts übrig.' : null)} />
      {frueher ? (
        <Group>
          <Row title="Vor dem Schnitt" subtitle={`Original vom ${new Date(frueher.zeit).toLocaleDateString('de-DE')}, ${formatBytes(frueher.vorher)}`} suffix={
            <Knopf disabled={!!lauf || !!grund} onClick={() => void zurueckholen([frueher]).then(() => { meldung(`„${title}“ ist wieder wie vor dem Schnitt.`); zu(); }).catch((e) => setProblem(`Zurückholen ging nicht: ${messageOf(e)}`))}>Original zurückholen</Knopf>
          } />
        </Group>
      ) : null}
      {source ? (
        <SchnittEditor source={source} k={`${nr}/${file}`} cutFrom={cutFrom} disabled={!!lauf} onChange={(e, i) => { setEdit(e); setInfo(i); }}>
          {andere > 1 ? <SwitchRow title="Bei allen Titeln des Ordners gleich" subtitle={mitte ? 'Geht nur ohne Stücke aus der Mitte.' : `Vorne und hinten, bei allen ${andere} Titeln`} checked={alle && !mitte} disabled={mitte || !!lauf} onChange={setAlle} /> : null}
        </SchnittEditor>
      ) : null}
      {lauf ? <Fortschritt text={lauf.text} wert={lauf.wert} /> : null}
    </Dialog>
  );
}

// ====================================================================== Aufnehmen

/** Kann dieser Browser aufnehmen? */
export const kannAufnehmen = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioContext !== 'undefined';

/** Öffnet das Mikrofon und gibt PCM-Blöcke weiter, bis stop(). */
async function mikrofon(block: (ch: Float32Array[], rate: number) => void): Promise<{ stop(): void }> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: false } });
  const ctx = new AudioContext();
  const aus = () => { for (const t of stream.getTracks()) t.stop(); void ctx.close().catch(() => undefined); };
  try {
    // Ohne Tonausgabe am Computer kommt resume() nie zurück.
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((_, nein) => setTimeout(() => nein(new Error('Kein Tongerät am Computer.')), 5000))]);
    const src = ctx.createMediaStreamSource(stream);
    const still = ctx.createGain();
    still.gain.value = 0;
    still.connect(ctx.destination);
    if (ctx.audioWorklet) {
      await ctx.audioWorklet.addModule(new URL(tapAdresse, document.baseURI).href);
      const node = new AudioWorkletNode(ctx, 'tonuino-tap', { numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.onmessage = (e: MessageEvent<Float32Array[]>) => block(e.data, ctx.sampleRate);
      src.connect(node); node.connect(still);
    } else {
      const node = ctx.createScriptProcessor(4096, 1, 1);
      node.onaudioprocess = (e) => block([new Float32Array(e.inputBuffer.getChannelData(0))], ctx.sampleRate);
      src.connect(node); node.connect(still);
    }
  } catch (e) { aus(); throw e; }
  return { stop: aus };
}
function mikroProblem(e: unknown): string {
  const n = e instanceof DOMException ? e.name : '';
  if (n === 'NotAllowedError' || n === 'SecurityError') return platform.peek()?.kind === 'desktop' ? 'Dudelino darf das Mikrofon nicht benutzen. Einstellungen des Computers, Datenschutz, Mikrofon: dort erlauben.' : 'Der Browser darf das Mikrofon nicht benutzen.';
  if (n === 'NotFoundError' || n === 'OverconstrainedError') return 'Kein Mikrofon gefunden.';
  if (n === 'NotReadableError') return 'Das Mikrofon wird gerade von einem anderen Programm benutzt.';
  return `Das Mikrofon ließ sich nicht öffnen. ${messageOf(e)}`;
}

/** Aufnehmen mit dem Mikrofon; die Aufnahme kommt danach wie eine gewählte Datei in „Titel hinzufügen“. */
export function aufnahmeDialog(nr?: number) {
  stoppe();
  // Reinhören aus „Entdecken“ wäre auf der Aufnahme zu hören.
  laufend.peek()?.zu();
  void dialog((zu) => <AufnahmeDialog nr={nr} zu={zu} />);
}

function AufnahmeDialog({ nr, zu }: { nr?: number; zu: () => void }) {
  type Stufe = { k: 'bereit' } | { k: 'fragt' } | { k: 'nimmt'; sek: number; pegel: number; rat: 'loud' | 'quiet' | null } | { k: 'fertig'; wav: Blob; sek: number };
  const [stufe, setStufe] = useState<Stufe>({ k: 'bereit' });
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [nimmtAn, setNimmtAn] = useState(false);
  const cap = useRef<{ stop(): void } | null>(null);
  const rec = useRef<PcmRecording | null>(null);
  const spitzen = useRef<{ db: number; at: number }[]>([]);
  const frame = useRef(0);
  const ende = () => {
    cap.current?.stop(); cap.current = null;
    cancelAnimationFrame(frame.current);
    const r = rec.current;
    if (!r || r.durationSec < 0.5) { setStufe({ k: 'bereit' }); if (r) setProblem('Aufnahme zu kurz.'); return; }
    setStufe({ k: 'fertig', wav: r.toWav(), sek: r.durationSec });
  };
  useEffect(() => () => { cap.current?.stop(); cancelAnimationFrame(frame.current); if (hoeren.value?.key === 'aufnahme') stoppe(); }, []);
  const start = async () => {
    if (!(await darfWeg())) return;
    // Geht das Mikrofon nicht auf, bleibt die vorige Aufnahme.
    const vorher = stufe;
    stoppe(); setProblem(null); setStufe({ k: 'fragt' });
    spitzen.current = []; rec.current = null;
    try {
      cap.current = await mikrofon((ch, rate) => {
        rec.current ??= new PcmRecording(rate);
        spitzen.current.push({ db: peakDb(ch), at: rec.current.durationSec });
        if (!rec.current.push(ch)) queueMicrotask(ende);
      });
    } catch (e) { setStufe(vorher); setProblem(mikroProblem(e)); return; }
    const zeichne = () => {
      const sek = rec.current?.durationSec ?? 0;
      const neu = spitzen.current.filter((p) => p.at >= sek - 3);
      spitzen.current = neu;
      const last = neu.slice(-3).map((p) => p.db);
      setStufe({ k: 'nimmt', sek, pegel: meterFraction(last.length ? Math.max(...last) : Number.NEGATIVE_INFINITY), rat: sek > 3 ? levelAdvice(neu.map((p) => p.db)) : null });
      frame.current = requestAnimationFrame(zeichne);
    };
    frame.current = requestAnimationFrame(zeichne);
  };
  const nimmt = stufe.k === 'nimmt' || stufe.k === 'fragt';
  // Was der Aufnahme im Weg steht, steht vor dem Sprechen da. Ein laufendes Übertragen ist bis dahin meist fertig.
  const anders = useGrund();
  const sess = session().value;
  const gesperrt = recordingBlocked(sess, nr);
  const blockiert = (nr ? anders : null) ?? (stufe.k === 'fertig' || sess.phase !== 'writing' ? gesperrt : null);
  /** Eine fertige Aufnahme geht nie ohne Rückfrage weg. */
  const darfWeg = async () => stufe.k !== 'fertig' || frage({ titel: 'Aufnahme verwerfen?', text: 'Sie liegt noch in keinem Ordner.', ja: 'Verwerfen', nein: 'Behalten', art: 'destructive' });
  const schliessen = async () => { if (await darfWeg()) zu(); };
  useNeuladenFrage(() => nimmt || stufe.k === 'fertig');
  const uebernehmen = async () => {
    if (stufe.k !== 'fertig' || nimmtAn) return;
    stoppe(); setProblem(null); setNimmtAn(true);
    const hash = location.hash;
    try {
      await takeRecording(stufe.wav, recordingFileName(name.trim() || 'Aufnahme'), nr, name);
      if (location.hash !== hash) history.replaceState(null, '', location.pathname + location.search + hash);
      zu();
      hinzufuegen(nr);
    } catch (e) { setNimmtAn(false); setProblem(`Die Aufnahme ließ sich nicht übernehmen: ${messageOf(e)}`); }
  };
  return (
    <Dialog
      titel="Aufnehmen"
      zu={nimmt ? ende : () => void schliessen()}
      fest={nimmtAn}
      enter={stufe.k === 'fertig' && !blockiert && !nimmtAn ? () => void uebernehmen() : undefined}
      footer={stufe.k === 'fertig' ? <><Knopf disabled={nimmtAn} onClick={() => void schliessen()}>Verwerfen</Knopf><Knopf art="suggested" disabled={!!blockiert || nimmtAn} onClick={() => void uebernehmen()}>{nr ? 'In den Ordner legen' : 'Übernehmen'}</Knopf></> : null}
    >
      <Problem text={problem ?? blockiert} />
      {!kannAufnehmen() ? <Callout tone="warning">{platform.value?.kind === 'desktop' ? 'Aufnehmen geht auf diesem Computer nicht.' : 'Dieser Browser kann nicht aufnehmen.'}</Callout> : (
        <>
          <div class="list-group boxed mb-2"><EntryRow title="Name der Aufnahme" value={name} placeholder="Zum Beispiel: Oma liest Frau Holle" onInput={setName} /></div>
          <div class="aufnahme-uhr numeric">{formatDuration(stufe.k === 'nimmt' ? stufe.sek : stufe.k === 'fertig' ? (hoeren.value?.key === 'aufnahme' ? hoeren.value.at : stufe.sek) : 0) || '0:00'}</div>
          {stufe.k === 'nimmt' ? <div class="mx-auto mb-2" style={{ maxWidth: 260 }}><Progress wert={stufe.pegel} label="Lautstärke am Mikrofon" /></div> : null}
          <div class="aufnahme-knoepfe">
            <Knopf art={nimmt ? 'default' : 'destructive'} circular icon={nimmt ? 'stop-fill' : 'record-fill'} label={nimmt ? 'Stopp' : 'Aufnehmen'} disabled={!nimmt && (!!blockiert || nimmtAn)} onClick={nimmt ? ende : () => void start()} />
            <Knopf circular icon={spieltGerade('aufnahme') ? 'pause-fill' : 'play-fill'} label="Anhören" disabled={stufe.k !== 'fertig'} onClick={() => stufe.k === 'fertig' && void spiele('aufnahme', async () => stufe.wav, { name: 'aufnahme.wav' })} />
            <Knopf circular icon="arrow-counterclockwise" label="Noch einmal aufnehmen" disabled={stufe.k !== 'fertig' || nimmtAn} onClick={async () => { if (!(await darfWeg())) return; stoppe(); setStufe({ k: 'bereit' }); }} />
          </div>
          <p class="text-center dim-label mb-0">
            {stufe.k === 'nimmt' ? (stufe.rat === 'loud' ? 'Etwas zu laut.' : stufe.rat === 'quiet' ? 'Sehr leise.' : 'Aufnahme läuft …') : stufe.k === 'fertig' ? `Aufnahme fertig, ${formatDuration(stufe.sek)} lang.` : stufe.k === 'fragt' ? 'Mikrofon wird geöffnet …' : `Höchstens ${MAX_RECORDING_SEC / 60} Minuten.`}
          </p>
        </>
      )}
    </Dialog>
  );
}
// session lazy, damit die Aufnahme ohne Kreis zwischen den Modulen auskommt
import { session as importSession } from '../../../src/features/add/session';
const session = () => importSession;

// ====================================================================== Titel zusammenfügen

/** Fügt die gewählten Titel zu einem zusammen und schreibt ihn über den ersten. true/false: ohne Umwandeln? undefined: abgebrochen. */
export function zusammenfuegenDialog(nr: number, rows: TrackRow[], plan: JoinPlan, folderTitle: string, artist: string | undefined, numberedCards: boolean): Promise<boolean | undefined> {
  return dialog<boolean>((zu) => <JoinDialog nr={nr} rows={rows} plan={plan} folderTitle={folderTitle} artist={artist} numberedCards={numberedCards} zu={zu} />, { karte: true });
}

function JoinDialog({ nr, rows, plan, folderTitle, artist, numberedCards, zu }: { nr: number; rows: TrackRow[]; plan: JoinPlan; folderTitle: string; artist?: string; numberedCards: boolean; zu: (lossless?: boolean) => void }) {
  const key = useKey();
  const byFile = new Map(rows.map((r) => [r.file, r]));
  const picked = plan.files.map((f) => byFile.get(f)).filter((r): r is TrackRow => !!r);
  const first = picked[0];
  const [title, setTitle] = useState(first?.title ?? '');
  const [lauf, setLauf] = useState<{ text: string; wert?: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const total = picked.every((r) => r.durationSec !== undefined) ? picked.reduce((n, r) => n + (r.durationSec ?? 0), 0) : undefined;
  const moving = plan.order.filter((f, i) => f !== plan.first && byFile.get(f)?.number !== i + 1).length;
  const number = String(plan.order.indexOf(plan.first) + 1).padStart(3, '0');
  const los = async () => {
    const c = (ctrl.current = new AbortController());
    setProblem(null);
    setLauf({ text: 'Die Titel werden zusammengefügt …', wert: 0 });
    let schreibtSchon = false;
    try {
      const s = card.value;
      const before = s?.scan?.folders.find((x) => x.number === nr);
      if (!s || !before) throw new Error('Ordner nicht mehr auf der SD-Karte.');
      const reorder = planReorder(before, plan.order, { pureNumbers: settings.value.pureNumbers, tempDirs: s.scan?.tempDirs });
      if (reorder.leftovers.length) throw new Error(reorder.leftovers[0]);
      const dir = await s.volume.root.dir(folderName(nr));
      const sources = await Promise.all(plan.files.map((f) => dir.source(f)));
      const { readTags } = await import('../../../src/core/audio/id3');
      const own = await readTags(sources[0]).then((r) => r.tags).catch(() => undefined);
      const tags = { title: title.trim() || first?.title, artist: own?.artist || artist, albumArtist: own?.albumArtist, album: own?.album || folderTitle, genre: own?.genre, year: own?.year };
      const [{ mergeMp3Files }, { scanMp3 }, { fileSource }] = await Promise.all([import('../../../src/core/audio/mp3join'), import('../../../src/core/audio/mp3frames'), import('../../../src/core/audio/source')]);
      const merged = await mergeMp3Files(plat().audio, sources, { tags, bitrateKbps: settings.value.bitrateKbps, signal: c.signal, onProgress: (f: number) => setLauf({ text: 'Die Titel werden zusammengefügt …', wert: f }) } as any);
      const durationSec = (await scanMp3(fileSource(merged.blob, plan.first), { signal: c.signal })).durationSec;
      const room = noRoomFor(merged.blob.size);
      if (room) throw new Error(room);
      stoppe();
      setLauf({ text: 'Der neue Titel wird auf die SD-Karte geschrieben …' });
      await writeGuard.during('tracks', () => workOnCard(key, async (root) => {
        const ziel = await root.dir(folderName(nr));
        schreibtSchon = true;
        await ziel.write(plan.first, merged.blob);
        await afterRewrite(ziel, nr, before, [{ file: plan.first, oldSize: sources[0].size, size: merged.blob.size, durationSec, title: tags.title }], key);
      }));
      zu(merged.lossless);
    } catch (e) {
      setLauf(null);
      if (c.signal.aborted || isAbortError(e)) return;
      setProblem(`${schreibtSchon ? 'Der neue Titel ist vielleicht nur zum Teil geschrieben.' : 'Es wurde nichts geändert.'} ${messageOf(e)}`);
    }
  };
  const schreibt = !!lauf && lauf.wert === undefined;
  return (
    <Dialog
      titel={`${plural(picked.length, 'Titel', 'Titel')} zusammenfügen?`}
      zu={lauf ? () => { if (!schreibt) { ctrl.current?.abort(); setLauf(null); } } : () => zu()}
      fest={schreibt}
      enter={!lauf && !plan.problem ? () => void los() : undefined}
      footer={lauf ? <Knopf disabled={schreibt} onClick={() => { ctrl.current?.abort(); setLauf(null); }}>Abbrechen</Knopf> : <><Knopf onClick={() => zu()}>Abbrechen</Knopf><Knopf art="suggested" disabled={!!plan.problem} onClick={() => void los()}>Zusammenfügen</Knopf></>}
    >
      <Problem text={problem} />
      {plan.problem ? <Callout tone="warning">{plan.problem}</Callout> : null}
      <Satz>Diese Titel werden in dieser Reihenfolge zu einem Titel{total !== undefined ? ` (${formatDuration(total)})` : ''}:</Satz>
      <ol class="mb-3">{picked.slice(0, 12).map((r) => <li key={r.file}>{r.title} <span class="caption dim-label">({r.file})</span></li>)}{picked.length > 12 ? <li>… und {picked.length - 12} weitere</li> : null}</ol>
      <div class="list-group boxed mb-3"><EntryRow title="Name des neuen Titels" value={title} disabled={!!lauf} onInput={setTitle} /></div>
      <Satz>Der neue Titel bekommt die Nummer {number} und ersetzt „{first?.title}“. {plan.removed.length === 1 ? 'Der andere Titel wird' : `Die ${plan.removed.length} anderen Titel werden`} danach gelöscht{moving ? `, ${plural(moving, 'Titel dahinter rückt', 'Titel dahinter rücken')} nach vorn.` : '.'}</Satz>
      <Callout tone="warning">{numberedCards ? 'Karten mit bestimmten Titelnummern dieses Ordners danach neu einrichten.' : 'Karten für einzelne Titel oder „von … bis …“ zeigen danach vielleicht auf andere Titel.'}</Callout>
      {lauf ? <Fortschritt text={`${lauf.text} ${bleibDran()}`} wert={lauf.wert} /> : null}
    </Dialog>
  );
}

// ====================================================================== Lücken schließen

export function lueckenDialog(nr: number, rows: TrackRow[], issue: Issue, replaced?: readonly string[]) {
  if (!darfAendern()) return;
  void dialog((zu) => <LueckenDialog nr={nr} rows={rows} issue={issue} replaced={replaced} zu={zu} />, { karte: true });
}

function LueckenDialog({ nr, rows, issue, replaced, zu }: { nr: number; rows: TrackRow[]; issue: Issue; replaced?: readonly string[]; zu: () => void }) {
  const s = useKarte();
  const key = useKey();
  const [lauf, setLauf] = useState<number | null>(null);
  const plan = useMemo(() => planFix(s.scan!, { kind: 'close-gaps', folder: nr } as any, { pureNumbers: settings.value.pureNumbers, catalog: s.catalog } as any), []);
  const los = async () => {
    setLauf(0);
    try {
      const { result, scan, cards } = await runRepair(plan, { kind: 'repair', key, onProgress: (p) => setLauf(p.total ? p.done / p.total : 0), prepare: (c) => applyShownRows(c, nr, rows, { replaced, fill: true }), folders: () => [nr] });
      if (result.error) meldung(`Die Lücken sind noch nicht geschlossen: ${result.error.message}${scan?.tempDirs.some((t: any) => t.folder === nr) ? ' Ein Teil der Dateien liegt im Hilfsordner.' : ''}`);
      else meldung('Lücken geschlossen');
      zu();
      void kartenNeu(cards);
    } catch (e) { setLauf(null); meldeFehler(`Das hat nicht geklappt: ${fehlerText(e)}`); }
  };
  return (
    <Dialog titel={plan.title} zu={zu} fest={lauf !== null} footer={<><Knopf disabled={lauf !== null} onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" busy={lauf !== null} disabled={!plan.steps.length} onClick={() => void los()}>Lücken schließen</Knopf></>}>
      {plan.leftovers.length ? <Callout>{plan.leftovers.join(' ')} Das geht unter „SD-Karte prüfen“.</Callout> : <><Satz>{plan.summary[0]}</Satz>{issue.fixWarning ? <Callout tone="warning">{issue.fixWarning}</Callout> : null}</>}
      {lauf !== null ? <Fortschritt text={`Die Titel rücken nach vorn … ${bleibDran()}`} wert={lauf} /> : null}
    </Dialog>
  );
}

// ====================================================================== Reihe in einen Ordner packen

/** „Reihe in einen Ordner packen“ wie PackDialog. `nr`: diese Reihe zuerst. `onPacked`: nach dem Packen (Titel hinzufügen vergibt die freien Nummern). */
export function reihePacken(shelf: ShelfItem[], opts: { nr?: number; onPacked?: () => void } = {}) {
  if (!card.value?.scan) return;
  const items = shelf.filter((i) => i.folder && i.state !== 'missing');
  let found = findSeries(items.map((i) => ({ number: i.number, title: i.title, series: i.entry?.series })));
  if (opts.nr) found = [...found.filter((f) => f.folders.includes(opts.nr!)), ...found.filter((f) => !f.folders.includes(opts.nr!))];
  void dialog((zu) => <PackDialog items={items} found={found} nr={opts.nr} onPacked={opts.onPacked} zu={zu} />, { karte: true });
}

type PackStufe = { k: 'frage' } | { k: 'lauf'; plan: PackPlan; p?: PackProgress; halt?: boolean; ordnet?: boolean } | { k: 'fertig'; plan: PackPlan; o: PackOutcome };
const nummernListe = (ns: readonly number[]) => { const n = ns.map(folderName); return n.length > 1 ? `${n.slice(0, -1).join(', ')} und ${n[n.length - 1]}` : (n[0] ?? ''); };

function PackDialog({ items, found, nr, onPacked, zu }: { items: ShelfItem[]; found: FoundSeries[]; nr?: number; onPacked?: () => void; zu: () => void }) {
  const s = useKarte();
  const key = useKey();
  // Aus einem Fach heraus: dessen Reihe, oder ohne erkannte Reihe das Fach selbst schon angekreuzt.
  const ohneReihe = nr !== undefined && !found[0]?.folders.includes(nr);
  const [which, setWhich] = useState(found.length && !ohneReihe ? 0 : -1);
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(ohneReihe ? [nr!] : (found[0]?.folders ?? [])));
  const [typed, setTyped] = useState<string | null>(null);
  const [moved, setMoved] = useState<number[] | null>(null);
  const [stufe, setStufe] = useState<PackStufe>({ k: 'frage' });
  const ctrl = useRef<AbortController | null>(null);
  const series = which >= 0 ? found[which] : undefined;
  const shown = series ? items.filter((i) => series.folders.includes(i.number)) : items;
  const sequence = moved ?? episodeOrder(shown.map((i) => ({ number: i.number, title: i.title })));
  const list = sequence.map((n) => shown.find((i) => i.number === n)).filter((i): i is ShelfItem => !!i);
  const numbers = list.filter((i) => chosen.has(i.number)).map((i) => i.number);
  const lowest = Math.min(...numbers);
  const firstTitle = items.find((i) => i.number === lowest)?.title ?? '';
  const name = typed ?? series?.name ?? (seriesOfTitle(firstTitle) || firstTitle);
  const plan = useMemo(() => (s.scan ? planPack({ scan: s.scan, catalog: s.catalog ?? null, numbers, order: numbers, name, profile: profile.value, pureNumbers: settings.value.pureNumbers, covers: new Set(s.covers.keys()) }) : null), [s.scan, s.catalog, numbers.join(','), name]);
  // Direkt die passende Seite: mehrere Karten „Viele Karten auf einmal“, eine den Dialog für genau diese.
  const karten = (ids: readonly string[], eigene: readonly number[]) => {
    selection.value = new Set(eigene); extraSelection.value = new Set(ids); packedSeries.value = null; zu(); popZu(); tab.value = 'box';
    if (ids.length + eigene.length > 1) { zeigeWerkzeug('viele'); return; }
    const it = cardItems.peek().find((i) => i.extra?.id === ids[0]);
    void nachladen(() => import('./karte')).then((k) => k?.karteEinrichten(undefined, undefined, it ? { data: it.data, label: it.title } : undefined));
  };

  if (stufe.k === 'fertig') {
    const { plan: pl, o } = stufe;
    const all = pl.freed.length, packed = o.packed.length, target = pl.groups[0];
    const gone = o.packed.filter((x) => !o.stuck.includes(x.member.number)).map((x) => x.member.number);
    const whole = packed === all && !o.error && !o.cancelled;
    const neu = o.cards.length + o.folders.length;
    return (
      <Dialog titel={whole ? 'Fertig gepackt' : o.cancelled ? 'Packen abgebrochen' : 'Packen hat nicht ganz geklappt'} zu={zu} footer={<><Knopf onClick={zu}>Schließen</Knopf>{o.cards.length ? <Knopf art="suggested" onClick={() => karten(o.cards, o.folders)}>Karten einrichten</Knopf> : null}</>}>
        {whole ? <Satz>{pl.groups.length === 1 ? `„${target.title}“ ist jetzt Ordner ${target.name} mit ${plural(target.members.reduce((n, m) => n + m.episodes.length, 0), 'Folge', 'Folgen')}.` : `„${pl.name}“ liegt jetzt in den Ordnern ${nummernListe(pl.groups.map((g) => g.target))}.`} {gone.length === 1 ? `Die Nummer ${nummernListe(gone)} ist frei.` : gone.length ? `Die Nummern ${nummernListe(gone)} sind frei.` : ''}</Satz>
          : <Callout tone={o.cancelled ? 'info' : 'danger'}>{packed === all ? `Alle Ordner sind in Ordner ${target?.name}.` : packed ? `${packed} von ${plural(all, 'Ordner', 'Ordnern')} ${packed === 1 ? 'ist' : 'sind'} schon in Ordner ${target?.name}, die anderen sind noch wie vorher.` : 'Es wurde nichts geändert, alle Ordner sind noch wie vorher.'}{o.error ? ` ${o.error}` : ''}</Callout>}
        {o.stuck.length ? <Callout tone="warning">{o.stuck.length === 1 ? `Ordner ${nummernListe(o.stuck)} ließ sich nicht ganz löschen.` : `Die Ordner ${nummernListe(o.stuck)} ließen sich nicht ganz löschen.`} Ihre Titel sind schon im neuen Ordner.</Callout> : null}
        {o.cards.length ? <Callout tone="warning"><b>{neu === 1 ? 'Die Karte' : `Die ${neu} Karten`} dieser Reihe neu einrichten.</b> Die alten spielen nichts mehr oder das Falsche. Jede Folge hat ihre eigene Karte „von … bis …“.</Callout> : null}
      </Dialog>
    );
  }
  if (stufe.k === 'lauf') {
    const p = stufe.p;
    return (
      <Dialog titel={<ZweiTitel t="In einen Ordner packen" u={`„${stufe.plan.name}“`} />} zu={() => undefined} fest footer={<Knopf disabled={stufe.halt} onClick={() => { ctrl.current?.abort(); setStufe({ ...stufe, halt: true }); }}>Abbrechen</Knopf>}>
        <Fortschritt text={`${stufe.ordnet ? 'Folgen werden geordnet …' : stufe.halt ? 'Stopp nach diesem Titel …' : p ? `„${p.title}“ wird dazugepackt …` : 'Einen Moment …'} ${bleibDran()}`} wert={p ? p.done / Math.max(1, p.total) : undefined} />
        <Satz dim>Alte Ordner werden erst gelöscht, wenn ihre Kopie geprüft ist.</Satz>
      </Dialog>
    );
  }
  if (!plan) return null;
  const freed = plan.freed.length, after = plan.groups.length + plan.alone.length;
  const freedSet = new Set(plan.freed);
  const moving = (s.catalog?.extraCards ?? []).filter((x) => freedSet.has(x.folder) && ['track', 'range'].includes(modeByCode(x.mode)?.params ?? '')).length;
  const toWrite = plan.episodes + moving;
  const free = s.info.freeBytes;
  const tight = !verpackt() && free !== undefined && plan.groups.length > 0 && free < plan.largest + 4 * 1024 * 1024;
  const ready = !plan.problems.length && !tight && plan.groups.length > 0;
  const schiebe = (from: number, to: number) => { const n = list.map((i) => i.number); const [x] = n.splice(from, 1); n.splice(to, 0, x); setMoved(n); };
  const los = async (pl: PackPlan) => {
    const c = (ctrl.current = new AbortController());
    stoppe();
    setStufe({ k: 'lauf', plan: pl });
    try {
      const o = await packOnCard(pl, { key, signal: c.signal, onProgress: (p) => setStufe((x) => (x.k === 'lauf' ? { ...x, p } : x)), onOrder: () => setStufe((x) => (x.k === 'lauf' ? { ...x, ordnet: true } : x)) });
      setStufe({ k: 'fertig', plan: pl, o });
      if (o.packed.length) onPacked?.();
    } catch (e) { setStufe({ k: 'fertig', plan: pl, o: { packed: [], stuck: [], cards: [], folders: [], error: messageOf(e) } as any }); }
  };
  return (
    <Dialog titel={series ? <ZweiTitel t="In einen Ordner packen" u={`„${series.name}“`} /> : 'Reihe in einen Ordner packen'} groesse="lg" zu={zu} enter={ready ? () => void los(plan) : undefined} footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!ready} onClick={() => void los(plan)}>{plan.groups.length > 1 ? `In ${plan.groups.length} Ordner packen` : 'In einen Ordner packen'}</Knopf></>}>
      {found.length ? (
        <div class="list-group boxed mb-3">
          <ComboRow title="Welche Reihe?" value={which} options={[...found.map((f, i) => ({ value: i, label: `${f.name} (${plural(f.folders.length, 'Ordner', 'Ordner')})` })), { value: -1, label: 'Ordner selbst ankreuzen' }]} onChange={(w) => { setWhich(w); setTyped(null); setChosen(new Set(w >= 0 ? found[w].folders : [])); setMoved(null); }} />
        </div>
      ) : <Satz>Angekreuzte Ordner kommen als Folgen in den Ordner mit der kleinsten Nummer.</Satz>}
      <Group title="Folgen in ihrer Reihenfolge">
        {list.map((i, at) => (
          <CheckRow key={i.number} title={`${i.name} ${i.title}`} subtitle={plural(i.trackCount, 'Titel', 'Titel')} checked={chosen.has(i.number)} onChange={(on) => { const n = new Set(chosen); if (on) n.add(i.number); else n.delete(i.number); setChosen(n); }}
            suffix={<span class="btn-group"><Knopf art="flat" icon="arrow-up" label={`„${i.title}“ nach oben`} disabled={at === 0} onClick={(e: any) => { e.preventDefault(); schiebe(at, at - 1); }} /><Knopf art="flat" icon="arrow-down" label={`„${i.title}“ nach unten`} disabled={at === list.length - 1} onClick={(e: any) => { e.preventDefault(); schiebe(at, at + 1); }} /></span>} />
        ))}
      </Group>
      <div class="list-group boxed mb-3"><EntryRow title="Name des Ordners" value={name} onInput={setTyped} /></div>
      {plan.groups.length ? <Satz><b>Danach: {plural(after, 'Ordner', 'Ordner')} statt {numbers.length}, {plural(freed, 'Nummer', 'Nummern')} frei.</b> {plan.groups.length === 1 ? `Alles kommt als Folgen in Ordner ${plan.groups[0].name}, in der Reihenfolge der Liste.` : `Zu viele Titel für einen Ordner (höchstens ${MAX_TRACKS}), darum verteilt auf ${plan.groups.length} Ordner: ${nummernListe(plan.groups.map((g) => g.target))}.`}{plan.alone.length ? ` ${plan.alone.length === 1 ? `Ordner ${nummernListe(plan.alone)} bleibt, wie er ist` : `Die Ordner ${nummernListe(plan.alone)} bleiben, wie sie sind`}: Dafür ist kein Platz mehr.` : ''}</Satz> : null}
      {plan.problems.length && numbers.length ? <Callout>{plan.problems.join(' ')}</Callout> : null}
      {tight ? <Callout>Zu wenig Platz auf der SD-Karte. Nötig: bis zu {formatBytes(plan.largest + 4 * 1024 * 1024)} frei.</Callout> : null}
      {plan.groups.length ? <Callout tone="warning"><b>Danach {toWrite === 1 ? 'die Karte' : `die ${toWrite} Karten`} dieser Reihe neu einrichten.</b> Jede Folge bekommt eine eigene Karte „von … bis …“.</Callout> : null}
    </Dialog>
  );
}
