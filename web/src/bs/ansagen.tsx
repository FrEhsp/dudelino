// Systemansagen (ansagen.ts der Linux-App): prüft mp3/ und advert/ auf der
// SD-Karte, spielt die Ansagen von TonUINO TNG oder 2.1 oder eine eigene ZIP-Datei auf, Piepton aus, Ansagen anhören.
// Im Browser ohne Schreibzugriff (Firefox, Safari) kommen die Ansagen ins Paket für die SD-Karte.
import { useEffect, useRef, useState } from 'preact/hooks';
import { downloadSounds, installSystemSounds, readSoundPackage, SOUND_SETS } from '../../../src/core/tonuino/soundsinstall';
import { checkSystemSounds, CLASSIC21_SOUNDS_URL } from '../../../src/core/tonuino/systemsounds';
import type { FirmwareProfile } from '../../../src/core/tonuino/card';
import { card, openCardKey, openVolume, plat, platform, profile, releaseDecision, rescan, updateCatalog, workOnCard } from '../../../src/app/state';
import { formatBytes } from '../../../src/app/format';
import { writeGuard } from '../../../src/app/writeguard';
import { canChangeCard, systemSoundsPending } from '../../../src/app/pending';
import { istStill, stillesMp3 } from '../../../src/core/tonuino/stillerTon';
import { soundsSummary } from '../../../src/features/workshop/sounds';
import { openPlayer } from '../../../src/ui/nativeAudio';
import { dialog, fehlerText, laufend, meldeFehler, meldung, oeffnen, push, zeigeHilfe, linkOeffnen } from './fenster';
import { fotoModus } from './foto';
import { Banner, Callout, Dialog, ExpanderRow, Group, Knopf, Page, Progress, Row, Spinner, StatusPage } from './ui';
import { Kopf, Knoepfe } from './leser';
import { useKarte } from './fachdialoge';
import { bastler } from './bastler';

type Fortschritt = { kind: 'download'; received: number; total?: number } | { kind: 'install'; done: number; total: number };
const PAKET_WARTET = 'Paket heruntergeladen, SD-Karte noch nicht neu eingelesen.';
const PAKET_HILFE = { label: 'Hilfe', tun: () => zeigeHilfe('paket') };

/** Lädt Dudelino diese Ansagen selbst? Die für 2.1 gibt GitHub einem Browser nicht, nur dem Programm (sources_net.rs). */
export const ansagenLadbar = (fw: FirmwareProfile) => fw === 'tng' || !!plat().sourcesList;

/** Lädt die Ansagen für TNG oder 2.1 (oder liest eine ZIP-Datei) und schreibt mp3/ und advert/. False, wenn keine Datei gewählt wurde. */
export async function ansagenInstallieren(quelle: FirmwareProfile | 'datei', fortschritt: (p: Fortschritt) => void): Promise<boolean> {
  const ausDatei = quelle === 'datei';
  const s = card.value!;
  const key = openCardKey();
  const paket = s.volume.access === 'snapshot';
  let zip: Uint8Array;
  if (ausDatei) {
    const [file] = await plat().pickFiles({ multiple: false, extensions: ['zip'] });
    if (!file) return false;
    fortschritt({ kind: 'download', received: 0, total: file.size });
    zip = await file.read(0, file.size);
  } else {
    fortschritt({ kind: 'download', received: 0 });
    zip = await downloadSounds(quelle, { fetch: plat().fetch, native: plat().sourcesList?.fetch }, (received, total) => fortschritt({ kind: 'download', received, total }));
  }
  const pkg = await readSoundPackage(zip);
  fortschritt({ kind: 'install', done: 0, total: pkg.files.length });
  await writeGuard.during('sounds', () => workOnCard(key, (root) => installSystemSounds(root, pkg, { ...(card.peek()?.volume.access === 'snapshot' ? {} : { freeBytes: card.peek()?.info.freeBytes, clusterSize: card.peek()?.info.clusterSize }), onProgress: (p) => fortschritt({ kind: 'install', done: p.done, total: p.total }) })));
  await rescan(key);
  await updateCatalog((c) => { c.systemSounds = { version: ausDatei ? 'eigene' : SOUND_SETS[quelle].version, installedAt: Date.now() }; }, { key });
  const scan = card.value?.scan;
  const st = ausDatei && !paket && scan ? checkSystemSounds(scan, profile.value, releaseDecision.value.release) : null;
  if (paket) meldung('Ansagen im Paket, noch nicht auf der SD-Karte.', PAKET_HILFE);
  else if (st?.state === 'missing' || st?.state === 'incomplete') meldung('Eigene Ansagen auf der SD-Karte. Es fehlen noch Ansagen, die jede Box braucht.');
  else meldung('Systemansagen aufgespielt.');
  return true;
}

function AnsagenDialog({ zu }: { zu: (ok?: boolean) => void }) {
  // SD-Karte gezogen, solange der Dialog offen ist: er geht zu, mit Meldung; bis dahin die zuletzt gelesene.
  const s = useKarte();
  const [lauf, setLauf] = useState<Fortschritt | null>(null);
  const [fehler, setFehler] = useState<string>();
  const [busy, setBusy] = useState(false);
  const classic = profile.value === 'classic21';
  const nurZip = !ansagenLadbar(profile.value);
  const paket = s.volume.access === 'snapshot';
  const hasOld = !!(s.scan?.system.mp3 || s.scan?.system.advert);
  const run = async (ausDatei: boolean) => {
    setFehler(undefined); setBusy(true);
    try {
      const ok = await ansagenInstallieren(ausDatei ? 'datei' : profile.peek(), setLauf);
      if (ok) { zu(true); return; }
    } catch (e) { setFehler(fehlerText(e)); setLauf(null); }
    setBusy(false);
  };
  const was = !lauf ? '' : lauf.kind === 'download' ? `Ansagen werden geladen … ${formatBytes(lauf.received)}${lauf.total ? ` von ${formatBytes(lauf.total)}` : ''}` : `Ansage ${lauf.done} von ${lauf.total} ${paket ? 'ins Paket' : 'auf die SD-Karte'} …`;
  const wert = !lauf ? 0 : lauf.kind === 'download' ? (lauf.total ? lauf.received / lauf.total : undefined) : lauf.total ? lauf.done / lauf.total : 0;
  return (
    <Dialog titel="Systemansagen aufspielen" zu={() => !busy && zu()} fest={busy}
      footer={
        <>
          <Knopf disabled={busy} onClick={() => zu()}>Abbrechen</Knopf>
          {/* Zwei Knöpfe, nicht drei: der Nebenweg ZIP steht als Zeile im Dialog. */}
          {nurZip ? <Knopf art="suggested" disabled={busy} icon="file-earmark-zip" onClick={() => void run(true)}>ZIP-Datei auswählen …</Knopf> : null}
          {!nurZip ? <Knopf art="suggested" busy={busy} icon="download" onClick={() => void run(false)}>{fehler ? 'Noch einmal versuchen' : paket ? 'Herunterladen und ins Paket legen' : 'Herunterladen und aufspielen'}</Knopf> : null}
        </>
      }>
      {fehler ? <Banner>{fehler}</Banner> : null}
      {lauf ? (
        <div class="py-2">
          <div class="dim-label mb-2" aria-live="polite">{was}</div>
          <Progress wert={wert} label="Fortschritt" />
          <Callout tone="warning"><span>SD-Karte nicht herausziehen und Dudelino nicht schließen, bis alles fertig ist.</span></Callout>
        </div>
      ) : (
        <>
          <p>Ansagen der Box wie „Oh, eine neue Karte“, Titelnummern und das Admin-Menü. Sie liegen in den Ordnern mp3 und advert.{nurZip ? '' : classic ? ' Ansagen für TonUINO 2.1, etwa 6 MB.' : ' Aktuelle Ansagen von TonUINO TNG, etwa 8 MB. Passen auch zu TonUINO TNG vom 25.02.2026.'}</p>
          {hasOld ? <Callout tone="warning">{paket ? 'Die neuen Ansagen ersetzen beim Entpacken die Ordner mp3 und advert. Eigene Ansagen darin gehen verloren.' : 'Die vorhandenen Ordner mp3 und advert werden ersetzt. Eigene Ansagen darin gehen verloren.'}</Callout> : null}
          {nurZip ? (
            <div class="list-group boxed mb-3">
              <Row title="TonUINO 2.1: Die Ansagen von TNG passen nicht dazu. Die Ansagen für 2.1 gibt es als ZIP-Datei beim ursprünglichen TonUINO-Projekt."
                suffix={<Knopf icon="box-arrow-up-right" onClick={() => linkOeffnen(CLASSIC21_SOUNDS_URL)}>Ansagen für 2.1</Knopf>} />
            </div>
          ) : (
            <div class="list-group boxed mb-0">
              <Row icon="file-earmark-zip" title="Eigene Ansagen als ZIP-Datei …" subtitle="Nach ihrer Nummer benannt, z. B. 0300.mp3." chevron disabled={busy} onClick={() => void run(true)} />
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

/** Der Dialog zum Aufspielen (wie SoundsDialog). */
export async function ansagenDialog(fertig?: () => void) {
  if (!card.value?.scan) return;
  if (!canChangeCard()) { meldung(PAKET_WARTET, PAKET_HILFE); return; }
  if (await dialog<boolean>((zu) => <AnsagenDialog zu={zu} />)) fertig?.();
}

/** Eine Ansage anhören. */
function Anhoeren({ files }: { files: { key: string; dir: string; name: string }[] }) {
  const [pick, setPick] = useState(files[0]?.key ?? '');
  const [spielt, setSpielt] = useState(false);
  const player = useRef<{ free: () => void } | null>(null);
  const stopp = () => { player.current?.free(); player.current = null; setSpielt(false); };
  useEffect(() => () => player.current?.free(), []);
  const spiele = async () => {
    stopp();
    const f = files.find((x) => x.key === pick);
    const s = card.value;
    if (!f || !s) return;
    try {
      const dir = await s.volume.root.dir(f.dir);
      const p = await openPlayer(await dir.source(f.name), f.name);
      player.current = p;
      p.el.addEventListener('ended', stopp);
      setSpielt(true);
      laufend.peek()?.pause();
      await p.el.play();
    } catch (e) { stopp(); meldeFehler(`Ansage lässt sich nicht abspielen: ${fehlerText(e)}`); }
  };
  return (
    <div class="list-group-item row-item">
      <label class="row-text" for="bs-ansage"><span class="row-title">Ansage anhören</span></label>
      <span class="row-suffix">
        <select id="bs-ansage" class="form-select" style={{ maxWidth: 190 }} value={pick} onChange={(e) => { stopp(); setPick(e.currentTarget.value); }}>
          {files.map((f) => <option key={f.key} value={f.key}>{f.key}</option>)}
        </select>
        <Knopf art="flat" icon={spielt ? 'stop-fill' : 'play-fill'} label={spielt ? 'Stopp' : 'Abspielen'} onClick={() => (spielt ? stopp() : void spiele())} />
      </span>
    </div>
  );
}

function AnsagenSeite() {
  const s = card.value;
  const [piepBusy, setPiepBusy] = useState(false);
  if (!s) {
    // Kein Weg zur SD-Karte (Handy-Browser): der Zustand statt eines Knopfs, der nur eine Meldung bringt.
    const p = platform.value;
    const keinWeg = !!p && !p.capabilities.sd && !p.cardSnapshot;
    return (
      <Page titel="Systemansagen">
        <StatusPage icon="sd-card" title={keinWeg ? (p.handheld ? 'SD-Karte im Handy-Browser nicht möglich' : 'Dieser Browser kann keine SD-Karte lesen') : 'SD-Karte einstecken'} compact>
          {keinWeg ? null : <Knopf art="suggested" pill onClick={oeffnen}>SD-Karte öffnen …</Knopf>}
        </StatusPage>
      </Page>
    );
  }
  if (s.status === 'scanning') return <Page titel="Systemansagen"><StatusPage title="SD-Karte wird gelesen …" compact><Spinner gross /></StatusPage></Page>;
  if (s.status === 'error' || !s.scan) {
    return (
      <Page titel="Systemansagen">
        <Kopf titel="SD-Karte nicht lesbar" text={s.error || undefined} ton="error" />
        <Knoepfe><Knopf art="suggested" pill onClick={() => void openVolume(s.volume)}>Noch einmal versuchen</Knopf></Knoepfe>
      </Page>
    );
  }
  const scan = s.scan;
  const sum = soundsSummary(scan, profile.value, s.catalog?.systemSounds, releaseDecision.value);
  // Firefox, Safari: die neuen Ansagen warten im Paket.
  const imPaket = systemSoundsPending.value;
  if (imPaket) {
    sum.title = 'Im Paket, noch nicht auf der SD-Karte';
    sum.text = 'Bis dahin spielt die Box die alten Ansagen.';
    sum.facts = sum.facts.filter((f) => f.label !== 'Aufgespielt');
  }
  const ok = sum.state === 'ok' && !imPaket;
  const mp3 = scan.system.mp3;
  const piep = mp3?.files.find((x) => x.number === 262 && x.ext === 'mp3');
  const piepAus = async () => {
    if (!canChangeCard()) { meldung(PAKET_WARTET, PAKET_HILFE); return; }
    setPiepBusy(true);
    try {
      const key = openCardKey();
      await writeGuard.during('sounds', () => workOnCard(key, async (root) => { const dir = await root.dir(mp3!.dirName); await dir.write(piep!.name, stillesMp3()); }));
      await rescan(key);
      if (s.volume.access === 'snapshot') meldung('Piepton aus, im Paket. Noch nicht auf der SD-Karte.', PAKET_HILFE); else meldung('Piepton aus.');
    } catch (e) { meldeFehler(`Ausschalten fehlgeschlagen: ${fehlerText(e)}`); }
    setPiepBusy(false);
  };
  const files = (['mp3', 'advert'] as const).flatMap((dn) => { const sys = scan.system[dn]; return sys ? sys.files.map((x) => ({ key: `${sys.dirName}/${x.name}`, dir: sys.dirName, name: x.name })) : []; });
  return (
    <Page titel="Systemansagen">
      <Kopf titel={sum.title} text={sum.text} ton={ok ? 'ok' : 'error'} />
      {sum.duplicates ? <Kopf titel={sum.duplicates} ton="warn" /> : null}
      {sum.oversized ? <Kopf titel={sum.oversized} ton="warn" /> : null}
      <Knoepfe><Knopf art={ok ? 'default' : 'suggested'} pill icon="download" onClick={() => void ansagenDialog()}>{sum.action}</Knopf></Knoepfe>
      <Group>
        <ExpanderRow title="Mehr" subtitle="Ordner und Versionen, Piepton beim Auflegen, Ansagen anhören">
          {sum.facts.map((x) => <Row key={x.label} property title={x.label} subtitle={x.value} />)}
          {profile.value === 'tng' && mp3 && piep ? (
            istStill(piep.size) ? <Row title="Piepton beim Auflegen: aus" subtitle={`Wieder an mit „${sum.action}“.`} />
              : <Row title="Piepton beim Auflegen: an" suffix={<Knopf busy={piepBusy} onClick={piepAus}>Ausschalten</Knopf>} />
          ) : null}
          {files.length ? <Anhoeren files={files} /> : null}
        </ExpanderRow>
      </Group>
    </Page>
  );
}

export function systemAnsagen() {
  push('Systemansagen', () => <AnsagenSeite />, 'ansagen');
}

fotoModus('ansagen', (a) => { bastler(); systemAnsagen(); if (a === 'dialog') setTimeout(() => void ansagenDialog(), 300); });
