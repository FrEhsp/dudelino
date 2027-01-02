// Die Dialoge von „Sticker drucken“:
// Sticker anpassen (StickerEditDialog), Piktogramm (PictogramPicker), Wortkarte (WordCardDialog),
// Cover suchen ohne Karte (LooseCoverDialog) und für einen Ordner (CoverDialog), fehlende Cover für alle
// (BulkCoverDialog), Eigene Größe (CustomSizeDialog), Nummer auf der Packung (PaperCodeSearch).
// Die Logik kommt unverändert aus features/stickers, core/stickers und core/covers.
import { useEffect, useRef, useState } from 'preact/hooks';
import { card, cardCatalog, catalog, coverUrlFor, plat, shownMemory, updateCatalog, type CoverChange } from '../../../src/app/state';
import { useKey } from './kartenwechsel';
import { changeLookWithoutCard, setCoversAnywhere } from '../../../src/app/waiting';
import { bildGeht, eintraegeAnlegen } from './coverspeichern';
import { isSnapshotCard } from '../../../src/app/pending';
import { cardItems, extras, updateExtraSticker } from '../../../src/features/cards/items';
import { IMAGE_EXTENSIONS, addLooseStickers, addWordSticker, looseIdOf, measurePictures, picturePalette, pictureSizeOf, replaceLoosePicture, stickerFromCard, stickerItems, updateLooseSticker, type StickerItem } from '../../../src/features/stickers/content';
import { design, loadLogoImage, logoImage, ownTemplate, printSetup, template, updateDesign, updatePrint } from '../../../src/features/stickers/design';
import { MAX_COPIES, copiesOf, setCopies } from '../../../src/features/stickers/placement';
import { FONT_CHOICES, loadAllTitleFaces, STICKER_FONTS } from '../../../src/features/stickers/fonts';
import type { StickerLook } from '../../../src/core/tonuino/catalog';
import { pictogramInstead, setupFor, stickerDpi, stickerPlacement, type RenderSetup } from '../../../src/features/stickers/pipeline';
import { designZoom, tapeText } from '../../../src/features/stickers/render';
import { blurryHint } from '../../../src/features/stickers/blurry';
import { motifOf } from '../../../src/features/stickers/bildkarte';
import { pictogramWord } from '../../../src/features/stickers/pictogramWord';
import { findPictograms, hasPictogram, keepPictogram } from '../../../src/features/stickers/pictograms';
import { pictogramCover } from '../../../src/features/stickers/pictogramCover';
import { formFromParams, templateFromForm, type OwnPaper, type OwnSizeForm } from '../../../src/features/stickers/customSize';
import { StickerThumb } from '../../../src/features/stickers/Preview';
import { SheetDiagram } from '../../../src/features/stickers/SheetDiagram';
import { coverFetch, loadSearchCover } from '../../../src/features/box/CoverSearch';
import { prepareCover, type ReadyCover } from '../../../src/features/box/CoverDialog';
import { bytesToObjectUrl } from '../../../src/ui/image';
import { fromHex, panelColor, rgbToOklab, toHex, type Palette } from '../../../src/core/stickers/color';
import { cropFocus, DEFAULT_FOCUS_Y, LOW_PRINT_DPI, isAbortError } from '../../../src/core/stickers/image';
import { compactLogoFits, isCompact, type Orientation, type StickerStyle } from '../../../src/core/stickers/layout';
import { albumLength, keepShownOrder, searchCovers, SOURCE_NAME, type CoverCandidate, type CoverKind, type CoverSearchResult } from '../../../src/core/stickers/coversearch';
import { ARASAAC_LICENSE_URL, PICTOGRAM_CREDIT, PICTOGRAM_NET_ERROR, PictogramError, type PictogramHit } from '../../../src/core/stickers/arasaac';
import { buildFolderQuery, chosenCandidate, dropCandidate, inPool, isUnreachable, needsLook, newRows, OFFLINE_MESSAGE, pickCandidate, pickNone, pickOwn, reviewSummary, rowsToSave, runBulkSearch, SEARCH_CONCURRENCY, SEARCH_SECONDS_PER_FOLDER, searchProgress, setChecked, UnreachableError, withResult, withStatus, type BulkRow, type BulkTarget } from '../../../src/core/stickers/bulkcover';
import { searchOptionsFor } from '../../../src/core/covers/autofind';
import { webFilterHint } from '../../../src/core/covers/net';
import { findPaperByCode } from '../../../src/core/stickers/packcodes';
import { fmtMm, getTemplate } from '../../../src/core/stickers/templates';
import { folderName } from '../../../src/core/tonuino/sd';
import { brauchtKarte, alleDialogeZu, dialog, fehlerText, meldeFehler, meldung, nachladen, schmal, tab, useNeuladenFrage, verwerfenFrage, zeigeHilfe } from './fenster';
import { fotoModus } from './foto';
import { coverlessOnCard } from '../../../src/features/stickers/coverless';
import { stopAutoCovers } from '../../../src/features/covers/autoCovers';
import { autoCovers, openProposals } from '../../../src/features/covers/autoCoverState';
import { Callout, ComboRow, Dialog, EntryRow, Group, Icon, Knopf, Progress, Row, ScaleRow, SpinRow, Spinner } from './ui';
import { MmZeile } from './druck';
import { eigenesBildLoeschen, mitSchritt, stickerSetup, useLogoFaerbbar, vomBlatt } from './sticker';
import './sticker.css';

/** Die Cover-Auswahl liegt beim Teil für die SD-Karte (kartenteil.tsx) und kommt erst mit dem Dialog. */
const coverDialog = async (...a: Parameters<typeof import('./fachdialoge').coverDialog>) => (await nachladen(() => import('./fachdialoge')))?.coverDialog(...a);

const holen = (url: string, init?: RequestInit) => plat().fetch(url, init);
const pad2 = (n: number) => String(n).padStart(2, '0');

/** „Hilfe“ aus einem Dialog: die offenen Dialoge gehen zu, die Hilfeseite auf. */
function hilfeAusDialog(id: string) {
  alleDialogeZu();
  zeigeHilfe(id);
}

/** Die Cover-Suche ging gar nicht: dazu der Knopf „Hilfe“ (Internetfilter). */
const SUCHE_KAPUTT = 'Kein Cover-Dienst hat geantwortet.';
const NICHT_ALLE = 'Nicht alle Cover-Dienste haben geantwortet.';
/** Ohne Netz: zuerst das, nicht die Adressen für einen Internetfilter. */
const OHNE_NETZ = 'Keine Verbindung zum Internet.';
const ohneNetz = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Suchfeld mit Lupe und Knopf „Suchen“ (Gtk.SearchEntry). */
function Suchfeld({ wert, onInput, onSuche, platzhalter, label, busy, lila }: { wert: string; onInput: (v: string) => void; onSuche: () => void; platzhalter: string; label: string; busy?: boolean; lila?: boolean }) {
  return (
    <form class="d-flex gap-2 mb-3" onSubmit={(e) => { e.preventDefault(); onSuche(); }}>
      <div class="search-entry flex-grow-1">
        <Icon name="search" />
        <input class="form-control" type="search" value={wert} placeholder={platzhalter} aria-label={label} onInput={(e) => onInput(e.currentTarget.value)} />
      </div>
      <Knopf type="submit" art={lila ? 'suggested' : 'default'} busy={busy}>Suchen</Knopf>
    </form>
  );
}

// ---------- Piktogramme (ARASAAC) ----------

/** Sucht Piktogramme zu einem Wort; zeigt die Treffer, ein Klick wählt. */
function PiktoSuche({ start, gewaehlt, onWahl, lila }: { start: string; gewaehlt?: number; onWahl: (h: PictogramHit, wort: string) => Promise<void>; lila?: boolean }) {
  const [wort, setWort] = useState(start);
  const [gesucht, setGesucht] = useState('');
  const [treffer, setTreffer] = useState<PictogramHit[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [laedt, setLaedt] = useState<number | null>(null);
  const lauf = useRef<AbortController | null>(null);
  useEffect(() => () => lauf.current?.abort(), []);
  const suche = async () => {
    const q = wort.trim();
    if (!q) return;
    if (ohneNetz()) { setFehler(OHNE_NETZ); return; }
    lauf.current?.abort();
    const c = new AbortController();
    lauf.current = c;
    setBusy(true); setFehler(null);
    try {
      const f = await findPictograms(q, holen, c.signal);
      if (!c.signal.aborted) { setTreffer(f); setGesucht(q); }
    } catch (e) {
      if (!isAbortError(e)) setFehler(ohneNetz() ? OHNE_NETZ : e instanceof PictogramError ? e.message : PICTOGRAM_NET_ERROR);
    } finally { if (lauf.current === c) setBusy(false); }
  };
  const waehle = async (h: PictogramHit) => {
    setLaedt(h.id); setFehler(null);
    try { await onWahl(h, gesucht); }
    catch (e) { if (!isAbortError(e)) setFehler(ohneNetz() ? OHNE_NETZ : e instanceof PictogramError ? e.message : 'Piktogramm lässt sich nicht laden.'); }
    finally { setLaedt(null); }
  };
  return (
    <>
      <Suchfeld wert={wort} onInput={setWort} onSuche={suche} platzhalter="z. B. Katze" label="Wort für das Piktogramm" busy={busy} lila={lila} />
      {fehler ? <Callout tone="danger">{fehler}</Callout> : null}
      {treffer && !treffer.length ? <p class="dim-label">Kein Piktogramm zu „{gesucht}“.</p> : null}
      {treffer?.length ? (
        <div class="treffer klein mb-3">
          {treffer.map((h) => (
            <button type="button" key={h.id} class={`btn btn-flat${gewaehlt === h.id ? ' active' : ''}`} disabled={laedt !== null} aria-pressed={gewaehlt === h.id} title={h.label} onClick={() => void waehle(h)}>
              <img src={h.thumbUrl} alt="" loading="lazy" referrerpolicy="no-referrer" />
              <span class="t-meta">{h.label}</span>
              {laedt === h.id ? <span class="t-busy"><Spinner /></span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <p class="caption dim-label mb-0">
        Piktogramme von <a href="https://arasaac.org" target="_blank" rel="noopener">ARASAAC</a>, mit „{PICTOGRAM_CREDIT}“ auf dem Sticker. Nur für eigene Karten (<a href={ARASAAC_LICENSE_URL} target="_blank" rel="noopener">Lizenz</a>). ARASAAC sieht Suchwort und IP-Adresse.
      </p>
    </>
  );
}

/** „Wortkarte“ (WordCardDialog): Wort + Piktogramm als Sticker, ohne SD-Karte und ohne Bilddatei. */
export function wortkarte() {
  return dialog((zu) => <Wortkarte zu={zu} />);
}

function Wortkarte({ zu }: { zu: () => void }) {
  const [dazu, setDazu] = useState<string[]>([]);
  const bild = design.value.style === 'bild';
  const waehle = async (h: PictogramHit, wort: string) => {
    const cover = await pictogramCover(h.id, holen);
    const leer = !stickerItems.value.length;
    if (addWordSticker(wort, h.id, cover)) {
      setDazu((a) => [...a, wort]);
      // Der Bogen war leer: gleich „Bildkarte“, so ist eine Wortkarte am deutlichsten.
      if (leer && design.value.style !== 'bild') updateDesign({ style: 'bild' });
    } else meldung(`„${wort}“ mit diesem Bild ist schon auf dem Blatt.`);
  };
  return (
    <Dialog titel="Wort + Piktogramm" zu={zu} groesse="lg" footer={<Knopf art={dazu.length ? 'suggested' : 'default'} onClick={zu}>{dazu.length ? 'Fertig' : 'Schließen'}</Knopf>}>
      {dazu.length ? <p class="dim-label">Auf dem Blatt: {dazu.map((t) => `„${t}“`).join(', ')}</p> : null}
      <PiktoSuche start="" onWahl={waehle} lila={!dazu.length} />
      {dazu.length && !bild ? (
        <div class="d-flex align-items-center gap-2 mt-3 flex-wrap">
          <span class="dim-label">Wortkarten: am besten als „Bildkarte“.</span>
          <Knopf onClick={() => updateDesign({ style: 'bild' })}>Auf „Bildkarte“ stellen</Knopf>
        </div>
      ) : null}
    </Dialog>
  );
}

// ---------- Cover suchen (iTunes, Deezer, MusicBrainz) ----------


/** Die Cover-Suche: CD-Cover, Treffer als Kacheln. Kassetten-Cover raus. */
function CoverSuche({ start, onWahl, lila }: { start: string; onWahl: (blob: Blob, quelle: string, art: CoverKind, hit: CoverCandidate) => Promise<void> | void; lila?: boolean }) {
  const [q, setQ] = useState(start);
  const art: CoverKind = 'cd';
  const [st, setSt] = useState<{ status: 'idle' | 'busy' | 'done'; art: CoverKind; treffer: CoverCandidate[]; hinweise: string[] }>({ status: 'idle', art, treffer: [], hinweise: [] });
  const [laedt, setLaedt] = useState<string | null>(null);
  const [kaputt, setKaputt] = useState<ReadonlySet<string>>(new Set());
  const lauf = useRef<AbortController | null>(null);
  const laden = useRef<AbortController | null>(null);
  const suche = async (text: string, als: CoverKind = art) => {
    if (!text.trim()) return;
    lauf.current?.abort();
    const c = new AbortController();
    lauf.current = c;
    let gezeigt: CoverCandidate[] = [];
    const zeige = (status: 'busy' | 'done', r: CoverSearchResult) => {
      gezeigt = keepShownOrder(gezeigt, r.candidates);
      // No service answered: one line with „Hilfe“ instead of the addresses for a web filter.
      const hinweise = [...(r.warnings.length ? [ohneNetz() ? OHNE_NETZ : isUnreachable(r) ? SUCHE_KAPUTT : NICHT_ALLE] : []), ...(r.notes ?? [])];
      setSt({ status, art: als, treffer: gezeigt, hinweise });
    };
    if (ohneNetz()) { setSt({ status: 'done', art: als, treffer: [], hinweise: [OHNE_NETZ] }); return; }
    setSt({ status: 'busy', art: als, treffer: [], hinweise: [] });
    try {
      const r = await searchCovers({ query: text }, { fetchFn: coverFetch, signal: c.signal, kind: als, onProgress: (teil) => { if (!c.signal.aborted) zeige('busy', teil); } });
      zeige('done', r);
    } catch (e) {
      if (!isAbortError(e)) setSt({ status: 'done', art: als, treffer: [], hinweise: [ohneNetz() ? OHNE_NETZ : SUCHE_KAPUTT] });
    }
  };
  useEffect(() => {
    if (start.trim()) void suche(start);
    return () => { lauf.current?.abort(); laden.current?.abort(); };
  }, []);
  const waehle = async (c: CoverCandidate) => {
    // The same hit again while it comes: no second sticker.
    if (laedt === c.id) return;
    laden.current?.abort();
    const ctl = new AbortController();
    laden.current = ctl;
    setLaedt(c.id);
    try {
      const blob = await loadSearchCover(c, ctl.signal);
      // Wait: the spinner stays until the sticker is on the sheet.
      if (!ctl.signal.aborted) await onWahl(blob, SOURCE_NAME[c.source], c.edition ? 'cassette' : 'cd', c);
    } catch (e) {
      if (!ctl.signal.aborted && !isAbortError(e)) meldeFehler(ohneNetz() ? OHNE_NETZ : `Bild lässt sich nicht laden: ${fehlerText(e)}`);
    } finally { if (laden.current === ctl) { laden.current = null; setLaedt(null); } }
  };
  const gezeigt = st.treffer.filter((c) => !kaputt.has(c.thumbUrl));
  const kassette = st.art === 'cassette';
  return (
    <>
      <Suchfeld wert={q} onInput={setQ} onSuche={() => void suche(q)} platzhalter="Titel oder Interpret, z. B. Die drei ??? Folge 12" label="Suchbegriff" lila={lila} />
      {st.hinweise.map((w) => <Callout tone="warning" key={w}>{w}{w === SUCHE_KAPUTT || w === NICHT_ALLE ? <> <button type="button" class="btn btn-link p-0 align-baseline" onClick={() => hilfeAusDialog('internetfilter')}>Hilfe</button></> : null}</Callout>)}
      {st.status === 'busy' && !gezeigt.length ? <div class="d-flex align-items-center gap-2 dim-label mb-3"><Spinner /> Suche läuft …</div> : null}
      {st.status === 'done' && !gezeigt.length && !st.hinweise.length ? <p class="dim-label">{kassette ? 'Keine Kassette mit Bild gefunden.' : 'Nichts gefunden.'}</p> : null}
      {gezeigt.length ? (
        <div class={`treffer mb-3${kassette ? ' hoch' : ''}`} aria-busy={st.status === 'busy'}>
          {gezeigt.map((c) => (
            <button type="button" class="btn btn-flat" key={c.id} title={[c.title, c.artist].filter(Boolean).join(' – ')} aria-busy={laedt === c.id} onClick={() => void waehle(c)}>
              <img src={c.thumbUrl} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => setKaputt((b) => new Set(b).add(c.thumbUrl))} />
              <span class="t-titel">{c.title}</span>
              <span class="t-meta">{[c.artist, c.year].filter(Boolean).join(' · ')}</span>
              {laedt === c.id ? <span class="t-busy"><Spinner /></span> : null}
            </button>
          ))}
        </div>
      ) : null}
      <p class="caption dim-label mb-0">Bilder von iTunes, Deezer und MusicBrainz. Cover sind urheberrechtlich geschützt: nur für eigene Karten.</p>
    </>
  );
}

/** „Cover suchen“ ohne Karte (LooseCoverDialog): jedes gewählte Cover kommt als eigener Sticker aufs Blatt. */
export function coverOhneKarte() {
  return dialog((zu) => <CoverOhneKarte zu={zu} />);
}

function CoverOhneKarte({ zu }: { zu: () => void }) {
  const [dazu, setDazu] = useState<string[]>([]);
  return (
    <Dialog titel="Cover suchen" zu={zu} groesse="lg" footer={<Knopf art={dazu.length ? 'suggested' : 'default'} onClick={zu}>{dazu.length ? 'Fertig' : 'Schließen'}</Knopf>}>
      {dazu.length ? <p class="dim-label">Auf dem Blatt: {dazu.map((t) => `„${t}“`).join(', ')}</p> : null}
      <CoverSuche start="" lila={!dazu.length} onWahl={async (blob, _q, _a, hit) => {
        // Titel, Interpret und Albumlänge des Treffers (die Länge steht auf der Klappe der Kassette).
        const titel = hit.title.replace(/\s+/g, ' ').trim() || 'Cover';
        const interpret = hit.artist?.replace(/\s+/g, ' ').trim() || undefined;
        const datei = [titel, interpret].filter(Boolean).join(' – ').replace(/[\\/:*?"<>|]+/g, ' ');
        const ctl = new AbortController();
        const uhr = setTimeout(() => ctl.abort(), 5000);
        const laenge = await albumLength(hit, { fetchFn: coverFetch, signal: ctl.signal }).finally(() => clearTimeout(uhr));
        const length = laenge ? { tracks: laenge.tracks, durationSec: laenge.durationSec, story: false } : undefined;
        if (addLooseStickers([{ name: `${datei}.jpg`, blob, title: titel, artist: interpret, length }])) meldung('Dieses Cover ist schon auf dem Blatt.');
        else setDazu((a) => [...a, titel]);
      }} />
    </Dialog>
  );
}

/**
 * Changes a folder's cover: the same dialog as on the folder page (GTK: coverDialog from „Sticker anpassen“,
 * stickeranpassen.ts), with search, cassette, pictogram, own picture and picture from the files.
 */
export function coverFuerOrdner(ordner: number, suche: string) {
  return coverDialog(ordner, suche);
}

// ---------- Fehlende Cover für alle suchen (BulkCoverDialog) ----------

function offeneKarte(): string | undefined {
  const s = card.value;
  const m = s ? null : shownMemory.value;
  if (m) return `gemerkt\n${m.catalog.id}`;
  return s?.catalog ? `${s.volume.id}\n${s.catalog.id}` : undefined;
}

/** `neu`: ohne die Vorschläge, die schon da sind („Anderes suchen“). */
export function coverFuerAlle(ziele: readonly BulkTarget[], neu = false) {
  return dialog((zu) => <CoverFuerAlle ziele={ziele} neu={neu} zu={zu} />);
}

type Phase = 'start' | 'sucht' | 'pruefen' | 'laedt' | 'schreibt';

/** Was die Suche im Hintergrund schon gefunden hat, steht gleich da. */
function mitVorschlaegen(ziele: readonly BulkTarget[]): BulkRow[] {
  const schon = new Map(openProposals(autoCovers.peek(), (f) => !!coverUrlFor(f)).map((p) => [p.folder, p.candidates]));
  return newRows(ziele).map((r) => { const c = schon.get(r.target.folder); return c ? withResult(r, { candidates: [...c], warnings: [] }) : r; });
}

function CoverFuerAlle({ ziele, neu, zu }: { ziele: readonly BulkTarget[]; neu: boolean; zu: () => void }) {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen.
  brauchtKarte();
  const [phase, setPhase] = useState<Phase>(() => (!ziele.some((t) => t.query) ? 'pruefen' : navigator.onLine === false ? 'start' : 'sucht'));
  const [zeilen, setZeilenState] = useState<BulkRow[]>(() => (neu ? newRows(ziele) : mitVorschlaegen(ziele)));
  const zeilenRef = useRef(zeilen);
  const setZeilen = (f: (rs: BulkRow[]) => BulkRow[]) => { zeilenRef.current = f(zeilenRef.current); setZeilenState(zeilenRef.current); };
  const [eigene, setEigene] = useState<ReadonlyMap<number, ReadyCover & { url: string }>>(new Map());
  const eigeneRef = useRef(eigene);
  eigeneRef.current = eigene;
  const [hinweis, setHinweis] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [geladen, setGeladen] = useState({ done: 0, total: 0 });
  const suche = useRef<AbortController | null>(null);
  const laden = useRef<AbortController | null>(null);
  const geoeffnet = useRef(offeneKarte());
  const key = useKey();
  useEffect(() => () => { suche.current?.abort(); laden.current?.abort(); for (const p of eigeneRef.current.values()) URL.revokeObjectURL(p.url); }, []);
  // The background search stops while this dialog works: else it saves the same folders alongside.
  // A folder it still gave a cover counts as done and no longer as chosen.
  useEffect(() => { stopAutoCovers(); }, []);
  const coverJetzt = card.value?.covers ?? shownMemory.value?.coverUrls;
  useEffect(() => {
    if (zeilenRef.current.some((r) => !r.saved && coverUrlFor(r.target.folder)))
      setZeilen((rs) => rs.map((r) => (!r.saved && coverUrlFor(r.target.folder) ? { ...r, saved: true, checked: false, error: undefined } : r)));
  }, [coverJetzt]);
  // Search right away as GTK does (alleCoverDialog): the start page is only there without network.
  useEffect(() => { void sucheLos(zeilenRef.current.filter((r) => r.status === 'waiting').map((r) => r.target)); }, []);
  const aendere = (ordner: number, f: (r: BulkRow) => BulkRow) => setZeilen((rs) => rs.map((r) => (r.target.folder === ordner ? f(r) : r)));
  const suchbar = ziele.filter((t) => t.query);
  const fortschritt = searchProgress(zeilen);
  const zuSpeichern = rowsToSave(zeilen);
  const beschaeftigt = phase === 'laedt' || phase === 'schreibt';

  const sucheLos = async (liste: readonly BulkTarget[]) => {
    setFehler(null); setHinweis(null);
    if (!liste.some((t) => t.query)) { setPhase('pruefen'); return; }
    if (navigator.onLine === false) { setFehler(OFFLINE_MESSAGE); return; }
    suche.current?.abort();
    const c = new AbortController();
    suche.current = c;
    const ordner = new Set(liste.map((t) => t.folder));
    setZeilen((rs) => rs.map((r) => (ordner.has(r.target.folder) && r.target.query ? withStatus(r, 'waiting') : r)));
    setPhase('sucht');
    try {
      await runBulkSearch(liste, {
        signal: c.signal,
        search: (query, signal, target) => searchCovers(query, { fetchFn: coverFetch, ...searchOptionsFor(target, signal) }),
        onStart: (f) => aendere(f, (r) => withStatus(r, 'searching')),
        onResult: (f, result) => {
          if (c.signal.aborted) return;
          aendere(f, (r) => withResult(r, result));
          const h = result.failed?.length && !isUnreachable(result) ? webFilterHint(result.failed) : null;
          if (h) setHinweis(h);
        },
      });
      if (suche.current === c) setPhase('pruefen');
    } catch (e) {
      if (suche.current !== c) return;
      setZeilen((rs) => rs.map((r) => (r.status === 'waiting' || r.status === 'searching' ? withStatus(r, 'stopped') : r)));
      if (e instanceof UnreachableError) setFehler(e.message);
      else if (!isAbortError(e)) setFehler('Suche hat nicht geklappt.');
      const etwas = zeilenRef.current.some((r) => r.status === 'found' || r.status === 'nothing' || r.choice.kind === 'own');
      setPhase(etwas || !(e instanceof UnreachableError) ? 'pruefen' : 'start');
    } finally { if (suche.current === c) suche.current = null; }
  };

  const eigenesBild = async (r: BulkRow) => {
    try {
      const [f] = await plat().pickFiles({ multiple: false, extensions: IMAGE_EXTENSIONS });
      if (!f) return;
      const fertig = await prepareCover(f.blob ?? (await f.read(0, f.size)), 'image/jpeg', 'Datei');
      const url = bytesToObjectUrl(fertig.data, fertig.mimeType);
      setEigene((m) => { const n = new Map(m); const alt = n.get(r.target.folder); if (alt) URL.revokeObjectURL(alt.url); n.set(r.target.folder, { ...fertig, url }); return n; });
      aendere(r.target.folder, pickOwn);
    } catch (e) { meldeFehler(`Bild passt nicht: ${fehlerText(e)}`); }
  };

  const speichern = async () => {
    const wahl = rowsToSave(zeilenRef.current);
    if (!wahl.length) return;
    if (offeneKarte() !== geoeffnet.current) { setFehler('Andere SD-Karte geöffnet. Nichts gespeichert.'); return; }
    const ctl = new AbortController();
    laden.current = ctl;
    setFehler(null); setPhase('laedt'); setGeladen({ done: 0, total: wahl.length });
    const fehlerJe = new Map<number, string>();
    const fertig: CoverChange[] = [];
    try {
      let n = 0;
      await inPool(wahl, SEARCH_CONCURRENCY, async (r) => {
        const f = r.target.folder;
        try {
          const mein = eigeneRef.current.get(f);
          const hit = chosenCandidate(r);
          let cov: ReadyCover;
          if (r.choice.kind === 'own' && mein) cov = mein;
          else if (hit) { const b = await loadSearchCover(hit, ctl.signal); cov = await prepareCover(b, b.type || 'image/jpeg', SOURCE_NAME[hit.source]); }
          else throw new Error('Kein Bild ausgewählt.');
          if (!ctl.signal.aborted) fertig.push({ folder: f, data: cov.data, mimeType: cov.mimeType, source: cov.source });
        } catch (e) { if (ctl.signal.aborted) throw e; fehlerJe.set(f, fehlerText(e)); }
        finally { if (!ctl.signal.aborted) setGeladen({ done: ++n, total: wahl.length }); }
      });
    } catch { /* abgebrochen: nichts geschrieben */ }
    if (laden.current !== ctl || ctl.signal.aborted) { if (laden.current === ctl) setPhase('pruefen'); return; }
    laden.current = null;
    let geschrieben: number[] = [];
    let schreibFehler: string | undefined;
    if (fertig.length) {
      setPhase('schreibt');
      // Folders without a catalog entry (copied with another program) get one now, else the picture stays unused.
      try { await eintraegeAnlegen(fertig.map((f) => f.folder), key); geschrieben = await setCoversAnywhere(fertig.sort((a, b) => a.folder - b.folder), { onlyMissing: true, key }); }
      catch (e) { schreibFehler = `Cover nicht gespeichert. ${fehlerText(e)} Bisherige Cover unverändert.`; }
    }
    const jetzt = new Set(geschrieben);
    setZeilen((rs) => rs.map((r) => (jetzt.has(r.target.folder) ? { ...r, saved: true, checked: false, error: undefined } : fehlerJe.has(r.target.folder) ? { ...r, error: fehlerJe.get(r.target.folder) } : r)));
    if (!fehlerJe.size && !schreibFehler) {
      if (geschrieben.length) meldung(geschrieben.length === 1 ? 'Cover gespeichert.' : `${geschrieben.length} Cover gespeichert.`);
      zu();
      return;
    }
    setFehler(schreibFehler ?? `${geschrieben.length ? `${geschrieben.length} gespeichert. ` : ''}Bei ${fehlerJe.size === 1 ? 'einem Ordner' : `${fehlerJe.size} Ordnern`} hat es nicht geklappt.`);
    setPhase('pruefen');
  };

  const rest = zeilen.filter((r) => !r.saved && r.target.query && (r.status === 'stopped' || r.status === 'failed')).map((r) => r.target);
  const sekunden = Math.ceil(suchbar.length * SEARCH_SECONDS_PER_FOLDER);
  const footer = phase === 'start' ? (
    <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" icon={suchbar.length ? 'search' : undefined} onClick={() => void sucheLos(ziele)}>{suchbar.length ? (fehler ? 'Noch einmal versuchen' : 'Suche starten') : 'Weiter'}</Knopf></>
  ) : (
    <>
      {phase === 'laedt' ? <Knopf onClick={() => { laden.current?.abort(); laden.current = null; setPhase('pruefen'); }}>Abbrechen</Knopf> : <Knopf disabled={phase === 'schreibt'} onClick={zu}>{zeilen.some((r) => r.saved) ? 'Schließen' : 'Abbrechen'}</Knopf>}
      <Knopf art="suggested" disabled={phase !== 'pruefen' || !zuSpeichern.length} busy={beschaeftigt} onClick={() => void speichern()}>
        {phase === 'laedt' ? `Bilder werden geladen: ${geladen.done} von ${geladen.total}` : phase === 'schreibt' ? 'Wird gespeichert …' : `Ausgewählte übernehmen${zuSpeichern.length ? ` (${zuSpeichern.length})` : ''}`}
      </Knopf>
    </>
  );
  if (phase === 'start') {
    const ohneName = ziele.filter((t) => !t.query);
    return (
      <Dialog titel="Fehlende Cover" zu={zu} groesse="md" footer={footer}>
        {fehler ? <Callout tone="danger">{fehler}</Callout> : null}
        <p class={suchbar.length ? undefined : 'mb-0'}><b>{ziele.length} Ordner ohne Cover.</b> {suchbar.length ? (sekunden < 60 ? 'Dauert unter einer Minute.' : `Dauert etwa ${Math.round(sekunden / 60)} Minuten.`) : 'Für die Suche fehlen genaue Namen.'}</p>
        {suchbar.length && ohneName.length ? <p class="dim-label mb-0">Ohne genauen Namen: {ohneName.map((t) => folderName(t.folder)).join(', ')}.</p> : null}
      </Dialog>
    );
  }
  return (
    <Dialog titel="Fehlende Cover" zu={zu} groesse="xl" fest={phase === 'schreibt'} footer={footer}>
      {phase === 'sucht' ? (
        <div class="mb-3" aria-live="polite">
          <div class="d-flex align-items-center gap-2 mb-2"><span class="flex-grow-1"><b>Suche läuft:</b> {fortschritt.done} von {fortschritt.total}</span><Knopf art="flat" icon="x-lg" onClick={() => suche.current?.abort()}>Anhalten</Knopf></div>
          <Progress wert={fortschritt.done / Math.max(1, fortschritt.total)} label="Cover-Suche" />
        </div>
      ) : null}
      {fehler ? <Callout tone="danger">{fehler}{phase === 'pruefen' && rest.length ? <div class="mt-2"><Knopf icon="arrow-counterclockwise" onClick={() => void sucheLos(rest)}>Noch einmal versuchen</Knopf></div> : null}</Callout> : null}
      {phase === 'pruefen' && !fehler ? <p class="dim-label" aria-live="polite">{reviewSummary(zeilen)}{rest.length ? <> <button type="button" class="btn btn-link p-0 align-baseline" onClick={() => void sucheLos(rest)}>{rest.length} weitersuchen</button></> : null}</p> : null}
      {hinweis ? <Callout tone="warning">{hinweis}</Callout> : null}
      <div class="list-group boxed mb-3">
        {zeilen.map((r) => {
          const hit = chosenCandidate(r);
          const bild = r.choice.kind === 'own' ? eigene.get(r.target.folder)?.url : hit?.thumbUrl;
          const kannHaken = !r.saved && r.choice.kind !== 'none';
          const unsicher = needsLook(r) && r.choice.kind === 'candidate';
          const zustand = r.saved ? 'Gespeichert' : r.choice.kind === 'own' ? 'Eigenes Bild' : r.status === 'waiting' ? 'Wartet …' : r.status === 'searching' ? 'Sucht …' : r.status === 'noName' ? 'Kein genauer Name.' : r.status === 'nothing' ? 'Nichts gefunden.' : r.status === 'failed' ? 'Ein Dienst antwortet nicht.' : r.status === 'stopped' ? 'Nicht gesucht.' : hit ? `${unsicher ? 'Unsicher: ' : ''}${hit.title}${hit.artist ? ` · ${hit.artist}` : ''} (${SOURCE_NAME[hit.source]})` : 'Kein Cover.';
          return (
            <div class="list-group-item row-item align-items-start" key={r.target.folder} style={kannHaken && !beschaeftigt ? { cursor: 'pointer' } : undefined}
              // Die ganze Zeile hakt an, wie in der Liste der Sticker; Treffer und Knöpfe darin tun das Ihre.
              onClick={(e) => { if (kannHaken && !beschaeftigt && !(e.target as Element).closest('button, input, a')) aendere(r.target.folder, (x) => setChecked(x, !x.checked)); }}>
              <span class="row-prefix pt-2"><input class="form-check-input m-0" type="checkbox" aria-label={`${folderName(r.target.folder)} ${r.target.title} übernehmen`} checked={r.checked} disabled={!kannHaken || beschaeftigt} onChange={(e) => aendere(r.target.folder, (x) => setChecked(x, e.currentTarget.checked))} /></span>
              <span class="row-prefix">{bild ? <img class="zeilen-bild" style={{ width: 64, height: 64 }} src={bild} alt="" referrerpolicy="no-referrer" onError={() => hit && r.choice.kind === 'candidate' && aendere(r.target.folder, (x) => dropCandidate(x, hit.id))} /> : r.status === 'searching' ? <span class="zeilen-bild" style={{ width: 64, height: 64 }}><Spinner /></span> : <span class="zeilen-bild" style={{ width: 64, height: 64, background: catalog.value?.folders[folderName(r.target.folder)]?.color ?? 'var(--adw-btn)' }}>{folderName(r.target.folder)}</span>}</span>
              <span class="row-text gap-1">
                <span class="row-title heading">{folderName(r.target.folder)}  {r.target.title}</span>
                {r.target.detail ? <span class="row-sub">{r.target.detail}</span> : null}
                <span class={`row-sub${r.saved ? ' text-success-adw' : unsicher ? ' text-warning-adw' : ''}`}>{zustand}</span>
                {r.error ? <span class="row-sub text-danger-adw">{r.error}</span> : null}
                {!r.saved && r.candidates.length ? (
                  <span class="alternativen mt-1" role="radiogroup" aria-label={`Treffer für „${r.target.title}“`}>
                    {r.candidates.map((c) => (
                      <button type="button" key={c.id} role="radio" aria-checked={r.choice.kind === 'candidate' && r.choice.id === c.id} class={`btn btn-flat${r.choice.kind === 'candidate' && r.choice.id === c.id ? ' active' : ''}`} title={`${c.title}${c.artist ? ` – ${c.artist}` : ''} (${SOURCE_NAME[c.source]})`} disabled={beschaeftigt} onClick={() => aendere(r.target.folder, (x) => pickCandidate(x, c.id))}>
                        <img src={c.thumbUrl} alt="" loading="lazy" referrerpolicy="no-referrer" onError={() => aendere(r.target.folder, (x) => dropCandidate(x, c.id))} />
                      </button>
                    ))}
                  </span>
                ) : null}
                {!r.saved && r.status !== 'searching' && r.status !== 'waiting' ? (
                  <span class="d-flex flex-wrap gap-2 mt-1">
                    {r.candidates.length || r.choice.kind === 'own' ? <Knopf art="flat" disabled={beschaeftigt || r.choice.kind === 'none'} onClick={() => aendere(r.target.folder, pickNone)}>Kein passendes</Knopf> : null}
                    <Knopf art="flat" icon="image" disabled={beschaeftigt} onClick={() => void eigenesBild(r)}>Eigenes Bild …</Knopf>
                  </span>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
      <p class="caption dim-label mb-0">Bilder von iTunes, Deezer und MusicBrainz. Cover sind urheberrechtlich geschützt: nur für eigene Karten.</p>
    </Dialog>
  );
}

// ---------- Sticker anpassen ----------

/** Ein Sticker: Text, Farbe, Bildausschnitt, Format, Piktogramm. */
export function stickerAnpassen(item: StickerItem) {
  return dialog((zu) => <Anpassen geoeffnet={item} zu={zu} />);
}
/** Der Sticker eines Ordners, auch wenn er nicht auf dem Blatt ist. */
const ordnerSticker = (key: string) => { const c = cardItems.value.find((x) => x.key === key); return c && stickerFromCard(c); };
/** „Sticker anpassen …“ im Ordner: der Dialog liegt über dem Ordner, die Auswahl auf dem Blatt bleibt, wie sie ist. */
export function ordnerStickerAnpassen(nr: number) {
  const item = ordnerSticker(`f${nr}`);
  if (!item) return;
  void loadLogoImage(); void loadAllTitleFaces();
  void stickerAnpassen(item);
}

/**
 * The newest draft for the preview, but a new one only once the last is drawn: dragging and the sliders stay
 * smooth instead of queuing a drawing for every step. `fertig` goes to StickerThumb.
 */
function useNeuestes<T>(wert: T): { zeigt: T; fertig: () => void } {
  const [zeigt, setZeigt] = useState(wert);
  const neu = useRef(wert);
  const malt = useRef(false);
  const wartet = useRef(false);
  const notbremse = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  neu.current = wert;
  const key = JSON.stringify(wert, (k, x) => (k === 'blob' || k === 'icon' ? undefined : x));
  const zeige = () => {
    malt.current = true;
    setZeigt(neu.current);
    // A draft that draws the same as the last one draws nothing: do not wait for it for ever.
    clearTimeout(notbremse.current);
    notbremse.current = setTimeout(fertig, 500);
  };
  const fertig = () => {
    clearTimeout(notbremse.current);
    malt.current = false;
    if (wartet.current) { wartet.current = false; zeige(); }
  };
  useEffect(() => { if (malt.current) wartet.current = true; else zeige(); }, [key]);
  useEffect(() => () => clearTimeout(notbremse.current), []);
  return { zeigt, fertig };
}

/** Farben ohne Wiederholung, auch ohne solche, die sich kaum sichtbar unterscheiden. */
function einzeln(liste: string[]): string[] {
  const aus: string[] = [];
  for (const hex of liste.map((s) => s.toLowerCase())) {
    const lab = rgbToOklab(fromHex(hex));
    if (!aus.some((o) => { const b = rgbToOklab(fromHex(o)); return Math.hypot(lab.L - b.L, lab.a - b.a, lab.b - b.b) < 0.06; })) aus.push(hex);
  }
  return aus;
}

const STILE: { value: StickerStyle; label: string }[] = [
  { value: 'tape', label: 'Kassette' },
  { value: 'blur', label: 'Klassisch' },
  { value: 'bild', label: 'Bildkarte' },
  { value: 'full', label: 'Vollbild' },
];
const WIE = 'wie';
const WIE_DIE_ANDEREN = { value: WIE, label: 'Wie die anderen' };
/** „Wie die anderen“ or on/off, for the switches of the sticker page. */
const anAus = (v: boolean | undefined) => (v === undefined ? WIE : v ? 'an' : 'aus');
const ausAnAus = (v: string): boolean | undefined => (v === WIE ? undefined : v === 'an');
const AN_AUS = [WIE_DIE_ANDEREN, { value: 'an', label: 'Zeigen' }, { value: 'aus', label: 'Weglassen' }];
const ZOOM_MAX = 3;
const ZOOM_SCHRITT = 0.15;

/** The rows „Aussehen“ and „Was steht drauf?“ of one sticker, each with „Wie die anderen“. */
function EigenesAussehen({ look, setLook, setup, kompakt, nummer, mitFormat, format, setFormat }: {
  look: StickerLook; setLook: (l: StickerLook) => void; setup: RenderSetup; kompakt: boolean; /** Der Sticker hat eine Nummer (Spezialkarten nicht) */ nummer: boolean;
  mitFormat: boolean; format: Orientation | undefined; setFormat: (o: Orientation | undefined) => void;
}) {
  const eff = setupFor({ design: look }, setup).design;
  const label = setup.template.label;
  const logoPasst = !kompakt || compactLogoFits(label);
  const faerbbar = useLogoFaerbbar(logoImage.value);
  const setze = <K extends keyof StickerLook>(k: K, v: StickerLook[K] | undefined) => {
    const n: StickerLook = { ...look };
    if (v === undefined) delete n[k]; else n[k] = v;
    setLook(n);
  };
  const logos = [
    WIE_DIE_ANDEREN,
    { value: 'none', label: 'Ohne' },
    { value: 'tonuino', label: 'TonUINO' },
    ...(setup.design.logoText.trim() ? [{ value: 'text', label: 'Schriftzug' }] : []),
    ...(logoImage.value ? [{ value: 'image', label: 'Eigenes Bild' }] : []),
  ];
  return (
    <>
      <Group title="Aussehen">
        {/* Rund und quadratisch sehen alle Stile gleich aus: keine Wahl, die nichts ändert. */}
        {kompakt ? null : <ComboRow title="Stil" value={look.style ?? WIE} options={[WIE_DIE_ANDEREN, ...STILE]} onChange={(v) => setze('style', v === WIE ? undefined : (v as StickerStyle))} />}
        <ComboRow title="Schrift" value={look.font ?? WIE} options={[WIE_DIE_ANDEREN, ...STICKER_FONTS.filter((f) => FONT_CHOICES.includes(f) || f.id === look.font).map((f) => ({ value: f.id as string, label: f.name }))]} onChange={(v) => setze('font', v === WIE ? undefined : v)} />
        {mitFormat && !kompakt ? (
          <ComboRow title="Format" value={format ?? WIE} options={[WIE_DIE_ANDEREN, { value: 'landscape', label: 'Quer' }, { value: 'portrait', label: 'Hochkant' }]} onChange={(v) => setFormat(v === WIE ? undefined : (v as Orientation))} />
        ) : null}
        {eff.style === 'blur' && !kompakt ? <>
          {/* Klassisch fein einstellen: drei Stufen je Sticker. */}
          <ComboRow title="Unschärfe" value={look.blurAmount === undefined ? WIE : String(look.blurAmount)} options={[WIE_DIE_ANDEREN, { value: '0.2', label: 'Wenig' }, { value: '0.5', label: 'Mittel' }, { value: '0.85', label: 'Stark' }]}
            onChange={(v) => setze('blurAmount', v === WIE ? undefined : Number(v))} />
          <ComboRow title="Helligkeit" value={look.blurLight === undefined ? WIE : String(look.blurLight)} options={[WIE_DIE_ANDEREN, { value: '0.2', label: 'Dunkler' }, { value: '0.5', label: 'Normal' }, { value: '0.8', label: 'Heller' }]}
            onChange={(v) => setze('blurLight', v === WIE ? undefined : Number(v))} />
        </> : null}
        {eff.style === 'bild' && !kompakt ? (
          <ComboRow title="Hintergrund" value={look.cardGround ?? WIE} options={[WIE_DIE_ANDEREN, { value: 'paper', label: 'Weiß' }, { value: 'cover', label: 'Coverfarbe' }]}
            onChange={(v) => setze('cardGround', v === WIE ? undefined : (v as StickerLook['cardGround']))} />
        ) : null}
        {kompakt || (eff.style !== 'full' && eff.style !== 'bild') ? (
          <ComboRow title="Bild" value={look.wholePicture === undefined ? WIE : look.wholePicture ? 'whole' : 'cut'} options={[WIE_DIE_ANDEREN, { value: 'whole', label: 'Ganz gezeigt' }, { value: 'cut', label: 'Zugeschnitten' }]}
            onChange={(v) => setze('wholePicture', v === WIE ? undefined : v === 'whole')} />
        ) : null}
      </Group>
      {/* Rund und ohne Nummer (Spezialkarten) bleibt nichts zu wählen: dann auch keine Überschrift. */}
      {!kompakt || nummer || logoPasst ? <Group title="Was steht drauf?">
        {kompakt ? null : <ComboRow title="Titel" value={anAus(look.showTitle)} options={AN_AUS} onChange={(v) => setze('showTitle', ausAnAus(v))} />}
        {nummer ? <ComboRow title="Nummer" value={anAus(look.showNumber)} options={AN_AUS} onChange={(v) => setze('showNumber', ausAnAus(v))} /> : null}
        {eff.style === 'tape' && eff.showTitle && !kompakt ? <ComboRow title="Dauer" value={anAus(look.showLength)} options={AN_AUS} onChange={(v) => setze('showLength', ausAnAus(v))} /> : null}
        {/* Kassette ohne Streifen mit Reihe und Nummer. */}
        {eff.style === 'tape' && !kompakt ? <ComboRow title="Seitenstreifen" value={anAus(look.showSpine)} options={AN_AUS} onChange={(v) => setze('showSpine', ausAnAus(v))} /> : null}
        {logoPasst ? <ComboRow title="Logo" value={look.logo ?? WIE} options={logos} onChange={(v) => setze('logo', v === WIE ? undefined : (v as StickerLook['logo']))} /> : null}
        {logoPasst && eff.logo === 'image' && faerbbar ? <ComboRow title="Logo einfärben" value={anAus(look.logoTint)} options={[WIE_DIE_ANDEREN, { value: 'an', label: 'Ja' }, { value: 'aus', label: 'Nein' }]} onChange={(v) => setze('logoTint', ausAnAus(v))} /> : null}
      </Group> : null}
    </>
  );
}

/**
 * Zählt alle gewählten Bilder, nicht je Dialog: die Vorschau merkt sich ein Bild unter seiner Nummer, und beim nächsten
 * „Sticker anpassen“ stand sonst das zuerst gewählte noch einmal da.
 */
let wahlNr = 0;

function Anpassen({ geoeffnet, zu }: { geoeffnet: StickerItem; zu: () => void }) {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen.
  brauchtKarte();
  const karte = useKey();
  const setup: RenderSetup = { ...stickerSetup() };
  const amBlatt = stickerItems.value.find((x) => x.key === geoeffnet.key);
  const item = amBlatt ?? ordnerSticker(geoeffnet.key) ?? geoeffnet;
  // „Sticker drucken“ misst die Bilder auf dem Blatt; im Ordner macht es der Dialog.
  useEffect(() => { if (!amBlatt) void measurePictures([item]); });
  const ordnerNr = item.folder;
  const eintrag = item.folder !== undefined ? catalog.value?.folders[pad2(item.folder)] : undefined;
  const ordner = item.key === `f${item.folder}` ? eintrag : undefined;
  const weitere = item.folder !== undefined && item.key.startsWith('x:') ? extras.value.find((x) => `x:${x.id}` === item.key) : undefined;
  const looseId = looseIdOf(item);
  const spezial = item.folder === undefined && item.key.startsWith('x:') ? extras.value.find((x) => `x:${x.id}` === item.key) : undefined;
  const aenderbar = !!ordner || !!weitere || !!looseId;
  // A folder the catalog does not know yet (copied with another program) gets its picture here too; the cover dialog
  // creates the entry on the way.
  const unbekannt = ordnerNr !== undefined && item.key === `f${ordnerNr}` && !eintrag && !!card.value?.catalog;
  const bildWechsel = (ordnerNr !== undefined && (!!ordner || unbekannt || (!!weitere && !!eintrag))) || !!looseId;
  const [titel, setTitel] = useState(item.title);
  // Text an der Seite (Stil Kassette): ohne eigenen steht dort Reihe oder Interpret. Gespeichert nur, was davon abweicht.
  const seiteAuto = tapeText({ ...item, spine: undefined }).spine ?? '';
  const [seite, setSeite] = useState(item.spine ?? seiteAuto);
  const eigeneSeite = seite.trim() && seite.trim() !== seiteAuto ? seite.trim() : undefined;
  // „Anderes Bild …“ eines eigenen Stickers gilt erst mit „Übernehmen“, bis dahin nur in der Vorschau (wie GTK).
  const [neuesBild, setNeuesBild] = useState<{ blob: Blob; nr: number; pikto: boolean } | null>(null);
  const [farbe, setFarbe] = useState<string | undefined>(item.color);
  // Missing: the size the sticker's style gives (its own style may differ from the others).
  const [zoomEigen, setZoomEigen] = useState<number | undefined>(item.zoom);
  const [format, setFormat] = useState<Orientation | undefined>(item.orientation);
  const [fx, setFx] = useState(item.focusX ?? 0.5);
  const [fy, setFy] = useState(item.focusY ?? DEFAULT_FOCUS_Y);
  const [pikto, setPikto] = useState<number | undefined>(item.pictogram);
  const [palette, setPalette] = useState<Palette | null>(null);
  const [bildNeu, setBildNeu] = useState<'new' | 'removed' | undefined>();
  const [busy, setBusy] = useState(false);
  // Wie oft dieser Sticker aufs Blatt kommt; gilt wie alles hier mit „Übernehmen“.
  const [anzahl, setAnzahl] = useState(copiesOf(item.key));
  const zieht = useRef<{ id: number; x: number; y: number; cx: number; cy: number; proMm: number; quelleProMm: number; sw: number; sh: number } | null>(null);
  const [ziehtJetzt, setZiehtJetzt] = useState(false);
  const flaeche = useRef<HTMLDivElement>(null);
  const [piktoAuf, setPiktoAuf] = useState(false);
  const [piktoFehlt, setPiktoFehlt] = useState(false);
  // Its own look over the design for all.
  const [look, setLook] = useState<StickerLook>(item.design ?? {});
  const eigenesLook = Object.keys(look).length ? look : undefined;
  const eff = setupFor({ design: look }, setup).design;
  const grundZoom = designZoom(eff);
  // Smaller than the area works in every style; Vollbild then shows the sticker's colour around.
  const minZoom = 0;
  const zoom = Math.max(minZoom, zoomEigen ?? grundZoom);
  const bildItem: StickerItem = neuesBild && looseId ? { ...item, picture: { kind: 'blob', id: `${looseId}~wahl${neuesBild.nr}`, blob: neuesBild.blob }, pictogramCover: neuesBild.pikto || undefined } : item;
  useEffect(() => {
    let an = true;
    setPalette(null);
    picturePalette(bildItem).then((p) => an && setPalette(p), () => undefined);
    return () => { an = false; };
  }, [bildItem.picture?.kind === 'url' ? bildItem.picture.url : bildItem.picture?.kind === 'blob' ? bildItem.picture.id : item.key]);
  useEffect(() => { let an = true; setPiktoFehlt(false); if (pikto) void hasPictogram(pikto).then((h) => an && setPiktoFehlt(!h)); return () => { an = false; }; }, [pikto]);

  const eigenerZoom = zoomEigen !== undefined && Math.abs(zoomEigen - grundZoom) > 1e-6 ? zoomEigen : undefined;
  const l = setup.template.label;
  const kompakt = isCompact({ widthMm: l.widthMm, heightMm: l.heightMm, bleedMm: 0, safeMm: 0, shape: l.shape });
  const sofort: StickerItem = { ...bildItem, title: titel.trim() || item.title, spine: eigeneSeite, color: farbe, zoom: eigenerZoom, orientation: format, focusX: fx, focusY: fy, pictogram: pikto, design: eigenesLook };
  const { zeigt: entwurf, fertig: gezeichnet } = useNeuestes<StickerItem>(sofort);
  const piktoWahl = (((!!ordner || !!weitere || !!spezial) && !item.picture) || !!looseId) && eff.style === 'bild' && !kompakt;
  const zeigtBild = !!bildItem.picture && !pictogramInstead({ loose: item.loose, pictogram: pikto, design: eigenesLook }, setup);
  const groesse = zeigtBild ? pictureSizeOf(bildItem) : undefined;
  const dpi = groesse ? stickerDpi(entwurf, setup, groesse) : undefined;
  const werk = item.work;
  const farben = palette ? einzeln([...(werk?.band ? [werk.band] : []), toHex(panelColor(palette)), toHex(palette.vibrant), toHex(palette.dominant), toHex(palette.muted), toHex(palette.dark), toHex(palette.light)]) : [];
  const vergiss = (w: 'new' | 'removed' = 'new') => { setFarbe(undefined); setZoomEigen(undefined); setFx(0.5); setFy(DEFAULT_FOCUS_Y); setFormat(undefined); setBildNeu(w); };

  const anderesBild = async () => {
    if (looseId) {
      // Dieselbe Suche wie für ein Fach: CD-Cover, Piktogramm oder Datei. Gilt erst mit „Übernehmen“.
      const w = await coverDialog(undefined, titel.trim() || item.title, { titel: 'Bild für den Sticker' });
      if (!w) return;
      const blob = new Blob([w.data as BlobPart], { type: w.mimeType });
      // A broken file does not replace the good picture.
      if (!(await bildGeht(blob))) { meldeFehler('Bild lässt sich nicht öffnen.'); return; }
      // Eine Wortkarte zeigt ihr Piktogramm vor dem Bild: ein Cover löst es ab, ein anderes Piktogramm tritt an seine Stelle.
      const wort = pikto ? w.pikto : undefined;
      if (wort) {
        try { await keepPictogram(wort, holen); }
        catch (e) { meldeFehler(e instanceof PictogramError ? e.message : 'Piktogramm lässt sich nicht laden.'); return; }
      }
      setPikto(wort);
      const neu = { blob, nr: ++wahlNr, pikto: w.source === 'ARASAAC' };
      setNeuesBild(neu);
      setFarbe(undefined); setZoomEigen(undefined); setFx(0.5); setFy(DEFAULT_FOCUS_Y); setFormat(undefined);
      void measurePictures([{ ...item, picture: { kind: 'blob', id: `${looseId}~wahl${neu.nr}`, blob }, pictogramCover: neu.pikto || undefined }]).catch(() => undefined);
      return;
    }
    if (ordnerNr === undefined) return;
    const vorher = coverUrlFor(ordnerNr);
    const nameVorher = eintrag?.title;
    await coverFuerOrdner(ordnerNr, buildFolderQuery({ title: eintrag?.title ?? item.title, artist: eintrag?.artist, series: eintrag?.series, episode: eintrag?.episode }) || item.title);
    const jetzt = coverUrlFor(ordnerNr);
    const neu = catalog.peek()?.folders[pad2(ordnerNr)];
    if (jetzt !== vorher) {
      vergiss(jetzt ? 'new' : 'removed');
      // A cassette cover makes the sticker upright (already in the catalog): „Format“ shows it, „Übernehmen“ keeps it.
      setFormat(neu?.sticker?.orientation);
    }
    // „Name und Interpret übernehmen“ changed the name: the sticker text follows unless it was changed on its own.
    if (neu?.title && neu.title !== nameVorher && titel === item.title) setTitel(neu.title);
  };

  const speichern = async () => {
    setBusy(true);
    try {
      const t = titel.trim();
      if (spezial) {
        const eig = Object.fromEntries(Object.entries({ ...spezial.sticker, pictogram: pikto, design: eigenesLook }).filter(([, v]) => v !== undefined));
        await updateExtraSticker(spezial.id, Object.keys(eig).length ? eig : undefined, spezial.color, karte);
      } else if (looseId) {
        if (neuesBild) replaceLoosePicture(looseId, neuesBild.blob, neuesBild.pikto, pikto);
        updateLooseSticker(looseId, { title: t || item.title, spine: eigeneSeite, color: farbe, focusX: fx, focusY: fy, zoom: eigenerZoom, orientation: format, design: eigenesLook, pictogram: pikto });
      } else if (weitere) {
        const b = eintrag?.sticker;
        const tw = {
          title: t && t !== weitere.label ? t : undefined,
          spine: eigeneSeite !== b?.spine ? eigeneSeite : undefined,
          focusX: fx !== (b?.focusX ?? 0.5) ? fx : undefined,
          focusY: fy !== (b?.focusY ?? DEFAULT_FOCUS_Y) ? fy : undefined,
          zoom: eigenerZoom !== b?.zoom ? eigenerZoom : undefined,
          orientation: format !== b?.orientation ? format : undefined,
          pictogram: pikto !== b?.pictogram ? pikto : undefined,
          design: JSON.stringify(eigenesLook ?? null) !== JSON.stringify(b?.design ?? null) ? eigenesLook : undefined,
        };
        await updateExtraSticker(weitere.id, Object.values(tw).some((v) => v !== undefined) ? tw : undefined, farbe !== eintrag?.color ? farbe : undefined, karte);
      } else if (ordner && item.folder !== undefined && !cardCatalog.value && shownMemory.value) {
        const eig = Object.fromEntries(Object.entries({ ...ordner.sticker, title: t && t !== ordner.title ? t : undefined, spine: eigeneSeite, focusX: fx !== 0.5 ? fx : undefined, focusY: fy !== DEFAULT_FOCUS_Y ? fy : undefined, zoom: eigenerZoom, orientation: format, design: eigenesLook, pictogram: pikto }).filter(([, v]) => v !== undefined));
        await changeLookWithoutCard({ folder: item.folder }, { sticker: Object.keys(eig).length ? eig : undefined, color: farbe });
      } else if (ordner && item.folder !== undefined) {
        const key = pad2(item.folder);
        await updateCatalog((c) => {
          const f = c.folders[key];
          if (!f) return;
          const tw = { title: t && t !== f.title ? t : undefined, spine: eigeneSeite, focusX: fx !== 0.5 ? fx : undefined, focusY: fy !== DEFAULT_FOCUS_Y ? fy : undefined, zoom: eigenerZoom, orientation: format, design: eigenesLook, recipe: f.sticker?.recipe, pictogram: pikto };
          f.sticker = Object.values(tw).some((v) => v !== undefined) ? tw : undefined;
          f.color = farbe;
          f.updatedAt = Date.now();
        }, { key: karte });
      }
      if (amBlatt) mitSchritt(() => setCopies(item.key, anzahl), item.key);
      zu();
    } catch (e) { meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(e)}`); setBusy(false); }
  };

  // Was „Übernehmen“ speichern würde; ist es nicht mehr wie beim Öffnen, fragen X, Escape, Zurück und Neuladen erst.
  const inhalt = JSON.stringify([titel, seite, farbe ?? null, zoomEigen ?? null, format ?? null, fx, fy, pikto ?? null, look, anzahl, neuesBild?.nr ?? 0]);
  const anfang = useRef(inhalt);
  const geaendert = !busy && inhalt !== anfang.current;
  useNeuladenFrage(() => geaendert);
  const ab = () => void verwerfenFrage(geaendert, zu);

  // The picture moves with the pointer.
  const verschiebbar = !!groesse && aenderbar;
  const zoomUm = (d: number) => setZoomEigen(Math.min(ZOOM_MAX, Math.max(minZoom, Math.round((zoom + d) * 100) / 100)));
  const neuerFokus = (c: number, verschoben: number, teil: number, ganz: number) => {
    if (!(teil < ganz)) return undefined;
    const rand = teil / 2 / ganz;
    return Math.min(1 - rand, Math.max(rand, c - verschoben / ganz));
  };
  const runter = (e: PointerEvent) => {
    if (!verschiebbar || !groesse || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const bild = flaeche.current?.querySelector('canvas') ?? flaeche.current;
    if (!bild) return;
    const r = bild.getBoundingClientRect();
    const lang = Math.max(l.widthMm, l.heightMm), kurz = Math.min(l.widthMm, l.heightMm);
    const proMm = r.width / (r.width >= r.height ? lang : kurz);
    const pl = stickerPlacement(sofort, setup, groesse);
    if (!(pl.dest.width > 0) || !(proMm > 0)) return;
    const f = cropFocus(pl.src, groesse.width, groesse.height);
    zieht.current = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: f.focusX, cy: f.focusY, proMm, quelleProMm: pl.src.width / pl.dest.width, sw: pl.src.width, sh: pl.src.height };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setZiehtJetzt(true);
    e.preventDefault();
  };
  const ziehen = (e: PointerEvent) => {
    const z = zieht.current;
    if (!z || z.id !== e.pointerId || !groesse) return;
    const nx = neuerFokus(z.cx, ((e.clientX - z.x) / z.proMm) * z.quelleProMm, z.sw, groesse.width);
    const ny = neuerFokus(z.cy, ((e.clientY - z.y) / z.proMm) * z.quelleProMm, z.sh, groesse.height);
    if (nx !== undefined) setFx(nx);
    if (ny !== undefined) setFy(ny);
  };
  const los = () => { zieht.current = null; setZiehtJetzt(false); };
  const rad = (e: WheelEvent) => {
    if (!verschiebbar || !e.ctrlKey) return;
    e.preventDefault();
    zoomUm(e.deltaY < 0 ? ZOOM_SCHRITT : -ZOOM_SCHRITT);
  };
  const taste = (e: KeyboardEvent) => {
    if (!verschiebbar) return;
    const schritt = 0.02;
    const weg: Record<string, () => void> = {
      ArrowLeft: () => setFx((x) => Math.max(0, x - schritt)), ArrowRight: () => setFx((x) => Math.min(1, x + schritt)),
      ArrowUp: () => setFy((y) => Math.max(0, y - schritt)), ArrowDown: () => setFy((y) => Math.min(1, y + schritt)),
      '+': () => zoomUm(ZOOM_SCHRITT), '=': () => zoomUm(ZOOM_SCHRITT), '-': () => zoomUm(-ZOOM_SCHRITT),
    };
    const f = weg[e.key];
    if (f) { e.preventDefault(); e.stopPropagation(); f(); }
  };

  // Schon beim Tippen übernommen: Enter schließt den Dialog, bevor das Feld selbst seinen Wert meldet.
  const anzahlZeile = !amBlatt ? null : (
    <div class="d-contents" onInput={(e) => { const n = Math.round(Number((e.target as HTMLInputElement).value)); if (n >= 1) setAnzahl(Math.min(MAX_COPIES, n)); }}>
      <SpinRow title="Anzahl" value={anzahl} min={1} max={MAX_COPIES} onChange={setAnzahl} />
    </div>
  );
  const ersatz = looseId ? 'Eigenes Bild' : spezial ? 'Symbol' : motifOf(item) ? 'Gemaltes Bild' : 'Nur das Wort';
  const piktoGruppe = piktoWahl ? (
    <Group title="Bild der Bildkarte">
      <ComboRow title="Auf der Karte" value={pikto ? 'p' : 'e'} options={[{ value: 'e', label: ersatz }, ...(pikto ? [{ value: 'p', label: 'Piktogramm' }] : [])]} onChange={(v) => v === 'e' && setPikto(undefined)} />
      {pikto && piktoFehlt ? <Row title="Piktogramm nicht auf diesem Gerät." icon="exclamation-triangle" iconTone="warning" /> : null}
      {!piktoAuf ? <Row class="zeile-klar" title="Piktogramm suchen …" icon="search" onClick={() => setPiktoAuf(true)} /> : (
        <div class="list-group-item py-3">
          <PiktoSuche start={pictogramWord(titel.trim() || item.title, !!spezial)} gewaehlt={pikto} onWahl={async (h) => { await keepPictogram(h.id, holen); setPikto(h.id); }} />
        </div>
      )}
    </Group>
  ) : null;

  return (
    <Dialog titel="Sticker anpassen" zu={ab} groesse="xl" enter={busy ? undefined : () => void speichern()}
      start={schmal.value ? undefined : <>
        {amBlatt ? <Knopf art="flat" icon="x-circle" disabled={busy} onClick={() => { vomBlatt(geoeffnet); zu(); }}>Vom Blatt nehmen</Knopf> : null}
        {/* Eigene Bilder ganz löschen, direkt hier, mit „Rückgängig“ wie das X am Sticker. */}
        {looseId ? <Knopf art="flat" class="text-danger-adw" icon="trash" disabled={busy} onClick={() => { eigenesBildLoeschen(looseId); zu(); }}>Löschen</Knopf> : null}
      </>}
      footer={<><Knopf onClick={ab}>Abbrechen</Knopf><Knopf art="suggested" busy={busy} onClick={speichern}>Übernehmen</Knopf></>}>
      <div class="anpassen">
        <div class="anpassen-bild">
          <div class="anpassen-vorschau">
            <div ref={flaeche} class={`anpassen-flaeche${verschiebbar ? ' verschiebbar' : ''}${ziehtJetzt ? ' zieht' : ''}`} tabIndex={verschiebbar ? 0 : undefined}
              aria-label={verschiebbar ? 'Bildausschnitt: Ziehen verschiebt das Bild, Strg und Mausrad ändern die Größe' : undefined}
              onPointerDown={runter} onPointerMove={ziehen} onPointerUp={los} onPointerCancel={los} onWheel={rad} onKeyDown={taste}>
              <StickerThumb item={entwurf} setup={setup} size={420} onDrawn={gezeichnet} />
            </div>
          </div>
          {verschiebbar ? (
            <div class="anpassen-knoepfe">
              <Knopf art="flat" circular icon="dash-lg" label="Bild kleiner" disabled={zoom <= minZoom} onClick={() => zoomUm(-ZOOM_SCHRITT)} />
              <Knopf art="flat" circular icon="plus-lg" label="Bild größer" disabled={zoom >= ZOOM_MAX} onClick={() => zoomUm(ZOOM_SCHRITT)} />
              {minZoom ? null : <Knopf art="flat" onClick={() => setZoomEigen(0)}>Ganzes Bild</Knopf>}
              <Knopf art="flat" onClick={() => { setZoomEigen(undefined); setFx(0.5); setFy(DEFAULT_FOCUS_Y); }}>Zurücksetzen</Knopf>
            </div>
          ) : null}
          {bildWechsel ? <Knopf icon="image" onClick={anderesBild}>{bildItem.picture ? 'Anderes Bild …' : looseId ? 'Bild wählen …' : 'Cover suchen …'}</Knopf> : null}
          {weitere && bildWechsel ? <span class="caption dim-label text-center">Bild von Ordner {pad2(weitere.folder)}, gilt für alle seine Karten.</span> : null}
          {bildNeu ? <span class="caption dim-label text-center">{bildNeu === 'new' ? 'Neues Bild bleibt, auch bei „Abbrechen“.' : 'Bild bleibt entfernt, auch bei „Abbrechen“.'}</span> : null}
          {groesse && dpi !== undefined && dpi < LOW_PRINT_DPI ? <Callout tone="warning">{blurryHint(groesse, dpi, bildWechsel, (entwurf.zoom ?? grundZoom) > 1)}</Callout> : null}
        </div>
        <div class="min-w-0">
          {aenderbar ? null : <Group>{anzahlZeile}</Group>}
          {aenderbar ? (
            <>
              <Group desc={ordner ? 'Nur für den Sticker. Der Name des Ordners bleibt.' : weitere ? 'Nur für den Sticker. Der Name der Karte bleibt.' : undefined}>
                <EntryRow title="Text auf dem Sticker" value={titel} placeholder={ordner?.title ?? weitere?.label} onInput={setTitel} />
                {eff.style === 'tape' && eff.showSpine !== false && !kompakt ? <EntryRow title="Text an der Seite" value={seite} placeholder={seiteAuto} onInput={setSeite} /> : null}
                {anzahlZeile}
              </Group>
              <Group title="Farbe" desc={werk ? `Farben passend zu „${werk.name}“.` : undefined}>
                <div class="list-group-item py-3">
                  <div class="farben" role="radiogroup" aria-label="Farbe">
                    <button type="button" role="radio" aria-checked={!farbe} class={`btn btn-sm btn-secondary rounded-pill${!farbe ? ' active fw-bold' : ''}`} onClick={() => setFarbe(undefined)}>{!farbe ? <Icon name="check-lg" /> : null} Automatisch</button>
                    {farben.map((hex) => <button type="button" role="radio" aria-checked={farbe === hex} class="farbe" key={hex} style={{ background: hex }} aria-label={`Farbe ${hex}`} onClick={() => setFarbe(hex)} />)}
                    <label class="farbe farbe-eigene" title="Eigene Farbe"><Icon name="eyedropper" /><input type="color" value={farbe ?? farben[0] ?? '#7b3fa0'} aria-label="Eigene Farbe" onInput={(e) => setFarbe(e.currentTarget.value)} /></label>
                  </div>
                </div>
              </Group>
              {piktoGruppe}
              {verschiebbar ? (
                <Group title="Bildausschnitt">
                  <ScaleRow title="Größe" value={zoom} min={minZoom} max={ZOOM_MAX} step={0.05} onChange={setZoomEigen} />
                  <ScaleRow title="Links ↔ rechts" value={fx} min={0} max={1} step={0.01} onChange={setFx} />
                  <ScaleRow title="Oben ↔ unten" value={fy} min={0} max={1} step={0.01} onChange={setFy} />
                </Group>
              ) : null}
              <EigenesAussehen look={look} setLook={setLook} setup={setup} kompakt={kompakt} nummer={!!item.number} mitFormat format={format} setFormat={setFormat} />
              {(ordner || weitere) && isSnapshotCard() ? <p class="caption dim-label">Kommt mit dem nächsten Paket auf die SD-Karte.</p> : null}
            </>
          ) : (
            <>
              <p class="dim-label">Text und Farbe von Spezialkarten bleiben fest.</p>
              {piktoGruppe}
              {spezial && !piktoWahl && !kompakt ? (
                <Group><Row class="zeile-klar" title="Piktogramm nur bei „Bildkarte“" suffix={<Knopf onClick={() => setLook({ ...look, style: 'bild' })}>Auf „Bildkarte“</Knopf>} /></Group>
              ) : null}
              {spezial ? <EigenesAussehen look={look} setLook={setLook} setup={setup} kompakt={kompakt} nummer={!!item.number} mitFormat={false} format={format} setFormat={setFormat} /> : null}
            </>
          )}
          {/* Phone: as rows with words at the end, not as symbols beside „Schließen“. */}
          {schmal.value && amBlatt ? (
            <Group>
              <Row class="zeile-klar" title="Vom Blatt nehmen" icon="x-circle" onClick={busy ? undefined : () => { vomBlatt(geoeffnet); zu(); }} />
              {looseId ? <Row class="zeile-klar" title="Löschen" titleClass="text-danger-adw" icon="trash" iconTone="danger" onClick={busy ? undefined : () => { eigenesBildLoeschen(looseId); zu(); }} /> : null}
            </Group>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}

// ---------- Eigene Größe ----------

const PAPIER_ARTEN: { value: OwnPaper; label: string; hint: string }[] = [
  { value: 'sheet', label: 'Stickerblatt', hint: 'Fertig ausgestanzte Etiketten. Ränder vom Blattrand bis zum ersten Etikett messen.' },
  { value: 'cut', label: 'Zum Ausschneiden', hint: 'Klebepapier oder Folie, Ausschneiden an den Schnittmarken.' },
  { value: 'photo', label: 'Fotoservice', hint: 'Jeder Sticker ein eigenes Bild. Größe laut Bestellformular.' },
];

/** „Eigene Größe“ (CustomSizeDialog): Etiketten, die die App nicht kennt, mit der Zeichnung des Bogens. */
export function eigeneGroesse() {
  return dialog((zu) => <EigeneGroesse zu={zu} />);
}

function EigeneGroesse({ zu }: { zu: () => void }) {
  const [form, setForm] = useState<OwnSizeForm>(() => formFromParams(printSetup.value.custom));
  const set = (p: Partial<OwnSizeForm>) => setForm((f) => ({ ...f, ...p }));
  const r = templateFromForm(form);
  const t = 'template' in r ? r.template : undefined;
  const bogen = form.paper !== 'photo';
  const rund = form.shape === 'round';
  const g = t?.grid, lab = t?.label;
  const uebernehmen = () => { if ('template' in r) { updatePrint({ templateId: r.template.id, custom: r.params }); zu(); } };
  return (
    <Dialog titel="Eigene Größe" zu={zu} groesse="lg" enter={t ? uebernehmen : undefined}
      footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!t} onClick={uebernehmen}>Übernehmen</Knopf></>}>
      <Group desc={PAPIER_ARTEN.find((p) => p.value === form.paper)?.hint}>
        <ComboRow title="Papierart" value={form.paper} options={PAPIER_ARTEN.map((p) => ({ value: p.value, label: p.label }))} onChange={(paper) => set({ paper })} />
        {bogen ? <ComboRow title="Papierformat" value={form.page} options={[{ value: 'a4', label: 'A4' }, { value: 'letter', label: 'Letter (USA)' }]} onChange={(page) => set({ page })} /> : null}
        <ComboRow title="Form" value={form.shape} options={[{ value: 'rect', label: 'Eckig' }, { value: 'round', label: 'Rund' }]} onChange={(shape) => set({ shape })} />
        <MmZeile titel={rund ? 'Durchmesser' : 'Breite'} wert={form.width} onInput={(width) => set({ width })} platzhalter="" />
        {rund ? null : <MmZeile titel="Höhe" wert={form.height} onInput={(height) => set({ height })} platzhalter="" />}
      </Group>
      {bogen ? (
        <Group title={`Auf dem ${form.page === 'letter' ? 'Letter' : 'A4'}-Blatt`} desc="Leere Felder: automatisch, so viele Etiketten wie passen, mittig.">
          <SpinFeld titel="Spalten" wert={form.cols} platzhalter={g ? String(g.cols) : ''} onInput={(cols) => set({ cols })} />
          <SpinFeld titel="Zeilen" wert={form.rows} platzhalter={g ? String(g.rows) : ''} onInput={(rows) => set({ rows })} />
          <MmZeile titel="Rand links" wert={form.marginLeft} platzhalter={g ? fmtMm(g.marginLeftMm) : ''} onInput={(marginLeft) => set({ marginLeft })} />
          <MmZeile titel="Rand oben" wert={form.marginTop} platzhalter={g ? fmtMm(g.marginTopMm) : ''} onInput={(marginTop) => set({ marginTop })} />
          <MmZeile titel="Abstand zwischen den Spalten" wert={form.gapX} platzhalter={g && lab ? fmtMm(g.pitchXMm - lab.widthMm) : ''} onInput={(gapX) => set({ gapX })} />
          <MmZeile titel="Abstand zwischen den Zeilen" wert={form.gapY} platzhalter={g && lab ? fmtMm(g.pitchYMm - lab.heightMm) : ''} onInput={(gapY) => set({ gapY })} />
        </Group>
      ) : null}
      {t ? (
        <div class="d-flex gap-3 align-items-center">
          <SheetDiagram template={t} height={bogen ? 150 : 90} />
          <div><div class="heading">{t.name}</div><div class="dim-label">{t.description}</div>{form.paper === 'sheet' ? <div class="caption dim-label mt-1">Zur Kontrolle: Testseite unter „Drucker ausrichten“.</div> : null}</div>
        </div>
      ) : 'problem' in r ? <Callout tone={r.empty ? 'info' : 'warning'}>{r.problem}</Callout> : null}
    </Dialog>
  );
}

function SpinFeld({ titel, wert, platzhalter, onInput }: { titel: string; wert: string; platzhalter: string; onInput: (v: string) => void }) {
  return (
    <label class="list-group-item row-item">
      <span class="row-text"><span class="row-title">{titel}</span></span>
      <span class="row-suffix"><input class="form-control text-end numeric mm-feld" inputMode="numeric" autoComplete="off" value={wert} placeholder={platzhalter} onInput={(e) => onInput(e.currentTarget.value)} /></span>
    </label>
  );
}

// ---------- Nummer auf der Packung ----------

/** „Nummer auf der Packung“ (PaperCodeSearch): Nummer eintippen, das passende Papier bekommen. */
export function papierNummer() {
  return dialog((zu) => <PapierNummer zu={zu} />);
}

function PapierNummer({ zu }: { zu: () => void }) {
  const [code, setCode] = useState('');
  const m = findPaperByCode(code);
  const gefunden = m.kind === 'found' ? getTemplate(m.templateId) : undefined;
  const schon = gefunden && template.value.id === gefunden.id;
  const zuEigen = () => { zu(); void eigeneGroesse(); };
  const nehmen = () => { if (!gefunden) return; if (!schon) { updatePrint({ templateId: gefunden.id }); meldung(`Papier: ${gefunden.name}`); } zu(); };
  return (
    <Dialog titel="Nummer auf der Packung" zu={zu} groesse="sm" enter={gefunden ? nehmen : undefined} footer={<Knopf onClick={zu}>Schließen</Knopf>}>
      <div class="list-group boxed mb-3"><EntryRow title="Nummer, z. B. 5028 oder L4775" value={code} autoFocus onInput={setCode} /></div>
      {m.kind === 'found' && gefunden ? (
        <div role="status">
          <p>{m.entry.maker} {m.entry.codes[0]}: {m.entry.what}. {schon ? `„${gefunden.name}“ ist schon gewählt.` : `Passendes Papier: „${gefunden.name}“.`}</p>
          {schon ? null : <Knopf art="suggested" onClick={nehmen}>Dieses Papier nehmen</Knopf>}
        </div>
      ) : m.kind === 'known' ? (
        <div role="status"><p>{m.entry.maker} {m.entry.codes[0]}: {m.entry.what}. {m.entry.note}</p><Knopf onClick={zuEigen}>Eigene Größe eingeben</Knopf></div>
      ) : m.kind === 'unknown' ? (
        <div role="status"><p>Nummer unbekannt.</p><Knopf onClick={zuEigen}>Eigene Größe eingeben</Knopf></div>
      ) : null}
      {ownTemplate.value ? <p class="caption dim-label mt-3 mb-0">Eigene Größe: {ownTemplate.value.name}</p> : null}
    </Dialog>
  );
}


// ---------- Foto-Modi ----------
const zumSticker = () => { tab.value = 'sticker'; };
fotoModus('wortkarte', () => { zumSticker(); void wortkarte(); });
fotoModus('coversuchen', () => { zumSticker(); void coverOhneKarte(); });
fotoModus('ordnercover', (a) => { zumSticker(); void coverFuerOrdner(Number(a || 1), catalog.value?.folders[pad2(Number(a || 1))]?.title ?? ''); });
fotoModus('coverfueralle', () => { zumSticker(); const z = coverlessOnCard(); void coverFuerAlle(z.length ? z : [{ folder: 9, title: 'Gute-Nacht-Lieder von Oma', query: 'Gute-Nacht-Lieder', specific: false }]); });
fotoModus('eigenegroesse', () => { zumSticker(); void eigeneGroesse(); });
fotoModus('papiernummer', (a) => { zumSticker(); void papierNummer(); if (a) setTimeout(() => { const i = document.querySelector<HTMLInputElement>('.modal input'); if (i) { i.value = a; i.dispatchEvent(new Event('input', { bubbles: true })); } }, 200); });
