// „Karte neu aufbauen“, „Auf eine neue Karte umziehen“ und „Sicherung zurückspielen“ wie aufbauen.ts der Linux-App
//: sichern auf den Computer, formatieren (mit dem Werkzeug des Systems), in der
// Reihenfolge der Box zurückspielen. Im Browser wählt man die Karte selbst (kein Erkennen von Laufwerken).
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { formatBytes, plural } from '../../../src/app/format';
import { isCard } from '../../../src/app/cardkey';
import { card, ejectCard, ejectVolume, healthContext, openCardKey, openVolume, plat, platform, settings, updateCatalog, volumes } from '../../../src/app/state';
import { writeGuard } from '../../../src/app/writeguard';
import { CATALOG_FILE } from '../../../src/core/tonuino/sd';
import { defaultGuideOs, formatStep, type FormatOs } from '../../../src/core/tonuino/guide';
import type { Catalog } from '../../../src/core/tonuino/catalog';
import type { HealthReport } from '../../../src/core/tonuino/health';
import { backupBlocker, bytesOnCard, checkUnfinished, findBackups, leftOut, markRestoreStarted, restoreBackup, restoreOrder, totalBytes, type BackupEntry, type BackupManifest, type CopyProgress } from '../../../src/core/tonuino/rebuild';
import { checkTargetAgain, DOCUMENTS_HINT, FOLDER_NOT_FORMATTED, isFolderCard, neverFormat, PlaceError, prepareBackupPlace, readCardForBackup, runBackup, targetCandidates, tidyAfterRestore, type BackupPlace, type TargetCheck, type TargetMemo } from '../../../src/features/box/rebuildFlow';
import { backupErrorText, canRestoreTo, CARD_UNCHANGED, KEEPS_NUMBERS, MOVE_TEXT, namesText, notInBackupText, restoreErrorText, sizeAndTime, unreadCount, unreadList, unreadText, verdictText, WHY_TEXT, type RebuildStart } from '../../../src/features/box/rebuildTexts';
import type { Dir, Volume } from '../../../src/platform/types';
import { dialog, EbenenKontext, fehlerText, frage, meldung, meldeFehler } from './fenster';
import { fotoModus } from './foto';
import { merkeSicherung } from './gesichert';
import { Callout, Dialog, Icon, Knopf, Progress, Row, Spinner } from './ui';
import './entdecken.css';
import { paket } from './paket';
import { AnhaltenKnopf, stoppe } from './fachdialoge';

/** „backup“: nur sichern: Größe sehen, Ordner wählen, fertig. */
type Start = RebuildStart | 'backup';
const TITEL: Record<Start, string> = { rebuild: 'SD-Karte neu aufbauen', move: 'Auf eine neue SD-Karte umziehen', restore: 'Sicherung zurückspielen', backup: 'SD-Karte sichern' };
const istAbbruch = (e: any) => e?.name === 'AbortError';
type Saved = { place: BackupPlace; manifest: BackupManifest };
const wo = (place: BackupPlace) => (place.dir as Dir & { path?: string }).path ?? (place.name || place.dir.name);

const zahl = (n: number) => n.toLocaleString('de-DE');
/** „3 von 1.493 Dateien fehlen, auch die Namen der Ordner.“ */
const fehltText = (m: BackupManifest) => `${zahl(m.missing ?? 0)} von ${plural(m.planned.files, 'Datei', 'Dateien')} ${m.missing === 1 ? 'fehlt' : 'fehlen'}${m.files.some((x) => x.path === CATALOG_FILE) ? '' : ', auch die Namen'}.`;
/** Was nicht in der Sicherung ist: nicht lesbar auf der SD-Karte, oder das Sichern wurde nicht fertig. */
const luecke = (m: BackupManifest) => (m.unreadable?.length
  ? `${unreadText(m.unreadable)} und ${m.missing === 1 ? 'fehlt' : 'fehlen'} in der Sicherung.${(m.missing ?? 0) > m.unreadable.length ? ` Zusammen fehlen ${zahl(m.missing!)} Dateien.` : ''}`
  : `Diese Sicherung ist nicht vollständig. ${fehltText(m)}`);
const standText = (p: CopyProgress) => (p.waiting ? 'Wartet, bis die SD-Karte fertig beschrieben ist' : `${zahl(p.files)} von ${plural(p.totalFiles, 'Datei', 'Dateien')}${p.unread ? `, ${zahl(p.unread)} nicht lesbar` : ''}`);

const SD_FORMATTER = 'Am gründlichsten: das kostenlose Programm „SD Card Formatter“ der SD Association, dort „Overwrite format“ wählen. Es stellt FAT32 mit 32 KB von selbst ein. Bei SD-Karten über 32 GB wird es exFAT, das liest die Box nicht.';
const SYSTEM_NOTES: Record<FormatOs, string[]> = {
  windows: [],
  macos: ['Der Mac wählt kleinere Zuordnungseinheiten als 32 KB. Das geht auch.'],
  linux: [
    'Bietet „Laufwerke“ an, die alten Daten zu überschreiben („Löschen“): einschalten.',
    '„Laufwerke“ wählt die Größe der Zuordnungseinheit selbst, oft kleiner als 32 KB. Das geht.',
  ],
};
const OS: { os: FormatOs; label: string }[] = [{ os: 'windows', label: 'Windows' }, { os: 'macos', label: 'Mac' }, { os: 'linux', label: 'Linux' }];

/** So formatierst du die Karte: Reiter für den Computer, dann der Schritt mit seinen Warnungen. */
function FormatHilfe({ backupAt, left = [] }: { backupAt: string; left?: string[] }) {
  const erst = defaultGuideOs(platform.peek()?.os ?? 'other');
  const [os, setOs] = useState<FormatOs>(erst === 'chromebook' ? 'windows' : erst);
  const step = formatStep(os, [`Formatieren löscht alles auf der SD-Karte. Die Sicherung liegt in „${backupAt}“.`, ...(left.length ? [notInBackupText(left)] : []), ...SYSTEM_NOTES[os]]);
  return (
    <div class="d-flex flex-column gap-2">
      <div class="btn-group align-self-start" role="tablist" aria-label="Computer">
        {OS.map((t) => <button key={t.os} type="button" role="tab" aria-selected={os === t.os} class={`btn btn-secondary${os === t.os ? ' active' : ''}`} onClick={() => setOs(t.os)}>{t.label}</button>)}
      </div>
      {os !== 'linux' ? <><p class="mb-0">{SD_FORMATTER}</p><p class="dim-label caption mb-0">Ohne das Programm:</p></> : null}
      <p class="mb-0">{step.text.replace(/\*\*/g, '')}</p>
      {step.warnings?.map((w) => <Callout key={w} tone="warning">{w}</Callout>)}
    </div>
  );
}

type Quelle = { volume: Volume; boxName: string; catalogId: string; entries: BackupEntry[]; bytes: number; left: string[]; blocked: boolean };
type Ansicht = 'why' | 'save' | 'saving' | /** was sich nicht lesen ließ, vor dem Formatieren zu bestätigen */ 'luecken' | 'pick-backup' | 'target' | 'restoring' | 'done' | 'gesichert';
type Ziel = { volume: Volume; check?: TargetCheck; error?: string };

function AufbauDialog({ start, zu }: { start: Start; zu: () => void }) {
  const s = card.peek();
  // Die SD-Karte, die gesichert wird; ihre Liste nennt später die Namen dessen, was sich nicht lesen ließ.
  const [key] = useState(() => (start === 'restore' ? undefined : openCardKey()));
  const [namen] = useState(() => s?.catalog ?? null);
  const [view, setView] = useState<Ansicht>(start === 'restore' ? 'pick-backup' : 'why');
  const [quelle, setQuelle] = useState<Quelle | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [fehler, setFehler] = useState<string[] | null>(null);
  const [notiz, setNotiz] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<CopyProgress | null>(null);
  const [gefunden, setGefunden] = useState<{ parent: Dir; list: Awaited<ReturnType<typeof findBackups>> } | null>(null);
  const [ziel, setZiel] = useState<Volume | null>(null);
  const [report, setReport] = useState<HealthReport | null>(null);
  const [zeilen, setZeilen] = useState<Ziel[]>([]);
  const [gewaehlt, setGewaehlt] = useState<Volume[]>([]);
  const ctrl = useRef<AbortController | null>(null);
  const looked = useRef(new Map<string, TargetMemo>());
  const zwingen = useRef(true);
  const laeuft = view === 'saving' || view === 'restoring';
  // Vor der Sicherung braucht der Dialog die SD-Karte: gezogen, geht er zu mit „SD-Karte nicht mehr da.“ (fenster.tsx).
  // Danach nicht mehr, dann wird sie ja mit Absicht formatiert oder getauscht.
  const ebene = useContext(EbenenKontext);
  if (ebene) ebene.karte = start !== 'restore' && (view === 'why' || view === 'save');
  const auto = !!platform.peek()?.capabilities.sdAutoDetect;

  // Die Karte, wie sie jetzt ist, einmal lesen: das kommt in die Sicherung.
  useEffect(() => {
    if (start === 'restore' || !s?.catalog) return;
    Promise.all([readCardForBackup(s.volume.root), start === 'rebuild' && isFolderCard(plat(), s.volume.root)])
      // Ohne Quelle geht es nicht weiter: Formatieren träfe das Laufwerk des Computers.
      .then(([{ scan, entries }, ordner]) => ordner ? setFehler([FOLDER_NOT_FORMATTED]) : setQuelle({ volume: s.volume, boxName: s.catalog?.name ?? s.volume.label, catalogId: s.catalog!.id, entries, bytes: totalBytes(entries), left: leftOut(scan), blocked: backupBlocker(scan) === 'temp' }))
      .catch((e) => setFehler(['SD-Karte nicht lesbar.', fehlerText(e)]));
  }, []);

  // Ziele prüfen, alle paar Sekunden: was gewählt ist, und auf dem Desktop jedes Laufwerk, das auftaucht.
  const suche = useRef(false);
  const warBereit = useRef(true);
  const pruefeZiele = async () => {
    if (suche.current || !saved) return;
    suche.current = true;
    const kandidaten = new Map<string, Volume>();
    if (auto) for (const v of targetCandidates(volumes.peek())) kandidaten.set(v.id, v);
    const open = card.peek()?.volume;
    if (auto && open && open.access !== 'snapshot') kandidaten.set(open.id, open);
    // Im Browser hat eine getauschte Karte einen neuen Eintrag; der von vorher öffnet nichts mehr (cardgate.ts).
    for (const v of gewaehlt) kandidaten.set(v.id, volumes.peek().find((x) => x.id === v.id) ?? v);
    const out: Ziel[] = [];
    const force = zwingen.current; zwingen.current = false;
    for (const v of kandidaten.values()) {
      const neu = !auto && looked.current.get(v.id)?.check.volume !== v;
      try {
        const info = await plat().volumes.info(v).catch(() => v.info);
        const check = await checkTargetAgain(v, saved.manifest, info, looked.current, { force: force || neu });
        // Wo die Sicherung liegt und bei Ordnern auf dem Computer heißt es nie „muss zuerst formatiert werden“.
        const nie = canRestoreTo(check.judgement) ? undefined : await neverFormat(plat(), v.root, saved.place.dir);
        if (!nie) out.push({ volume: v, check });
        else if (gewaehlt.some((x) => x.id === v.id) || v.id !== open?.id) out.push({ volume: v, error: nie });
      }
      catch (e) { if (gewaehlt.some((x) => x.id === v.id)) out.push({ volume: v, error: fehlerText(e) }); }
    }
    suche.current = false;
    // Steckt die richtige SD-Karte wieder, ist der Fehler von vorhin vorbei; einer auf der bereiten bleibt stehen.
    const bereit = out.some((r) => r.check && canRestoreTo(r.check.judgement));
    if (bereit && !warBereit.current) setFehler(null);
    warBereit.current = bereit;
    setZeilen(out);
  };
  useEffect(() => {
    if (view !== 'target') return;
    void pruefeZiele();
    if (!auto && !gewaehlt.length) return;
    const uhr = setInterval(() => void pruefeZiele(), 4000);
    return () => clearInterval(uhr);
  }, [view, saved, gewaehlt, volumes.value]);

  const ordnerWaehlen = async () => {
    if (!quelle) return;
    setFehler(null); setNotiz(null); setBusy(true);
    try {
      const p = plat();
      const parent = await p.pickBackupFolder({ purpose: 'backup' });
      if (!parent) return;
      // Schreibgeschützt: die Sicherung geht trotzdem, nur ohne die Liste mit den Namen.
      if (key && isCard(card.peek(), key) && !card.peek()?.catalogOnCard) await updateCatalog(() => undefined, { key }).catch((e) => console.warn('Sichern ohne Namensliste, die SD-Karte lässt sich nicht beschreiben:', e));
      const fresh = await readCardForBackup(quelle.volume.root);
      const place = await prepareBackupPlace(p, parent, quelle.volume.root, { boxName: quelle.boxName, catalogId: quelle.catalogId, bytes: totalBytes(fresh.entries) });
      const q = { ...quelle, entries: fresh.entries, bytes: totalBytes(fresh.entries), left: leftOut(fresh.scan) };
      setQuelle(q);
      await sichern(q, place, fresh.entries);
    } catch (e) {
      if (!istAbbruch(e)) setFehler(e instanceof PlaceError ? [e.message] : ['Ordner nicht verwendbar.', fehlerText(e)]);
    } finally { setBusy(false); }
  };

  const sichern = async (q: Quelle, place: BackupPlace, entries: BackupEntry[]) => {
    ctrl.current = new AbortController();
    setView('saving'); setProgress(null);
    try {
      const manifest = await runBackup(q.volume.root, place, entries, { boxName: q.boxName, catalogId: q.catalogId, skipUnreadable: true, signal: ctrl.current.signal, onProgress: (p) => setProgress(p) });
      looked.current.clear(); zwingen.current = true;
      void merkeSicherung(q.catalogId, Date.now(), place.parent.name, manifest.missing);
      setSaved({ place, manifest });
      setView(start === 'backup' ? 'gesichert' : manifest.unreadable?.length ? 'luecken' : 'target');
    } catch (e) {
      if (istAbbruch(e)) setNotiz(`Angehalten. ${CARD_UNCHANGED} Mit demselben Ordner geht es dort weiter.`);
      else setFehler(backupErrorText(e));
      // Beim zweiten Lesen angehalten oder gescheitert: die Sicherung von vorher gilt weiter.
      setView(saved ? (start === 'backup' ? 'gesichert' : 'luecken') : 'save');
    } finally { ctrl.current = null; }
  };

  /** Dieselbe Sicherung noch einmal: was schon gut darin liegt, wird nur geprüft, der Rest noch einmal gelesen. */
  const nochmalLesen = async () => {
    if (!quelle || !saved || busy) return;
    setFehler(null); setNotiz(null); setBusy(true);
    try {
      const fresh = await readCardForBackup(quelle.volume.root);
      const q = { ...quelle, entries: fresh.entries, bytes: totalBytes(fresh.entries), left: leftOut(fresh.scan) };
      setQuelle(q);
      await sichern(q, saved.place, fresh.entries);
    } catch (e) { setFehler(['SD-Karte nicht lesbar.', fehlerText(e)]); }
    finally { setBusy(false); }
  };

  const sicherungWaehlen = async () => {
    setFehler(null); setBusy(true);
    try {
      const parent = await plat().pickBackupFolder({ purpose: 'backup' });
      // Ohne Ordnerzugriff (Handy-Browser) kommt keine Auswahl: sagen, statt still nichts zu tun.
      if (!parent) { if (!plat().capabilities.sd) setFehler([plat().handheld ? 'Im Handy-Browser nicht möglich.' : 'Dieser Browser kann keine Ordner öffnen.']); return; }
      const all = await findBackups(parent);
      // Auch unfertige: was darin liegt, lässt sich zurückspielen; wie viel fehlt, steht dabei.
      const list: typeof all = [];
      for (const b of all) {
        const manifest = await checkUnfinished(b.name ? await parent.dir(b.name) : parent, b.manifest);
        if (manifest.files.length) list.push({ ...b, manifest });
      }
      if (!list.length) { setFehler([all.length ? 'Diese Sicherung ist leer.' : 'Keine Sicherung in diesem Ordner.']); return; }
      if (list.length === 1 && !list[0].manifest.missing) await sicherungNehmen(parent, list[0]);
      else setGefunden({ parent, list });
    } catch (e) { if (!istAbbruch(e)) setFehler(['Ordner nicht lesbar.', fehlerText(e)]); }
    finally { setBusy(false); }
  };

  const sicherungNehmen = async (parent: Dir, b: { name: string; manifest: BackupManifest }) => {
    const dir = b.name ? await parent.dir(b.name) : parent;
    zwingen.current = true;
    // Auch eine Sicherung von einem anderen Computer ist jetzt bekannt.
    if (!b.manifest.missing) void merkeSicherung(b.manifest.catalogId, b.manifest.updatedAt, parent.name);
    setSaved({ place: { parent, dir, name: b.name, resumed: false }, manifest: b.manifest });
    setFehler(null); setView('target');
  };

  const karteWaehlen = async () => {
    try { const v = await plat().volumes.pick(); if (v) { zwingen.current = true; setGewaehlt((alle) => [...alle.filter((x) => x.id !== v.id), v]); } }
    catch (e) { if (!istAbbruch(e)) meldeFehler(`SD-Karte lässt sich nicht öffnen: ${fehlerText(e)}`); }
  };

  const zurueckspielen = async (check: TargetCheck) => {
    if (!saved || !check.plan) return;
    // Der Titel in der Abspielleiste kommt vielleicht von dieser SD-Karte.
    stoppe();
    ctrl.current = new AbortController();
    const target = check.volume;
    setFehler(null); setNotiz(null); setZiel(target); setProgress(null); setView('restoring');
    try {
      let manifest = saved.manifest;
      const rep = await writeGuard.during('tracks', async () => {
        manifest = await markRestoreStarted(saved.place.dir, manifest).catch(() => ({ ...manifest, restoreStartedAt: Date.now() }));
        setSaved({ ...saved, manifest });
        manifest = await restoreBackup(saved.place.dir, target.root, manifest, check.plan!.entries, { signal: ctrl.current!.signal, onProgress: (p) => setProgress(p), onLeftOut: (m) => setSaved({ ...saved, manifest: m }) });
        return tidyAfterRestore(target, (cat) => healthContext({ catalog: cat, info: check.info, volume: target }), settings.peek().pureNumbers).catch(() => null);
      });
      await openVolume(target);
      setReport(rep); setView('done');
      // Am Ende ein Ton, auch beim Umziehen und Zurückspielen.
    } catch (e) {
      if (istAbbruch(e)) setNotiz('Angehalten. SD-Karte noch nicht fertig. Mit derselben SD-Karte geht es dort weiter.');
      else setFehler(restoreErrorText(e, { need: check.plan ? bytesOnCard(check.plan.entries) : undefined }));
      setView('target');
    } finally { ctrl.current = null; }
  };

  const fragZu = async () => {
    if (laeuft) return;
    if (!(saved && (view === 'target' || view === 'pick-backup' || view === 'luecken'))) { zu(); return; }
    const schliessen = await frage({
      titel: 'Jetzt aufhören?',
      text: `Die Sicherung bleibt in „${wo(saved.place)}“.\n\nZurückspielen: Werkstatt, „Sichern und umziehen“.`,
      ja: 'Später weitermachen', nein: 'Zurück', art: 'default',
    });
    if (schliessen) zu();
  };

  const loeschen = async () => {
    if (!saved) return;
    const ja = await frage({ titel: 'Sicherung löschen?', text: `Der Ordner „${wo(saved.place)}“ (${formatBytes(saved.manifest.planned.bytes)}) wird gelöscht.\n\nOhne Sicherung lässt sich die SD-Karte nicht mehr so herstellen.`, ja: 'Löschen', nein: 'Behalten', art: 'destructive' });
    if (!ja) return;
    try { await saved.place.parent.remove(saved.place.name, { recursive: true }); meldung('Sicherung gelöscht'); zu(); }
    catch (e) { setFehler(['Sicherung nicht gelöscht.', fehlerText(e)]); }
  };

  const auswerfen = async () => {
    if (!ziel) return;
    try { const n = card.peek()?.volume.id === ziel.id ? await ejectCard() : await ejectVolume(ziel); meldung(`SD-Karte ausgeworfen.${n ? ` ${n}` : ''}`); zu(); }
    catch (e) { setFehler(['Auswerfen nicht möglich.', fehlerText(e)]); }
  };

  // ---- Schritte oben ----
  const schritte = start === 'backup' ? ['Größe', 'Sichern'] : start === 'restore' ? ['Sicherung', 'SD-Karte', 'Zurückspielen'] : ['Warum', 'Sichern', start === 'move' ? 'Neue SD-Karte' : 'Formatieren', 'Zurückspielen'];
  const off = start === 'restore' ? -1 : 0;
  const jetzt = view === 'why' || view === 'pick-backup' ? 0 : view === 'save' || view === 'saving' || view === 'luecken' ? 1 : start === 'backup' ? 2 : view === 'target' ? 2 + off : view === 'restoring' ? 3 + off : 4 + off;
  const Schritte = () => (
    <ol class="aufbau-schritte" aria-label="Schritte">
      {schritte.map((l, n) => (
        <li key={l} aria-current={n === jetzt ? 'step' : undefined} class={n === jetzt ? 'jetzt' : n < jetzt ? 'fertig' : ''}>
          <Icon name={n < jetzt ? 'check-circle-fill' : n === jetzt ? 'circle-fill' : 'circle'} />
          <span>{l}</span>
        </li>
      ))}
    </ol>
  );
  const FehlerUndNotiz = () => <>{notiz ? <Callout>{notiz}</Callout> : null}{fehler ? <Callout tone="danger">{fehler.map((f, i) => <div key={i}>{f}</div>)}</Callout> : null}</>;
  const Fortschritt = ({ titel, warn }: { titel: string; warn: string }) => (
    <div class="d-flex flex-column gap-2">
      <div class="heading">{titel} {progress ? standText(progress) : ''}</div>
      <Progress wert={progress?.total ? progress.done / progress.total : undefined} label={titel} />
      {progress?.current ? <div class="caption dim-label text-truncate">{progress.current}</div> : null}
      <Callout tone="warning">{warn}</Callout>
    </div>
  );

  let inhalt: preact.ComponentChildren = null;
  let links: preact.ComponentChildren = null;
  let rechts: preact.ComponentChildren = null;
  if (view === 'why') {
    inhalt = (
      <>
        {start === 'backup' ? null : <><p>{start === 'move' ? MOVE_TEXT : WHY_TEXT}</p><p>{KEEPS_NUMBERS}</p></>}
        {quelle ? (
          <div class="mb-3">
            <div class="title-4">{sizeAndTime(quelle.bytes, start === 'backup')}</div>
            <div class="caption dim-label">{start === 'backup' ? '' : 'Sichern und Zurückspielen zusammen, dazu kommt das Formatieren. '}{plural(quelle.entries.length, 'Datei', 'Dateien')}.</div>
          </div>
        ) : !fehler ? <div class="d-flex gap-2 align-items-center dim-label mb-3"><Spinner /> SD-Karte wird gelesen …</div> : null}
        <p class="caption dim-label">{start === 'move' ? `Nötig: Platz auf dem Computer für die Sicherung und eine neue SD-Karte mit höchstens 32 GB.${quelle ? ` Darauf müssen ${formatBytes(bytesOnCard(quelle.entries))} passen.` : ''}` : start === 'backup' ? 'Nötig: Platz auf dem Computer für die Sicherung.' : 'Nötig: Platz auf dem Computer für die Sicherung. Die SD-Karte bleibt dieselbe.'}</p>
        {quelle?.blocked ? <Callout tone="warning">Auf der SD-Karte wartet noch eine unterbrochene Änderung. Erst mit „SD-Karte prüfen“ reparieren.</Callout> : null}
        {quelle?.left.length ? <Callout tone="warning">{start === 'move' ? `Nicht in der Sicherung: ${namesText(quelle.left)}. Die Box spielt das nicht ab. Es bleibt auf der alten SD-Karte.` : notInBackupText(quelle.left)}</Callout> : null}
        <FehlerUndNotiz />
      </>
    );
    rechts = <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!quelle || quelle.blocked || !quelle.entries.length} onClick={() => { setFehler(null); setView('save'); }}>Weiter</Knopf></>;
  } else if (view === 'save') {
    inhalt = (
      <>
        <p>Ordner auf dem Computer wählen, mit mindestens {formatBytes(quelle?.bytes ?? 0)} freiem Platz, {DOCUMENTS_HINT}. Darin entsteht „TonUINO-Sicherung {quelle?.boxName} …“ mit dem heutigen Datum.</p>
        <p class="caption dim-label">{card.peek()?.catalogOnCard === false ? 'Die Ordner auf der SD-Karte bleiben unverändert, nur die Titelliste kommt dazu.' : 'Die SD-Karte wird nur gelesen.'} Jede Datei wird nach dem Kopieren geprüft.</p>
        <FehlerUndNotiz />
      </>
    );
    rechts = <><Knopf disabled={busy} onClick={() => setView('why')}>Zurück</Knopf><Knopf art="suggested" icon="folder2-open" busy={busy} onClick={() => void ordnerWaehlen()}>Ordner auswählen und sichern</Knopf></>;
  } else if (view === 'saving') {
    inhalt = <Fortschritt titel="SD-Karte wird gesichert …" warn="SD-Karte stecken lassen, bis die Sicherung fertig ist." />;
    rechts = <AnhaltenKnopf icon="stop-fill" onClick={() => ctrl.current?.abort()} />;
  } else if (view === 'pick-backup') {
    inhalt = (
      <>
        <p>Ordner mit der Sicherung („TonUINO-Sicherung …“) wählen.</p>
        {gefunden ? (
          <>
            <div class="heading mb-2">Welche Sicherung?</div>
            <div class="list-group boxed mb-3">
              {gefunden.list.map((b) => <Row key={b.name} title={b.name || b.manifest.boxName} subtitle={<span class="text-pre">{[formatBytes(totalBytes(b.manifest.files)), ...(b.manifest.missing ? [b.manifest.unreadable?.length ? luecke(b.manifest) : `Nicht vollständig. ${fehltText(b.manifest)}`] : [])].join('\n')}</span>} suffix={<Knopf onClick={() => void sicherungNehmen(gefunden.parent, b)}>Diese nehmen</Knopf>} />)}
            </div>
          </>
        ) : null}
        <FehlerUndNotiz />
      </>
    );
    rechts = <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art={gefunden ? 'default' : 'suggested'} icon="folder2-open" busy={busy} onClick={() => void sicherungWaehlen()}>Ordner auswählen</Knopf></>;
  } else if (view === 'target' && saved) {
    const backupAt = wo(saved.place);
    const passt = `Auf die SD-Karte müssen ${formatBytes(bytesOnCard(restoreOrder(saved.manifest.files)))} passen.`;
    const bereit = zeilen.filter((r) => r.check && canRestoreTo(r.check.judgement));
    inhalt = (
      <>
        {saved.manifest.missing ? <Callout tone="warning">{luecke(saved.manifest)}</Callout> : null}
        {start !== 'restore' ? <Callout tone="success">{saved.manifest.missing ? 'Der Rest ist gesichert und geprüft' : 'Die Sicherung ist fertig und geprüft'} ({formatBytes(totalBytes(saved.manifest.files))}).</Callout> : null}
        {start === 'rebuild' ? (
          <>
            <p>Jetzt die SD-Karte mit dem Werkzeug des Computers formatieren:</p>
            <FormatHilfe backupAt={backupAt} left={quelle?.left ?? []} />
          </>
        ) : (
          <>
            <p>{start === 'move' ? `Alte SD-Karte herausnehmen, neue einstecken (leer, FAT32). ${passt}` : `Sicherung „${saved.place.name || saved.manifest.boxName}“ (${formatBytes(totalBytes(saved.manifest.files))}) bereit. Leere SD-Karte mit FAT32 einstecken. ${passt}`}</p>
            <div class="list-group boxed mb-3">
              <AufklappZeile titel={start === 'move' ? 'Neue SD-Karte formatieren' : 'SD-Karte formatieren'}><FormatHilfe backupAt={backupAt} /></AufklappZeile>
            </div>
          </>
        )}
        <h2 class="heading mt-3 mb-2">{start === 'rebuild' ? 'Danach: SD-Karte wieder einstecken' : 'SD-Karte'}</h2>
        {zeilen.length ? (
          <div class="list-group boxed mb-2" aria-live="polite">
            {zeilen.map((r) => {
              const c = r.check, ok = !!c && canRestoreTo(c.judgement);
              return <Row key={r.volume.id} icon={ok ? 'check-circle' : 'exclamation-triangle'} iconTone={ok ? 'success' : 'warning'} title={r.volume.label} subtitle={c ? verdictText(c.judgement, { browser: !auto, start: start === 'backup' ? undefined : start, oldCard: c.sameBox, unread: saved.manifest.unreadable }) : r.error}
                suffix={ok ? <Knopf art="suggested" onClick={() => void zurueckspielen(c!)}>{c!.judgement.verdict === 'resume' ? 'Weiter zurückspielen' : 'Zurückspielen'}</Knopf> : undefined} />;
            })}
          </div>
        ) : null}
        {!bereit.length ? (
          <p class="dim-label d-flex gap-2 align-items-center" role="status">
            {auto ? <><Spinner /> {zeilen.length ? 'Warten auf eine leere SD-Karte …' : 'Warten auf die SD-Karte …'}</> : 'Formatierte SD-Karte auswählen: das Laufwerk selbst, keinen Ordner darauf.'}
          </p>
        ) : null}
        <div class="d-flex flex-wrap gap-2 mb-3">
          <Knopf art={auto ? 'flat' : bereit.length ? 'default' : 'suggested'} icon="sd-card" onClick={() => void karteWaehlen()}>{auto ? 'SD-Karte selbst wählen' : 'SD-Karte auswählen'}</Knopf>
          {auto ? <Knopf art="flat" icon="arrow-clockwise" onClick={() => { zwingen.current = true; void plat().volumes.refresh().catch(() => undefined).finally(() => void pruefeZiele()); }}>Noch einmal suchen</Knopf> : null}
        </div>
        <FehlerUndNotiz />
      </>
    );
    rechts = <Knopf onClick={() => void fragZu()}>Später</Knopf>;
  } else if (view === 'restoring') {
    inhalt = <Fortschritt titel="Sicherung wird zurückgespielt …" warn="SD-Karte nicht herausziehen und Dudelino nicht schließen, bis alles fertig ist." />;
    rechts = <AnhaltenKnopf icon="stop-fill" onClick={() => ctrl.current?.abort()} />;
  } else if (view === 'gesichert' && saved) {
    const m = saved.manifest, offen = !!m.unreadable?.length;
    inhalt = (
      <>
        {offen ? <><Callout tone="warning">{luecke(m)} Die SD-Karte geht vermutlich kaputt.</Callout><UnlesbarListe paths={m.unreadable!} catalog={namen} /></> : null}
        <Callout tone="success">{offen ? 'Der Rest ist gesichert und geprüft' : 'Gesichert und geprüft'} ({formatBytes(totalBytes(m.files))}) in „{wo(saved.place)}“.</Callout>
        <FehlerUndNotiz />
      </>
    );
    rechts = <>{offen ? <Knopf busy={busy} onClick={() => void nochmalLesen()}>Noch einmal lesen</Knopf> : null}<Knopf art="suggested" onClick={zu}>Fertig</Knopf></>;
  } else if (view === 'luecken' && saved) {
    // Vor dem Formatieren: erst wenn klar ist, was dabei verloren geht, geht es weiter.
    const m = saved.manifest, weg = m.unreadable ?? [], n = weg.length;
    inhalt = (
      <>
        <Callout tone="warning">{luecke(m)} {start === 'move' ? `Auf die neue SD-Karte ${n === 1 ? 'kommt das' : 'kommen sie'} nicht, auf der alten ${n === 1 ? 'bleibt es' : 'bleiben sie'}.` : `Nach dem Formatieren ${n === 1 ? 'ist das' : 'sind sie'} weg.`}</Callout>
        <UnlesbarListe paths={weg} catalog={namen} />
        <p class="caption dim-label">Manchmal liest ein anderer Kartenleser sie noch.</p>
        <FehlerUndNotiz />
      </>
    );
    rechts = (
      <>
        <Knopf disabled={busy} onClick={() => void fragZu()}>Abbrechen</Knopf>
        <Knopf busy={busy} onClick={() => void nochmalLesen()}>Noch einmal lesen</Knopf>
        <Knopf art={start === 'rebuild' ? 'destructive' : 'suggested'} disabled={busy} onClick={() => { setFehler(null); setNotiz(null); setView('target'); }}>{n > 1 ? `Ohne ${unreadCount(weg)} weiter` : /Titel/.test(unreadCount(weg)) ? 'Ohne diesen Titel weiter' : 'Ohne diese Datei weiter'}</Knopf>
      </>
    );
  } else if (view === 'done' && saved) {
    const probleme = report ? report.issues.filter((i) => i.severity !== 'info') : [];
    inhalt = (
      <>
        <Callout tone="success">{start === 'rebuild' ? 'Fertig. SD-Karte neu aufgebaut.' : start === 'move' ? 'Fertig. Neue SD-Karte bereit.' : 'Fertig. Sicherung zurückgespielt.'}</Callout>
        <p>{KEEPS_NUMBERS}</p>
        {saved.manifest.missing ? <Callout tone="warning">{saved.manifest.unreadable?.length ? luecke(saved.manifest) : fehltText(saved.manifest)}</Callout> : null}
        {saved.manifest.unreadable?.length ? <UnlesbarListe paths={saved.manifest.unreadable} catalog={namen ?? card.peek()?.catalog ?? null} /> : null}
        {probleme.length ? <Callout tone="warning">„SD-Karte prüfen“ meldet noch etwas: {probleme[0].title}{probleme.length > 1 ? ' und mehr' : ''}.</Callout> : null}
        <p class="caption dim-label">Die Sicherung bleibt in „{wo(saved.place)}“. Später Hinzugefügtes ist nicht darin.</p>
        <FehlerUndNotiz />
      </>
    );
    links = saved.place.name ? <Knopf art="flat" class="text-danger-adw" onClick={() => void loeschen()}>Sicherung löschen …</Knopf> : null;
    rechts = <>{ziel?.canEject && platform.value?.capabilities.eject ? <Knopf icon="eject" onClick={() => void auswerfen()}>Auswerfen</Knopf> : null}<Knopf art="suggested" onClick={zu}>Fertig</Knopf></>;
  }

  return (
    <Dialog titel={TITEL[start]} zu={() => void fragZu()} fest={laeuft} groesse="lg"
      footer={<>{links}<span class="flex-grow-1" />{rechts}</>}>
      <Schritte />
      {inhalt}
    </Dialog>
  );
}

/** Was sich nicht lesen ließ, mit den Namen aus der Liste der SD-Karte. */
function UnlesbarListe({ paths, catalog }: { paths: string[]; catalog: Catalog | null }) {
  const namen = unreadList(paths, catalog);
  return (
    <div class="list-group boxed mb-3">
      {namen.slice(0, 200).map((x, i) => <Row key={i} title={x.title} subtitle={x.where || undefined} />)}
      {namen.length > 200 ? <Row title={`und ${zahl(namen.length - 200)} weitere`} /> : null}
    </div>
  );
}

/** Eine Zeile, die Inhalt aufklappt (wie Gtk.Expander). */
function AufklappZeile({ titel, children }: { titel: string; children: preact.ComponentChildren }) {
  const [offen, setOffen] = useState(false);
  return (
    <>
      <button type="button" class="list-group-item list-group-item-action row-item" aria-expanded={offen} onClick={() => setOffen(!offen)}>
        <span class="row-text"><span class="row-title">{titel}</span></span>
        <span class="row-suffix"><Icon name={offen ? 'chevron-up' : 'chevron-down'} class="dim-label" /></span>
      </button>
      {offen ? <div class="list-group-item py-3">{children}</div> : null}
    </>
  );
}

/** Nur sichern, neu aufbauen, umziehen oder eine Sicherung zurückspielen. */
export function karteAufbauen(art: Start = 'rebuild') {
  const s = card.peek();
  if (art !== 'restore' && (!s || s.status !== 'ready' || !s.catalog)) { meldung('Keine SD-Karte geöffnet.'); return; }
  // Firefox, Safari: die Karte kommt als Paket neu auf die Karte.
  if (art !== 'restore' && s?.volume.access === 'snapshot') { paket(); return; }
  void dialog((zu) => <AufbauDialog start={art} zu={() => zu()} />);
}

fotoModus('aufbauen', (a) => karteAufbauen((a || 'rebuild') as Start));
