// „Auf eine andere SD-Karte kopieren“ (kopieren.ts der Linux-App): Ordner dieser Karte
// unter derselben Nummer auf die Karte einer zweiten Box (oder in einen Ordner auf dem Computer), damit die Karten
// in beiden Boxen gehen. Eine belegte Nummer wird übersprungen oder, wenn man es sagt, ersetzt. Diese Karte wird nur gelesen.
import { useMemo, useRef, useState } from 'preact/hooks';
import { folderLabel, formatBytes, plural } from '../../../src/app/format';
import { card, isBuiltInDrive, plat, platform, volumes, workOnCard } from '../../../src/app/state';
import { writeGuard } from '../../../src/app/writeguard';
import { loadCatalog, serializeCatalog, type Catalog } from '../../../src/core/tonuino/catalog';
import {
  cloneCatalog, cloneCovers, cloneSpace, copiedFolders, executeClone, FIRMWARE_NAMES, planClone, prepareExportFolder, soundsFit, takenText,
  type ClonePlan, type OtherFirmware,
} from '../../../src/core/tonuino/clone';
import { loadCovers, type CoverMap } from '../../../src/core/tonuino/covers';
import { isFatFilesystem } from '../../../src/core/tonuino/health';
import { folderFiles, readBackupManifest, systemFiles, totalBytes, type CopyProgress } from '../../../src/core/tonuino/rebuild';
import { CATALOG_FILE, COVERS_FILE, scanSd, type SdScan, type SystemDirName } from '../../../src/core/tonuino/sd';
import type { Dir, Volume, VolumeInfo } from '../../../src/platform/types';
import { copyErrorText, fsName } from '../../../src/features/box/rebuildTexts';
import { FIX_LABEL, fixing, fixTarget, fixWriteAccess } from '../../../src/features/box/writeAccess';
import { isWriteDenied, withoutBoxHint } from '../../../src/features/box/writeDenied';
import { dialog, fehlerText, meldung } from './fenster';
import { AnhaltenKnopf, useKarte } from './fachdialoge';
import { useKey } from './kartenwechsel';
import { fotoModus } from './foto';
import { Callout, CheckRow, ComboRow, Dialog, EntryRow, Group, Knopf, Progress, Row, SwitchRow } from './ui';
import { Umschalter } from './druck';

const TITEL = 'Auf eine andere SD-Karte kopieren';

// ---------- Schreibrechte holen, gleich bei der Meldung ----------

/** Eine Zeile der Meldung, wie sie neben „Schreibrechte holen“ steht: ohne „siehe Meine Box“. */
export function zeileMitFix(zeile: string, volume?: Volume, info?: VolumeInfo): string {
  return isWriteDenied(zeile) && fixTarget(volume, info) ? withoutBoxHint(zeile) : zeile;
}

/** „Schreibrechte holen“, wo eine Meldung sagt, dass die App nicht schreiben darf. Sonst nichts. */
export function FixKnopf({ fehler, volume, info, fertig }: { fehler: unknown; volume?: Volume; info?: VolumeInfo; fertig?: (fresh: Volume) => void }) {
  const ziel = isWriteDenied(fehler) ? fixTarget(volume, info) : null;
  if (!ziel) return null;
  return <Knopf icon="key" busy={fixing.value} onClick={async () => { const fresh = await fixWriteAccess(ziel); if (fresh) fertig?.(fresh); }}>{FIX_LABEL}</Knopf>;
}

/** Die andere Karte, oder ein Ordner auf dem Computer, eingelesen. */
interface Ziel {
  dir: Dir;
  label: string;
  kind: 'card' | 'folder';
  /** Ordner: der gewählte Ordner, um ihn nach einem Halt neu zu lesen. */
  picked?: Dir;
  volume?: Volume;
  info?: VolumeInfo;
  scan: SdScan;
  catalog: Catalog | null;
  covers: CoverMap;
}

type Ansicht = 'choose' | 'target' | 'reading' | 'plan' | 'confirm' | 'running' | 'done';
const istAbbruch = (e: unknown) => (e as any)?.name === 'AbortError';

function KopierenDialog({ zu }: { zu: () => void }) {
  // Die SD-Karte, von der kopiert wird; ist sie weg, geht der Dialog zu, außer während des Kopierens.
  const s = useKarte();
  const key = useKey();
  const scan = s.scan!;
  const source = useMemo(() => ({ root: s.volume.root, catalog: s.catalog ?? null, covers: s.covers, id: s.volume.id }), []);
  const ordner = useMemo(() => [...scan.folders].sort((a, b) => a.number - b.number), [scan]);
  const [view, setView] = useState<Ansicht>('choose');
  const [gewaehlt, setGewaehlt] = useState<Set<number>>(() => new Set(ordner.map((f) => f.number)));
  const [ansagen, setAnsagen] = useState(true);
  const [otherFw, setOtherFw] = useState<OtherFirmware>('unknown');
  const [ziel, setZiel] = useState<Ziel | null>(null);
  const [decisions, setDecisions] = useState<Map<number | SystemDirName, 'skip' | 'replace'>>(new Map());
  const [name, setName] = useState(s.catalog?.name ?? 'Meine TonUINO-Box');
  const [fehler, setFehler] = useState<string[] | null>(null);
  const [fortschritt, setFortschritt] = useState<CopyProgress | null>(null);
  const [fertigPlan, setFertigPlan] = useState<ClonePlan | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  const hasSounds = !!(scan.system.mp3 || scan.system.advert);
  const sourceFw = source.catalog?.profile;
  const knownFw: OtherFirmware = ziel?.catalog?.profile ?? otherFw;
  const soundsGo = ansagen && soundsFit(sourceFw, knownFw);
  const profil = knownFw === 'unknown' ? undefined : knownFw;
  const chosenBytes = ordner.filter((f) => gewaehlt.has(f.number)).reduce((n, f) => n + totalBytes(folderFiles(f)), 0)
    + (ansagen ? [scan.system.mp3, scan.system.advert].reduce((n, d) => n + (d ? totalBytes(systemFiles(d)) : 0), 0) : 0);
  const plan = useMemo(
    () => (ziel ? planClone({ source: scan, sourceCatalog: source.catalog, folders: [...gewaehlt], sounds: soundsGo, target: ziel.scan, targetCatalog: ziel.catalog, decisions }) : null),
    [ziel, gewaehlt, soundsGo, decisions],
  );
  const andere = volumes.value.filter((v) => v.id !== source.id && v.access !== 'snapshot' && !isBuiltInDrive(v));
  const direkt = !!platform.value?.capabilities.sdAutoDetect;

  const lesen = async (picked: Dir, label: string, o: { volume?: Volume; kind?: 'card' | 'folder' } = {}) => {
    const kind = o.kind ?? 'card';
    setFehler(null);
    setView('reading');
    try {
      const p = plat();
      if ((await p.isWithin(picked, source.root)) || (await p.isWithin(source.root, picked))) {
        setFehler(['Das ist dieselbe SD-Karte.']);
        setView('target');
        return;
      }
      // Eine Sicherung, in die kopiert wurde, passte nicht mehr zu ihrer eigenen Liste.
      if (await readBackupManifest(picked)) {
        setFehler(['Das ist eine Sicherung. In eine Sicherung wird nichts kopiert.']);
        setView('target');
        return;
      }
      // Ein Ordner mit anderen Sachen darin bekommt einen eigenen Ordner für die Kopie.
      const dir = kind === 'folder' ? (await prepareExportFolder(picked)).dir : picked;
      const wo = kind === 'folder' ? (dir.path ?? (dir === picked ? label : `${label}/${dir.name}`)) : label;
      const info = o.volume ? await p.volumes.info(o.volume).catch(() => o.volume!.info) : await p.folderInfo?.(dir).catch(() => undefined);
      const [tScan, tCatalog, tCovers] = await Promise.all([scanSd(dir), loadCatalog(dir).catch(() => null), loadCovers(dir).catch(() => new Map() as CoverMap)]);
      setZiel({ dir, label: wo, kind, picked: kind === 'folder' ? picked : undefined, volume: o.volume, info, scan: tScan, catalog: tCatalog, covers: tCovers });
      setDecisions(new Map());
      if (tCatalog?.name) setName(tCatalog.name);
      setView('plan');
    } catch (e) {
      setFehler(kind === 'folder'
        ? ['Ordner nicht verwendbar.', fehlerText(e)]
        : ['Andere SD-Karte nicht lesbar.', fehlerText(e)]);
      setView('target');
    }
  };

  const andereWaehlen = async (kind: 'card' | 'folder') => {
    try {
      const dir = await plat().pickBackupFolder({ purpose: kind === 'card' ? 'copy' : 'export' });
      if (dir) await lesen(dir, dir.path ?? dir.name, { kind });
    } catch (e) { if (!istAbbruch(e)) setFehler([fehlerText(e)]); }
  };

  const los = async () => {
    if (!ziel || !plan) return;
    const c = new AbortController();
    ctrl.current = c;
    setFehler(null);
    setFortschritt(null);
    setView('running');
    try {
      const catalog = cloneCatalog(ziel.catalog, source.catalog, plan, { name, profile: profil });
      const covers = cloneCovers(ziel.covers, source.covers, source.catalog, plan);
      await writeGuard.during('tracks', () => workOnCard(key, (root) => executeClone(root, ziel.dir, plan, { catalog, covers, signal: c.signal, onProgress: setFortschritt })));
      setFertigPlan(plan);
      setView('done');
    } catch (e) {
      const zeilen = istAbbruch(e)
        ? ['Angehalten. Nur ein Teil ist angekommen. Beim nächsten Versuch bei den belegten Nummern „Ersetzen“.']
        : copyErrorText(e, ziel.kind);
      // Die andere Karte neu lesen: was angekommen ist, zählt jetzt als belegt. Steckt inzwischen eine andere, kommt der Plan für diese.
      const volume = volumes.peek().find((v) => v.id === ziel.volume?.id) ?? ziel.volume;
      await lesen(ziel.picked ?? volume?.root ?? ziel.dir.anew?.() ?? ziel.dir, ziel.picked ? (ziel.picked.path ?? ziel.picked.name) : ziel.label, { volume, kind: ziel.kind });
      setFehler(zeilen);
    } finally { ctrl.current = null; }
  };

  // Die andere Karte wollte die Kopie mangels Rechten nicht: hier gleich holen, neu lesen und weiter.
  const fixFor = ziel?.kind === 'card' && ziel.volume ? ziel : null;
  const fehlerBox = fehler ? (
    <Callout tone="danger">
      {fehler.map((l) => <span key={l} class="d-block">{fixFor ? zeileMitFix(l, fixFor.volume, fixFor.info) : l}</span>)}
      {fixFor ? <div class="mt-2"><FixKnopf fehler={fehler.join(' ')} volume={fixFor.volume} info={fixFor.info} fertig={(fresh) => void lesen(fresh.root, fresh.label, { volume: fresh })} /></div> : null}
    </Callout>
  ) : null;

  const rahmen = (inhalt: any, fuss: any, fest = false, enter?: () => void) => (
    <Dialog titel={TITEL} zu={fest ? () => undefined : zu} fest={fest} groesse="lg" footer={fuss} enter={enter}>{inhalt}</Dialog>
  );

  if (view === 'choose') {
    const alle = gewaehlt.size === ordner.length;
    return rahmen(
      <>
        <p>Die Ordner kommen unter derselben Nummer auf die andere SD-Karte. Die Karten laufen dann auch in der anderen Box.</p>
        <Group title="Welche Ordner?" suffix={<Knopf art="flat" class="btn-sm" onClick={() => setGewaehlt(alle ? new Set() : new Set(ordner.map((f) => f.number)))}>{alle ? 'Keinen' : 'Alle'}</Knopf>}>
          {ordner.map((f) => (
            <CheckRow key={f.number} checked={gewaehlt.has(f.number)}
              title={<><span class="numeric dim-label me-2">{folderLabel(f.number)}</span>{source.catalog?.folders[f.name]?.title || `Ordner ${f.name}`}</>}
              suffix={<span class="caption dim-label">{formatBytes(totalBytes(folderFiles(f)))}</span>}
              onChange={(an) => { const n = new Set(gewaehlt); if (an) n.add(f.number); else n.delete(f.number); setGewaehlt(n); }} />
          ))}
        </Group>
        {hasSounds ? (
          <Group>
            <SwitchRow title="Ansagen mitkopieren (Ordner mp3 und advert)" subtitle={`Nur bei derselben Firmware${sourceFw ? ` (${FIRMWARE_NAMES[sourceFw]})` : ''}`} checked={ansagen} onChange={setAnsagen} />
          </Group>
        ) : null}
        <p class="caption dim-label mb-0">Zusammen {formatBytes(chosenBytes)}. Diese SD-Karte bleibt unverändert.</p>
      </>,
      <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!gewaehlt.size && !(ansagen && hasSounds)} onClick={() => { setFehler(null); setView('target'); }}>Weiter</Knopf></>,
    );
  }

  if (view === 'target' || view === 'reading') {
    const ersteWahl = !andere.length && !direkt;
    return rahmen(
      <>
        <p>SD-Karte der anderen Box einstecken. Mit nur einem SD-Kartenleser: Ordner auf dem Computer wählen.</p>
        {view === 'reading' ? (
          <p class="d-flex align-items-center gap-2 dim-label" role="status"><span class="spinner-border spinner-border-sm" aria-hidden="true" /> Andere SD-Karte wird gelesen …</p>
        ) : (
          <>
            {andere.length ? (
              <Group>
                {andere.map((v) => <Row key={v.id} icon="sd-card" title={v.label} suffix={<Knopf onClick={() => void lesen(v.root, v.label, { volume: v })}>Diese SD-Karte</Knopf>} />)}
              </Group>
            ) : direkt ? (
              <p class="d-flex align-items-center gap-2 caption dim-label"><span class="spinner-border spinner-border-sm" aria-hidden="true" /> Warten auf die andere SD-Karte …</p>
            ) : null}
            <div class="d-flex flex-wrap gap-2 mb-3">
              <Knopf art={ersteWahl ? 'suggested' : 'default'} icon="sd-card" onClick={() => void andereWaehlen('card')}>{direkt ? 'SD-Karte selbst wählen' : 'Andere SD-Karte wählen'}</Knopf>
              <Knopf icon="folder2-open" onClick={() => void andereWaehlen('folder')}>Ordner auf dem Computer</Knopf>
            </div>
          </>
        )}
        {fehlerBox}
      </>,
      <Knopf onClick={() => { setFehler(null); setView('choose'); }}>Zurück</Knopf>,
    );
  }

  if ((view === 'plan' || view === 'confirm') && ziel && plan) {
    const replacing = [
      ...plan.system.filter((x) => x.action === 'replace').map((x) => `die Ansagen (${x.targetName ?? x.name})`),
      ...plan.folders.filter((f) => f.action === 'replace').map((f) => `${f.name} („${f.targetTitle}“)`),
    ];
    if (view === 'confirm') {
      return (
        <Dialog titel="Ordner auf der anderen SD-Karte ersetzen?" zu={() => setView('plan')} groesse="md"
          footer={<><Knopf onClick={() => setView('plan')}>Zurück</Knopf><Knopf art="destructive" onClick={() => void los()}>Ersetzen und kopieren</Knopf></>}>
          <p>Diese Ordner auf der anderen SD-Karte werden ersetzt:</p>
          <ul>{replacing.map((r) => <li key={r}>{r}</li>)}</ul>
          {plan.folders.some((f) => f.action === 'replace') ? <p class="caption dim-label mb-0">Die Karten dieser Ordner spielen dort danach das Neue.</p> : null}
        </Dialog>
      );
    }
    const notFat = ziel.kind === 'card' && ziel.info?.fsType && !isFatFilesystem(ziel.info.fsType);
    // Ganze Cluster je Datei, die Cover, die mitkommen, weniger was ersetzte Ordner frei machen.
    const coverBytes = copiedFolders(plan).reduce((n, f) => { const e = source.catalog?.folders[f.name]?.cover; return n + (e ? (source.covers.get(e)?.byteLength ?? 0) : 0); }, 0);
    const catalogBytes = new TextEncoder().encode(serializeCatalog(cloneCatalog(ziel.catalog, source.catalog, plan, { name, profile: profil }))).length;
    const space = cloneSpace(plan, ziel.scan, { cluster: ziel.info?.clusterSize ?? (ziel.kind === 'card' ? undefined : 4096), coverBytes, catalogBytes });
    const tooSmall = ziel.info?.freeBytes !== undefined && ziel.info.freeBytes < space.net;
    const otherProfile = !!ziel.catalog && !!sourceFw && ziel.catalog.profile !== sourceFw;
    const soundsLeft = ansagen && hasSounds && !soundsGo;
    const mitAnsagen = plan.system.some((x) => x.action !== 'skip');
    const belegt = [
      ...plan.system.filter((x) => x.taken).map((x) => ({ key: x.name as number | SystemDirName, text: `Ansagen schon vorhanden (${x.targetName ?? x.name})`, action: x.action })),
      ...plan.folders.filter((f) => f.taken).map((f) => ({ key: f.number as number | SystemDirName, text: takenText(f), action: f.action })),
    ];
    const weiter = () => (replacing.length ? setView('confirm') : void los());
    return rahmen(
      <>
        <p class="heading text-break">{ziel.kind === 'folder' ? 'Ordner auf dem Computer' : 'Ziel'}: {ziel.label}{ziel.info?.freeBytes !== undefined ? ` · ${formatBytes(ziel.info.freeBytes)} frei` : ''}</p>
        {notFat ? <Callout tone="warning">Andere SD-Karte hat das Format {fsName(ziel.info?.fsType)}. Die Box liest nur FAT32.</Callout> : null}
        {belegt.length ? (
          <Group title="Schon belegt">
            {belegt.map((b) => (
              <Row key={String(b.key)} title={b.text}
                suffix={<Umschalter label={b.text} wert={b.action === 'replace' ? 'replace' : 'skip'} optionen={[{ value: 'skip', label: 'Überspringen' }, { value: 'replace', label: 'Ersetzen' }]} onWahl={(a) => setDecisions(new Map(decisions).set(b.key, a as 'skip' | 'replace'))} />} />
            ))}
          </Group>
        ) : null}
        <p>
          {plan.files
            ? `${plural(copiedFolders(plan).length, 'Ordner', 'Ordner')}${mitAnsagen ? ' und die Ansagen' : ''} (${formatBytes(plan.bytes)}), mit Titeln, Covern und Karten-Einstellungen.`
            : 'Nichts zu kopieren.'}
        </p>
        {!ziel.catalog ? (
          <Group>
            <EntryRow title="Name der anderen Box" value={name} onInput={setName} />
            <ComboRow<OtherFirmware> title="Welche Firmware hat die andere Box?" value={otherFw} onChange={setOtherFw}
              options={[{ value: 'tng', label: FIRMWARE_NAMES.tng }, { value: 'classic21', label: FIRMWARE_NAMES.classic21 }, { value: 'unknown', label: 'Unbekannt' }]} />
          </Group>
        ) : null}
        {otherProfile ? <Callout>Andere Firmware: {FIRMWARE_NAMES[ziel.catalog!.profile]} dort, {FIRMWARE_NAMES[sourceFw!]} hier.</Callout> : null}
        {soundsLeft ? (
          <Callout>
            {knownFw === 'unknown' ? 'Ansagen werden nicht kopiert: Firmware der anderen Box unbekannt.' : `Ansagen werden nicht kopiert: passen nicht zu ${FIRMWARE_NAMES[knownFw]}.`}
          </Callout>
        ) : null}
        {tooSmall ? <Callout tone="danger">Zu wenig Platz auf der anderen SD-Karte: {formatBytes(space.net)} nötig, {formatBytes(ziel.info!.freeBytes!)} frei.</Callout> : null}
        {fehlerBox}
      </>,
      <>
        <Knopf onClick={() => { setFehler(null); setView('target'); }}>Zurück</Knopf>
        <Knopf class="mw-100 min-w-0" art="suggested" aria-label={!replacing.length && ziel.catalog?.name ? `Auf „${ziel.catalog.name}“ kopieren` : undefined} icon={replacing.length ? undefined : 'copy'} disabled={!plan.files || tooSmall} onClick={weiter}>{replacing.length ? 'Weiter' : ziel.catalog?.name ? <span class="d-flex min-w-0"><span class="text-truncate">Auf „{ziel.catalog.name}</span><span class="text-nowrap">“ kopieren</span></span> : 'Kopieren'}</Knopf>
      </>,
      false,
      plan.files && !tooSmall ? weiter : undefined,
    );
  }

  if (view === 'running') {
    const p = fortschritt;
    return rahmen(
      <div role="status">
        <p><strong>Kopiert …</strong> {p ? `${plural(p.files, 'Datei', 'Dateien')} von ${p.totalFiles}` : ''}</p>
        <Progress wert={p?.total ? p.done / p.total : undefined} label="Kopieren" />
        {p?.current ? <p class="caption dim-label text-break mt-2">{p.current}</p> : null}
        <div class="mt-3"><Callout tone="warning">Keine SD-Karte herausziehen, bis alles fertig ist.</Callout></div>
      </div>,
      <AnhaltenKnopf onClick={() => ctrl.current?.abort()} />,
      true,
    );
  }

  if (view === 'done' && fertigPlan) {
    const copied = copiedFolders(fertigPlan);
    const skipped = fertigPlan.folders.filter((f) => f.action === 'skip');
    const withSounds = fertigPlan.system.some((x) => x.action !== 'skip');
    const uebersprungen = skipped.length ? <p class="caption">Übersprungen: {skipped.map((f) => f.name).join(', ')}.</p> : null;
    if (ziel?.kind === 'folder') {
      return rahmen(
        <>
          <Callout tone="success"><strong>Fertig.</strong> {withSounds ? `${plural(copied.length, 'Ordner', 'Ordner')} und die Ansagen liegen` : plural(copied.length, 'Ordner liegt', 'Ordner liegen')} jetzt in „<span class="text-break">{ziel.label}</span>“.</Callout>
          {uebersprungen}
          <p class="heading mb-2">Auf die SD-Karte der anderen Box bringen:</p>
          <ol class="ps-3">
            <li>SD-Karte der anderen Box einstecken (FAT32, am besten leer).</li>
            <li>Ordner „<span class="text-break">{ziel.label}</span>“ öffnen. Seinen Inhalt auf die SD-Karte kopieren, nicht den Ordner selbst. In dieser Reihenfolge:
              <ul>
                {withSounds ? <li>zuerst die Ordner mp3 und advert,</li> : null}
                <li>{withSounds ? 'dann' : 'zuerst'} alle Ordner 01, 02 und so weiter zusammen,</li>
                <li>zum Schluss die Dateien {CATALOG_FILE} und {COVERS_FILE}, wenn es sie gibt.</li>
              </ul>
            </li>
            <li>SD-Karte danach in Dudelino öffnen und mit „SD-Karte prüfen“ aufräumen.</li>
          </ol>
          {fehlerBox}
        </>,
        <Knopf art="suggested" onClick={zu}>Fertig</Knopf>,
      );
    }
    const v = ziel?.volume;
    return rahmen(
      <>
        <Callout tone="success"><strong>Fertig.</strong> {plural(copied.length, 'Ordner ist', 'Ordner sind')} auf der anderen SD-Karte{withSounds ? ', dazu die Ansagen' : ''}.</Callout>
        {uebersprungen}
        {copied.length ? <p>Die Karten dieser Ordner laufen jetzt auch in der anderen Box.</p> : null}
        {fehlerBox}
      </>,
      <>
        {v?.canEject && platform.value?.capabilities.eject ? (
          <Knopf icon="eject" onClick={async () => {
            try { await plat().volumes.eject(v); meldung('Andere SD-Karte ausgeworfen.'); zu(); } catch (e) { setFehler(['Auswerfen nicht möglich.', fehlerText(e)]); }
          }}>Andere SD-Karte auswerfen</Knopf>
        ) : null}
        <Knopf art="suggested" onClick={zu}>Fertig</Knopf>
      </>,
    );
  }
  return null;
}

/** Werkstatt › Sichern und umziehen › „Auf eine andere SD-Karte kopieren …“. */
export function kopieren() {
  const s = card.peek();
  if (!s || s.status !== 'ready' || !s.scan) { meldung('Keine SD-Karte geöffnet.'); return; }
  // Eine eingelesene Karte (Firefox, Safari) ist nur eine Kopie im Speicher: von dort kopiert die App nichts weiter.
  if (s.volume.access === 'snapshot') { meldung('In diesem Browser nicht möglich. Geht mit Chrome, Edge oder der Desktop-App.'); return; }
  void dialog((zu) => <KopierenDialog zu={() => zu()} />, { karte: true });
}

// Foto: der Dialog, mit „kopieren:ziel“ gleich beim Schritt „Wohin?“.
fotoModus('kopieren', async (a) => {
  kopieren();
  if (!a) return;
  await new Promise((r) => setTimeout(r, 200));
  const knopf = (t: string) => [...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent?.trim() === t);
  knopf('Weiter')?.click();
});
