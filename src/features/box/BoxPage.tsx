import { signal } from '@preact/signals';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { ArchiveRestore, Copy, FolderSearch, Hammer, HardDrive, ListOrdered, RefreshCw, ShieldCheck } from 'lucide-preact';
import { Lupe, Mehr, Stift } from '../../ui/icons';
import { buildShelf } from '../../core/tonuino/catalog';
import { Button, Callout, EmptyState, IconButton, Progress } from '../../ui/components/controls';
import { MenuButton } from '../../ui/components/Menu';
import { OhneSdArt, SdCardArt, WelcomeBoxArt } from '../../ui/components/Art';
import { toastError } from '../../ui/components/Toast';
import { navigate } from '../../app/router';
import { cardIntoDevice } from '../../app/device';
import { writeGuard } from '../../app/writeguard';
import { ExternalLink, FORUM_URL } from '../help/ExternalLink';
import { card, chooseOtherCard, isBuiltInDrive, looksLikeCard, needsPermission, openVolume, platform, profile, rescan, setCover, settings, shelfOpen, shownMemory, startingUp, updateCatalog, volumes } from '../../app/state';
import { formatBytes, plural } from '../../app/format';
import { canChangeCard, cardNote, chooseCardFolder, packageState, plan, snapshotOfCard } from '../../app/pending';
import { routeToHash } from '../../app/router';
import { useCardDrop } from '../../ui/useCardDrop';
import { CardNoteCallout, CardReader, UPLOAD_HINT } from './CardReader';
import { openPackageDialog } from './PackageDialog';
import { openCopyToCardDialog, openRebuildDialog } from './openDialogs';
import { useWaitingGate } from './PackageWaitingGate';
import { PendingChanges } from './PendingChanges';
import { LOOKS_EMPTY_TEXT, rereadText, timeOfDay } from './packageTexts';
import { HealthDialog } from './HealthDialog';
import { ContentListDialog } from './ContentListDialog';
import { fixableLine, WriteAccessNotice, WriteFixButton } from './WriteAccessNotice';
import { installSounds, SoundsDialog, type SoundsProgress } from './SoundsDialog';
import { discoverFolder, unknownFolders, type Discovered } from './discover';
import { FolderShelf } from './ShelfViews';
import { Dialog } from '../../ui/components/Dialog';
import { Field } from '../../ui/components/controls';
import { type HealthReport, type Issue } from '../../core/tonuino/health';
import { eject } from '../../app/Kopf';
import { Fach } from './Fach';
import { setShelfView, shelfView } from './shelfView';
import { MAX_FOLDER, MAX_TRACKS } from '../../core/tonuino/sd';
import { RememberedBoxes, RememberedShelf, RememberOffer } from './Remembered';
import { PhoneWelcome } from './PhoneWelcome';
import { PHONE_QUERY, useMedia } from '../../ui/useMedia';

/** Something is being written right now; a selection waiting under "Hinzufügen" is no write and does not count. */
const writingToCard = () => writeGuard.running.value.some((k) => k !== 'selection');

/**
 * "Eigene Ansagen?" on a new card goes on with the dialog of the
 * announcements. By then the card has its catalog and the page shows the
 * shelf, so the dialog lives here.
 */
const setupSounds = signal<string | null>(null);

/**
 * "Karte einrichten" downloads and writes the announcements right away:
 * the click on it was the yes (audit 0.4 #2), the text above the button says
 * so. While it runs, the shelf shows a quiet line with the progress in place
 * of the red box of the health check, which would only say they are missing.
 */
const setupRun = signal<{ volume: string; phase: SoundsProgress | { kind: 'error'; message: string } } | null>(null);

async function runSetupSounds(volume: string) {
  setupRun.value = { volume, phase: { kind: 'download', received: 0 } };
  try {
    await installSounds(false, (phase) => (setupRun.value = { volume, phase }));
    setupRun.value = null;
  } catch (e) {
    setupRun.value = { volume, phase: { kind: 'error', message: e instanceof Error ? e.message : String(e) } };
  }
}

export function BoxPage() {
  const s = card.value;
  return (
    <>
      <BoxView />
      {s?.status === 'ready' && setupSounds.value === s.volume.id ? <SoundsDialog onClose={() => (setupSounds.value = null)} /> : null}
    </>
  );
}

function BoxView() {
  const p = platform.value;
  const s = card.value;
  if (!p) return null;
  // Without the card, a box remembered on this device (Remembered.tsx) when one was opened.
  if (!s && shownMemory.value) return <RememberedShelf />;
  if (!p.capabilities.sd && !p.capabilities.sdPackage) return <NoSdSupport />;
  // Right after the start the app may still find the card: no "Steck die SD-Karte …" for a blink.
  if (!s) return startingUp.value ? <Calm /> : p.capabilities.sd ? <Welcome /> : <PackageWelcome />;
  if (s.status === 'scanning') return <Scanning />;
  if (s.status === 'error') return <CardError message={s.error ?? ''} />;
  if (s.scan?.kind === 'empty') return <SetupCard empty />;
  if (s.scan?.kind === 'foreign' && !s.catalogOnCard) return <SetupCard empty={false} />;
  return <Shelf />;
}

function NoSdSupport() {
  // A phone or tablet: the browser is not the problem, the device is.
  const handheld = !!platform.value?.handheld;
  return (
    <div class="page narrow">
      <EmptyState
        art={<SdCardArt />}
        title={handheld ? 'Im Browser am Handy geht die SD-Karte nicht' : 'Dieser Browser kann keine SD-Karte lesen'}
        actions={
          <Button variant="primary" onClick={() => navigate({ page: 'help', topic: 'browser' })}>
            Welche Möglichkeiten habe ich?
          </Button>
        }
      >
        {handheld
          ? 'Nimm am Computer Firefox, Chrome, Edge oder Safari. Am Android-Handy geht es mit der Android-App und einem SD-Kartenleser.'
          : 'Nimm am Computer Firefox, Chrome, Edge oder Safari. Mit der Desktop-App für Windows und Linux geht es auch.'}
      </EmptyState>
      <RememberedBoxes />
      <FeatureGrid />
    </div>
  );
}

/**
 * Firefox and Safari: the app reads the card once and brings what is new
 * to it as a Paket. The whole welcome box takes a dropped card.
 */
function PackageWelcome() {
  const drop = useCardDrop('card');
  // Said before the button, so nobody finds out about the longer way only after it (audit 0.4 #30).
  // There is no desktop app for the Mac: there Chrome or Edge write to the card directly.
  const mac = platform.value?.os === 'macos';
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const browser = /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) && !/Chrom(e|ium)\//.test(ua) ? 'Safari' : 'diesem Browser';
  return (
    <div class="page">
      <CardNoteCallout />
      <section class={`hero card-drop ${drop.over ? 'over' : ''}`} {...drop.handlers}>
        <div class="stack loose">
          <div class="stack">
            <h1>
              Stecke die <span class="nowrap">SD-Karte</span> deiner Box in den Computer.
            </h1>
            <p>Dann lese ich die Karte ein. Alles Neue pack ich in ein Paket, das du danach mit ein paar Klicks auf die Karte entpackst.</p>
            <p class="package-way">
              {mac ? `Am Mac geht's am einfachsten mit Chrome oder Edge. Mit ${browser} geht es auch, über ein Paket.` : `Mit der Desktop-App oder Chrome geht alles direkt. Mit ${browser} geht es über ein Paket.`}{' '}
              <a href={routeToHash({ page: 'help', topic: 'browser' })}>Mehr dazu</a>
            </p>
          </div>
          <CardReader purpose="card" over={drop.over} />
          <p class="small muted">{UPLOAD_HINT}</p>
          <a class="small" href={routeToHash({ page: 'workshop', tool: 'paket' })}>
            Du hast ein Paket bekommen?
          </a>
        </div>
        <div class="hero-art">
          <WelcomeBoxArt />
        </div>
      </section>
      <RememberedBoxes />
    </div>
  );
}

function Welcome() {
  const p = platform.value!;
  const list = volumes.value;
  const narrow = useMedia(PHONE_QUERY);
  const pick = async () => {
    try {
      const v = await p.volumes.pick();
      if (v) await openVolume(v);
    } catch (e) {
      toastError('Die Karte ließ sich nicht öffnen', e);
    }
  };
  // Phones get their own short welcome where the card is picked by hand (PhoneWelcome.tsx).
  if (narrow && !p.capabilities.sdAutoDetect) return <PhoneWelcome onPick={pick} />;
  // 07-entwuerfe 01-ohne-karte: one sentence and one button; how it works is folded away.
  return (
    <div class="page ohne-sd">
      <section class="hero">
        <div class="stack loose">
          <div class="stack">
            <h1>
              Stecke die <span class="nowrap">SD-Karte</span> deiner Box {cardIntoDevice()}.
            </h1>
          </div>
          <div class="row wrap">
            {p.capabilities.sdAutoDetect ? (
              <span class="row soft">
                <span class="spinner" /> Warte auf die SD-Karte …
              </span>
            ) : (
              <Button variant="primary" size="lg" onClick={pick}>
                SD-Karte öffnen
              </Button>
            )}
            {needsPermission.value ? (
              <Button size="lg" icon={ShieldCheck} onClick={() => p.volumes.requestPermission?.()}>
                Zugriff erlauben
              </Button>
            ) : null}
            {p.capabilities.sdAutoDetect ? (
              <Button size="lg" variant="ghost" icon={FolderSearch} onClick={pick}>
                Ordner selbst wählen
              </Button>
            ) : null}
          </div>
          {p.capabilities.sdAutoDetect && list.length ? (
            <div class="stack tight">
              <span class="section-title">Welches Laufwerk ist die SD-Karte?</span>
              <div class="row wrap">
                {list.map((v) => (
                  <Button icon={HardDrive} onClick={() => openVolume(v)}>
                    {isBuiltInDrive(v) ? `${v.label} (fest eingebaut)` : !looksLikeCard(v) ? `${v.label} (wohl keine SD-Karte)` : v.label}
                  </Button>
                ))}
              </div>
              {list.some(isBuiltInDrive) || list.some((v) => !looksLikeCard(v)) ? (
                <p class="small muted">Fest eingebaute Laufwerke und große Festplatten öffne ich nicht von selbst. Wähle so eins nur, wenn es wirklich die SD-Karte ist.</p>
              ) : null}
            </div>
          ) : null}
          <a class="ohne-sd-link" href={routeToHash({ page: 'sticker' })}>
            Ohne SD-Karte Sticker drucken
          </a>
        </div>
        <div class="hero-art">
          <OhneSdArt />
        </div>
      </section>
      <RememberedBoxes />
    </div>
  );
}

/**
 * A thank-you to the people the box comes from. The four tiles that repeated
 * the header (Musik, Sticker, Karte, Werkstatt) are gone (Prüfrunde 1 Aussehen 7).
 */
function FeatureGrid() {
  return (
    <p class="community-line small muted">
      Gemacht für alle, die TonUINO-Boxen bauen, unabhängig und kostenlos. Danke an Thorsten Voß und alle im <ExternalLink href={FORUM_URL}>TonUINO-Forum</ExternalLink>.
    </p>
  );
}

/** An empty page while the app finds its feet, so nothing shows that is gone again a moment later. */
function Calm() {
  return <div class="page" aria-busy="true" />;
}

/** A card that reads quickly goes straight to the shelf; only a slower one shows its progress. */
const SCANNING_SHOWS_AFTER_MS = 400;

function Scanning() {
  const s = card.value!;
  const p = s.progress;
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setShown(true), SCANNING_SHOWS_AFTER_MS);
    return () => clearTimeout(t);
  }, []);
  if (!shown) return <Calm />;
  return (
    <div class="page narrow">
      <EmptyState art={<SdCardArt size={120} />} title="Lese die SD-Karte …">
        {p ? `${p.done} von ${p.total} Ordnern` : 'Einen Moment.'}
      </EmptyState>
      <div style={{ maxWidth: 360, margin: '0 auto', width: '100%' }}>
        <Progress value={p?.done ?? 0} max={p?.total ?? 1} indeterminate={!p} />
      </div>
    </div>
  );
}

function CardError({ message }: { message: string }) {
  const s = card.value!;
  const snapshot = s.volume.access === 'snapshot';
  return (
    <div class="page narrow">
      <CardNoteCallout />
      <EmptyState
        art={<SdCardArt size={120} />}
        title="Die SD-Karte ließ sich nicht lesen"
        actions={
          snapshot ? (
            <Button variant="primary" icon={RefreshCw} onClick={() => chooseCardFolder('card')}>
              Neu einlesen
            </Button>
          ) : (
            <Button variant="primary" icon={RefreshCw} onClick={() => openVolume(s.volume)}>
              Noch einmal versuchen
            </Button>
          )
        }
      >
        {message}
      </EmptyState>
    </div>
  );
}

/** First contact with an empty card or a card with other content. */
function SetupCard({ empty }: { empty: boolean }) {
  const s = card.value!;
  const [name, setName] = useState(s.catalog?.name ?? 'Meine TonUINO-Box');
  const [busy, setBusy] = useState(false);
  const snapshot = s.volume.access === 'snapshot';
  const { guard, gate } = useWaitingGate();
  const start = async (sounds: 'now' | 'ask' | 'none') => {
    setBusy(true);
    try {
      await updateCatalog((c) => {
        c.name = name.trim() || 'Meine TonUINO-Box';
        c.profile = settings.value.profile;
      });
      // TonUINO 2.1 needs its own announcements as a ZIP, and a Paket that waits for the card takes none:
      // there the dialog says what to do. Otherwise the click was the yes, no second question.
      const now = sounds === 'now' && profile.value !== 'classic21' && canChangeCard();
      if (now) setupRun.value = { volume: s.volume.id, phase: { kind: 'download', received: 0 } };
      await rescan();
      if (now) void runSetupSounds(s.volume.id);
      else if (sounds !== 'none') setupSounds.value = s.volume.id;
    } catch (e) {
      toastError('Die Karte ließ sich nicht einrichten', e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="page narrow">
      <EmptyState art={<SdCardArt size={130} />} title={empty ? 'Eine leere Karte. Richten wir sie ein!' : 'Auf dieser Karte liegen andere Dateien'}>
        {empty
          ? snapshot
            ? 'Gib der Box einen Namen. Danach lege ich die Systemansagen ins Paket für die Karte, damit die Box mit dir sprechen kann.'
            : 'Gib der Box einen Namen. Danach lade ich die Systemansagen herunter (etwa 20 MB) und spiele sie auf, damit die Box mit dir sprechen kann.'
          : 'Ich hab keine TonUINO-Ordner gefunden, aber andere Dateien. Nimm für die Box am besten eine leere Karte, fremde Ordner können den MP3-Player durcheinanderbringen.'}
      </EmptyState>
      {snapshot && cardNote.value?.kind === 'looks-empty' ? (
        <Callout tone="warning">
          <div class="row wrap card-note">
            <span class="grow">{LOOKS_EMPTY_TEXT}</span>
            <Button size="sm" icon={RefreshCw} onClick={() => chooseCardFolder('card')}>
              Noch einmal einlesen
            </Button>
          </div>
        </Callout>
      ) : (
        <CardNoteCallout />
      )}
      <WriteAccessNotice />
      <div class="card pad stack" style={{ maxWidth: 520, margin: '0 auto', width: '100%' }}>
        <Field label="Name der Box" id="boxname">
          <input id="boxname" class="input big" value={name} onInput={(e) => setName(e.currentTarget.value)} placeholder="z. B. Emmas TonUINO" />
        </Field>
        <div class="row wrap">
          <Button variant="primary" size="lg" icon={Hammer} loading={busy} onClick={guard(() => start('now'))}>
            {empty ? 'Karte einrichten' : 'Trotzdem einrichten'}
          </Button>
          <Button size="lg" variant="ghost" onClick={guard(() => start('none'))} disabled={busy}>
            Ohne Ansagen
          </Button>
        </div>
        {/* Own announcements as a ZIP, and which versions they fit, wait behind this link. */}
        <p class="small">
          <button type="button" class="link-button" disabled={busy} onClick={guard(() => start('ask'))}>
            Eigene Ansagen?
          </button>
        </p>
      </div>
      {/* The way out after picking the wrong drive or folder. */}
      <p class="small" style={{ textAlign: 'center' }}>
        <span class="muted">Falsche Karte erwischt?</span>{' '}
        <button type="button" class="link-button" disabled={busy || writingToCard()} onClick={() => (snapshot ? chooseCardFolder('card') : void chooseOtherCard())}>
          Andere Karte wählen
        </button>
      </p>
      {empty && !snapshot ? (
        <p class="rebuild-entry small" style={{ textAlign: 'center' }}>
          <span class="muted">Hast du eine Sicherung dieser Box?</span>{' '}
          <button type="button" class="link-button" onClick={() => openRebuildDialog('restore')}>
            Sicherung zurückspielen …
          </button>
        </p>
      ) : null}
      {gate}
    </div>
  );
}

/** The announcements of a new card on their way, in place of the health check; or what went wrong. */
function SetupSoundsLine() {
  const run = setupRun.value!;
  const ph = run.phase;
  if (ph.kind === 'error') {
    return (
      <Callout tone="danger">
        <div class="stack tight">
          <span>Die Systemansagen sind nicht auf die Karte gekommen. {fixableLine(ph.message)}</span>
          <WriteFixButton error={ph.message} onFixed={() => void runSetupSounds(run.volume)} />
          <div class="row wrap">
            <Button size="sm" onClick={() => void runSetupSounds(run.volume)}>
              Noch einmal versuchen
            </Button>
            <button
              type="button"
              class="link-button"
              onClick={() => {
                setupRun.value = null;
                setupSounds.value = run.volume;
              }}
            >
              Eigene Ansagen?
            </button>
            <button type="button" class="link-button" onClick={() => (setupRun.value = null)}>
              Später
            </button>
          </div>
        </div>
      </Callout>
    );
  }
  const packaged = card.value?.volume.access === 'snapshot';
  return (
    <div class="setup-sounds stack tight" role="status">
      <p class="small soft">
        {ph.kind === 'download'
          ? `Ich hole die Systemansagen, damit die Box mit dir sprechen kann … ${formatBytes(ph.received)}${ph.total ? ` von ${formatBytes(ph.total)}` : ''}`
          : packaged
            ? `Ich lege Ansage ${ph.done} von ${ph.total} ins Paket …`
            : `Ich schreibe Ansage ${ph.done} von ${ph.total} auf die Karte. Ziehe sie bis dahin nicht heraus.`}
      </p>
      <Progress value={ph.kind === 'download' ? ph.received : ph.done} max={ph.kind === 'download' ? (ph.total ?? 1) : ph.total} indeterminate={ph.kind === 'download' && !ph.total} />
    </div>
  );
}

/**
 * What is surely broken on the card, one line per thing (prototype of the 7
 * agents, Frank 5.11.2026: „Meldungen müssen relevant sein“): a missing title,
 * a half copied one, a card the box cannot read. Nothing about cards not
 * yet set up or stickers not yet printed: the app cannot know about other
 * tools. The announcements are no line either: they come with the next copy.
 */
export interface Todo {
  key: string;
  folder?: number;
  /** e.g. "Titel 4 fehlt", "nur halb drauf". */
  what: string;
  issue: Issue;
}

/** "Titel 4 fehlt", "Titel 4 und 7 fehlen", from the numbers in the issue's text. */
function missingWords(detail: string): string {
  const m = detail.match(/Titel ([\d, …]+)\./);
  const nums = (m?.[1] ?? '').split(/,\s*/).map((n) => parseInt(n, 10)).filter((n) => n > 0);
  if (!nums.length) return 'Titel fehlen';
  if (nums.length === 1) return `Titel ${nums[0]} fehlt`;
  if (nums.length === 2) return `Titel ${nums[0]} und ${nums[1]} fehlen`;
  return `${nums.length} Titel fehlen`;
}

export function todosOf(report: HealthReport | undefined): Todo[] {
  if (!report) return [];
  const out: Todo[] = [];
  for (const i of report.issues) {
    if (i.severity !== 'error') continue;
    if (i.id.startsWith('system-') || i.fix?.kind === 'install-system-sounds') continue;
    const kind = i.id.split(':')[0];
    const what =
      kind === 'gap'
        ? missingWords(i.detail)
        : kind === 'unfinished-tracks' || kind === 'empty-tracks'
          ? 'nur halb drauf'
          : kind === 'dup'
            ? 'zwei Titel mit derselben Nummer'
            : kind === 'unnumbered'
              ? 'Titel ohne Nummer'
              : kind === 'digits'
                ? 'Titel mit falschem Namen'
                : kind === 'too-many'
                  ? `mehr als ${MAX_TRACKS} Titel`
                  : i.folder !== undefined
                    ? i.title.replace(/^[^:]*:\s*/, '')
                    : i.title;
    out.push({ key: i.id, folder: i.folder, what, issue: i });
  }
  return out;
}

/** Folders copied with other programs get their names and covers from their files, by themselves (no banner). */
function useQuietDiscover(numbers: number[]) {
  const s = card.value;
  const key = `${s?.volume.id}:${numbers.join(',')}`;
  useEffect(() => {
    // Straight on the card only: on a card read in as a Paket it would make changes wait that nobody asked for.
    if (!s || !s.scan || !numbers.length || snapshotOfCard.value || !canChangeCard() || writingToCard()) return;
    let stop = false;
    void (async () => {
      const found: Discovered[] = [];
      for (const n of numbers) {
        if (stop) return;
        const d = await discoverFolder(s.volume.root, s.scan!, n).catch(() => null);
        if (d) found.push(d);
      }
      if (stop || !found.length) return;
      try {
        await updateCatalog(
          (c) => {
            for (const d of found) c.folders[String(d.folder).padStart(2, '0')] = d.entry;
          },
          { touchFolders: found.map((d) => d.folder) },
        );
        for (const d of found) if (d.cover) await setCover(d.folder, d.cover.data, d.cover.mimeType, 'Datei');
      } catch {
        // Quietly: the folders keep their numbers, a title can be typed on the folder's page.
      }
    })();
    return () => {
      stop = true;
    };
  }, [key]);
}

/** „Titel 4 fehlt“: the word that says what is wrong in red (prototype). */
function ZutunWas({ what }: { what: string }) {
  const m = /^(.*?)\s(fehlt|fehlen)$/.exec(what);
  return m ? (
    <>
      {m[1]} <span class="rot">{m[2]}</span>
    </>
  ) : (
    <>{what}</>
  );
}

function Shelf() {
  const s = card.value!;
  const scan = s.scan!;
  const [health, setHealth] = useState<Issue | 'all' | null>(null);
  const [query, setQuery] = useState('');
  const [rename, setRename] = useState(false);
  const shelf = useMemo(() => buildShelf(scan, s.catalog ?? null), [scan, s.catalog]);
  const unknown = useMemo(() => unknownFolders(scan, s.catalog ?? null), [scan, s.catalog]);
  useQuietDiscover(unknown);
  const filtered = query ? shelf.filter((i) => `${i.name} ${i.title} ${i.entry?.artist ?? ''}`.toLowerCase().includes(query.toLowerCase())) : shelf;
  const snapshot = snapshotOfCard.value;
  const pkg = packageState.value;
  const [reread, setReread] = useState(false);
  const [contents, setContents] = useState(false);
  // A click on a sticker opens it in the Fach on the right, in place of „Noch zu tun“.
  // Kept in a signal: „Karte einrichten“ shows its folder here, behind its window.
  const open = shelfOpen.value;
  const setOpen = (n: number | null) => (shelfOpen.value = n);
  const [sheet, setSheet] = useState(false);
  const wide = useMedia('(min-width: 1440px)');
  const phoneNow = useMedia(PHONE_QUERY);
  const todos = todosOf(s.report);
  const openItem = open !== null ? shelf.find((i) => i.number === open) ?? null : null;
  const waiting = !!snapshot && !!plan.value && pkg.kind !== 'clean';
  const readAgain = () => {
    if (pkg.kind === 'pending') setReread(true);
    else chooseCardFolder('card');
  };
  const many = shelf.length >= 30;
  const free = MAX_FOLDER - shelf.filter((i) => i.state !== 'missing').length;
  const name = s.catalog?.name ?? s.volume.label;
  const fixTodo = (t: Todo) => {
    setSheet(false);
    if (t.folder !== undefined && shelf.some((i) => i.number === t.folder)) setOpen(t.folder);
    else setHealth(t.issue.fix ? t.issue : 'all');
  };

  // The „…“ beside the name: the seldom things for the whole card.
  const more = (
    <MenuButton
      trigger={(openMenu) => <IconButton label="Mehr für die Karte" icon={Mehr} class="page-more" onClick={openMenu} />}
      items={[
        { label: 'Namen ändern …', icon: Stift, onSelect: () => setRename(true) },
        ...(snapshot
          ? [{ label: 'Neu einlesen', icon: RefreshCw, onSelect: readAgain }]
          : [
              { label: 'Karte neu aufbauen …', icon: Hammer, onSelect: () => openRebuildDialog('rebuild'), separatorBefore: true },
              { label: 'Auf eine neue Karte umziehen …', icon: ArchiveRestore, onSelect: () => openRebuildDialog('move') },
              { label: 'Auf eine andere SD-Karte kopieren …', icon: Copy, onSelect: openCopyToCardDialog },
              ...(!writingToCard() ? [{ label: 'Andere SD-Karte wählen', icon: HardDrive, onSelect: () => void chooseOtherCard() }] : []),
            ]),
        ...(scan.folders.length ? [{ label: 'Inhaltsliste drucken …', icon: ListOrdered, onSelect: () => setContents(true), separatorBefore: true }] : []),
        { label: 'Karte prüfen …', icon: ShieldCheck, onSelect: () => setHealth('all') },
      ]}
    />
  );

  const todoList = (
    <ul class="zutun-liste">
      {todos.map((t) => {
        const item = t.folder !== undefined ? shelf.find((i) => i.number === t.folder) : undefined;
        return (
          <li key={t.key}>
            <button type="button" class="zutun-zeile" onClick={() => fixTodo(t)}>
              {item ? (
                <>
                  <span class="nr">{item.name}</span> <span class="zutun-name">{item.title}</span> · <ZutunWas what={t.what} />
                </>
              ) : (
                <ZutunWas what={t.what} />
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );

  // From 1440 px the Fach is a column on the right (the sticker clicked, else „Noch zu tun“); narrower,
  // it comes over the page from the right (a phone: from below), the page a little darker (prototype).
  const fach = openItem ? (
    <Fach item={openItem} blatt={!wide} todos={todos.filter((t) => t.folder === openItem.number)} onFix={(t) => setHealth(t.issue.fix ? t.issue : 'all')} onClose={() => setOpen(null)} />
  ) : todos.length && (wide || sheet) ? (
    <aside class={`fach zutun ${wide ? '' : 'fach-blatt'}`} aria-labelledby="zutun-h">
      {wide ? null : (
        <div class="fach-oben">
          <button type="button" class="link-button" onClick={() => setSheet(false)}>
            Schließen
          </button>
        </div>
      )}
      <h2 id="zutun-h">Noch zu tun</h2>
      {todoList}
    </aside>
  ) : null;
  const blatt = !!fach && !wide;

  return (
    <div class={`page box-page proto-box ${fach && wide ? 'mit-fach' : ''}`}>
      <div class="box-tisch">
        <header class="box-kopf page-header">
          <div class="box-titel">
            <div class="box-name">
              <h1 class="user-name">{name}</h1>
              {more}
            </div>
            <p class="box-zahl">
              {plural(shelf.filter((i) => i.state !== 'missing').length, 'Sache', 'Sachen')} drauf
              {free <= 10 ? (free ? ` · noch ${free} Ordner frei` : ' · kein Ordner mehr frei') : ''}
              {/* A card read in as a Paket: when, as that is what the app knows of it. */}
              {snapshot ? ` · eingelesen um ${timeOfDay(snapshot.takenAt)}` : ''}
            </p>
            <p class="box-links">
              {snapshot ? (
                <button type="button" class="link-button" onClick={() => openPackageDialog()}>
                  Paket
                </button>
              ) : s.volume.canEject ? (
                <button type="button" class="link-button" disabled={writingToCard()} onClick={() => void eject()}>
                  SD-Karte auswerfen
                </button>
              ) : null}
            </p>
            {/* On a phone the main button stands at the foot: „noch zu tun“ goes under the name (prototype). */}
            {todos.length && phoneNow ? (
              <button type="button" class="link-button zutun-kurz" onClick={() => setSheet(true)}>
                {todos.length} noch zu tun
              </button>
            ) : null}
          </div>
          <div class="box-actions">
            <Button variant={waiting ? 'default' : 'primary'} onClick={() => navigate({ page: 'musik' })}>
              Titel hinzufügen
            </Button>
            {todos.length && !wide && !phoneNow ? (
              <button type="button" class="link-button zutun-kurz" onClick={() => setSheet(true)}>
                {todos.length} noch zu tun
              </button>
            ) : null}
          </div>
        </header>

        <div class="box-tools">
          <CardNoteCallout />
          <WriteAccessNotice />
          <PendingChanges />
          {setupRun.value?.volume === s.volume.id ? <SetupSoundsLine /> : null}
          {/* Asked once, after the first copy (the box on this device without the card); open for Frank. */}
          <RememberOffer />
        </div>

        {many ? (
          <div class="box-bar">
            <div class="shelf-tools">
              <div class="input-group">
                <Lupe size={18} />
                <input class="input" type="search" placeholder="Suchen …" aria-label="Suchen" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
              </div>
              <button type="button" class="link-button" onClick={() => setShelfView(shelfView.value === 'liste' ? 'sticker' : 'liste')}>
                {shelfView.value === 'liste' ? 'als Sticker' : 'als Liste'}
              </button>
            </div>
          </div>
        ) : null}

        <section class="box-piece" aria-label="Sticker der Box">
          {shelf.length === 0 ? (
            <div class="box-leer">
              <p>Noch nichts drauf.</p>
            </div>
          ) : query && !filtered.length ? (
            <p class="soft">
              Nichts passt zu „{query}“.{' '}
              <button type="button" class="link-button" onClick={() => setQuery('')}>
                Suche löschen
              </button>
            </p>
          ) : (
            <FolderShelf
              items={filtered}
              view={many && shelfView.value === 'liste' ? 'liste' : 'sticker'}
              chosen={open ?? undefined}
              onOpen={(item) => (item.folder ? setOpen(item.number === open ? null : item.number) : navigate({ page: 'folder', folder: item.number }))}
            />
          )}
        </section>
      </div>
      {blatt ? (
        <button
          type="button"
          class="fach-dimm"
          aria-label="Schließen"
          tabIndex={-1}
          onClick={() => {
            setOpen(null);
            setSheet(false);
          }}
        />
      ) : null}
      {fach}
      {health ? <HealthDialog fix={health === 'all' ? undefined : health} onClose={() => setHealth(null)} /> : null}
      {rename ? <RenameBox onClose={() => setRename(false)} /> : null}
      {reread ? <RereadDialog onClose={() => setReread(false)} /> : null}
      {contents ? <ContentListDialog onClose={() => setContents(false)} /> : null}
    </div>
  );
}

/** Reading the card again drops what waits for it in the app. */
function RereadDialog({ onClose }: { onClose: () => void }) {
  const p = packageState.value;
  const n = plan.value?.count ?? 0;
  return (
    <Dialog
      title="Karte neu einlesen?"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button
            variant="danger"
            onClick={() => {
              onClose();
              chooseCardFolder('card');
            }}
          >
            Neu einlesen
          </Button>
        </>
      }
    >
      <p>
        {rereadText(p.kind === 'pending' ? n : 0)}
      </p>
    </Dialog>
  );
}

function RenameBox({ onClose }: { onClose: () => void }) {
  const s = card.value!;
  const [name, setName] = useState(s.catalog?.name ?? '');
  const save = async () => {
    await updateCatalog((c) => {
      c.name = name.trim() || c.name;
    }).catch((e) => toastError('Speichern hat nicht geklappt', e));
    onClose();
  };
  return (
    <Dialog
      title="Name der Box"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" onClick={save}>
            Speichern
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input class="input big" value={name} onInput={(e) => setName(e.currentTarget.value)} autofocus />
      </form>
    </Dialog>
  );
}

export { useAutoRefresh } from '../../app/autoRefresh';

