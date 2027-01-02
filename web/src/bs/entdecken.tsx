// „Entdecken“ wie entdecken.ts der Linux-App: freie Hörspiele, Hörbücher und
// Lieder, Suche, Art und Alter, Regale je Sendung, die Seite einer Quelle mit Reinhören, Auswahl und „Zur Box
// hinzufügen“. Laden und Übergabe an „Titel hinzufügen“ macht der Controller der App (features/sources/state.ts).
import type { ComponentChildren } from 'preact';
import { effect } from '@preact/signals';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { plat } from '../../../src/app/state';
import { route } from '../../../src/app/router';
import { formatBytes, plural } from '../../../src/app/format';
import { AUDIO_EXTENSIONS, isAudioFile, readTrackInfo } from '../../../src/core/library/tags';
import { commercialHint, missingSeries } from '../../../src/core/sources/commercial';
import { AGE_BANDS, agesLabel, CATEGORY_CHOICES, CATEGORY_LABEL, filesInOrder, fitsBand, itemSeconds, recommendations, search, searchWords, storyGroups, type Hit, type Recommendation, type Story } from '../../../src/core/sources/filter';
import { defaultCardMode, guessSavedChoice, isWholeWork, matchDropped, pickOfChoice, picksOf, plannedBytes, plannedSeconds, safeName, savedChoices, sharedStories, type CardMode } from '../../../src/core/sources/handoff';
import { embedOf, listenOf, playerName } from '../../../src/core/sources/providers';
import { rightsBadge } from '../../../src/core/sources/licence';
import type { IndexEntry, IndexItem } from '../../../src/core/sources/types';
import type { ByteSource } from '../../../src/platform/types';
import { captureDrop, sourcesFromCapture } from '../../../src/platform/web/drop';
import {
  blockerText, BUSY_HINT, canAddUnmatched, checkedLine, countLabel, creatorsLine, dayLabel, deliveryOf, directFirst, directItemsFirst, directPicksFirst, eachLabel, entryRightsBadge, goesOf, needsSigns, hiddenText, hitsSummary, isPageFile, itemMeta,
  lengthLabel, listHeading, loadsInPage, noneLabel, notAudioText, nothingToAddText, OFFLINE_HINT, opensFile, partWord, pickAges, pickAgesLabel, pickLengthLabel, pickText, pickTitle,
  OWN_PAGE_BUTTON, OWN_PAGE_HINT, ownPageOf, previewFailedText, progressLine, rightsBox, saveSteps, selectionLine, titleWithoutReader, waitingText, whichQuestion, whichText, withPageFile, type Blocker,
} from '../../../src/features/sources/labels';
import { reportHref } from '../../../src/features/sources/links';
import { canWatchDownloads, downloadWatch, startWatch, stopWatch, useDownloadWatch } from '../../../src/features/sources/downloadsWatch';
import { browseShelves, coverOf, SHELF_MAX, shortTitle, storyMeta, type Shelf } from '../../../src/features/sources/rows';
import { coverFailed, coverRev, coverSrc, pruneCovers, warmCovers } from '../../../src/features/sources/coverCache';
import {
  addFromSources, addSaved, blocker, cancelRun, canUpdateList, cardModeChoice, cardModeFor, confirmBig, continueWithout, currentIndex, dropFallback, ensureIndex, enterSource,
  focusItem, handOffBlocker, indexState, kindChoice, localListMode, offeredKinds, online, packageMode, pickedKeys, prefs, resumeHandOff, retryMissing, run, searchText,
  setPicked, sourcesAvailable, togglePicked, updatePrefs, type ReadyState,
} from '../../../src/features/sources/state';
import { ablegen } from './ablegen';
import { dialog, dialoge, fehlerText, frage, laufend, meldeFehler, meldung, popZu, push, schmal, seiten, seitenZu, tab, zeigeHilfe, linkOeffnen, type Laufend, type Stueck } from './fenster';
import { fotoLader, fotoModus } from './foto';
import { Callout, Dialog, Group, Icon, Knopf, Menu, Page, Row, SchrittNr, Spinner, StatusPage, type MenuItem } from './ui';
import './entdecken.css';
import { hinzufuegen, stoppe } from './kartenteil';

const INFO = 'Nur Quellen, die legal und kostenlos sind. Altersangaben sind Richtwerte.';
const SONGS_NOTE = 'Freie Kinderlieder zum Herunterladen gibt es bisher nur wenige.';
const TEENS_NOTE = 'Für Jugendliche ist die Auswahl noch klein.';
const STORY_NOTE = 'Die Teile einer Geschichte kommen zusammen auf eine Karte, der Reihe nach.';
const PART_WORD: Record<string, string> = { 'archive-album': 'Lied' };
const oeffne = (url?: string) => { if (url) linkOeffnen(url); };
/** Counts trips to a provider's page for a download: the field for the downloaded file comes into view. */
const zurAblage = signal(0);
/** The provider's page for a title that loads only there; back in the app, „Heruntergeladene Datei“ is in view. */
const zumHerunterladen = (entry: IndexEntry, url?: string) => {
  if (!url) return;
  oeffne(url);
  // Desktop-App: die gespeicherte Datei kommt aus dem Ordner „Downloads“ von selbst.
  if (!isWholeWork(entry)) startWatch(entry.id);
  zurAblage.value++;
};

/** Titel, die es nur bei ARD Sounds gibt: Die Seite geht in der App auf, was ihr Knopf „Herunterladen“ hergibt, lädt die App selbst. */
const imFenster = (entry: IndexEntry, item: IndexItem) => (plat().providerPage ? ownPageOf(entry, item) : undefined);
async function vonDerSeite(entry: IndexEntry, item: IndexItem, url: string) {
  // Ohne SD-Karte oder während etwas lädt käme die Datei nicht an: vorher sagen.
  const b = blocker.peek();
  if (b || run.peek()) { meldung(b ? blockerText(b, packageMode.value) : BUSY_HINT); return; }
  try {
    const datei = await plat().providerPage!(url, OWN_PAGE_HINT);
    if (!datei) return;
    if (!isPageFile(datei)) { oeffne(url); return; }
    addFromSources(entry, [withPageFile(item, datei)], 'each');
  } catch (e) { meldeFehler(`Seite ließ sich nicht öffnen: ${fehlerText(e)}`); }
}

// Die Brücke zu „Titel hinzufügen“ (navigate() des Controllers) steht in app.tsx: Entdecken lädt erst mit seinem Reiter.
// „Großer Download“: vor dem Laden fragen (BigDownloadDialog).
let fragtGross = false;
effect(() => {
  const r = run.value;
  if (r?.phase !== 'confirm' || fragtGross) return;
  fragtGross = true;
  void frage({ titel: 'Viel zu laden', text: `${formatBytes(r.bytes)} zu laden. Das dauert eine Weile und braucht Platz auf der SD-Karte. Trotzdem laden?`, ja: 'Laden' })
    .then((ja) => { fragtGross = false; if (run.peek()?.phase !== 'confirm') return; if (ja) confirmBig(); else cancelRun(); });
});

// ---------- kleine Bausteine ----------
/** Umschalter aus verbundenen Knöpfen (Adw „linked“); auf dem Handy eine Auswahl. */
export function Wahl<T extends string>({ wert, optionen, onWahl, label }: { wert: T; optionen: { value: T; label: string }[]; onWahl: (v: T) => void; label: string }) {
  if (schmal.value) {
    return (
      <select class="form-select w-auto" aria-label={label} value={wert} onChange={(e) => onWahl(e.currentTarget.value as T)}>
        {optionen.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    );
  }
  return (
    <div class="btn-group" role="radiogroup" aria-label={label}>
      {optionen.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === wert} class={`btn btn-secondary${o.value === wert ? ' active' : ''}`} onClick={() => o.value !== wert && onWahl(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Ein Hinweis in einer Karte, mit Knopf daneben. */
function Hinweis({ children, knopf }: { children: ComponentChildren; knopf?: ComponentChildren }) {
  return (
    <div class="card quelle-hinweis">
      <div class="flex-grow-1">{children}</div>
      {knopf}
    </div>
  );
}

/** Mehrere Zeilen als Untertitel einer Zeile. */
const Zeilen = ({ z }: { z: (string | undefined | false)[] }) => <>{z.filter(Boolean).map((t, i) => <span key={i} class="d-block">{t}</span>)}</>;

/** Ein Bild der Quelle in fester Größe, erst geladen, wenn es in die Nähe kommt; ohne Bild ein ruhiges Feld. */
function Bild({ url, px }: { url?: string; px: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [nah, setNah] = useState(false);
  useEffect(() => {
    if (nah || !ref.current || typeof IntersectionObserver === 'undefined') { setNah(true); return; }
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setNah(true); o.disconnect(); } }, { rootMargin: '300px' });
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  void coverRev.value;
  void online.value;
  const src = url && nah ? coverSrc(url) : undefined;
  return (
    <span ref={ref} class="quelle-bild" style={{ width: px, height: px }} aria-hidden="true">
      {src ? <img src={src} alt="" referrerpolicy="no-referrer" decoding="async" onError={() => url && coverFailed(url, src)}
        // Tiny pictures (OHRKA: 78×52 px signs) whole, at their real size and centred, not blown up and cut.
        onLoad={(e) => { const i = e.currentTarget; i.classList.toggle('winzig', i.naturalWidth > 0 && i.naturalWidth < px * 0.75 && i.naturalHeight < px * 0.75); }} /> : <Icon name={url && src === undefined ? 'hourglass' : 'collection-play'} />}
    </span>
  );
}

// ---------- Reinhören ----------
// Spielt in der Abspielleiste weiter, auch wenn man die Seite verlässt; ein Klick dort führt zurück hierher.
const hoert = signal<{ key: string; status: 'loading' | 'playing' | 'paused' } | null>(null);
const stelle = signal<{ at: number; dauer?: number }>({ at: 0 });
let audio: HTMLAudioElement | null = null;
function spieler(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.preload = 'none';
  const setze = (status: 'loading' | 'playing' | 'paused') => { if (hoert.peek()) hoert.value = { ...hoert.peek()!, status }; };
  a.addEventListener('playing', () => setze('playing'));
  a.addEventListener('pause', () => setze('paused'));
  a.addEventListener('waiting', () => setze('loading'));
  // Solange der Browser die Länge nicht kennt, gilt die des Senders: Der Regler ist gleich da.
  const lies = () => { stelle.value = { at: a.currentTime, dauer: a.duration > 0 && Number.isFinite(a.duration) ? a.duration : Number(a.dataset.dauer) || undefined }; };
  a.addEventListener('timeupdate', lies);
  a.addEventListener('durationchange', lies);
  a.addEventListener('ended', stopReinhoeren);
  a.addEventListener('error', () => { if (!hoert.peek() || !a.getAttribute('src')) return; stopReinhoeren(); meldung(a.dataset.fehler || 'Reinhören geht gerade nicht.'); });
  audio = a;
  return a;
}
let inLeiste: Laufend | null = null;
function stopReinhoeren() {
  hoert.value = null;
  if (inLeiste && laufend.peek() === inLeiste) laufend.value = null;
  inLeiste = null;
  if (audio) { audio.pause(); audio.removeAttribute('src'); audio.load(); }
}
/** Was die Abspielleiste zu einem Titel aus „Entdecken“ zeigt. */
const hoerstueck = (entry: IndexEntry, titel: string, unter: string, bild: string | undefined, folge: string): Stueck => ({
  titel, unter: unter === titel ? '' : unter, bild: () => (bild ? <Bild url={bild} px={40} /> : null), tipp: `Zu „${entry.title}“`,
  oeffnen: () => {
    const r = route.peek();
    if (seiten.peek().at(-1)?.tag === 'quelle' && r.page === 'sources' && r.entry === entry.id) return;
    void seitenZu().then((weg) => { if (weg) folgeOeffnen(entry.id, folge); });
  },
});
function reinhoeren(key: string, url: string, cors: boolean, fehler: string, stueck: Stueck, dauer?: number) {
  const a = spieler();
  const h = hoert.peek();
  if (h?.key === key) { if (h.status === 'paused') void a.play().catch(() => undefined); else a.pause(); return; }
  stoppe();
  a.pause();
  hoert.value = { key, status: 'loading' };
  a.dataset.dauer = String(dauer ?? '');
  stelle.value = { at: 0, dauer };
  laufend.value = inLeiste = {
    stueck: () => stueck, zu: stopReinhoeren, ist: (m) => m === a,
    stand: () => { const x = hoert.value; return x && { laeuft: x.status !== 'paused', laedt: x.status === 'loading', ...stelle.value }; },
    umschalten: () => { if (a.paused) void a.play().catch(() => undefined); else a.pause(); },
    pause: () => a.pause(),
    springe: (sec) => { a.currentTime = Math.max(0, sec); },
  };
  a.dataset.fehler = fehler;
  a.crossOrigin = cors ? 'anonymous' : null;
  a.src = url;
  void a.play().catch((e) => { if (e?.name === 'AbortError') return; if (hoert.peek()?.key === key && a.error === null) hoert.value = { ...hoert.peek()!, status: 'paused' }; });
}
/** icon steht auch beim Laden da: Ohne Symbol zeigt Knopf seinen Namen als Text, und die Zeile wächst bei jedem Sprung. */
function ReinhoerKnopf({ k, url, cors, fehler, titel, stueck, dauer }: { k: string; url: string; cors: boolean; fehler: string; titel: string; stueck: () => Stueck; dauer?: number }) {
  const h = hoert.value?.key === k ? hoert.value : null;
  const aus = online.value === false;
  return (
    <Knopf art="flat" circular icon={h?.status === 'playing' ? 'pause-fill' : 'play-fill'} busy={h?.status === 'loading'} disabled={aus && !h}
      label={`${h?.status === 'playing' ? 'Anhalten' : 'Reinhören'}: ${titel}`} onClick={() => reinhoeren(k, url, cors, fehler, stueck(), dauer)} />
  );
}

/**
 * Folgen ohne Podcast-Datei (z. B. ARD Hörspielklassiker): der Player der ARD, unverändert, in der Zeile der Folge.
 * Er lädt erst auf Klick, immer nur einer, und nie zusammen mit der Abspielleiste.
 */
const offenerPlayer = signal<string | null>(null);
effect(() => { if (laufend.value) offenerPlayer.value = null; });
function PlayerKnopf({ k, titel }: { k: string; titel: string }) {
  const offen = offenerPlayer.value === k;
  return <Knopf art="flat" circular icon={offen ? 'x-lg' : 'play-fill'} disabled={online.value === false && !offen} label={`${offen ? 'Player schließen' : 'Reinhören'}: ${titel}`}
    onClick={() => { if (offen) { offenerPlayer.value = null; return; } stoppe(); laufend.peek()?.zu(); offenerPlayer.value = k; }} />;
}
function SenderPlayer({ k, url, titel }: { k: string; url: string; titel: string }) {
  useEffect(() => () => { if (offenerPlayer.peek() === k) offenerPlayer.value = null; }, [k]);
  if (offenerPlayer.value !== k) return null;
  return <iframe class="quelle-player" src={url} title={`Player von ${playerName(url)}: ${titel}`} allow="autoplay; encrypted-media" referrerpolicy="strict-origin-when-cross-origin"
    sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" />;
}

// ---------- Was gerade lädt (RunPanel) ----------
function zuDenTiteln(folder?: number) { hinzufuegen(folder); }
function zurBox() { popZu(); tab.value = 'box'; }

function LaufLeiste({ hier }: { hier?: string }) {
  const r = run.value;
  const b = handOffBlocker.value;
  if (!r || r.phase === 'confirm') return null;
  const quelleKnopf = hier !== r.entry.id ? <button type="button" class="btn btn-flat caption px-1 py-0 align-self-start" onClick={() => quelleOeffnen(r.entry.id)}>{r.entry.title}</button> : null;
  let text: ComponentChildren = null;
  let knoepfe: ComponentChildren = null;
  let kreisel = false;
  if (r.phase === 'loading') {
    const p = r.progress;
    text = <>
      <span class="heading">{p ? progressLine(p) : 'Wird vorbereitet …'}</span>
      {r.current ? <span class="caption dim-label text-truncate">{r.current}</span> : null}
      <div class="progress mt-1" role="progressbar" aria-label="Laden"><div class={`progress-bar${p?.totalBytes ? '' : ' progress-bar-striped progress-bar-animated w-100'}`} style={p?.totalBytes ? { width: `${Math.min(100, (p.bytes / p.totalBytes) * 100)}%` } : undefined} /></div>
    </>;
    knoepfe = <Knopf onClick={cancelRun}>Abbrechen</Knopf>;
  } else if (r.phase === 'adding') {
    kreisel = true;
    text = <span class="heading">Geladen. Dateien werden geprüft …</span>;
  } else if (r.phase === 'failed') {
    text = <><span class="heading">{r.partial}</span><span class="caption">{r.message}</span></>;
    knoepfe = <>
      <Knopf art="suggested" disabled={online.value === false} onClick={retryMissing}>Fehlende erneut laden</Knopf>
      {r.loaded.length ? <Knopf onClick={continueWithout}>Ohne die fehlenden weiter</Knopf> : null}
      <Menu label="Mehr" items={[{ label: 'Auf der Webseite öffnen', onClick: () => oeffne(r.missing[0]?.pick.item.pageUrl ?? r.entry.pageUrl) }, { label: 'Verwerfen', onClick: cancelRun }]} />
    </>;
  } else {
    text = <span class="heading">{waitingText(b, packageMode.value)}</span>;
    knoepfe = <>
      {b?.kind === 'card' ? <Knopf onClick={zurBox}>Zur SD-Karte</Knopf> : null}
      {b?.kind === 'folder' ? <Knopf onClick={() => zuDenTiteln(b.folder)}>Zur Auswahl</Knopf> : null}
      {b?.kind === 'result' ? <Knopf art="suggested" onClick={() => zuDenTiteln()}>Ansehen</Knopf> : null}
      {b?.kind === 'rest' ? <Knopf art="suggested" onClick={() => zuDenTiteln(b.folder)}>Zur Übertragung</Knopf> : null}
      {!['writing', 'reading', 'result', 'rest'].includes(b?.kind ?? '') ? <Knopf art="suggested" disabled={!!b} onClick={resumeHandOff}>Weiter</Knopf> : null}
      <Knopf art="flat" onClick={cancelRun}>Verwerfen</Knopf>
    </>;
  }
  return (
    <div class="quelle-leiste" role="region" aria-label="Was gerade lädt">
      {kreisel ? <Spinner /> : null}
      <div class="d-flex flex-column flex-grow-1 min-w-0 gap-1">{quelleKnopf}{text}</div>
      <div class="d-flex flex-wrap gap-2 justify-content-end">{knoepfe}</div>
    </div>
  );
}

// ---------- Die Liste: laden, Fehler, Stand ----------
/** Was IndexGate zeigt, solange es keine Liste gibt. null: die Liste ist da. */
function ListeFehlt(): ComponentChildren {
  const s = indexState.value;
  if (currentIndex.value) return null;
  const erneut = <Knopf art="suggested" pill onClick={() => ensureIndex(true)}>Noch einmal laden</Knopf>;
  if (s.status === 'error' && s.reason === 'needs-update') return <StatusPage icon="arrow-up-circle" title="Neue Version nötig" desc="Die aktuelle Liste braucht eine neuere Version von Dudelino." />;
  if (s.status === 'error') {
    const lokal = localListMode.value;
    return (
      <StatusPage icon={s.offline ? 'wifi-off' : 'exclamation-triangle'}
        title={s.offline ? 'Keine Verbindung zum Internet' : lokal ? 'Die Liste ließ sich nicht laden' : 'Die Liste ist gerade nicht erreichbar'}
        desc={s.offline ? undefined : lokal ? 'Die Quellen antworten gerade nicht.' : s.answered ? 'Die Internetverbindung ist in Ordnung.' : undefined}>
        {erneut}
      </StatusPage>
    );
  }
  return <StatusPage title="Liste wird geladen …"><Spinner gross /></StatusPage>;
}

/** Steht unten schon „Liste vom …“ (alte oder gemerkte Liste)? Dann nennt die Fußzeile das Datum nicht noch einmal. */
function datumImHinweis(ready: ReadyState): boolean {
  const loading = indexState.value.status === 'loading';
  if (!canUpdateList.value || (ready.from === 'snapshot' && !loading)) return false;
  const kept = ready.from !== 'network', off = online.value === false;
  return (kept && loading && !off) || !!ready.stale || (kept && !off);
}

/** ListNotes: offline, alte Liste, Stand. `teil`: nur „Offline“ (oben) oder nur der Stand der Liste (unten, wie GTK). */
function ListenHinweise({ ready, teil }: { ready: ReadyState; teil?: 'oben' | 'unten' }) {
  const date = dayLabel(ready.index.generatedAt);
  const loading = indexState.value.status === 'loading';
  const reload = <Knopf art="flat" disabled={loading} onClick={() => ensureIndex(true)}>Noch einmal laden</Knopf>;
  const kept = ready.from !== 'network';
  const off = online.value === false;
  const oben = teil !== 'unten', unten = teil !== 'oben';
  if (!canUpdateList.value || (ready.from === 'snapshot' && !loading)) {
    return <>{off && oben ? <Hinweis>Keine Verbindung zum Internet. Reinhören und Laden gehen nur mit Internet.</Hinweis> : null}</>;
  }
  return (
    <>
      {off && oben ? <Hinweis>Keine Verbindung zum Internet. Zuletzt geladene Liste.</Hinweis> : null}
      {!unten ? null : kept && loading && !off ? <Hinweis>Liste vom {date}. Die aktuelle lädt noch.</Hinweis>
        : ready.stale ? <div class="small text-body-secondary d-flex flex-wrap align-items-center gap-2"><span>Liste vom {date}. Manche Folgen sind vielleicht nicht mehr online.</span>{kept && !off ? reload : null}</div>
        : kept && !off ? <Hinweis knopf={reload}>Liste vom {date}. Die aktuelle ließ sich nicht laden.</Hinweis> : null}
    </>
  );
}

/** Warum „Zur Box hinzufügen“ gerade nicht geht (Hold), mit dem Weg hinaus. */
function Halt({ b, offline = false, busy = false }: { b: Blocker | null; offline?: boolean; busy?: boolean }) {
  if (offline) return <span class="caption dim-label">{OFFLINE_HINT}</span>;
  if (b) {
    const weg: [string, () => void] | null = b.kind === 'card' ? ['Zu „Meine Box“', zurBox] : b.kind === 'folder' ? ['Zur Auswahl', () => zuDenTiteln(b.folder)] : b.kind === 'result' ? ['Ansehen', () => zuDenTiteln()] : b.kind === 'rest' ? ['Zur Übertragung', () => zuDenTiteln(b.folder)] : null;
    return (
      <span class="caption dim-label d-inline-flex flex-wrap align-items-center gap-1">
        {blockerText(b, packageMode.value)}
        {weg ? <button type="button" class="btn btn-flat caption px-1 py-0" onClick={weg[1]}>{weg[0]}</button> : null}
      </span>
    );
  }
  if (busy) return <span class="caption dim-label">{BUSY_HINT}</span>;
  return null;
}

function abzeichen(entry: IndexEntry) {
  const browserOnly = entry.items.length > 0 && entry.items.every((it) => deliveryOf(entry, it) === 'browser');
  return [...entry.categories.map((c) => CATEGORY_LABEL[c]), agesLabel(entry.ages), entryRightsBadge(entry), entry.language === 'gsw' ? 'Schweizerdeutsch' : '', browserOnly ? 'Laden über die Webseite' : ''].filter(Boolean).join(' · ');
}

// ---------- Übersicht ----------
function storyName(entry: IndexEntry, story: Story) {
  const item = story.items[0];
  const name = story.items.length > 1 ? story.title : item.title;
  const plain = creatorsLine(item.creators, item.tradition) ? titleWithoutReader(name, item.creators) : name;
  return shortTitle(plain, entry.title);
}
const oeffneBei = (entry: IndexEntry, story: Story) => () => {
  focusItem.value = { entry: entry.id, key: story.items[0].key, keys: story.items.map((it) => it.key), ...(story.items.length > 1 ? { story: story.title } : {}) };
  quelleOeffnen(entry.id);
};

/** LeadPick: der eine große Tipp. */
function Tipp({ r }: { r: Recommendation }) {
  const title = pickTitle(r);
  const meta = [pickAgesLabel(pickAges(r)), pickLengthLabel(r)].filter(Boolean).join(' · ');
  const why = pickText(r);
  const ansehen = () => { if (r.item) focusItem.value = { entry: r.entry.id, key: r.item.key, keys: r.items.map((it) => it.key), story: title }; quelleOeffnen(r.entry.id); };
  return (
    <div class="card quelle-tipp">
      <button type="button" class="quelle-tipp-bild" aria-label={`${title} ansehen`} onClick={ansehen}><Bild url={r.item?.cover ?? r.entry.cover} px={schmal.value ? 112 : 200} /></button>
      <div class="d-flex flex-column gap-1 min-w-0">
        <span class="caption-heading text-accent">Tipp</span>
        <span class="title-2">{title}</span>
        <span class="dim-label">{r.item ? `Aus „${r.entry.title}“` : r.entry.publisher}</span>
        {meta ? <span class="caption dim-label">{meta}</span> : null}
        {why ? <p class="mb-0 mt-1 quelle-tipp-text">{why}</p> : null}
        <div class="mt-2"><Knopf art={__DESK__ === 'mac' ? 'default' : 'suggested'} pill onClick={ansehen}>Ansehen</Knopf></div>
      </div>
    </div>
  );
}

/** Zwei kleine Zeichen: im Programm anhören, auf die SD-Karte laden. */
function Geht({ entry, items, some }: { entry: IndexEntry; items: readonly IndexItem[]; some?: boolean }) {
  if (!needsSigns(currentIndex.value?.index)) return null;
  const g = goesOf(entry, items, some);
  if (!g.play && !g.load) return null;
  return <span class="quelle-geht dim-label" role="img" aria-label={g.text} title={g.text}>{g.play ? <Icon name="play-fill" /> : null}{g.load ? <Icon name="download" /> : null}</span>;
}

/** Eine Kachel: Bild, Titel, kleine Zeile. */
function Kachel({ url, titel, meta, geht, klick }: { url?: string; titel: string; meta?: string; geht?: ComponentChildren; klick: () => void }) {
  return (
    <button type="button" class="btn btn-flat quelle-kachel" onClick={klick}>
      <Bild url={url} px={schmal.value ? 128 : 156} />
      <span class="heading quelle-kachel-titel">{titel}</span>
      <span class="quelle-kachel-fuss">{meta ? <span class="caption dim-label quelle-kachel-meta">{meta}</span> : null}{geht}</span>
    </button>
  );
}

/** Am Mac blättern zwei Pfeile durch eine Reihe, statt eines Rollbalkens darunter (nur, wenn sie nicht ganz zu sehen ist). */
function BandPfeile({ band }: { band: { current: HTMLDivElement | null } }) {
  const [geht, setGeht] = useState({ zurueck: false, weiter: false });
  useEffect(() => {
    const b = band.current;
    if (!b) return;
    const schau = () => {
      const zurueck = b.scrollLeft > 4, weiter = b.scrollLeft + b.clientWidth < b.scrollWidth - 4;
      setGeht((g) => (g.zurueck === zurueck && g.weiter === weiter ? g : { zurueck, weiter }));
    };
    schau();
    b.addEventListener('scroll', schau, { passive: true });
    const ro = new ResizeObserver(schau);
    ro.observe(b);
    return () => { b.removeEventListener('scroll', schau); ro.disconnect(); };
  }, []);
  if (!geht.zurueck && !geht.weiter) return null;
  const blaettere = (d: -1 | 1) => () => band.current?.scrollBy({ left: d * band.current.clientWidth * 0.85, behavior: 'smooth' });
  return (
    <span class="d-inline-flex flex-none">
      <Knopf art="flat" icon="chevron-left" label="Zurückblättern" tabIndex={-1} disabled={!geht.zurueck} onClick={blaettere(-1)} />
      <Knopf art="flat" icon="chevron-right" label="Weiterblättern" tabIndex={-1} disabled={!geht.weiter} onClick={blaettere(1)} />
    </span>
  );
}

function Reihe({ titel, mehr, mehrKlick, children }: { titel: string; mehr?: string; mehrKlick?: () => void; children: ComponentChildren }) {
  const band = useRef<HTMLDivElement>(null);
  const kacheln = () => [...(band.current?.children ?? [])] as HTMLElement[];
  // Ein Halt für Tab je Reihe, wie im Regal: die zuletzt benutzte Kachel, zuerst die erste.
  const halt = (k: HTMLElement | undefined) => { for (const x of kacheln()) x.tabIndex = x === k ? 0 : -1; };
  useLayoutEffect(() => { const alle = kacheln(); halt(alle.find((x) => x.getAttribute('tabindex') === '0') ?? alle[0]); });
  const pfeile = (e: KeyboardEvent) => {
    const alle = kacheln(), i = alle.indexOf(document.activeElement as HTMLElement);
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? alle.length - 1 : -1;
    if (i < 0 || !alle[n] || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    alle[n].focus();
  };
  return (
    <section class="quelle-reihe">
      <div class="d-flex align-items-center gap-2 mb-1">
        <h2 class="title-3 flex-grow-1 mb-0 text-break">{titel}</h2>
        {__DESK__ === 'mac' ? <BandPfeile band={band} /> : null}
        {mehr ? <Knopf art="flat" onClick={mehrKlick}>{mehr} <Icon name="chevron-right" /></Knopf> : null}
      </div>
      <div class="quelle-reihe-band" ref={band} role="group" aria-label={titel} onFocusIn={(e) => halt((e.target as HTMLElement).closest<HTMLElement>('.quelle-kachel') ?? undefined)} onKeyDown={pfeile}>{children}</div>
    </section>
  );
}

function Regal({ s }: { s: Shelf }) {
  if (s.kind === 'sources') return <Reihe titel="Weitere Quellen">{s.hits.map(({ entry, items }) => <Kachel key={entry.id} url={entry.cover} titel={entry.title} meta={countLabel(entry, items)} geht={<Geht entry={entry} items={items} some />} klick={() => quelleOeffnen(entry.id)} />)}</Reihe>;
  const entry = s.entry;
  const alle = `Alle ${countLabel(entry, entry.items)}`;
  if (s.kind === 'covers') return <Reihe titel={entry.title} mehr={alle} mehrKlick={() => quelleOeffnen(entry.id)}>{s.stories.slice(0, SHELF_MAX).map((st) => <Kachel key={st.items[0].key} url={coverOf(entry, st.items[0])} titel={storyName(entry, st)} meta={storyMeta(st)} geht={<Geht entry={entry} items={st.items} />} klick={oeffneBei(entry, st)} />)}</Reihe>;
  // Eine Sendung ohne eigene Bilder je Folge: ihr Bild und die Titel als Liste.
  return (
    <section class="quelle-reihe">
      <div class="d-flex align-items-center gap-2 mb-1">
        <h2 class="title-3 flex-grow-1 mb-0 text-break">{entry.title}</h2>
        <Knopf art="flat" onClick={() => quelleOeffnen(entry.id)}>{alle} <Icon name="chevron-right" /></Knopf>
      </div>
      <div class="d-flex gap-3 align-items-start">
        {!schmal.value ? <button type="button" class="btn btn-flat quelle-kachel" aria-label={entry.title} onClick={() => quelleOeffnen(entry.id)}><Bild url={entry.cover ?? coverOf(entry, s.stories[0].items[0])} px={156} /></button> : null}
        <div class="list-group boxed flex-grow-1 min-w-0">
          {s.stories.slice(0, SHELF_MAX).map((st) => <Row key={st.items[0].key} title={storyName(entry, st)} subtitle={storyMeta(st)} suffix={<Geht entry={entry} items={st.items} />} chevron onClick={oeffneBei(entry, st)} />)}
        </div>
      </div>
    </section>
  );
}

/** Suchtreffer als Liste (SourceCard, SingleCard). */
function TrefferListe({ hits }: { hits: Hit[] }) {
  const zeilen: ComponentChildren[] = [];
  for (const h of hits) {
    const { entry, items } = h;
    if (entry.single) {
      for (const st of storyGroups(h.items)) {
        const item = st.items[0];
        const people = creatorsLine(item.creators, item.tradition);
        const parts = st.items.length > 1 ? st.items : undefined;
        const secs = parts?.map(itemSeconds);
        const length = lengthLabel(secs ? (secs.every((x) => x !== undefined) ? secs.reduce((a, b) => a + (b ?? 0), 0) : undefined) : item.durationSec);
        const name = parts ? st.title : item.title;
        zeilen.push(<Row key={item.key} prefix={<Bild url={item.cover ?? entry.cover} px={56} />} title={people ? titleWithoutReader(name, item.creators) : name}
          subtitle={<Zeilen z={[entry.title, people, [agesLabel(item.ages ?? entry.ages), parts ? `${parts.length} Teile` : '', length].filter(Boolean).join(' · ')]} />} suffix={<Geht entry={entry} items={st.items} />} chevron onClick={oeffneBei(entry, st)} />);
      }
      continue;
    }
    const rows = items.flatMap((it) => {
      const ch = h.chapters.filter((c) => c.item === it);
      if (ch.length) return ch.map((c) => `${PART_WORD[entry.type] ?? 'Teil'}: ${c.title}`);
      return safeName(it.title) === safeName(entry.title) ? [] : [it.title + (it.durationSec ? ` · ${lengthLabel(it.durationSec)}` : '')];
    });
    const count = h.itemsMatched && items.length < entry.items.length && !isWholeWork(entry)
      ? `${countLabel(entry, entry.items)} · ${items.length.toLocaleString('de-DE')} ${items.length === 1 ? 'passt' : 'passen'} zur Suche` : countLabel(entry, items);
    const gefunden = h.itemsMatched && rows.length ? [...rows.slice(0, 3), ...(rows.length > 3 ? [`und ${(rows.length - 3).toLocaleString('de-DE')} weitere`] : [])] : [];
    zeilen.push(<Row key={entry.id} prefix={<Bild url={entry.cover} px={56} />} title={entry.title}
      subtitle={<Zeilen z={[entry.publisher + (entry.featured ? ' · Tipp' : ''), entry.blurb ?? entry.about, count, ...gefunden]} />}
      suffix={<Geht entry={entry} items={items} some />} chevron onClick={() => { if (h.itemsMatched && items[0]) focusItem.value = { entry: entry.id, key: items[0].key }; quelleOeffnen(entry.id); }} />);
  }
  return <div class="list-group boxed quelle-treffer">{zeilen}</div>;
}

function Fusszeile({ ready }: { ready: ReadyState }) {
  const report = reportHref();
  return (
    <div class="d-flex flex-wrap align-items-center gap-2 mt-2 caption">
      {datumImHinweis(ready) ? null : <span class="dim-label me-2">Stand der Liste: {dayLabel(ready.index.generatedAt)}</span>}
      <button type="button" class="btn btn-flat caption" onClick={() => zeigeHilfe('entdecken')}>Woher kommen die Inhalte?</button>
      {report ? <button type="button" class="btn btn-flat caption" onClick={() => oeffne(report)}>Etwas stimmt nicht? Melden</button> : null}
    </div>
  );
}

function Uebersicht() {
  const ready = currentIndex.value;
  const p = prefs.value, kind = kindChoice.value, text = searchText.value;
  const kinds = offeredKinds.value;
  const fehlt = ListeFehlt();
  if (fehlt || !ready) return <>{fehlt}</>;
  if (!ready.index.entries.length) return <><ListenHinweise ready={ready} /><StatusPage title="Noch keine Quellen" /></>;
  const hits = directFirst(search(ready.index, { text, category: kind, band: p.band }));
  const searching = searchWords(text).length > 0;
  const lead = searching ? undefined : directPicksFirst(recommendations(ready.index, { category: kind, band: p.band }))[0];
  const series = searching ? missingSeries(ready.index, text) : undefined;
  const hint = series ? commercialHint(series) : undefined;
  const leeren = () => { searchText.value = ''; };
  let unten: ComponentChildren;
  // Der Tipp steht auch am Handy oben, gekürzt (entdecken.css): nach der ersten Reihe lag sein „Ansehen“ unter dem
  // Rand.
  if (hits.length && searching) unten = <TrefferListe hits={hits} />;
  else if (hits.length) {
    // Das Regal des Tipps nicht direkt unter den Tipp: es rückt eine Stelle nach hinten.
    const shelves = browseShelves(hits);
    if (lead && shelves.length > 1 && shelves[0].key === lead.entry?.id) shelves.splice(1, 0, shelves.shift()!);
    const reihen = shelves.map((sh) => <Regal key={sh.key} s={sh} />);
    unten = reihen;
  } else if (hint) {
    unten = <StatusPage compact title={hint.title} desc={hint.text}><div class="d-flex flex-wrap gap-2 justify-content-center"><Knopf art="suggested" pill onClick={() => hinzufuegen()}>Eigene Dateien hinzufügen</Knopf><Knopf pill onClick={leeren}>Suche leeren</Knopf></div></StatusPage>;
  } else {
    unten = (
      <StatusPage compact title={searching ? 'Nichts gefunden' : 'Für diese Auswahl gibt es noch nichts'}>
        {/* Nur ein Suchwort, Art und Alter wie ab Werk: der Knopf leert nur die Suche. */}
        {searching && kind === 'alle' && p.band === 'alle'
          ? <Knopf art="suggested" pill onClick={leeren}>Suche leeren</Knopf>
          : <Knopf art="suggested" pill onClick={() => { leeren(); updatePrefs({ kind: 'alle', band: 'alle' }); }}>Filter zurücksetzen</Knopf>}
      </StatusPage>
    );
  }
  return (
    <>
      <ListenHinweise ready={ready} teil="oben" />
      <div class="quelle-filter">
        <div class="search-entry flex-grow-1">
          <Icon name="search" />
          <input class="form-control" type="search" value={text} placeholder="Titel oder Name suchen" aria-label="Titel oder Name suchen" onInput={(e) => (searchText.value = e.currentTarget.value)} />
        </div>
        <div class="d-flex flex-wrap align-items-center gap-3">
          <span class="d-flex align-items-center gap-2"><span class="dim-label">Art</span><Wahl label="Art" wert={kind} optionen={CATEGORY_CHOICES.filter((c) => kinds.includes(c.id)).map((c) => ({ value: c.id, label: c.label }))} onWahl={(v) => updatePrefs({ kind: v })} /></span>
          <span class="d-flex align-items-center gap-2"><span class="dim-label">Alter</span><Wahl label="Alter" wert={p.band} optionen={AGE_BANDS.map((b) => ({ value: b.id, label: b.label }))} onWahl={(v) => updatePrefs({ band: v })} /></span>
          <span class="caption dim-label ms-auto">{hits.length ? hitsSummary(hits) : ''}</span>
        </div>
      </div>
      {kind === 'lied' ? <Hinweis>{SONGS_NOTE}</Hinweis> : null}
      {p.band === 'ab12' && hits.reduce((n, h) => n + h.items.length, 0) < 30 ? <Hinweis>{TEENS_NOTE}</Hinweis> : null}
      {lead ? <Tipp r={lead} /> : null}
      {hint && hits.length ? <Hinweis>{hint.title}. {hint.text}</Hinweis> : null}
      {unten}
      {/* Hinweise zur Liste nicht vor den Inhalt (wie GTK): unten, vor dem Stand der Liste. */}
      {!p.infoDismissed && !searching ? <Hinweis knopf={<Knopf onClick={() => updatePrefs({ infoDismissed: true })}>Verstanden</Knopf>}>{INFO}</Hinweis> : null}
      <ListenHinweise ready={ready} teil="unten" />
      <Fusszeile ready={ready} />
    </>
  );
}

export function EntdeckenSeite() {
  const index = currentIndex.value?.index;
  useEffect(() => { if (sourcesAvailable.value) ensureIndex(); }, []);
  useEffect(() => {
    if (!index) return;
    // Bilder aller Quellen im Hintergrund, damit eine Quelle ihr Bild gleich zeigt.
    const all = index.entries.flatMap((e) => [e.cover, ...e.items.map((it) => it.cover)]).filter((u): u is string => !!u);
    void pruneCovers(all).then(() => warmCovers(index.entries.map((e) => e.cover).filter((u): u is string => !!u)));
  }, [index]);
  if (!sourcesAvailable.value) return <StatusPage icon="search" title="Entdecken gibt es in dieser Version nicht" desc="Die Liste von „Entdecken“ braucht die neueste Version der App." />;
  return (
    <div class="d-flex flex-column flex-grow-1 min-h-0">
      <div class="scroller">
        <div class="quelle-seite">
          <Uebersicht />
        </div>
      </div>
      <LaufLeiste />
    </div>
  );
}

// ---------- Eine Quelle ----------
function passt(entry: IndexEntry, item: IndexItem) {
  const p = prefs.value, kind = kindChoice.value;
  return (kind === 'alle' || item.category === kind) && (p.band === 'alle' || fitsBand(item.ages ?? entry.ages, p.band));
}

type Gewaehlt = { keys: Set<string>; story?: string; key?: string | null } | null;

/** Die Titel einer Quelle (ItemList, ItemRow). */
function TitelListe({ entry, items, perItem, chosen, keys }: { entry: IndexEntry; items: IndexItem[]; perItem: boolean; chosen: Gewaehlt; keys: Set<string> }) {
  const selectable = items.filter((it) => deliveryOf(entry, it) === 'direct');
  const thumbs = entry.items.some((it) => it.cover && it.cover !== entry.cover);
  return (
    <Group title={`${listHeading(entry)} · ${items.length.toLocaleString('de-DE')}`}
      suffix={selectable.length > 1 ? <div class="d-flex gap-1">
        <Knopf art="flat" onClick={() => setPicked(entry.id, [...new Set([...keys, ...selectable.map((it) => it.key)])])}>Alle auswählen</Knopf>
        <Knopf art="flat" disabled={!keys.size} onClick={() => setPicked(entry.id, [])}>Keine</Knopf>
      </div> : undefined}>
      {items.map((item) => {
        const direct = deliveryOf(entry, item) === 'direct';
        const file = item.files[0];
        const hoere = listenOf(entry, item);
        const embed = hoere ? undefined : embedOf(entry, item);
        const people = creatorsLine(item.creators, item.tradition);
        const shown = people ? titleWithoutReader(item.title, item.creators) : item.title;
        const marked = chosen?.keys.has(item.key);
        // „Tipp“ nur an einer Folge, die selbst empfohlen ist. Bei einer empfohlenen Sendung sind die Tipp-Karten oben
        // nur ihre neuesten Geschichten: ohne „Tipp“.
        const badges = [marked && item.featured ? 'Tipp' : '', item.ages ? agesLabel(item.ages) : '', perItem ? rightsBadge(item.rights ?? entry.rights) : ''].filter(Boolean).join(' · ');
        const page = item.pageUrl ?? entry.pageUrl;
        const fenster = imFenster(entry, item);
        const menue: MenuItem[] = [];
        if ((direct || fenster || opensFile(entry, item)) && page) menue.push({ label: 'Auf der Webseite öffnen', onClick: () => oeffne(page) });
        const rep = reportHref(entry, item);
        if (rep) menue.push({ label: 'Melden', onClick: () => oeffne(rep) });
        const datei = !direct && file && opensFile(entry, item);
        const inhalt = (
          <>
            {direct || thumbs ? (
              <span class="row-prefix">
                {direct ? <input class="form-check-input" type="checkbox" checked={keys.has(item.key)} aria-label={`${item.title} auswählen`} onChange={() => togglePicked(entry.id, item.key)} /> : null}
                {thumbs ? <Bild url={item.cover ?? entry.cover} px={48} /> : null}
              </span>
            ) : null}
            <span class="row-text">
              <span class="row-title">{shown}</span>
              <span class="row-sub"><Zeilen z={[itemMeta(entry, item), people]} />{item.about ? <span class="quelle-text">{item.about}</span> : null}<Zeilen z={[badges]} /></span>
            </span>
            <span class="row-suffix" onClick={(e) => e.preventDefault()}>
              {hoere ? <ReinhoerKnopf k={item.key} url={hoere} dauer={file?.durationSec ?? item.durationSec} cors={!!file?.url && loadsInPage(entry, item)} fehler={previewFailedText(partWord(entry), entry.publisher)} titel={item.title} stueck={() => hoerstueck(entry, shown, entry.title, item.cover ?? entry.cover, item.key)} /> : null}
              {embed ? <PlayerKnopf k={item.key} titel={item.title} /> : null}
              {!direct && fenster ? <Knopf disabled={online.value === false} onClick={() => void vonDerSeite(entry, item, fenster)}>{schmal.value ? 'Laden' : OWN_PAGE_BUTTON}</Knopf> : !direct ? <Knopf onClick={() => zumHerunterladen(entry, datei ? file.url : page)}>{datei ? 'Datei öffnen' : schmal.value ? 'Webseite' : 'Auf der Webseite öffnen'}</Knopf> : null}
              {menue.length ? <Menu label={`Mehr zu ${item.title}`} items={menue} /> : null}
            </span>
            {embed ? <SenderPlayer k={item.key} url={embed} titel={item.title} /> : null}
          </>
        );
        // Am Handy stehen die Knöpfe einer Folge ohne Haken („Webseite“) unter dem Text, sonst bleiben ihm 134 px.
        const cls = `list-group-item row-item quelle-folge${direct ? ' list-group-item-action' : ' knoepfe-unten'}${embed && offenerPlayer.value === item.key ? ' mit-player' : ''}`;
        return direct
          ? <label key={item.key} class={cls} style={{ cursor: 'pointer' }}>{inhalt}</label>
          : <div key={item.key} class={cls}>{inhalt}</div>;
      })}
    </Group>
  );
}

/** Ein Album: als Ganzes, Lieder zum Reinhören (WorkCard). */
function Werk({ entry, item, chosen }: { entry: IndexEntry; item: IndexItem; chosen: Gewaehlt }) {
  const files = filesInOrder(item);
  const seconds = item.durationSec ?? (files.every((x) => x.durationSec) ? files.reduce((s, x) => s + (x.durationSec ?? 0), 0) : undefined);
  const bytes = plannedBytes(picksOf(entry, [item]));
  const meta = [plural(files.length, 'Lied', 'Lieder'), lengthLabel(seconds), bytes ? formatBytes(bytes) : ''].filter(Boolean).join(' · ');
  const people = creatorsLine(item.creators, item.tradition);
  const b = blocker.value, offline = online.value === false, busy = !!run.value;
  const direct = deliveryOf(entry, item) === 'direct';
  const same = safeName(item.title) === safeName(entry.title);
  const [offen, setOffen] = useState(!!chosen?.key?.startsWith(`${item.key}#`));
  return (
    <Group title={same ? undefined : item.title} desc={<Zeilen z={[people, meta, item.about, item.ages ? agesLabel(item.ages) : '']} />}
      suffix={direct ? <Knopf art="suggested" pill disabled={!!b || offline || busy} onClick={() => addFromSources(entry, [item], 'each')}>Album hinzufügen</Knopf> : <Knopf pill onClick={() => zumHerunterladen(entry, item.pageUrl ?? entry.pageUrl)}>Auf der Webseite öffnen</Knopf>}>
      {direct && (b || offline || (busy && run.value?.entry.id !== entry.id)) ? <div class="list-group-item"><Halt b={b} offline={offline} busy={busy && run.value?.entry.id !== entry.id} /></div> : null}
      <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <span class="row-text"><span class="row-title">Lieder anzeigen</span></span>
        <span class="row-suffix"><Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
      </button>
      {offen ? files.map((x, i) => (
        <Row key={i} title={`${x.track ?? i + 1}. ${x.title ?? `Teil ${i + 1}`}`} subtitle={lengthLabel(x.durationSec) || undefined}
          suffix={x.url ? <ReinhoerKnopf k={`${item.key}#${i}`} url={x.url} dauer={x.durationSec} cors={loadsInPage(entry, item)} fehler={previewFailedText(partWord(entry), entry.publisher)} titel={x.title ?? item.title} stueck={() => hoerstueck(entry, x.title ?? `Teil ${i + 1}`, [people, item.title].filter(Boolean).join(' · '), item.cover ?? entry.cover, `${item.key}#${i}`)} /> : undefined} />
      )) : null}
    </Group>
  );
}

/** Unten am Fenster: wie viel gewählt ist, eine Karte oder je eine, „Zur Box hinzufügen“. */
function AuswahlLeiste({ entry }: { entry: IndexEntry }) {
  const keys = pickedKeys(entry.id);
  const items = entry.items.filter((it) => keys.has(it.key) && deliveryOf(entry, it) === 'direct');
  if (!items.length || run.value) return null;
  const mode = cardModeFor(entry.id, items);
  const bytes = plannedBytes(picksOf(entry, items));
  const b = blocker.value, offline = online.value === false;
  return (
    <div class="quelle-leiste" role="region" aria-label="Auswahl">
      <div class="d-flex flex-column flex-grow-1 min-w-0 gap-1">
        <span class="heading">{selectionLine(items.length, plannedSeconds(items), bytes)}</span>
        {items.length > 1 && mode === 'each' && sharedStories(items).length ? <span class="caption dim-label">{STORY_NOTE}</span> : null}
        <Halt b={b} offline={offline} />
      </div>
      <div class="d-flex flex-wrap align-items-center gap-2 justify-content-end">
        {items.length > 1 ? <Wahl label="Karten" wert={mode} optionen={[{ value: 'all', label: 'Eine Karte für alle' }, { value: 'each', label: eachLabel(entry) }]} onWahl={(m: CardMode) => (cardModeChoice.value = { entry: entry.id, mode: m })} /> : null}
        <Knopf art="suggested" pill disabled={!!b || offline} onClick={() => addFromSources(entry, items, items.length > 1 ? mode : 'each')}>Zur Box hinzufügen</Knopf>
      </div>
    </div>
  );
}

async function fakten(source: ByteSource) {
  try { const i = await readTrackInfo(source, { cover: false }); return { name: source.name, title: i.title, durationSec: i.durationSec }; }
  catch { return { name: source.name }; }
}

/** Gespeicherte Dateien übernehmen; unbekannte erst zuordnen („Welche Folge ist das?“). */
async function nimm(entry: IndexEntry, dropped: ByteSource[]) {
  const sources = dropped.filter((s) => isAudioFile(s.name));
  const others = dropped.filter((s) => !isAudioFile(s.name) && !s.name.startsWith('.'));
  if (others.length) meldung(notAudioText(others.map((s) => s.name)));
  if (!sources.length) return;
  const hold = handOffBlocker.peek();
  if (hold) { meldung(blockerText(hold, packageMode.value)); return; }
  const files = sources.map((source) => ({ source, pick: matchDropped(entry, { name: source.name, size: source.size }) }));
  const unknown = files.filter((x) => !x.pick);
  const add = (fs: { source: ByteSource; pick?: any }[], mode?: CardMode) => void addSaved(entry, fs, mode).catch((e) => meldeFehler(`Übernehmen fehlgeschlagen: ${fehlerText(e)}`));
  if (!unknown.length) { add(files); return; }
  const facts = await Promise.all(unknown.map((x) => fakten(x.source)));
  const r = await dialog<{ files: { source: ByteSource; pick?: any }[]; mode?: CardMode }>((zu) => (
    <WelcheFolge entry={entry} known={files.filter((x) => x.pick)} unknown={unknown.map((x, i) => ({ source: x.source, facts: facts[i], choice: guessSavedChoice(entry, facts[i]) ?? '' }))} zu={zu} />
  ));
  if (r) add(r.files, r.mode);
}

/** „Datei auswählen …“: die heruntergeladene Datei vom Computer nehmen. */
async function dateiWaehlen(entry: IndexEntry) {
  try { await nimm(entry, await plat().pickFiles({ multiple: true, extensions: [...AUDIO_EXTENSIONS] })); }
  catch (e) { if ((e as any)?.name !== 'AbortError') meldeFehler(`Auswahl fehlgeschlagen: ${fehlerText(e)}`); }
}

/** Datei von der Webseite des Anbieters hier ablegen (SaveAndDrop). */
function Ablage({ entry }: { entry: IndexEntry }) {
  const folded = isWholeWork(entry);
  const [drueber, setDrueber] = useState(false);
  const [liest, setLiest] = useState(false);
  const [offen, setOffen] = useState(false);
  const b = handOffBlocker.value;
  const feldRef = useRef<HTMLDivElement>(null);
  const fahrt = zurAblage.value;
  const ersteFahrt = useRef(fahrt);
  useEffect(() => {
    if (fahrt === ersteFahrt.current) return;
    if (!offen) { setOffen(true); return; }
    const el = feldRef.current;
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
  }, [fahrt, offen]);
  const waehlen = async () => { setLiest(true); try { await dateiWaehlen(entry); } finally { setLiest(false); } };
  // Desktop-App: aufs ganze Fenster, solange die Seite oben liegt (die Dateien kommen über die Plattform).
  useEffect(() => ablegen({
    nimmt: () => !dialoge.peek().length && seiten.peek().at(-1)?.tag === 'quelle',
    dateien: (s) => { setDrueber(false); void nimm(entry, s); },
    drueber: (ja) => { if (ja) setOffen(true); setDrueber(ja); },
  }), [entry]);
  useDownloadWatch(entry.id, (s) => void nimm(entry, s), liest || !!b || dialoge.value.length > 0);
  const wartet = downloadWatch.value?.entry === entry.id;
  const feld = (
    <div ref={feldRef} class={`card quelle-ablage${drueber ? ' drueber' : ''}`}
      onDragOver={(e) => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDrueber(true); }}
      onDragLeave={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) setDrueber(false); }}
      onDrop={(e) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault(); e.stopPropagation(); setDrueber(false);
        sourcesFromCapture(captureDrop(e.dataTransfer)).then((s) => nimm(entry, s), (err) => meldeFehler(`Dateien nicht lesbar: ${fehlerText(err)}`));
      }}>
      <Icon name="file-earmark-arrow-down" class="dim-label fs-1" />
      <span class="title-4">Heruntergeladene Datei</span>
      {wartet ? <span class="d-inline-flex align-items-center gap-2" role="status"><Spinner /> Wartet auf die Datei im Ordner „Downloads“ <Knopf art="flat" onClick={stopWatch}>Nicht mehr warten</Knopf></span> : null}
      <Knopf pill disabled={!!b} busy={liest} onClick={() => void waehlen()}>Datei auswählen …</Knopf>
      <Halt b={b} />
    </div>
  );
  // Die Folgen stehen zuerst; die Anleitung steht in der Hilfe, hier nur die Zeile dorthin.
  if (!folded) {
    return (
      <Group desc={entry.note} ohneListe>
        {feld}
        <div class="list-group boxed mt-2"><Row icon="question-circle" title="So geht’s" chevron onClick={() => zeigeHilfe('entdecken')} /></div>
      </Group>
    );
  }
  return (
    <Group title="Lieder selbst herunterladen">
      <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <span class="row-text"><span class="row-title">So geht’s</span></span>
        <span class="row-suffix"><Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
      </button>
      {offen ? <>{saveSteps(entry, { watch: canWatchDownloads() && !isWholeWork(entry) }).map((st, i) => <Row key={i} prefix={<SchrittNr n={i + 1} />} title={st} />)}<div class="list-group-item p-3">{feld}</div></> : null}
    </Group>
  );
}

/**
 * Der Weg auf die SD-Karte in drei Schritten, oben auf der Seite einer Quelle, die nur über die Webseite des Anbieters lädt
 *. Wo die App keine SD-Karte füllen kann (Handy-Browser), steht er nicht da.
 */
function WegAufDieKarte({ entry }: { entry: IndexEntry }) {
  const p = plat();
  if (!p.capabilities.sd && !p.cardSnapshot) return null;
  // Kommen die Dateien aus dem Fenster von selbst, braucht es keinen Weg.
  if (entry.items.some((it) => deliveryOf(entry, it) === 'direct' || imFenster(entry, it))) return null;
  const [erst, dann] = saveSteps(entry, { watch: false });
  // Schlichte nummerierte Liste, kein Rahmen: nur der letzte Schritt lässt sich anklicken.
  return (
    <Group title="So kommt es auf die SD-Karte" ohneListe>
      <ol class="quelle-weg">
        <li>{erst}</li>
        <li>{dann}</li>
        {/* Geht es gerade nicht (keine SD-Karte), steht der Grund an der Ablage unten. */}
        <li><Knopf pill onClick={() => { if (handOffBlocker.peek()) zurAblage.value++; else void dateiWaehlen(entry); }}>Datei auswählen …</Knopf></li>
      </ol>
    </Group>
  );
}

function QuelleSeite({ id }: { id: string }) {
  const [showAll, setShowAll] = useState(false);
  const [chosen] = useState<Gewaehlt>(() => {
    const fo = focusItem.peek();
    if (fo?.entry !== id) return null;
    focusItem.value = null;
    return fo.keys?.length ? { keys: new Set(fo.keys), story: fo.story, key: fo.key } : { keys: new Set(), key: fo.key };
  });
  useEffect(() => {
    enterSource(id);
    // The logic opens "Titel hinzufügen" after loading only while the family is on this source's page (route, as in
    // entdecken.ts of the GTK app); the page is a layer here, not an address, so it says so itself.
    route.value = { page: 'sources', entry: id };
    // Die Seite beginnt oben, auch mit einer gewählten Folge: erst lesen, worum es geht. Die Folge ist auch nicht eingefärbt.
    return () => {
      const r = route.peek();
      if (r.page === 'sources' && r.entry === id) route.value = { page: 'sources' };
    };
  }, []);
  const ready = currentIndex.value;
  const entry = ready?.index.entries.find((e) => e.id === id);
  const keys = pickedKeys(id);
  const fehlt = ListeFehlt();
  if (fehlt || !ready) return <Page titel="Entdecken">{fehlt}</Page>;
  if (!entry) return <Page titel="Entdecken"><StatusPage title="Diese Quelle gibt es hier nicht mehr"><Knopf art="suggested" pill onClick={() => popZu()}>Zur Übersicht</Knopf></StatusPage></Page>;

  const fitting = entry.items.filter((it) => passt(entry, it));
  const items = directItemsFirst(entry, showAll ? entry.items : fitting);
  const hidden = entry.items.length - fitting.length;
  const box = rightsBox(entry);
  const whole = isWholeWork(entry);
  const dropZone = entry.items.some((it) => deliveryOf(entry, it) === 'browser' && !imFenster(entry, it)) || dropFallback.value.includes(entry.id);
  // Bei einer Ablage steht der Hinweis der Quelle dort (er gehört meist zum Herunterladen).
  const noteInSteps = !!entry.note && dropZone && !whole;
  const report = reportHref(entry);
  const eng = schmal.value;
  return (
    <Page titel={__DESK__ ? entry.title : 'Entdecken'} breit unten={<><AuswahlLeiste entry={entry} /><LaufLeiste hier={id} /></>}>
      {/* Größere, kräftigere graue Zeilen. */}
      <div class="lesbar">
      <div class={`quelle-kopf${eng ? ' eng' : ''}`}>
        <div class="d-flex flex-column gap-1 flex-none">
          <Bild url={entry.cover} px={eng ? 112 : 160} />
          {entry.cover && entry.coverFrom && !eng ? <span class="caption dim-label quelle-bild-quelle">{entry.coverFrom}</span> : null}
        </div>
        <div class="d-flex flex-column gap-1 min-w-0">
          {/* Am Desktop steht der Name schon groß als Überschrift der Seite. */}
          {__DESK__ ? null : <h1 class="title-1 mb-0 text-break">{entry.title}</h1>}
          <div class="d-flex flex-wrap align-items-center gap-1">
            <span class="dim-label">{entry.publisher}</span>
            {entry.pageUrl ? <Knopf art="flat" onClick={() => oeffne(entry.pageUrl)}>Zur Webseite <Icon name="box-arrow-up-right" /></Knopf> : null}
          </div>
          {!eng && (entry.blurb ?? entry.about) ? <p class="mb-0">{entry.blurb ?? entry.about}</p> : null}
          {/* Kein Satz „Empfohlen für …“: das Alter steht schon in der Zeile darunter. */}
          <span class="caption dim-label">{abzeichen(entry)}</span>
        </div>
      </div>
      {eng && (entry.blurb ?? entry.about) ? <p>{entry.blurb ?? entry.about}</p> : null}
      <ListenHinweise ready={ready} teil="oben" />
      {entry.note && !noteInSteps ? <Hinweis>{entry.note}</Hinweis> : null}
      {dropZone && !whole ? <WegAufDieKarte entry={entry} /> : null}
      {hidden > 0 && !showAll ? <Hinweis knopf={<Knopf art="flat" onClick={() => setShowAll(true)}>Alle anzeigen</Knopf>}>{hiddenText(entry, hidden, fitting.length)}</Hinweis> : null}
      {whole ? items.map((it) => <Werk key={it.key} entry={entry} item={it} chosen={chosen} />)
        : items.length ? <TitelListe entry={entry} items={items} perItem={box.perItem} chosen={chosen} keys={keys} /> : null}
      {dropZone ? <Ablage entry={entry} /> : null}
      <div class="mb-3"><ListenHinweise ready={ready} teil="unten" /></div>
      <Group title="Herkunft und Lizenz">
        <Row title={box.sentence} subtitle={checkedLine(entry)} />
        {box.links.map((l) => <Row key={l.href} title={l.label} extern onClick={() => oeffne(l.href)} />)}
        {report ? <Row title="Etwas stimmt nicht? Melden" extern onClick={() => oeffne(report)} /> : null}
      </Group>
      </div>
    </Page>
  );
}

/** Eine Quelle aufmachen, an einer Folge, wenn eine genannt ist (Startkarte). */
export function folgeOeffnen(id: string, key?: string) {
  if (key) focusItem.value = { entry: id, key };
  quelleOeffnen(id);
}

/** Eine Quelle aufmachen (Seite über dem Fenster). */
export function quelleOeffnen(id: string) {
  const offen = seiten.peek().find((s) => s.tag === 'quelle');
  if (offen) popZu();
  if (tab.peek() !== 'entdecken') tab.value = 'entdecken';
  const titel = currentIndex.peek()?.index.entries.find((e) => e.id === id)?.title ?? 'Entdecken';
  // Mit eigener Adresse: Neu laden öffnet den Eintrag wieder.
  push(titel, () => <QuelleSeite key={id} id={id} />, 'quelle', { adresse: `#/entdecken/${encodeURIComponent(id)}` });
}

/** „Welche Folge ist das?“ für gespeicherte Dateien, die die Liste nicht am Namen erkennt (WhichDialog). */
type Unbekannt = { source: ByteSource; facts: { name: string; title?: string; durationSec?: number }; choice: string };
function WelcheFolge({ entry, known, unknown, zu }: { entry: IndexEntry; known: { source: ByteSource; pick?: any }[]; unknown: Unbekannt[]; zu: (r?: { files: { source: ByteSource; pick?: any }[]; mode?: CardMode }) => void }) {
  const NONE = '-';
  const options = savedChoices(entry);
  const anyway = canAddUnmatched(entry);
  const severalWorks = isWholeWork(entry) && entry.items.length > 1;
  const [choices, setChoices] = useState(unknown.map((u) => u.choice));
  const [mode, setMode] = useState<CardMode | null>(null);
  const chosenFiles: { source: ByteSource; pick?: any }[] = unknown.flatMap((u, i): { source: ByteSource; pick?: any }[] => {
    const o = options.find((x) => x.value === choices[i]);
    if (o) return [{ source: u.source, pick: pickOfChoice(o, u.source) }];
    return choices[i] === NONE && anyway ? [{ source: u.source }] : [];
  });
  const nothing = !anyway && !known.length && choices.every((c) => c === NONE);
  const picked = [...known, ...chosenFiles].flatMap((x) => (x.pick ? [x.pick.item as IndexItem] : []));
  const several = !isWholeWork(entry) && new Set(picked.map((it) => it.key)).size > 1;
  const cardMode = mode ?? defaultCardMode([...new Set(picked)]);
  const ok = nothing || (choices.every(Boolean) && known.length + chosenFiles.length > 0);
  return (
    <Dialog titel={whichQuestion(entry, unknown.length)} zu={() => zu()} groesse="lg"
      footer={<>{!nothing ? <Knopf onClick={() => zu()}>Abbrechen</Knopf> : null}<Knopf art="suggested" disabled={!ok} onClick={() => (nothing ? zu() : zu({ files: [...known, ...chosenFiles], mode: several ? cardMode : undefined }))}>{nothing ? 'Schließen' : 'Hinzufügen'}</Knopf></>}>
      <p class="dim-label">{whichText(entry, { files: unknown.length, known: known.length, guessed: unknown.filter((u) => u.choice).length })}</p>
      <div class="list-group boxed mb-3">
        {unknown.map((u, i) => {
          const length = lengthLabel(u.facts.durationSec);
          return (
            <div key={i} class="list-group-item row-item flex-wrap">
              <span class="row-text"><span class="row-title text-break">„{u.source.name}“{length ? ` · ${length}` : ''}</span></span>
              <select class="form-select" aria-label={`Welche Folge ist „${u.source.name}“?`} value={choices[i]} onChange={(e) => { const c = [...choices]; c[i] = e.currentTarget.value; setChoices(c); }}>
                <option value="">Bitte auswählen</option>
                {options.map((o) => <option key={o.value} value={o.value}>{[severalWorks ? `${o.item.title}: ${o.title}` : o.title, lengthLabel(o.durationSec)].filter(Boolean).join(' · ')}</option>)}
                <option value={NONE}>{noneLabel(entry)}</option>
              </select>
            </div>
          );
        })}
      </div>
      {nothing ? <Callout>{nothingToAddText(entry)}</Callout> : null}
      {several && !nothing ? (
        <div class="d-flex flex-column gap-2">
          <Wahl label="Karten" wert={cardMode} optionen={[{ value: 'all', label: 'Eine Karte für alle' }, { value: 'each', label: eachLabel(entry) }]} onWahl={(m: CardMode) => setMode(m)} />
          {cardMode === 'each' && sharedStories([...new Set(picked)]).length ? <span class="caption dim-label">{STORY_NOTE}</span> : null}
        </div>
      ) : null}
    </Dialog>
  );
}

// Teile, die erst bei Bedarf laden (über zeige* in fenster.tsx), melden ihre Foto-Modi erst beim Laden an:
// entdecken.tsx lädt mit der App und sagt foto.ts, wie es sie holt.
fotoLader(() => import('./einstellungen'));
fotoLader(() => import('./ueber'));
fotoLader(() => import('./hilfe'));
fotoLader(() => import('./karte'));

// Foto-Modi: nach app.tsx anmelden (dort steht ein einfaches „entdecken“), darum erst nach dem Laden aller Module.
queueMicrotask(() => fotoModus('entdecken', async (a) => {
  tab.value = 'entdecken';
  if (a.startsWith('suche=')) searchText.value = decodeURIComponent(a.slice(6));
  if (a.startsWith('quelle')) {
    ensureIndex();
    for (let i = 0; i < 100 && !currentIndex.peek(); i++) await new Promise((r) => setTimeout(r, 100));
    const ix = currentIndex.peek()?.index;
    const id = a.includes('=') ? a.slice(a.indexOf('=') + 1) : undefined;
    const direkt = (x: IndexEntry) => x.items.some((it) => deliveryOf(x, it) === 'direct');
    const e = id ? ix?.entries.find((x) => x.id === id) : ix?.entries.find((x) => (a === 'quelle-ablage' ? x.items.some((it) => deliveryOf(x, it) === 'browser') : a === 'quelle-album' ? isWholeWork(x) : direkt(x) && !isWholeWork(x) && x.items.length > 3)) ?? (a === 'quelle' ? ix?.entries.find((x) => x.items.length > 3) : undefined);
    if (e) quelleOeffnen(e.id);
    else console.error(`Foto-Modus entdecken:${a}: keine passende Quelle`, ix?.entries.map((x) => `${x.id} ${isWholeWork(x) ? 'werk' : ''} ${direkt(x) ? 'direkt' : ''}`).join(', '));
  }
}));
