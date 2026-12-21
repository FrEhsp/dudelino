// „Titel hinzufügen“: dieselbe Übertragung wie 0.7.4 (src/features/add/session.ts), mit der Oberfläche von
// hinzufuegen.ts der GTK-App: Wählen (oder hineinziehen) → Ansehen und Namen prüfen → Auf die SD-Karte → Fertig.
// Dazu aus 0.7.4: ganzes Album in einer Datei teilen (AlbumCut), Namen nachschlagen (NameLookup), Zuschneiden vor
// dem Übertragen (TrimPendingDialog), Reihen als Folgen in einen Ordner (PackOffer, EpisodePlanner), ZIP-Dateien,
// aus MusikScreen.tsx „An welcher Stelle?“ für neue Titel in einem Ordner (#126) und „Die Box braucht noch ihre Ansagen“.
import './fach.css';
import { signal } from '@preact/signals';
import { useContext, useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, coverUrlFor, plat, recordingOffered, rescan, revealPicked, runRepair, selection, settings, startingUp, updateCatalog } from '../app/state';
import { canChangeCard, foldersNotOnCard, scratchAvailable, systemSoundsPending } from '../app/pending';
import { formatBytes, formatDuration, plural } from '../app/format';
import { AUDIO_EXTENSIONS, extensionOf, loadTagReader, mimeTypeOf } from '../core/library/tags';
import { checkAnalysisWorker } from '../core/audio/browserBackend';
import { hasAlbumCuts, isCuttable, isLongTrack, isPlayableAsIs, isSplit, type DraftTrack, type SplitMode } from '../core/library/grouping';
import { albumCutsOf, cutsForStarts, guessShopCuts, kindOfAlbum, listShortfallSec, missingPiecesNote, NUDGE_SEC, nudgeCut, planShopCuts, SEARCH_SEC, wholeAlbumCandidate, wholeAlbumQueries } from '../core/library/albumcut';
import { cleanDownloadName } from '../core/library/releasename';
import { isNamelessTitle, looksBrokenTitleCase, recase, tidyName } from '../core/library/tidy';
import { lookupAlbumTracks, lookupCoverAlbum, lookupWholeAlbum, titlesFromMatch, wholeAlbumParts, type LookupTrack } from '../core/library/tracklookup';
import { buildFolderQuery, lookupFailureMessage, OFFLINE_MESSAGE } from '../core/stickers/bulkcover';
import { isAbortError } from '../core/stickers/image';
import { CONTENT_KINDS, type ContentKind } from '../core/tonuino/catalog';
import { MODES } from '../core/tonuino/modes';
import { folderName, freeFolderNumbers, MAX_TRACKS, REORDER_DONE_MARKER } from '../core/tonuino/sd';
import { planReorder } from '../core/tonuino/repair';
import { remapCards } from '../core/tonuino/pack';
import { folderRoom, rangeName } from '../core/tonuino/episodes';
import type { TrimEdit } from '../core/audio/trimedit';
import { blobOfRange, frameAtTime, scanMp3, type Mp3Index } from '../core/audio';
import type { ByteSource } from '../platform/types';
import { captureDrop, sourcesFromCapture } from '../platform/web/drop';
import { fsStateText } from '../platform/web/fsa';
import { coverFetch } from '../features/box/CoverSearch';
import { lookForVoice, voice, WEB_VOICE_TEXT } from '../features/box/voice';
import {
  session, addSources, resetImport, runImport, cancelImport, cancelReading, problems, doubles, updateAlbum, removeAlbum, updateTracks, totalBytes, shownTitle,
  trackCountOf, resultNotes, doneNotes, setCoverFor, trimTracks, untrimTrack, trimPendingProblem, packOffer, packAlbums, unpackAlbums, refillTargets, gatherInto,
  spreadOut, plannedRanges, waitingFolders, resumeImport, albumBytesOf, prepareShare, unorderedNote, foldersWords, defaultModeFor, rebuildNote, cleanImportJunk,
  type ImportAlbum, type Problem, type WriteStep,
} from '../features/add/session';
import { cueFor, measuredOf, rememberMeasured, setShopAnswer, shopAnswers } from '../features/add/wholeAlbum';
import { insertAt } from '../features/add/musik';
import { useTrackRows } from '../features/cards/trackTitles';
import { dialog, dialoge, EbenenKontext, fachFragtErst, KARTE_WEG, fehlerText, frage, meldeFehler, meldung, nachladen, nr2, oeffnen, offenesFach, popZu, seiten, tab, zeigeEinstellungen, zeigeFach, zeigeHilfe, zeigeKarteEinrichten, zeigeWerkzeug } from './fenster';
import { fotoModus } from './foto';
import { Callout, ComboRow, Dialog, EntryRow, ExpanderRow, Group, Icon, Knopf, Menu, Progress, Row, Spinner, StatusPage, SwitchRow, type Option } from './ui';
import { regalVon } from './regal';
import { gesundheit } from './gesundheit';
// Erst bei Bedarf laden: ansagen.tsx zieht die Werkstatt-Werkzeuge mit (Audit 1, Nr. 77).
const ansagenDialog = () => nachladen(() => import('./ansagen')).then((m) => m?.ansagenDialog());
import { AnhaltenKnopf, ZweiTitel, aufnahmeDialog, coverDialog, darfAendern, hoeren, kannAufnehmen, reihePacken, SchnittEditor, spiele, SpielKnopf, SpielRegler, stoppe, stoppeWenn, nichtAufKarte, verpackt, type SchnittInfo } from './fachdialoge';

const FORMATE = 'MP3, M4A, M4B, AAC, FLAC, OGG, OPUS, WAV und mehr, auch als ZIP';
const STEP_TEXT: Record<WriteStep, string> = {
  prepare: 'Wird vorbereitet',
  adjust: 'Lautstärke wird angepasst',
  convert: 'Wird umgewandelt',
  cut: 'Wird geschnitten',
  copy: 'Wird kopiert',
  check: 'Reihenfolge auf der SD-Karte wird geprüft',
};
const SPLIT_MINUTEN = [3, 5, 8, 10, 15, 20, 30];
const kurz = (t: string, max = 28) => (t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t);
const keyOf = (t: DraftTrack) => t.source.relativePath ?? t.source.name;
/** Names the app gives an album or folder without one (grouping.ts, defaultEntry in session.ts). */
const OHNE_NAMEN = /^(?:Neues Album|Ordner \d{1,3})$/;
const ordnerTitel = (n: number) => card.value?.catalog?.folders[folderName(n)]?.title ?? `Ordner ${folderName(n)}`;
// Fehler bleiben stehen, auch wenn der Text nicht nach Fehler klingt (Audit 2, Nr. 20).
const fehler = (was: string) => (e: unknown) => meldeFehler(`${was}: ${fehlerText(e)}`);

// ====================================================================== An welcher Stelle? (#126, MusikScreen.tsx)

/** Wohin neue Titel in einem Ordner mit Titeln kommen: nach den ersten `at` alten; null hinten (wie immer). */
const stelle = signal<number | null>(null);
/** Die neuen Titel werden nach dem Übertragen an ihre Stelle gebracht, und wie das ging. */
const einsortieren = signal<{ folder: number; state: 'running' | 'done' | 'failed'; text?: string } | null>(null);

/** Neu anfangen: auch die Stelle von vorhin gilt nicht mehr. */
function neuBeginnen(nr?: number) {
  stelle.value = null;
  einsortieren.value = null;
  resetImport(nr);
}

/** Der Ordner, in den das eine Album hinten dazukommt, wenn er schon Titel hat; sonst nichts zu fragen. */
function stellenOrdner(a: ImportAlbum | undefined) {
  const sess = session.value;
  if (!a || sess.albums.length !== 1 || !a.append || a.resume) return undefined;
  // Als Folge einer Reihe zählt die Folge ab dem Ende: dort bleibt sie.
  if (settings.value.episodePlanner && !sess.forFolder) return undefined;
  if (sess.packed?.some((p) => p.folder === a.target)) return undefined;
  const f = card.value?.scan?.folders.find((x) => x.number === a.target);
  return f?.tracks.length ? f : undefined;
}

/**
 * Nach dem Übertragen: die neuen Titel stehen hinten im Ordner, wie die Übertragung sie hinlegt; sie rücken an ihre
 * Stelle, so wie das Fach eine neue Reihenfolge speichert. Karten für einzelne Titel folgen ihren Titeln
 * (placeNewTitles in MusikScreen.tsx).
 */
async function neueEinsortieren(folder: number, oldMax: number, at: number) {
  const r = session.value.result;
  const spaeter = 'Die neuen Titel stehen jetzt hinten.';
  if (!r || !r.folders.includes(folder) || r.cancelled || r.partial?.folder === folder) {
    if (r?.folders.includes(folder)) einsortieren.value = { folder, state: 'failed', text: spaeter };
    return;
  }
  const scan = card.value?.scan;
  const f = scan?.folders.find((x) => x.number === folder);
  if (!scan || !f) return;
  const sortiert = [...f.tracks].sort((x, y) => x.number - y.number);
  const liste = insertAt(sortiert.filter((t) => t.number <= oldMax).map((t) => t.name), sortiert.filter((t) => t.number > oldMax).map((t) => t.name), at);
  if (!liste) return;
  const plan = planReorder(f, liste, { pureNumbers: settings.value.pureNumbers, tempDirs: scan.tempDirs });
  if (plan.leftovers.length) { einsortieren.value = { folder, state: 'failed', text: `${spaeter} ${plan.leftovers[0]}` }; return; }
  einsortieren.value = { folder, state: 'running' };
  try {
    const run = await runRepair(plan, { kind: 'order', folders: () => [folder] });
    let verschoben: string[] = [];
    // Die neuen Nummern gelten, sobald der Ordner neu angelegt ist (planReorder): ab dann folgen die Karten.
    if (run.done.some((x: any) => x.op === 'mkdir' && x.path[1] === REORDER_DONE_MARKER)) {
      await updateCatalog((c) => { verschoben = remapCards(c, folder, liste); });
    }
    if (run.result.error) einsortieren.value = { folder, state: 'failed', text: `${spaeter} ${run.result.error.message}` };
    else einsortieren.value = { folder, state: 'done', text: verschoben.length ? `${plural(verschoben.length, 'Karte für einen einzelnen Titel spielt', 'Karten für einzelne Titel spielen')} jetzt eine andere Nummer.` : undefined };
  } catch (e) {
    einsortieren.value = { folder, state: 'failed', text: `${spaeter} ${fehlerText(e)}` };
  }
}

/** „An welcher Stelle?“: ganz vorne, nach einem Titel oder ganz hinten. */
function Stelle({ a }: { a: ImportAlbum }) {
  const f = stellenOrdner(a);
  const entry = f ? card.value?.catalog?.folders[f.name] : undefined;
  const rows = useTrackRows(f, entry);
  const n = rows.length;
  if (!f || !n) return null;
  const at = stelle.value === null || stelle.value >= n ? n : stelle.value;
  const o: Option<number>[] = [
    { value: 0, label: 'Ganz vorne' },
    ...rows.slice(0, -1).map((r, i) => ({ value: i + 1, label: `Nach ${String(r.number).padStart(3, '0')} · ${kurz(r.title, 40)}` })),
    { value: n, label: 'Ganz hinten' },
  ];
  return <ComboRow title="An welcher Stelle?" subtitle={at < n ? 'Die anderen rücken nach.' : undefined} value={at} options={o} onChange={(v) => (stelle.value = v >= n ? null : v)} />;
}

/** Eine neue Karte ohne die Ordner mp3 und advert: Die Box bliebe stumm (SoundsMissing in MusikScreen.tsx). */
function AnsagenFehlen() {
  const fehlt = !!card.value?.report?.issues.some((i) => i.id === 'system-missing') && !systemSoundsPending.value;
  if (!fehlt) return null;
  return (
    <Callout tone="warning" icon="megaphone">
      <div class="d-flex flex-wrap gap-2 align-items-center">
        <span class="flex-grow-1" style={{ flexBasis: 220 }}><b>Systemansagen fehlen.</b> Ohne sie sagt die Box nichts.</span>
        <Knopf onClick={() => void ansagenDialog()}>Ansagen aufspielen …</Knopf>
      </div>
    </Callout>
  );
}

// ====================================================================== Öffnen

let istOffen = false;

/** Wartet, bis die SD-Karte gelesen ist (höchstens 20 s), dann `dann`; sonst wie ohne SD-Karte. */
function wennGelesen(dann: () => void) {
  const t0 = Date.now();
  const warte = () => {
    const c = card.peek();
    if ((c?.status === 'scanning' || (!c && startingUp.peek())) && Date.now() - t0 < 20_000) setTimeout(warte, 250);
    else dann();
  };
  setTimeout(warte, 250);
}

/** „Titel hinzufügen“ öffnen; mit `nr` kommen die Titel hinten an diesen Ordner („Titel dazu“). */
export function hinzufuegen(nr?: number, gewartet = false) {
  const c = card.value;
  // Start mit #/hinzufuegen: Die SD-Karte wird gerade gelesen, gleich ist sie da (Audit 2, Nr. 30).
  if (!gewartet && (c?.status === 'scanning' || (!c && startingUp.peek()))) { wennGelesen(() => hinzufuegen(nr, true)); return; }
  if (!c || c.status !== 'ready' || !c.scan) { meldung('Keine SD-Karte geöffnet.', { label: 'SD-Karte öffnen', tun: () => void oeffnen() }); return; }
  if (istOffen) return;
  const s = session.peek();
  const rest = s.phase === 'done' && !!s.result?.rest.length;
  const laeuft = (s.phase === 'review' && s.albums.length > 0) || s.phase === 'reading' || rest;
  if (s.phase === 'writing') { zeigeDialog(); return; }
  if (laeuft && s.forFolder !== nr) { void andereAuswahl(nr); return; }
  if (!laeuft) {
    if (!darfAendern()) return;
    neuBeginnen(nr);
  }
  zeigeDialog();
}

function zeigeDialog() {
  istOffen = true;
  // Ohne SD-Karte geht der Dialog zu (fenster.tsx); während und nach der Übertragung nicht: dann zeigt er, was fehlt.
  void dialog((zu) => <HinzuDialog zu={zu} />, { karte: true }).then(() => { istOffen = false; stoppe(); });
}

/** Eine Auswahl von vorhin wartet noch, für einen anderen Ordner: weiter damit oder neu beginnen (OtherSession in 0.7.4). */
async function andereAuswahl(nr?: number) {
  const s = session.peek();
  const rest = s.phase === 'done';
  const erstes = s.albums[0];
  const was = s.forFolder ? `${plural(erstes?.tracks.length ?? 0, 'neuer Titel', 'neue Titel')} für Ordner ${folderName(s.forFolder)}` : s.albums.length > 1 ? `„${shownTitle(erstes)}“ und ${plural(s.albums.length - 1, 'weiteres Album', 'weitere Alben')}` : erstes ? `„${shownTitle(erstes)}“` : 'Dateien';
  const w = await dialog<'weiter' | 'neu'>((zu) => (
    <Dialog titel={rest ? 'Letzte Übertragung nicht fertig' : 'Eine Auswahl wartet noch'} groesse="sm" zu={() => zu()} footer={<><Knopf art="destructive" onClick={() => zu('neu')}>Verwerfen</Knopf><Knopf art="suggested" onClick={() => zu('weiter')}>Weiter damit</Knopf></>}>
      <p class="mb-0">{rest ? 'Ein Teil ist noch nicht auf der SD-Karte.' : `Noch nicht übertragen: ${was}.`}</p>
    </Dialog>
  ));
  if (w === 'weiter') zeigeDialog();
  if (w === 'neu') { if (!darfAendern()) return; neuBeginnen(nr); zeigeDialog(); }
}

/** Dateien wählen und dazunehmen. */
async function waehle(ordner: boolean) {
  try {
    const q = await plat().pickFiles({ multiple: true, directory: ordner, extensions: ordner ? undefined : [...AUDIO_EXTENSIONS, 'jpg', 'jpeg', 'png', 'zip', 'cue'] });
    if (q.length) nimm(q);
  } catch (e) { if ((e as any)?.name !== 'AbortError') meldeFehler(`Auswählen hat nicht geklappt: ${fehlerText(e)}`); }
}
/**
 * Sind die nachgeladenen Teile da, die Titel-Infos lesen und die Lautstärke messen? Fehlt einer (neue Version auf dem
 * Server, kein Netz), kommt „Ein Teil der App ließ sich nicht laden.“ und es geht nicht weiter, statt still Titel ohne
 * Namen oder ohne gleiche Lautstärke auf die SD-Karte zu bringen (Audit 2, Nr. 3). `messen`: auch den Mess-Helfer.
 */
async function teileDa(messen = false): Promise<boolean> {
  if (!(await nachladen(() => loadTagReader()))) return false;
  if (!messen || typeof Worker === 'undefined') return true;
  return (await nachladen(() => checkAnalysisWorker().then(() => true))) === true;
}
/** Wird beim Übertragen gemessen (gleiche Lautstärke, Teilen an Pausen)? */
const misst = () => session.peek().albums.some((a) => prepareShare(a, settings.peek().normalizeLoudness) > 0);

function nimm(q: ByteSource[]) {
  if (!q.length) return;
  void teileDa().then((ok) => ok && nimm2(q));
}
function nimm2(q: ByteSource[]) {
  addSources(q).then((r) => { if (r.doubled) meldung(r.doubled === 1 ? 'Eine Datei war schon ausgewählt' : `${r.doubled} Dateien waren schon ausgewählt`); }, fehler('Die Dateien ließen sich nicht lesen'));
}

async function verwerfen(ziel: number | undefined) {
  const sess = session.peek();
  const rest = sess.phase === 'done';
  const viele = sess.albums.length > 1 || !!sess.edited || rest;
  if (viele) {
    const was = rest ? 'Den Rest verwerfen?' : sess.forFolder ? 'Die neuen Titel verwerfen?' : sess.albums.length > 1 ? `${sess.albums.length} Alben verwerfen?` : 'Das Album verwerfen?';
    const ok = await frage({ titel: was, text: rest ? 'Was noch nicht auf der SD-Karte ist, muss dann neu gewählt werden.' : sess.edited ? 'Auswahl und Änderungen gehen verloren.' : 'Die Auswahl geht verloren.', ja: 'Verwerfen', art: 'destructive' });
    if (!ok) return;
  }
  stoppe();
  neuBeginnen(ziel);
}

/** Hineinziehen, bevor „Titel hinzufügen“ offen ist: Dateien aufs Regal (oder aufs offene Fach) gezogen öffnen den
 *  Dialog und kommen gleich hinein. Wo nichts sie nimmt, öffnet der Browser sie nicht selbst (wie dropGuard in 0.7.4).
 *  Liefert die Funktion zum Abmelden. */
export const ziehtDrueber = signal(false);
export function fensterDrop(): () => void {
  const nimmtEs = () => !istOffen && tab.peek() === 'box' && !seiten.peek().length && !dialoge.peek().length && card.peek()?.status === 'ready';
  const ueber = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented || istOffen) return;
    e.preventDefault();
    const ja = nimmtEs();
    e.dataTransfer.dropEffect = ja ? 'copy' : 'none';
    ziehtDrueber.value = ja;
  };
  const weg = (e: DragEvent) => { if (!e.relatedTarget) ziehtDrueber.value = false; };
  const fallen = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files') || e.defaultPrevented || istOffen) return;
    e.preventDefault();
    ziehtDrueber.value = false;
    if (!nimmtEs()) return;
    // Die Dateien gleich herausnehmen: nach dem Ereignis ist der DataTransfer leer.
    const fang = captureDrop(e.dataTransfer);
    const imFach = (e.target as HTMLElement | null)?.closest?.('.split-sidebar') && offenesFach.peek() !== null ? offenesFach.peek()! : undefined;
    const weiter = () => {
      hinzufuegen(imFach);
      if (!istOffen) return;
      const ph = session.peek().phase;
      if (ph === 'pick' || ph === 'review' || ph === 'reading') sourcesFromCapture(fang).then(nimm, fehler('Die Dateien ließen sich nicht lesen'));
    };
    // New files change the folder: an unsaved order there is saved or dropped first, as with "Titel dazu" (audit 1b, MG2).
    if (imFach !== undefined && fachFragtErst(weiter)) return;
    weiter();
  };
  window.addEventListener('dragover', ueber);
  window.addEventListener('dragleave', weg);
  window.addEventListener('drop', fallen);
  return () => { window.removeEventListener('dragover', ueber); window.removeEventListener('dragleave', weg); window.removeEventListener('drop', fallen); };
}

// ====================================================================== Der Dialog

function HinzuDialog({ zu }: { zu: () => void }) {
  const sess = session.value;
  const c = card.value;
  // Once files went over, the dialog stays when the SD card goes: it shows what arrived and what still waits (audit 1, P1).
  const ebene = useContext(EbenenKontext);
  if (ebene) ebene.karte = sess.phase !== 'writing' && sess.phase !== 'done';
  const [drueber, setDrueber] = useState(false);
  // Hineinziehen: im Browser aufs ganze Fenster, in der Desktop-App über die Plattform.
  useEffect(() => {
    const ueber = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      setDrueber(true);
    };
    const weg = (e: DragEvent) => { if (!e.relatedTarget) setDrueber(false); };
    const fallen = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      setDrueber(false);
      const ph = session.peek().phase;
      if (ph !== 'pick' && ph !== 'review' && ph !== 'reading') return;
      sourcesFromCapture(captureDrop(e.dataTransfer)).then(nimm, fehler('Die Dateien ließen sich nicht lesen'));
    };
    window.addEventListener('dragover', ueber);
    window.addEventListener('dragleave', weg);
    window.addEventListener('drop', fallen);
    const aus = plat().onFileDrop?.((q) => { const ph = session.peek().phase; if (ph === 'pick' || ph === 'review' || ph === 'reading') nimm(q); });
    return () => { window.removeEventListener('dragover', ueber); window.removeEventListener('dragleave', weg); window.removeEventListener('drop', fallen); aus?.(); };
  }, []);
  // Die Karte ist weg: beim Übertragen gleich die Seite „nur zum Teil geklappt“ mit dem Rest (Audit 1, Nr. 16).
  if (!c || c.status !== 'ready' || !c.scan) {
    if (sess.phase === 'writing') return <Schreiben />;
    if (sess.phase === 'done') return <Fertig zu={zu} />;
    return <Dialog titel="Titel hinzufügen" zu={zu}><StatusPage compact icon="sd-card" title="SD-Karte nicht mehr da" /></Dialog>;
  }
  const ziel = sess.forFolder;
  const titel = ziel ? `Titel hinzufügen in Nr. ${nr2(ziel)}` : 'Titel hinzufügen';

  if (sess.phase === 'pick' || (sess.phase === 'reading' && !sess.albums.length)) {
    const r = sess.reading;
    return (
      <Dialog titel={titel} groesse="lg" zu={zu}>
        {sess.phase === 'reading' ? (
          <StatusPage compact title="Dateien werden gelesen …" desc={r?.total ? `${r.done} von ${plural(r.total, 'Datei', 'Dateien')}` : 'Einen Moment'}>
            <div style={{ width: 'min(360px, 80vw)' }}><Progress wert={r?.total ? r.done / r.total : undefined} label="Dateien lesen" /></div>
            <Knopf pill onClick={cancelReading}>Abbrechen</Knopf>
          </StatusPage>
        ) : <Waehlen ziel={ziel} drueber={drueber} zu={zu} />}
      </Dialog>
    );
  }
  if (sess.phase === 'writing') return <Schreiben />;
  if (sess.phase === 'done') return <Fertig zu={zu} />;
  return <Ansehen titel={titel} drueber={drueber} zu={zu} />;
}

function Waehlen({ ziel, drueber, zu }: { ziel?: number; drueber: boolean; zu: () => void }) {
  const c = card.value!;
  const frei = freeFolderNumbers(c.scan!).length;
  const mikro = kannAufnehmen() && (recordingOffered() || !plat().capabilities.sdPackage);
  return (
    <>
      <AnsagenFehlen />
      <div class={`ablage${drueber ? ' drueber' : ''}`}>
        <Icon name="folder-plus" />
        <h2 class="title-2 mt-2 mb-1">{ziel ? `Neue Titel für „${kurz(ordnerTitel(ziel), 40)}“` : 'Ordner oder Dateien'}</h2>
        <p class="dim-label mb-0">
          {FORMATE}.{' '}
          {/* Eltern fangen oft mit einer CD in der Hand an (wie AddPage.tsx in 0.7.4). */}
          <button type="button" class="btn btn-link p-0 align-baseline hinzu-link" onClick={() => { zu(); zeigeHilfe('cd-und-streaming'); }}>Von einer CD?</button>
        </p>
        <div class="knopf-spalte">
          <Knopf art="suggested" pill onClick={() => void waehle(false)}>Dateien auswählen …</Knopf>
          <Knopf pill onClick={() => void waehle(true)}>Ganzen Ordner auswählen …</Knopf>
        </div>
      </div>
      {plat().capabilities.sdPackage ? <p class="caption dim-label text-center mt-2 mb-0">Fragt der Browser nach „Hochladen“? Die Dateien bleiben auf dem Computer.</p> : null}
      {!ziel && !frei ? <div class="mt-3"><Callout tone="warning">Alle 99 Nummern belegt.</Callout></div> : null}
      {!ziel || mikro ? (
        <Group title="Oder" class="mt-4 mb-0">
          {!ziel ? <Row icon="search" title="Kostenlos entdecken" subtitle="Frei verfügbare Titel" chevron onClick={() => { zu(); popZu(); tab.value = 'entdecken'; }} /> : null}
          {mikro ? <Row icon="mic" title="Selbst aufnehmen" subtitle="Eine Geschichte vorlesen oder einen Gruß sprechen" chevron onClick={() => { zu(); aufnahmeDialog(ziel); }} /> : null}
        </Group>
      ) : null}
    </>
  );
}

// ====================================================================== Ansehen

function Ansehen({ titel, drueber, zu }: { titel: string; drueber: boolean; zu: () => void }) {
  const s = card.value!;
  const sess = session.value;
  const gefunden = problems(sess, s.scan!);
  const zweimal = doubles(sess, s.catalog ?? undefined, foldersNotOnCard.value);
  const bytes = totalBytes(sess);
  const frei = s.info.freeBytes;
  const zuGross = frei !== undefined && bytes > frei;
  const paket = verpackt();
  const [platz, setPlatz] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (!paket) return;
    let lebt = true;
    scratchAvailable().then((n) => lebt && setPlatz(n)).catch(() => undefined);
    return () => { lebt = false; };
  }, [paket, bytes]);
  const keinPlatz = paket && platz !== undefined && bytes > platz;
  const anzahl = sess.albums.reduce((n, a) => n + trackCountOf(a).count, 0);
  const ziel = sess.forFolder;
  const neue = sess.albums.filter((a) => !a.append).length;
  const nichts = !sess.albums.length;
  const liest = sess.phase === 'reading' ? (sess.reading ?? { done: 0, total: 0 }) : undefined;
  const aufnahme = !!sess.recording && !ziel && sess.albums.length === 1 && !sess.albums.some((a) => a.resume);
  const weiterDa = sess.albums.some((a) => a.resume);
  const ohneAlbum = gefunden.filter((p) => !p.album);
  const kopf = aufnahme ? 'Aufnahme' : nichts ? 'Nichts zum Übertragen' : weiterDa ? 'Rest übertragen' : titel;

  const [prueft, setPrueft] = useState(false);
  const los = async () => {
    stoppe();
    setPrueft(true);
    const ok = await teileDa(misst());
    setPrueft(false);
    if (!ok || session.peek().phase !== 'review') return;
    // Wohin die neuen Titel kommen, steht jetzt fest: Die Liste kann sich ändern, während sie kopiert werden.
    const a = sess.albums.length === 1 ? sess.albums[0] : undefined;
    const f = stellenOrdner(a);
    const at = stelle.value;
    const platzWahl = a && f && at !== null ? { folder: a.target, oldMax: Math.max(0, ...f.tracks.map((t) => t.number)), at } : null;
    einsortieren.value = null;
    runImport().then(() => (platzWahl ? neueEinsortieren(platzWahl.folder, platzWahl.oldMax, platzWahl.at) : undefined), fehler(paket ? 'Vorbereiten fehlgeschlagen' : 'Übertragung fehlgeschlagen'));
  };
  const fuss = nichts ? <Knopf onClick={() => void verwerfen(ziel)}>Andere Dateien wählen</Knopf> : (
    <div class="hinzu-fuss">
      <span class={`platz caption${zuGross || keinPlatz ? ' text-danger-adw' : ' dim-label'}`}>
        <b class="heading">{aufnahme ? 'Eine Aufnahme' : ziel || !neue ? plural(anzahl, 'neuer Titel', 'neue Titel') : `${plural(neue, 'neuer Ordner', 'neue Ordner')} · ${plural(anzahl, 'Titel', 'Titel')}`} · etwa {formatBytes(bytes)}</b>
        <br />
        {liest ? 'Neue Dateien werden noch gelesen.' : keinPlatz ? `Zu viele ${ziel ? 'Titel' : 'Alben'} auf einmal für den Browser.` : paket ? 'SD-Karte stecken lassen, bis das Paket heruntergeladen ist.' : frei !== undefined ? (zuGross ? `Nur noch ${formatBytes(frei)} frei auf der SD-Karte.` : `${formatBytes(frei)} frei auf der SD-Karte`) : ''}
      </span>
      <Knopf art="suggested" pill busy={prueft} disabled={!!gefunden.length || zuGross || keinPlatz || !!liest} onClick={() => void los()}>{paket ? 'Ins Paket für die SD-Karte' : 'Auf die SD-Karte übertragen'}</Knopf>
    </div>
  );
  return (
    <Dialog
      titel={kopf}
      groesse="lg"
      zu={zu}
      end={aufnahme ? undefined : (
        <Menu icon="three-dots" label="Mehr zur Auswahl" items={[
          { label: 'Weitere Dateien …', onClick: () => void waehle(false) },
          { label: 'Weiterer Ordner …', onClick: () => void waehle(true) },
          { divider: true },
          { label: 'Alles verwerfen', danger: true, onClick: () => void verwerfen(ziel) },
        ]} />
      )}
      footer={fuss}
    >
      <div class={`hinzu-ziel${drueber ? ' drueber' : ''}`}>
        <AnsagenFehlen />
        {liest ? (
          <Group>
            <Row prefix={<Spinner />} title="Neue Dateien werden gelesen …" subtitle={liest.total ? `${liest.done} von ${plural(liest.total, 'Datei', 'Dateien')}` : 'Einen Moment'} suffix={<Knopf onClick={cancelReading}>Abbrechen</Knopf>} />
          </Group>
        ) : null}
        {nichts ? <Callout tone="warning">{sess.rejected.length === 1 ? 'Die Datei kann' : 'Keine der Dateien kann'} so nicht auf die SD-Karte.</Callout> : null}
        {ohneAlbum.length ? (
          <Group title="Erst klären">
            {ohneAlbum.map((p) => <Row key={p.text} icon="exclamation-triangle" iconTone="warning" title={p.text} suffix={p.helper ? <Knopf onClick={() => gesundheit()}>SD-Karte prüfen …</Knopf> : undefined} />)}
          </Group>
        ) : null}
        {!ziel && !nichts && !aufnahme ? <PackAngebot /> : null}
        {settings.value.episodePlanner && !ziel && !nichts ? <FolgenPlaner /> : null}
        {sess.albums.map((a) => (
          <Album key={a.id} a={a} probleme={gefunden.filter((p) => p.album === a.id)} hinweise={zweimal.filter((p) => p.album === a.id)} allein={sess.albums.length === 1} aufnahme={aufnahme} />
        ))}
        {sess.rejected.length ? (
          <Group title="Nicht dabei" class="mb-0">
            <ExpanderRow title={plural(sess.rejected.filter((r) => !r.web).length || sess.rejected.length, 'Datei kommt', 'Dateien kommen')  + ' nicht mit'} offen={nichts}>
              {[...sess.rejected].sort((x, y) => x.name.localeCompare(y.name, 'de', { numeric: true })).slice(0, 50).map((r) => <Row key={r.name} title={r.name} subtitle={r.reason} />)}
              {sess.rejected.length > 50 ? <Row title={`… und ${sess.rejected.length - 50} weitere`} /> : null}
            </ExpanderRow>
          </Group>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Mehrere Alben einer Reihe: als Folgen in einen Ordner (PackOffer.tsx). */
function PackAngebot() {
  const s = card.value!;
  const sess = session.value;
  const angebot = packOffer(sess, s.scan!, s.catalog);
  if (!angebot) return null;
  if (angebot.kind === 'packed' && settings.value.episodePlanner) return null;
  const n = angebot.kind === 'pack' ? angebot.albums : angebot.albums.length;
  const alben = n === 1 ? 'das Album' : `die ${n} Alben`;
  const text = angebot.kind === 'gather'
    ? angebot.existing
      ? `„${angebot.series}“ hat schon Ordner ${folderName(angebot.target)}: ${alben} dort als ${n === 1 ? 'Folge' : 'Folgen'} anhängen?`
      : `Die ${n} Alben gehören zu „${angebot.series}“. Als Folgen in einem Ordner brauchen sie nur eine Nummer.`
    : angebot.kind === 'packed'
      ? `${n === 1 ? 'Das Album kommt als Folge' : `Die ${n} Alben kommen als Folgen`} in Ordner ${folderName(angebot.target)} „${angebot.series}“.`
      : `Für ${plural(n, 'Album', 'Alben')} ist keine Nummer mehr frei.`;
  return (
    <Callout icon="collection">
      <div class="d-flex flex-wrap gap-2 align-items-center">
        <span class="flex-grow-1" style={{ flexBasis: 220 }}>{text}</span>
        {angebot.kind === 'gather' ? <Knopf onClick={() => packAlbums(angebot)}>{angebot.existing ? 'Dort anhängen' : 'In einen Ordner legen'}</Knopf>
          : angebot.kind === 'packed' ? <Knopf art="flat" onClick={() => unpackAlbums(angebot.target)}>Doch eigene Ordner</Knopf>
            : <Knopf onClick={() => reihePacken(regalVon(card.value), { onPacked: refillTargets })}>Reihe packen …</Knopf>}
      </div>
    </Callout>
  );
}

/** Extra „Mehr als 99 …“: die Alben als Folgen hintereinander in einen Ordner (EpisodePlanner.tsx). */
function FolgenPlaner() {
  const s = card.value!;
  const sess = session.value;
  const scan = s.scan!;
  const [wahl, setWahl] = useState<number | null>(null);
  const alben = sess.albums;
  const proOrdner = new Map<number, ImportAlbum[]>();
  for (const a of alben) if (a.target) proOrdner.set(a.target, [...(proOrdner.get(a.target) ?? []), a]);
  const gesammelt = [...proOrdner].filter(([, l]) => l.length > 1 || l.some((a) => a.append));
  const wartet = waitingFolders(scan);
  const da = scan.folders.filter((f) => !wartet.has(f.number));
  const lose = alben.filter((a) => !a.append && !a.resume && (proOrdner.get(a.target)?.length ?? 0) === 1);
  const belegt = new Set(alben.filter((a) => !a.append).map((a) => a.target));
  const frei = freeFolderNumbers(scan).find((n) => !wartet.has(n) && !belegt.has(n));
  const neu = [...new Set([...gesammelt.map(([n]) => n).filter((n) => !scan.folders.some((f) => f.number === n)), ...(lose[0]?.target ? [lose[0].target] : frei ? [frei] : [])])];
  const ziel = wahl ?? gesammelt[0]?.[0] ?? da[da.length - 1]?.number ?? neu[0] ?? 0;
  const bereiche = plannedRanges(sess, scan);
  const optionen: Option<number>[] = [...da.map((f) => ({ value: f.number, label: `Hinten an ${f.name} · ${kurz(ordnerTitel(f.number), 30)} (${plural(f.tracks.length, 'Titel', 'Titel')})` })), ...neu.map((n) => ({ value: n, label: `Alle in den neuen Ordner ${nr2(n)}` }))];
  return (
    <Group title="Als Folgen in einen Ordner" desc="Was schon im Ordner ist, behält seine Nummern.">
      {optionen.length ? <ComboRow title="Wohin?" value={ziel} options={optionen} onChange={setWahl} /> : null}
      <Row title={lose.length > 1 ? `${lose.length} Alben` : lose.length ? 'Ein Album' : 'Alle Alben sind verteilt'} suffix={<Knopf disabled={!ziel || !lose.length} onClick={() => gatherInto(ziel)}>{lose.length > 1 ? `${lose.length} Alben anhängen` : 'Album anhängen'}</Knopf>} />
      {gesammelt.map(([ordner, liste]) => {
        const dort = scan.folders.find((f) => f.number === ordner);
        const letzter = dort ? Math.max(0, ...dort.tracks.map((t) => t.number)) : 0;
        const dazu = liste.reduce((n, a) => n + trackCountOf(a).count, 0);
        const genau = liste.every((a) => trackCountOf(a).exact);
        const raum = folderRoom(letzter, dazu);
        const zeilen = [letzter ? `Titel 1 bis ${letzter}: schon im Ordner` : '', ...liste.map((a) => { const r = bereiche.get(a.id); return r ? `${r.exact ? '' : 'etwa '}${rangeName(r.first, r.last)}: „${a.title.trim() || shownTitle(a)}“` : ''; })].filter(Boolean);
        return (
          <Row
            key={ordner}
            icon={raum.state === 'over' ? 'exclamation-octagon' : raum.state === 'ok' ? 'collection' : 'exclamation-triangle'}
            iconTone={raum.state === 'over' ? 'danger' : raum.state === 'ok' ? undefined : 'warning'}
            title={`Ordner ${folderName(ordner)}${dort ? ` „${kurz(ordnerTitel(ordner), 40)}“` : ' (neu)'}: ${genau ? '' : 'etwa '}${raum.total} von ${MAX_TRACKS} Titeln`}
            subtitle={<>{zeilen.map((z) => <span key={z} class="d-block">{z}</span>)}{raum.state === 'over' ? <span class="d-block text-danger-adw">So viele passen nicht in einen Ordner.</span> : raum.state !== 'ok' ? <span class="d-block">Danach {raum.state === 'full' ? 'voll' : `fast voll, noch ${plural(raum.free, 'Titel', 'Titel')} frei`}.</span> : null}</>}
            suffix={liste.every((a) => !a.resume) ? <Knopf art="flat" onClick={() => spreadOut(ordner)}>Doch eigene Ordner</Knopf> : undefined}
          />
        );
      })}
    </Group>
  );
}

/** Wohin das Album kommt (TargetSelect und RecordingTarget in 0.7.4). */
function zielOptionen(a: ImportAlbum, aufnahme: boolean): Option<string>[] {
  const s = card.value!;
  const sess = session.value;
  const belegt = new Set(sess.albums.filter((x) => x.id !== a.id && !x.append).map((x) => x.target));
  const wartet = waitingFolders(s.scan!);
  const frei = freeFolderNumbers(s.scan!).filter((n) => (!belegt.has(n) && !wartet.has(n)) || n === a.target);
  const neu = !a.append && a.target ? a.target : (frei[0] ?? 0);
  const da = s.scan!.folders;
  const o: Option<string>[] = [];
  if (!neu) o.push({ value: '0', label: 'Kein Ordner frei' });
  else o.push({ value: String(neu), label: aufnahme ? `In einen neuen Ordner (${nr2(neu)})` : `Neuer Ordner ${nr2(neu)}` });
  if (a.append && !da.some((f) => f.number === a.target)) o.push({ value: `a${a.target}`, label: `Hinten an Ordner ${nr2(a.target)} (neu)` });
  for (const f of da) {
    const gesperrt = wartet.has(f.number) && !(a.append && a.target === f.number);
    o.push({ value: `a${f.number}`, label: aufnahme ? `Zu „${kurz(ordnerTitel(f.number), 40)}“ dazu (${f.name})` : `Hinten an ${f.name} · ${kurz(ordnerTitel(f.number))}${wartet.has(f.number) ? ' (erst reparieren)' : ''}`, disabled: gesperrt });
  }
  if (!aufnahme) for (const n of frei.filter((x) => x !== neu)) o.push({ value: String(n), label: `Neuer Ordner ${nr2(n)}` });
  return o;
}

function Album({ a, probleme, hinweise, allein, aufnahme }: { a: ImportAlbum; probleme: Problem[]; hinweise: Problem[]; allein: boolean; aufnahme: boolean }) {
  const sess = session.value;
  const { count, exact } = trackCountOf(a);
  const umwandeln = a.tracks.filter((t) => !isPlayableAsIs(t)).length;
  const gruende = a.unchanged ? [] : a.tracks.map((t) => (isPlayableAsIs(t) ? t.info?.mp3Check?.rebuild : undefined));
  const kaputt = gruende.filter((r) => r === 'damaged').length;
  const zusammen = gruende.filter((r) => r === 'joined').length;
  const lang = a.tracks.filter(isCuttable);
  const bytes = albumBytesOf(a, settings.value.bitrateKbps);
  const schonCover = a.append ? coverUrlFor(a.target) : undefined;
  const gewaehltAn = a.append && !sess.forFolder;
  const name = shownTitle(a);
  const coverAenderbar = !schonCover;
  // Every album with a cover of its own can go without, as in hinzufuegen.ts of the GTK app (audit 1b, CG6).
  const ohneCover = coverAenderbar && !!a.coverUrl;
  const folge = (settings.value.episodePlanner || !!sess.packed?.some((p) => p.folder === a.target)) && gewaehltAn;
  const bereich = folge ? plannedRanges(sess, card.value!.scan!).get(a.id) : undefined;
  const tagline = MODES.find((m) => m.code === defaultModeFor(a.kind))?.tagline;
  const titelFeld = folge ? 'Name der Folge' : aufnahme && !a.append ? 'Name der Aufnahme' : 'Name';

  const coverSuchen = async () => {
    // An album without a name searches for nothing: "Neues Album" finds only junk (audit 1b, C14).
    const t = OHNE_NAMEN.test(a.title.trim()) ? '' : a.title;
    const w = await coverDialog(undefined, buildFolderQuery({ title: t, artist: a.artist }) || t, { titel: 'Cover für das Album' });
    if (w) setCoverFor(a.id, { data: w.data, mimeType: w.mimeType }, { source: w.source, kind: w.kind, hit: w.hit ? { id: w.hit.id, edition: (w.hit as any).edition } : undefined });
  };
  // From „Entdecken“ the picture is the provider's, put beside the files (audit 1, EG6).
  const herkunft = a.tracks.find((t) => t.origin)?.origin?.entry.publisher;
  const kopfTitel = aufnahme ? undefined : a.append ? `Dazu in Nr. ${nr2(a.target)}` : a.target ? `Nr. ${nr2(a.target)}` : 'Neuer Ordner';
  return (
    <Group
      title={kopfTitel}
      desc={aufnahme ? undefined : `${exact ? '' : 'etwa '}${plural(count, 'Titel', 'Titel')}${a.durationSec ? ` · ${formatDuration(a.durationSec, { long: true })}` : ''} · ${formatBytes(bytes)}`}
      suffix={!a.append || gewaehltAn || sess.albums.length > 1 ? <Knopf art="flat" icon="trash" label={`„${name}“ weglassen`} onClick={() => removeAlbum(a.id)} /> : undefined}
    >
      <div class="list-group-item py-2">
        <div class="album-kopf">
          <button type="button" class="btn album-cover p-0" disabled={!coverAenderbar} onClick={() => void coverSuchen()} aria-label={coverAenderbar ? 'Cover suchen' : 'Cover des Ordners'}>
            {schonCover ?? a.coverUrl ? <img src={schonCover ?? a.coverUrl} alt="" /> : <Icon name="image" />}
          </button>
          <div class="d-flex flex-column gap-1 min-w-0 flex-grow-1">
            <span class="caption dim-label">{schonCover ? 'Cover des Ordners' : a.coverUrl ? (a.coverFrom ? `Cover von ${a.coverFrom.source}` : herkunft ? `Cover von ${herkunft}` : 'Cover aus den Dateien') : 'Noch kein Cover'}</span>
            {coverAenderbar ? (
              <div class="d-flex flex-wrap gap-2">
                <Knopf onClick={() => void coverSuchen()}>{a.coverUrl ? 'Anderes Cover …' : 'Cover suchen …'}</Knopf>
                {ohneCover ? <Knopf art="flat" onClick={() => setCoverFor(a.id, undefined)}>Ohne Cover</Knopf> : null}
              </div>
            ) : null}
          </div>
        </div>
      </div>
      {folge || (aufnahme && !a.append) || !a.append ? <EntryRow title={titelFeld} value={a.title} onInput={(v) => updateAlbum(a.id, { title: v })} /> : null}
      {!a.append && !folge && !aufnahme ? <EntryRow title="Interpret oder Autor" value={a.artist ?? ''} onInput={(v) => updateAlbum(a.id, { artist: v || undefined })} /> : null}
      {!a.append ? <ComboRow title="Was ist drin?" subtitle={tagline ? `Die Karte ${tagline.charAt(0).toLowerCase()}${tagline.slice(1)}` : undefined} value={a.kind} options={CONTENT_KINDS.map((k) => ({ value: k.id, label: k.label }))} onChange={(k) => updateAlbum(a.id, { kind: k as ContentKind })} /> : null}
      {!(a.append && !gewaehltAn) ? (
        <ComboRow title={aufnahme ? 'Wohin?' : 'Ordner auf der SD-Karte'} subtitle={gewaehltAn ? `${count === 1 && exact ? 'Dieser Titel kommt' : `Diese ${exact ? '' : 'etwa '}${count} Titel kommen`} hinten an${bereich ? `, als ${bereich.exact ? '' : 'etwa '}${rangeName(bereich.first, bereich.last)}` : ''}` : undefined} value={a.append ? `a${a.target}` : String(a.target)} options={zielOptionen(a, aufnahme)} onChange={(v) => { stelle.value = null; if (v.startsWith('a')) updateAlbum(a.id, { target: Number(v.slice(1)), append: true }); else updateAlbum(a.id, { target: Number(v), append: false }); }} />
      ) : null}
      {!aufnahme ? <Stelle a={a} /> : null}
      {probleme.map((p) => <Row key={p.text} icon="exclamation-octagon" iconTone="danger" title={p.text} suffix={p.helper ? <Knopf onClick={() => gesundheit()}>SD-Karte prüfen …</Knopf> : undefined} />)}
      {hinweise.map((p) => <Row key={p.text} icon="exclamation-triangle" iconTone="warning" title={p.text} suffix={p.inside ? undefined : <Knopf onClick={() => removeAlbum(a.id)}>Weglassen</Knopf>} />)}
      {!a.append && !a.unchanged && a.tracks.length && (a.tracks.some((t) => isNamelessTitle(t.title)) || looksBrokenTitleCase(a.title)) ? <NamenSuchen a={a} /> : null}
      <GanzesAlbum a={a} />
      {settings.value.announceTitles && !a.unchanged ? <Ansagen a={a} /> : null}
      {a.resume ? <Row icon="info-circle" title={`Der Anfang ist schon in Ordner ${folderName(a.target)}`} subtitle="Hier steht nur, was noch fehlt." /> : null}
      {a.unchanged ? <Row icon="lock" title="Kommt unverändert auf die SD-Karte" subtitle="So wie veröffentlicht, ohne Umwandeln oder Schneiden." /> : lang.length ? <Teilen a={a} lang={lang} /> : null}
      {umwandeln ? <Row icon="arrow-repeat" title={umwandeln === a.tracks.length ? (a.tracks.length === 1 ? 'Die Datei wird in MP3 umgewandelt' : 'Alle Dateien werden in MP3 umgewandelt') : `${plural(umwandeln, 'Datei wird', 'Dateien werden')} in MP3 umgewandelt`} /> : null}
      {kaputt + zusammen ? <Row icon="wrench" title={rebuildNote(kaputt, zusammen)} /> : null}
      {a.part ? <Row icon="info-circle" title={`Teil ${a.part.index} von ${a.part.of}`} subtitle={`Ein Ordner fasst höchstens 255 Titel, darum kommt das Album in ${a.part.of} Ordner.`} /> : null}
      {/* Open from the start, the names stand right below: no second time in the subtitle (audit 1, E12). */}
      <ExpanderRow title="Titel" subtitle={allein || a.append ? undefined : a.tracks.slice(0, 3).map((t) => t.title).join(', ') + (a.tracks.length > 3 ? ' …' : '')} offen={allein || a.append}>
        <Titelliste a={a} />
      </ExpanderRow>
    </Group>
  );
}

function Titelliste({ a }: { a: ImportAlbum }) {
  const s = card.value!;
  const da = a.append ? s.scan!.folders.find((f) => f.number === a.target) : undefined;
  // An einer Stelle mitten im Ordner bekommen die neuen Titel die Nummern dort, die alten rücken nach.
  const at = stellenOrdner(a) ? stelle.value : null;
  const start = at !== null && da && at < da.tracks.length ? at + 1 : da ? Math.max(0, ...da.tracks.map((t) => t.number)) + 1 : 1;
  const geteilt = a.tracks.some((t) => isSplit(a, t));
  const liste = useRef(a.tracks);
  liste.current = a.tracks;
  // „Weglassen“ beim Titel, der spielt: der Ton geht mit.
  useEffect(() => { const k = hoeren.value?.key; if (k?.startsWith('hinzu|') && !a.tracks.some((t) => `hinzu|${keyOf(t)}` === k)) stoppe(); }, [a.tracks]);
  const opts = (t: DraftTrack): any => ({
    name: t.source.name,
    dauer: t.info?.durationSec,
    weiter: () => {
      const l = liste.current;
      const n = l[l.findIndex((x) => keyOf(x) === keyOf(t)) + 1];
      return n ? { key: `hinzu|${keyOf(n)}`, laden: async () => n.source, opts: opts(n) } : null;
    },
  });
  const schiebe = (von: number, nach: number) => updateTracks(a.id, (l) => { const [x] = l.splice(von, 1); l.splice(nach, 0, x); return l; });
  const umbenennen = async (i: number, t: DraftTrack) => {
    let neu = t.title;
    const Feld = () => { const [v, setV] = useState(neu); return <div class="list-group boxed"><EntryRow title="Name des Titels" value={v} autoFocus onInput={(x) => { setV(x); neu = x; }} /></div>; };
    if (!(await frage({ titel: 'Titel umbenennen', ja: 'Speichern', extra: () => <Feld /> }))) return;
    const n = neu.trim();
    if (n && n !== t.title) updateTracks(a.id, (l) => l.map((x, k) => (k === i ? { ...x, title: n, titleAuto: undefined } : x)));
  };
  const schneiden = (t: DraftTrack, ab?: number) => {
    const p = trimPendingProblem(a, t);
    if (p) { meldung(`${p.title}. ${p.text}`); return; }
    stoppeWenn(nichtAufKarte);
    zuschneidenVorher(a.id, t.source, ab);
  };
  return (
    <>
      {a.tracks.map((t, i) => {
        const ext = extensionOf(t.source.name);
        const codec = isPlayableAsIs(t) ? undefined : (ext && ext !== 'mp3' ? ext : (t.info?.codec ?? ext ?? '')).toUpperCase();
        const cut = isSplit(a, t);
        const begonnen = a.resume?.parts.get(t.source);
        const neuBau = a.unchanged ? undefined : isPlayableAsIs(t) ? t.info?.mp3Check?.rebuild : undefined;
        const k = `hinzu|${keyOf(t)}`;
        const aktiv = hoeren.value?.key === k;
        return (
          <Row
            key={`${keyOf(t)}-${i}`}
            class={`titel-zeile${aktiv ? ' spielt' : ''}`}
            prefix={<SpielKnopf k={k} laden={async () => t.source} opts={opts(t)} name={t.title} />}
            title={t.title}
            subtitle={
              <>
                {geteilt ? '' : <span class="numeric">{String(start + i).padStart(3, '0')} · </span>}
                {t.info?.durationSec ? `${formatDuration(t.info.durationSec)} · ` : ''}
                {t.titleAuto ? 'automatisch erkannt · ' : ''}
                <span class="text-break">{keyOf(t)}</span>
                {codec ? <span class="badge adw ms-1">{codec}</span> : null}
                {neuBau ? <span class="badge adw ms-1">{neuBau === 'damaged' ? 'hat beschädigte Stellen' : 'wird neu erstellt'}</span> : null}
                {cut ? <span class="badge adw accent ms-1">wird geteilt</span> : null}
                {t.trimmed ? <span class="badge adw ms-1">zugeschnitten</span> : null}
                {begonnen ? <span class="badge adw ms-1">ab Teil {begonnen.done + 1}</span> : null}
                {aktiv ? <SpielRegler k={k} dauer={t.info?.durationSec} name={t.title} /> : null}
                {aktiv && !trimPendingProblem(a, t) ? <button type="button" class="btn btn-flat btn-sm px-2 mt-1" onClick={() => schneiden(t, hoeren.value?.at ?? 0)}><Icon name="scissors" /> Ab hier abschneiden</button> : null}
              </>
            }
            suffix={
              <Menu label={`Mehr zu „${t.title}“`} items={[
                { label: 'Umbenennen …', onClick: () => void umbenennen(i, t) },
                ...(a.tracks.length > 1 ? [
                  { label: 'Nach oben', disabled: i === 0, onClick: () => schiebe(i, i - 1) },
                  { label: 'Nach unten', disabled: i === a.tracks.length - 1, onClick: () => schiebe(i, i + 1) },
                ] : []),
                { divider: true },
                { label: 'Zuschneiden …', onClick: () => schneiden(t) },
                ...(t.trimmed ? [{ label: 'Schnitt zurücknehmen', onClick: () => untrimTrack(a.id, t.source) }] : []),
                { divider: true },
                { label: 'Weglassen', danger: true, onClick: () => updateTracks(a.id, (l) => l.filter((_, x) => x !== i)) },
              ]} />
            }
          />
        );
      })}
    </>
  );
}

/** Lange Dateien teilen: an Albumtiteln, Kapiteln, Sprechpausen oder gar nicht (SplitBox in 0.7.4). */
function Teilen({ a, lang }: { a: ImportAlbum; lang: DraftTrack[] }) {
  const { count, exact } = trackCountOf(a);
  const kapitel = lang.every((t) => (t.info?.chapters?.length ?? 0) > 1);
  const laengste = Math.max(...lang.map((t) => t.info?.durationSec ?? 0));
  const ganz = lang.find(hasAlbumCuts);
  const wahl: Option<SplitMode>[] = [
    ...(ganz ? [{ value: 'tracks' as const, label: 'An den Albumtiteln' }] : []),
    ...(kapitel ? [{ value: 'chapters' as const, label: 'An den Kapiteln' }] : []),
    ...(lang.some(isLongTrack) ? [{ value: 'pauses' as const, label: 'An Sprechpausen' }] : []),
    { value: 'none', label: 'Nicht teilen' },
  ];
  const anTiteln = ganz && a.split === 'tracks' ? ganz.albumCuts : undefined;
  const begonnen = lang.map((t) => a.resume?.parts.get(t.source)).find((p) => p !== undefined);
  const was = ganz && lang.length === 1 ? `Ein ganzes Album in einer Datei (${formatDuration(laengste, { long: true })})` : lang.length === 1 ? `Eine lange Datei (${formatDuration(laengste, { long: true })})` : `${lang.length} lange Dateien (bis ${formatDuration(laengste, { long: true })})`;
  if (begonnen) return <Row icon="scissors" title={was} subtitle={`${begonnen.done === 1 ? 'Der erste' : `Die ersten ${begonnen.done}`} von ${begonnen.of} Teilen ${begonnen.done === 1 ? 'ist' : 'sind'} schon auf der SD-Karte. Die übrigen werden genauso geteilt.`} />;
  return (
    <>
      <ComboRow
        icon="scissors"
        title={was}
        subtitle={anTiteln ? `In ${anTiteln.tracks.length} Titel, wie ${anTiteln.from === 'Cue-Datei' ? 'die Cue-Datei' : anTiteln.from} sie auflistet` : a.split !== 'none' ? `Ergibt ${exact ? '' : 'etwa '}${plural(count, 'Titel', 'Titel')}. Die Box merkt sich den Titel, nicht die Minute.` : 'Die Box merkt sich nur den Titel, nicht die Minute.'}
        value={a.split}
        options={wahl}
        onChange={(split) => updateAlbum(a.id, { split })}
      />
      {a.split === 'pauses' ? <ComboRow title="Titel etwa" value={a.splitMinutes} options={SPLIT_MINUTEN.map((m) => ({ value: m, label: `${m} Minuten lang` }))} onChange={(m) => updateAlbum(a.id, { splitMinutes: m })} /> : null}
      {anTiteln && ganz && !a.resume?.parts.has(ganz.source) ? <Row title="Schnitte ansehen und verschieben" chevron onClick={() => teilenDialog(a, ganz, { from: anTiteln.from, titles: anTiteln.tracks.map((x) => x.title), starts: anTiteln.tracks.map((x) => x.startSec), final: true, searchSec: 0 })} /> : null}
    </>
  );
}

/** Titelansagen (Extra): ein Haken in der Desktop-App, im Browser ein Satz, warum nicht (AnnounceChoice). */
function Ansagen({ a }: { a: ImportAlbum }) {
  const v = voice.value;
  useEffect(() => void lookForVoice(), []);
  if (v?.kind === 'web') return <Row icon="megaphone" title="Titelansagen" subtitle={WEB_VOICE_TEXT} />;
  return (
    <>
      <SwitchRow icon="megaphone" title="Titel ansagen" subtitle={v?.kind === 'none' ? v.text : v?.kind === 'ready' && v.note && a.announce ? v.note : 'Vor jeden Titel kommt sein Name, gesprochen von der Stimme des Computers.'} checked={!!a.announce && v?.kind === 'ready'} disabled={v?.kind !== 'ready'} onChange={(on) => updateAlbum(a.id, { announce: on })} />
      {v?.kind === 'none' ? <Row title="Noch einmal nach einer Stimme suchen" chevron onClick={() => void lookForVoice(true)} /> : null}
    </>
  );
}

/** Titelnamen aus dem Internet (NameLookup.tsx). */
function NamenSuchen({ a }: { a: ImportAlbum }) {
  const [busy, setBusy] = useState(false);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const ohne = a.tracks.filter((t) => isNamelessTitle(t.title)).length;
  const los = async () => {
    if (navigator.onLine === false) { meldung(OFFLINE_MESSAGE); return; }
    ctrl.current?.abort();
    const c = (ctrl.current = new AbortController());
    setBusy(true);
    try {
      const found = await lookupAlbumTracks({ album: a.title, artist: a.artist, durations: a.tracks.map((t) => t.info?.durationSec) }, { fetchFn: coverFetch, signal: c.signal });
      if (c.signal.aborted) return;
      if (!found) { meldung(`Kein Album „${tidyName(a.title) ?? a.title}“ mit ${a.tracks.length} Titeln in passender Länge gefunden.`); return; }
      const rows = a.tracks.map((t) => ({ file: keyOf(t), title: t.title, untitled: isNamelessTitle(t.title), titleAuto: t.titleAuto }));
      const namen = new Map(titlesFromMatch(rows, found).map((n) => [n.file, n.title]));
      if (namen.size) updateTracks(a.id, (l) => l.map((t) => (namen.has(keyOf(t)) ? { ...t, title: namen.get(keyOf(t))!, titleAuto: true } : t)));
      const titel = recase(a.title, found.album);
      if (titel !== a.title || (!a.artist && found.artist)) updateAlbum(a.id, { title: titel, artist: a.artist ?? tidyName(found.artist) });
      meldung(namen.size ? `${namen.size === 1 ? 'Ein Titelname' : `${namen.size} Titelnamen`} von ${found.source} übernommen` : titel !== a.title ? `Das Album heißt jetzt „${titel}“` : 'Die Namen passen schon');
    } catch (e) {
      if (c.signal.aborted || isAbortError(e)) return;
      meldung(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`);
    } finally { if (ctrl.current === c) setBusy(false); }
  };
  return (
    <Row
      icon="search"
      title={ohne ? (ohne === a.tracks.length ? 'Die Titel haben keine Namen' : ohne === 1 ? 'Ein Titel hat keinen Namen' : `${ohne} Titel haben keinen Namen`) : 'Der Name sieht falsch geschrieben aus'}
      subtitle="Bei iTunes und MusicBrainz nachsehen"
      suffix={<Knopf busy={busy} onClick={() => void los()}>Suchen</Knopf>}
    />
  );
}

// ====================================================================== Ganzes Album in einer Datei (AlbumCut.tsx)

interface SchnittQuelle {
  from: string;
  album?: string;
  artist?: string;
  kind?: ContentKind;
  titles: string[];
  starts: number[];
  shop?: LookupTrack[];
  /** Schnitte von vorhin, nur angesehen: sie bleiben, wie sie sind. */
  final?: boolean;
  searchSec: number;
}

/** Teilt die Datei an `times`; übernimmt Name und Interpret der Liste, außer bei Schnitten von vorhin. */
function nimmSchnitte(a: ImportAlbum, t: DraftTrack, q: SchnittQuelle, titles: readonly string[], times: readonly number[]) {
  const cuts = albumCutsOf(q.from, titles, times);
  updateTracks(a.id, (l) => l.map((x) => (x.source === t.source ? { ...x, albumCuts: cuts } : x)));
  const jetzt = session.value.albums.find((x) => x.id === a.id);
  if (jetzt && !q.final) {
    const benannt = tidyName(q.album);
    const reste = cleanDownloadName(jetzt.title) !== jetzt.title.trim();
    const titel = benannt && (!tidyName(t.info?.album) || reste) ? benannt : recase(jetzt.title, benannt);
    updateAlbum(a.id, { split: 'tracks', title: titel, artist: jetzt.artist ?? tidyName(q.artist), kind: q.kind ?? jetzt.kind });
  } else updateAlbum(a.id, { split: 'tracks' });
}
const cueGenommen = new WeakSet<object>();
function ausCue(cue: NonNullable<ReturnType<typeof cueFor>>): SchnittQuelle {
  return { from: 'Cue-Datei', album: cue.sheet.title, artist: cue.sheet.performer, titles: cue.tracks.map((x, i) => x.title ?? `Titel ${i + 1}`), starts: [0, ...cue.tracks.slice(1).map((x) => x.startSec)], searchSec: SEARCH_SEC.cue };
}
function angebotsTitel(a: ImportAlbum): DraftTrack | undefined {
  if (a.unchanged || a.tracks.length !== 1) return undefined;
  const t = a.tracks[0];
  if (a.resume?.parts.has(t.source)) return undefined;
  if (a.split === 'tracks' && hasAlbumCuts(t)) return undefined;
  if ((t.info?.chapters?.length ?? 0) > 1) return undefined;
  return cueFor(t.source) || wholeAlbumCandidate(a.tracks) ? t : undefined;
}

function GanzesAlbum({ a }: { a: ImportAlbum }) {
  const t = angebotsTitel(a);
  const antwort = t ? shopAnswers.value.get(t.source) : undefined;
  const [getippt, setGetippt] = useState<string | null>(null);
  const cue = t ? cueFor(t.source) : undefined;
  const selbst = settings.value.findCovers;
  const hit = a.coverFrom?.hit;
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const suche = async (perKlick: boolean, text?: string) => {
    if (!t?.info?.durationSec) return;
    if (navigator.onLine === false) { if (perKlick) meldung(OFFLINE_MESSAGE); return; }
    ctrl.current?.abort();
    const c = (ctrl.current = new AbortController());
    const total = t.info.durationSec;
    const opts = { fetchFn: coverFetch, signal: c.signal };
    setShopAnswer(t.source, { state: 'searching', query: text });
    try {
      const fragen = text !== undefined ? [{ album: text }] : wholeAlbumQueries(a.title, t.title, a.artist);
      let found = null;
      if (hit && text === undefined) found = await lookupCoverAlbum(hit, total, opts).catch((e: unknown) => (c.signal.aborted ? Promise.reject(e) : null));
      for (const q of found ? [] : fragen) { found = await lookupWholeAlbum({ ...q, totalSec: total }, opts); if (found) break; }
      setShopAnswer(t.source, found ? { state: 'found', album: found } : { state: 'none', query: text ?? [fragen[0]?.artist, fragen[0]?.album].filter(Boolean).join(' – '), tried: hit?.id });
      if (!found) setGetippt(null);
    } catch (e) {
      if (c.signal.aborted || isAbortError(e)) { setShopAnswer(t.source, undefined); return; }
      setShopAnswer(t.source, { state: 'failed', tried: hit?.id });
      if (perKlick) meldung(`Suche hat nicht geklappt: ${lookupFailureMessage(e)}`);
    }
  };
  // Eine passende Cue-Datei sagt auf den Rahmen genau, wo die Titel anfangen: gleich dort teilen.
  useEffect(() => {
    if (!t || !cue || a.split === 'none' || cueGenommen.has(t.source)) return;
    cueGenommen.add(t.source);
    const q = ausCue(cue);
    const times = q.starts.slice(1);
    const total = t.info?.durationSec ?? 0;
    if (times.length > 0 && times.every((x, i) => x > (i ? times[i - 1] : 0) && (!total || x < total))) nimmSchnitte(a, t, q, q.titles, times);
  }, [t?.source, !!cue]);
  // Mit „Fehlende Cover selbst suchen“ einmal von selbst; ein gewähltes Cover nennt das Album schon.
  useEffect(() => {
    if (!t || cue || antwort?.state === 'searching' || antwort?.state === 'found') return;
    const neuerHit = !!hit && (antwort?.state === 'none' || antwort?.state === 'failed') && antwort.tried !== hit.id;
    if ((selbst && !antwort) || (hit && !antwort) || neuerHit) void suche(false);
  }, [t?.source, selbst, hit?.id]);
  if (!t) return null;
  const total = t.info?.durationSec ?? 0;
  if (cue) return <Row icon="scissors" title={`Cue-Datei mit ${cue.tracks.length} Titeln`} subtitle="Die Datei lässt sich genau an den Titelanfängen teilen." suffix={<Knopf onClick={() => teilenDialog(a, t, ausCue(cue))}>Teilen …</Knopf>} />;
  if (antwort?.state === 'found') {
    const f = antwort.album;
    const teil = wholeAlbumParts(total, f.tracks, true)[0] ?? { from: 0, to: f.tracks.length, misfit: 0 };
    const ab = Math.round(teil.misfit);
    const ohne = [teil.from > 0 ? f.tracks[0] : undefined, teil.to < f.tracks.length ? f.tracks[f.tracks.length - 1] : undefined].filter((x): x is LookupTrack => !!x);
    return (
      <Row
        icon="scissors"
        title={`Sieht nach „${f.album}“${f.artist ? ` von ${f.artist}` : ''} aus`}
        subtitle={`${f.tracks.length} Titel bei ${f.source}${ohne.length ? `, ohne ${ohne.map((x) => `„${x.title}“`).join(' und ')}` : ''} ${ab <= 2 ? 'genau so lang wie die Datei' : `fast so lang wie die Datei (${formatDuration(ab, { long: true })} Unterschied)`}`}
        suffix={<Knopf onClick={() => teilenDialog(a, t, { from: f.source, album: f.album, artist: f.artist, kind: kindOfAlbum(f), titles: f.tracks.map((x) => x.title), starts: [], shop: f.tracks, searchSec: SEARCH_SEC.shop })}>Teilen …</Knopf>}
      />
    );
  }
  if (antwort?.state === 'none' || (antwort?.state === 'searching' && antwort.query !== undefined)) {
    const q = getippt ?? antwort.query ?? '';
    return (
      <>
        <Row icon="search" title="Keine passende Titelliste gefunden" subtitle={`Keine ist zusammen so lang wie die Datei (${formatDuration(total, { long: true })}).`} />
        <EntryRow title="Name des Albums" value={q} placeholder="z. B. Name der Reihe und Folge" onInput={setGetippt} onEnter={() => { if (q.trim()) void suche(true, q.trim()); }} suffix={<Knopf busy={antwort.state === 'searching'} onClick={() => { if (q.trim()) void suche(true, q.trim()); }}>Suchen</Knopf>} />
      </>
    );
  }
  if ((selbst || hit) && (antwort?.state === 'searching' || !antwort)) return null;
  return <Row icon="scissors" title="Ein ganzes Album in einer Datei?" subtitle="Titellängen bei iTunes und MusicBrainz nachsehen und genau dazwischen teilen." suffix={<Knopf busy={antwort?.state === 'searching'} onClick={() => void suche(true)}>Titel suchen</Knopf>} />;
}

const VORLAUF = 3;
const HOEREN = 6;
function schnittZeit(sec: number) {
  const z = Math.round(sec * 10);
  return `${Math.floor(z / 600)}:${String(Math.floor((z % 600) / 10)).padStart(2, '0')},${z % 10}`;
}

function teilenDialog(a: ImportAlbum, t: DraftTrack, q: SchnittQuelle) {
  // Die Musik von der SD-Karte läuft beim Teilen weiter (Frank 14.11.); nur eine Vorschau hält an.
  stoppeWenn(nichtAufKarte);
  void dialog((zu) => <TeilenDialog a={a} t={t} q={q} zu={zu} />).then(() => stoppeWenn(nichtAufKarte));
}

function TeilenDialog({ a, t, q, zu }: { a: ImportAlbum; t: DraftTrack; q: SchnittQuelle; zu: () => void }) {
  const total = t.info?.durationSec ?? 0;
  const [titel, setTitel] = useState(q.titles);
  const [zeiten, setZeiten] = useState<number[] | null>(q.final ? q.starts.slice(1) : null);
  const [ohnePause, setOhnePause] = useState<boolean[]>([]);
  const [fehlt, setFehlt] = useState<string | undefined>(undefined);
  const [geschaetzt, setGeschaetzt] = useState(false);
  const [kuerzer, setKuerzer] = useState<string | undefined>(undefined);
  const [stand, setStand] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const rahmen = useRef<Promise<Mp3Index> | null>(null);
  useEffect(() => {
    if (q.final) return;
    const c = new AbortController();
    void (async () => {
      try {
        let an = measuredOf(t.source);
        if (!an) { an = await plat().audio.analyze(t.source, setStand, c.signal); rememberMeasured(t.source, an); }
        if (c.signal.aborted) return;
        let starts = q.starts, suchSek = q.searchSec, namen = q.titles, mitVersatz = true;
        if (q.shop) {
          // Nicht sicher (Titel gehen ohne Pause ineinander über): nach den Längen der Liste, jeder Schnitt an der Sprechpause nahe seiner Zeit.
          const sicher = planShopCuts(q.shop, an);
          const plan = sicher ?? guessShopCuts(q.shop, an.durationSec);
          const luecke = listShortfallSec(q.shop, plan, an.durationSec);
          const unvollstaendig = luecke ? `Unvollständig: Die Datei ist ${formatDuration(luecke, { long: true })} kürzer als die Titelliste.` : undefined;
          if (!plan) { setProblem(unvollstaendig ?? 'Die Titel der Liste passen nicht zur Länge der Datei.'); return; }
          setKuerzer(unvollstaendig);
          starts = plan.starts; suchSek = plan.searchSec; namen = titel.slice(plan.from, plan.to); mitVersatz = !!sicher;
          setTitel(namen);
          setFehlt(missingPiecesNote(q.shop, plan));
          setGeschaetzt(!sicher);
        }
        const cuts = cutsForStarts(starts, an, suchSek, mitVersatz);
        if (cuts.length !== namen.length - 1) { setProblem('Die Titel der Liste passen nicht zur Länge der Datei.'); return; }
        setZeiten(cuts.map((x) => x.timeSec));
        setOhnePause(cuts.map((x) => x.kind !== 'pause'));
      } catch (e) {
        if (c.signal.aborted || isAbortError(e)) return;
        setProblem(`Die Datei lässt sich nicht anhören. ${fehlerText(e)}`);
      }
    })();
    return () => c.abort();
  }, []);
  const ganz = async () => t.source.blob ?? new Blob([(await t.source.read(0, t.source.size)) as BlobPart], { type: mimeTypeOf(t.source.name) ?? 'audio/mpeg' });
  // Eine MP3 spielt nur ein paar Sekunden um den Schnitt (WebKitGTK springt in langen Dateien nicht weit).
  const reinhoeren = (i: number, at: number) => {
    const von = Math.max(0, at - VORLAUF);
    const k = `teilen|${i}|${at}`;
    if (!isPlayableAsIs(t)) return void spiele(k, ganz, { name: t.source.name, dauer: total, ab: von });
    void spiele(k, async () => {
      const ix = await (rahmen.current ??= scanMp3(t.source).catch((e: unknown) => { rahmen.current = null; throw e; }));
      const f0 = frameAtTime(ix, von), f1 = frameAtTime(ix, at + HOEREN);
      const ende = f1 < ix.frameCount ? ix.frameOffsets[f1] : ix.audioEnd;
      return new Blob([await blobOfRange(t.source, ix.frameOffsets[Math.min(f0, ix.frameCount - 1)], ende)], { type: 'audio/mpeg' });
    }, { name: 'Ausschnitt.mp3' });
  };
  const anfaenge = zeiten ? [0, ...zeiten] : [];
  return (
    <Dialog
      titel="An den Titeln teilen"
      groesse="lg"
      zu={zu}
      footer={problem ? <><Knopf onClick={zu}>Schließen</Knopf><Knopf art="suggested" icon="scissors" onClick={() => { updateAlbum(a.id, { split: 'pauses' }); zu(); }}>An Sprechpausen teilen</Knopf></> : <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" icon="scissors" disabled={!zeiten} onClick={() => { if (!zeiten) return; stoppeWenn(nichtAufKarte); nimmSchnitte(a, t, q, titel, zeiten); zu(); }}>So teilen</Knopf></>}
    >
      {problem ? <Callout tone="warning">{problem}</Callout> : !zeiten ? (
        <div class="my-2"><p class="mb-2">Pausen zwischen den Titeln werden gesucht …</p><Progress wert={stand} label="Pausensuche" /></div>
      ) : (
        <>
          {kuerzer ? <Callout tone="warning">{kuerzer}</Callout> : null}
          {fehlt ? <Callout>{fehlt}</Callout> : null}
          {geschaetzt ? <Callout>Zwischen den Titeln sind keine deutlichen Pausen. Die Schnitte liegen nach den Längen der Liste an der nächsten Sprechpause.</Callout> : null}
          <Group desc={`Titelliste von ${q.from === 'Cue-Datei' ? 'der Cue-Datei' : q.from}.`}>
            {titel.map((name, i) => {
              const at = anfaenge[i];
              const ende = i + 1 < anfaenge.length ? anfaenge[i + 1] : total;
              const k = `teilen|${i}|${at}`;
              const an = hoeren.value?.key === k && hoeren.value.laeuft;
              return (
                <EntryRow
                  key={i}
                  title={`${String(i + 1).padStart(2, '0')} · ab ${schnittZeit(at)} · ${formatDuration(ende - at)}${ohnePause[i - 1] ? ' · keine Pause gefunden' : ''}`}
                  value={name}
                  onInput={(v) => setTitel(titel.map((x, j) => (j === i ? v : x)))}
                  suffix={
                    <span class="d-flex gap-1">
                      <Knopf art="flat" circular icon={an ? 'pause-fill' : 'play-fill'} label={an ? 'Anhalten' : i ? `In den Schnitt vor Titel ${i + 1} reinhören` : 'Den Anfang anhören'} onClick={() => reinhoeren(i, at)} />
                      {i > 0 ? <><Knopf art="flat" icon="chevron-left" label={`Schnitt vor Titel ${i + 1} früher`} onClick={() => setZeiten(nudgeCut(zeiten, i - 1, -NUDGE_SEC, total))} /><Knopf art="flat" icon="chevron-right" label={`Schnitt vor Titel ${i + 1} später`} onClick={() => setZeiten(nudgeCut(zeiten, i - 1, NUDGE_SEC, total))} /></> : null}
                    </span>
                  }
                />
              );
            })}
          </Group>
        </>
      )}
    </Dialog>
  );
}

// ====================================================================== Zuschneiden vor dem Übertragen (TrimPendingDialog.tsx)

function zuschneidenVorher(albumId: string, source: ByteSource, ab?: number) {
  void dialog((zu) => <VorherSchneiden albumId={albumId} source={source} ab={ab} zu={zu} />).then(() => stoppeWenn(nichtAufKarte));
}

function VorherSchneiden({ albumId, source, ab, zu }: { albumId: string; source: ByteSource; ab?: number; zu: () => void }) {
  const album = session.value.albums.find((x) => x.id === albumId);
  const t = album?.tracks.find((x) => x.source === source);
  const [edit, setEdit] = useState<TrimEdit | null>(null);
  const [info, setInfo] = useState<SchnittInfo | null>(null);
  const [alle, setAlle] = useState(false);
  const [lauf, setLauf] = useState<number | null>(null);
  const [helfer, setHelfer] = useState<typeof import('../core/audio/trimedit') | null>(null);
  useEffect(() => { void nachladen(() => import('../core/audio/trimedit')).then((m) => m && setHelfer(m)); }, []);
  const original = t?.trimmed?.source ?? t?.source;
  const vorher = t?.trimmed?.edit;
  const anfang = useMemo(() => {
    if (!vorher || ab === undefined || !helfer) return vorher;
    const eigen = helfer.timeBeforeEdit(vorher, ab);
    return { startSec: vorher.startSec, endSec: eigen, cuts: vorher.cuts.filter((c) => c.toSec < eigen) };
  }, [helfer]);
  if (!album || !t || !original) return null;
  if (!helfer) return <Dialog titel="Zuschneiden" zu={zu}><Spinner /></Dialog>;
  const titel = t.title || t.source.name;
  const mp3s = album.tracks.filter((x) => isPlayableAsIs(x));
  const mitte = (edit?.cuts.length ?? 0) > 0;
  const jeder = alle && !mitte && mp3s.length > 1;
  const geaendert = !!info?.index && !!info.plan && (!info.untouched || !!t.trimmed);
  const los = async () => {
    if (!edit || !info?.index) return;
    stoppeWenn(nichtAufKarte);
    const eigen = info.index.durationSec;
    const edits = new Map<ByteSource, TrimEdit>([[t.source, edit]]);
    if (jeder) for (const x of mp3s) {
      if (x === t) continue;
      const sec = x.trimmed?.info?.durationSec ?? x.info?.durationSec;
      if (sec) edits.set(x.source, helfer.sameEndsFor(edit, eigen, sec));
    }
    setLauf(0);
    try {
      const r = await trimTracks(album.id, edits, { onProgress: (d, n) => setLauf(n ? d / n : 0) });
      const rest = r.skipped.length ? ` Zu kurz dafür: ${r.skipped.slice(0, 3).join(', ')}${r.skipped.length > 3 ? ' und weitere' : ''}.` : '';
      meldung(r.cut ? `${jeder ? `${plural(r.cut, 'Titel', 'Titel')} zugeschnitten` : `„${titel}“ zugeschnitten`}.${rest}` : r.skipped.length ? 'Nichts geschnitten: Der Titel ist zu kurz dafür.' : 'Nichts geschnitten: Der Titel bleibt ganz.');
      zu();
    } catch (e) { setLauf(null); meldeFehler(`Zuschneiden hat nicht geklappt: ${fehlerText(e)}`); }
  };
  return (
    <Dialog
      titel={<ZweiTitel t="Zuschneiden" u={`„${titel}“`} />}
      groesse="xl"
      zu={zu}
      fest={lauf !== null}
      footer={lauf !== null ? undefined : (
        <>
          {t.trimmed ? <Knopf art="flat" onClick={() => { untrimTrack(album.id, t.source); meldung(`Schnitt zurückgenommen: „${titel}“ kommt ganz auf die SD-Karte`); zu(); }}>Schnitt zurücknehmen</Knopf> : null}
          <Knopf onClick={zu}>Abbrechen</Knopf>
          <Knopf art="suggested" disabled={!geaendert} onClick={() => void los()}>{info?.plan && geaendert ? `Übernehmen (${formatDuration(info.plan.durationSec)})` : 'Übernehmen'}</Knopf>
        </>
      )}
    >
      {info?.index && !info.plan ? <Callout tone="danger">Von diesem Titel bliebe fast nichts übrig.</Callout> : null}
      <SchnittEditor source={original} k={`hinzu-schnitt|${keyOf(t)}`} initial={anfang} cutFrom={vorher ? undefined : ab} disabled={lauf !== null} onChange={(e, i) => { setEdit(e); setInfo(i); }}>
        {mp3s.length > 1 ? <SwitchRow title="Bei allen Titeln des Albums gleich" subtitle={mitte ? 'Geht nur ohne Stücke aus der Mitte.' : `Schneidet bei allen ${mp3s.length} Titeln vorne und hinten gleich viel ab.`} checked={jeder} disabled={mitte || lauf !== null} onChange={setAlle} /> : null}
      </SchnittEditor>
      <p class="caption dim-label mb-0">Die Originaldatei bleibt unverändert.</p>
      {lauf !== null ? <div class="mt-2"><Progress wert={lauf} label="Schneidet" /></div> : null}
    </Dialog>
  );
}

// ====================================================================== Übertragen

function Schreiben() {
  const sess = session.value;
  const w = sess.write;
  const [haelt, setHaelt] = useState(false);
  const paket = verpackt();
  const prozent = w?.bytesTotal ? Math.min(100, Math.round((w.bytesDone / w.bytesTotal) * 100)) : 0;
  const album = w ? sess.albums.find((a) => a.target === w.folder) : undefined;
  const bild = w ? (album?.append ? (coverUrlFor(w.folder) ?? album.coverUrl) : album?.coverUrl) : undefined;
  return (
    <Dialog titel={paket ? 'Paket wird vorbereitet' : 'Wird übertragen …'} groesse="md" zu={() => undefined} fest footer={<AnhaltenKnopf busy={haelt} disabled={w?.step === 'check'} onClick={() => { setHaelt(true); cancelImport(); }}>{haelt ? 'Hält nach diesem Titel an …' : 'Abbrechen'}</AnhaltenKnopf>}>
      {!w ? <Spinner /> : (
        <>
          <div class="title-1 numeric text-center mb-2">{w.step === 'check' ? 'Fast fertig …' : `${prozent} %`}</div>
          <Progress wert={w.step === 'check' ? undefined : w.bytesTotal ? w.bytesDone / w.bytesTotal : 0} label="Übertragung" />
          {w.step !== 'check' ? (
            <div class="album-kopf mt-3">
              <span class="album-cover">{bild ? <img src={bild} alt="" /> : <Icon name="collection-play" />}</span>
              <div class="d-flex flex-column gap-1 min-w-0 flex-grow-1">
                <b class="text-truncate">{w.title === `Ordner ${folderName(w.folder)}` ? w.title : `${folderName(w.folder)} · ${w.title}`}</b>
                <span class="caption dim-label text-truncate">{w.albums > 1 ? `Album ${w.album + 1} von ${w.albums} · ` : ''}{w.step === 'prepare' ? (w.detail ?? STEP_TEXT.prepare) : `Titel ${w.track + 1} von ${w.tracks}: ${STEP_TEXT[w.step]}`}</span>
                {w.fraction !== undefined && w.step !== 'copy' ? <Progress wert={w.fraction} label={STEP_TEXT[w.step]} /> : null}
              </div>
            </div>
          ) : null}
          <p class="caption dim-label mt-3 mb-0">{paket ? 'Dudelino nicht schließen, bis alles fertig ist.' : 'SD-Karte nicht herausziehen und Dudelino nicht schließen, bis alles fertig ist.'}</p>
        </>
      )}
    </Dialog>
  );
}

// ====================================================================== Fertig

function Fertig({ zu }: { zu: () => void }) {
  const sess = session.value;
  const r = sess.result;
  const s = card.value;
  // Nach dem Ziehen der SD-Karte: der Rest wartet, bis sie wieder da ist.
  const da = s?.status === 'ready';
  const [raeumt, setRaeumt] = useState(false);
  const platz = einsortieren.value;
  const laeuft = platz?.state === 'running';
  // Nach der Übertragung ist „Abbrechen“ weg und der Fokus stünde auf der Seite: er kommt auf den letzten Knopf unten
  // (Audit 2, Nr. 33).
  useEffect(() => {
    const t = setTimeout(() => {
      const m = [...document.querySelectorAll<HTMLElement>('.modal')].at(-1);
      const a = document.activeElement;
      if (!m || (a && a !== document.body && m.contains(a))) return;
      const k = [...m.querySelectorAll<HTMLElement>('.modal-footer .btn:not(:disabled)')].at(-1);
      (k ?? m).focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(t);
  }, [!!r]);
  if (!r) return <Dialog titel="Fertig" zu={zu}><Spinner /></Dialog>;
  const ordner = r.folders;
  const alle = [...ordner, ...(r.partial && !ordner.includes(r.partial.folder) ? [r.partial.folder] : [])];
  const ok = !r.error && !r.cancelled && !r.refused.length && !r.skipped.length;
  const notizen = doneNotes(r);
  const ungeordnet = unorderedNote(r);
  const rest = r.rest;
  const paket = verpackt();
  const wo = paket ? 'bereit fürs Paket' : 'auf der SD-Karte';
  const dazu = !!sess.forFolder || (!!sess.albums.length && sess.albums.every((a) => a.append));
  const folgen = !sess.forFolder ? (r.episodes ?? []).filter((n) => dazu || sess.packed?.some((p) => p.folder === n)) : [];
  // Folders that only got titles at the end are not new albums (audit 1b, M6).
  const dazuIn = new Set(sess.albums.filter((a) => a.append).map((a) => a.target));
  const neueOrdner = ordner.filter((n) => !dazuIn.has(n)).length;
  const ergaenzt = ordner.length - neueOrdner;
  const gemischt = !dazu && neueOrdner > 0 && ergaenzt > 0;
  // One title added: singular (audit 1, EG5).
  const einer = dazu && sess.albums.reduce((n, a) => n + a.tracks.length, 0) === 1;
  const ueber = ok ? (dazu ? (einer ? `Der neue Titel ist ${wo}` : `Die neuen Titel sind ${wo}`) : gemischt ? `${plural(neueOrdner, 'neuer Ordner', 'neue Ordner')} und neue Titel in ${ergaenzt === 1 ? `Nr. ${nr2(ordner.find((n) => dazuIn.has(n))!)}` : `${ergaenzt} Ordnern`} sind ${wo}` : ordner.length === 1 ? `„${ordnerTitel(ordner[0])}“ ist ${wo}` : `${ordner.length} Alben sind ${wo}`) : r.cancelled ? 'Übertragung abgebrochen' : 'Übertragung nur zum Teil geklappt';
  const text = ok ? (paket ? 'Kommt mit dem nächsten Paket auf die SD-Karte.' : folgen.length ? 'Jede neue Folge bekommt eine eigene Karte, im Ordner unter „Folgen in diesem Ordner“.' : dazu ? `Karten für ${ordner.length > 1 ? 'diese Ordner' : 'diesen Ordner'} spielen ${einer ? 'den neuen Titel' : 'die neuen Titel'} gleich mit.` : ordner.length > 1 ? 'Jetzt fehlen nur noch Karten zum Auflegen.' : 'Jetzt fehlt nur noch eine Karte zum Auflegen.') : undefined;
  const geh = (wohin: 'karte' | 'sticker') => {
    selection.value = new Set(alle);
    revealPicked.value = wohin === 'karte';
    zu();
    popZu();
    if (wohin === 'sticker') tab.value = 'sticker';
    // Mehrere Alben: „Viele Karten auf einmal“; „Karte einrichten“ allein nimmt die Auswahl nicht mehr (Audit 2, Nr. 11).
    else if (alle.length > 1) zeigeWerkzeug('viele');
    else zeigeKarteEinrichten(alle[0]);
  };
  const zumOrdner = (n: number) => { zu(); popZu(); tab.value = 'box'; zeigeFach(n); };
  const hauptLila = !rest.length;
  return (
    <Dialog
      titel={sess.forFolder ? `Titel hinzufügen in Nr. ${nr2(sess.forFolder)}` : 'Titel hinzufügen'}
      groesse="lg"
      zu={zu}
      footer={
        <>
          {rest.length ? <Knopf art="flat" onClick={() => void verwerfen(sess.forFolder)}>Rest verwerfen</Knopf> : da && canChangeCard() ? <Knopf art="flat" disabled={laeuft} onClick={() => neuBeginnen(sess.forFolder)}>{alle.length ? 'Noch etwas hinzufügen' : 'Andere Dateien wählen'}</Knopf> : null}
          {rest.length ? (da ? <Knopf art="suggested" onClick={resumeImport}>Rest übertragen</Knopf> : <Knopf art="suggested" onClick={() => void oeffnen()}>SD-Karte öffnen …</Knopf>) : null}
          {!da && !rest.length ? <Knopf onClick={zu}>Schließen</Knopf> : null}
          {!da ? null : sess.forFolder && ok ? <Knopf art={hauptLila ? 'suggested' : 'default'} busy={laeuft} onClick={() => zumOrdner(sess.forFolder!)}>Zum Ordner</Knopf>
            : folgen.length === 1 && ok ? <Knopf art={hauptLila ? 'suggested' : 'default'} onClick={() => zumOrdner(folgen[0])}>Zu den Folgen</Knopf>
              : alle.length && !folgen.length ? <><Knopf onClick={() => geh('sticker')}>Sticker drucken</Knopf><Knopf art={hauptLila ? 'suggested' : 'default'} onClick={() => geh('karte')}>{alle.length === 1 ? 'Karte einrichten' : 'Karten einrichten'}</Knopf></>
                : <Knopf onClick={zu}>Schließen</Knopf>}
        </>
      }
    >
      <StatusPage compact icon={ok ? 'check-circle' : 'exclamation-triangle'} title={ueber} desc={da ? text : 'SD-Karte nicht mehr da.'} class={ok ? 'fertig-gut' : undefined} />
      {laeuft ? <Group><Row prefix={<Spinner />} title="Neue Titel kommen an ihre Stelle …" subtitle={verpackt() ? 'Dudelino nicht schließen.' : 'SD-Karte nicht herausziehen.'} /></Group>
        : platz?.text ? <Callout tone={platz.state === 'failed' ? 'warning' : 'info'}>{platz.text}</Callout>
          : platz?.state === 'done' ? <Callout tone="success">Die neuen Titel stehen an ihrer Stelle.</Callout> : null}
      {!ok ? (
        <Callout tone={r.cancelled ? 'info' : 'danger'}>
          {/* Without the card the line above says so already; with it back, the reason is told in the past. */}
          {[...new Set(resultNotes(r, { packaged: paket }).map(fsStateText))].flatMap((n) => (n !== KARTE_WEG ? [n] : da ? ['Die SD-Karte war nicht mehr da.'] : [])).map((n) => <div key={n}>{n}</div>)}
          {r.skipped.length ? (
            <>
              <div class="mt-2">{r.skipped.length === 1 ? 'Diese Datei ließ sich nicht lesen und fehlt:' : 'Diese Dateien ließen sich nicht lesen und fehlen:'}</div>
              <ul class="caption mb-0 ps-3">{r.skipped.slice(0, 50).map((f) => <li key={f.name}><span class="text-break">{f.name}</span>: {fsStateText(f.reason)}</li>)}{r.skipped.length > 50 ? <li>… und {r.skipped.length - 50} weitere</li> : null}</ul>
            </>
          ) : null}
        </Callout>
      ) : null}
      {r.reordered.length && !paket ? <Callout>Reihenfolge in {foldersWords(r.reordered)} auf der SD-Karte korrigiert.</Callout> : null}
      {ungeordnet ? <Callout tone="warning"><div class="d-flex flex-wrap gap-2 align-items-center"><span class="flex-grow-1">{ungeordnet.text}</span>{ungeordnet.health ? <Knopf onClick={() => gesundheit()}>SD-Karte prüfen …</Knopf> : null}</div></Callout> : null}
      {notizen.map((n, i) => (
        <Callout key={i}>
          <div>{n.text}</div>
          {n.files?.length ? <ul class="caption mb-0 ps-3">{n.files.slice(0, 20).map((f) => <li key={f} class="text-break">{f}</li>)}{n.files.length > 20 ? <li>… und {n.files.length - 20} weitere</li> : null}</ul> : null}
          {n.settings || n.folder ? (
            <div class="d-flex flex-wrap gap-2 mt-2">
              {n.settings ? <Knopf onClick={() => { zu(); zeigeEinstellungen(); }}>Einstellungen</Knopf> : null}
              {n.folder ? <Knopf onClick={() => zumOrdner(n.folder!)}>Ordner {folderName(n.folder)}</Knopf> : null}
            </div>
          ) : null}
        </Callout>
      ))}
      {r.junk?.length ? (
        <Callout tone="warning">
          <div>{r.junk.length === 1 ? 'In den neuen Ordnern liegt noch eine versteckte Datei' : `In den neuen Ordnern liegen noch ${r.junk.length} versteckte Dateien`}, zum Beispiel {r.junk[0]}. Die Box kann sie als Titel mitzählen.</div>
          <div class="mt-2"><Knopf busy={raeumt} onClick={async () => {
            setRaeumt(true);
            try { await cleanImportJunk(); meldung(session.value.result?.junk?.length ? 'Nicht alles ließ sich löschen.' : 'Versteckte Dateien entfernt'); } catch (e) { meldeFehler(`Aufräumen hat nicht geklappt: ${fehlerText(e)}`); } finally { setRaeumt(false); }
          }}>Jetzt aufräumen</Knopf></div>
        </Callout>
      ) : null}
      {alle.length > 1 && !folgen.length && da ? (
        <Group title="Neu auf der SD-Karte" class="mb-0">
          {alle.map((n) => <Row key={n} title={`${folderName(n)} ${ordnerTitel(n)}`} subtitle={dazuIn.has(n) ? 'Neue Titel' : undefined} chevron onClick={() => zumOrdner(n)} />)}
        </Group>
      ) : null}
    </Dialog>
  );
}

// ====================================================================== Fotos

/** titelhinzu (wählen), titelhinzu:9 (Titel dazu), titelhinzu:ansehen (Alben aus Ordnern der Karte als gewählte Dateien),
 *  titelhinzu:stelle (die Titel von Ordner 13 dazu in Ordner 9, nach Titel 2). */
fotoModus('titelhinzu', async (a) => {
  if (a !== 'ansehen' && a !== 'stelle') { hinzufuegen(a ? Number(a) : undefined); return; }
  const c = card.value;
  if (!c) return;
  neuBeginnen(a === 'stelle' ? 9 : undefined);
  const q: ByteSource[] = [];
  for (const n of a === 'stelle' ? ['13'] : ['13', '09']) {
    const d = await c.volume.root.dir(n);
    const f = c.scan?.folders.find((x) => x.name === n);
    for (const t of f?.tracks ?? []) q.push(await d.source(t.name));
  }
  hinzufuegen(a === 'stelle' ? 9 : undefined);
  nimm(q);
  if (a === 'stelle') stelle.value = 2;
});
/** Eine Karte ohne Ansagen (ohneansagen): die Ordner mp3 und advert der erfundenen Karte weg, dann „Titel hinzufügen“. */
fotoModus('ohneansagen', async () => {
  const c = card.value;
  if (!c) return;
  for (const n of ['mp3', 'advert']) await c.volume.root.remove(n, { recursive: true }).catch(() => undefined);
  await rescan();
  hinzufuegen();
});
