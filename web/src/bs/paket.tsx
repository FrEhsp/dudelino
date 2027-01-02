// Das Paket für die SD-Karte (Firefox, Safari): wählen, was hinein soll, packen, herunterladen, der Anleitung folgen,
// die Karte prüfen. workshop; die Logik steckt in app/pending, core/tonuino/guide, package und verify.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { formatBytes } from '../../../src/app/format';
import { holdForPackage } from '../../../src/app/packageHold';
import {
  acceptCheckedCard, BUSY_TEXT, cardChangedElsewhere, cardReading, checkReading, chooseCardFolder, copyBusy, copyOfCard, discardedPackages, discardPackage,
  finishPackage, foreignPackageChecked, makePackage, packageState, plan, previewPackage, rereadChangedCard, snapshotOfCard, startPackageDownload, takeChangedCard,
  type DownloadedPackage,
} from '../../../src/app/pending';
import { card, catalog, plat, platform } from '../../../src/app/state';
import { fileSource } from '../../../src/core/audio/source';
import { defaultGuideOs, guideSteps, namesList, needsPackageCheck, type GuideOs, type GuideStep } from '../../../src/core/tonuino/guide';
import { fat32Limits, knownFoldersMissing, type PackageContent, type PackageManifest, type PackageMode } from '../../../src/core/tonuino/package';
import { parseFolderNumber } from '../../../src/core/tonuino/sd';
import { checkCardContent, checkDownloadedPackage, checkThoroughly, replacedByPackage, type CheckResult } from '../../../src/core/tonuino/verify';
import { UPLOAD_HINT } from '../../../src/features/box/CardReader';
import {
  atText, changedElsewhereText, changeLines, CHECK_OK_TEXT, crcMismatchText, decodeFailedText, findingText, firstLines, foldersText, fromText, hiddenFilesText,
  OVER_CARD_TEXT, packageCheckText, problemText, REASON_TEXT, SAY_SPACE_FROM, spaceText, tooBigText, unreadText, type FindingText,
} from '../../../src/features/box/packageTexts';
import { isSnapshotProblem, type SnapshotProblem, type SnapshotResult } from '../../../src/platform/snapshot';
import type { StartedDownload } from '../../../src/platform/types';
import { useCardDrop } from '../../../src/ui/useCardDrop';
import { dialog, fehlerText, meldeFehler, meldung } from './fenster';
import { fotoModus } from './foto';
import { Befehl, Callout, CheckRow, Dialog, Icon, Knopf, Progress, Spinner } from './ui';
import './entdecken.css';

const SAFARI_NOTE = 'Mit Safari: vorher unter Safari > Einstellungen > Allgemein „Sichere Dateien nach dem Laden öffnen“ ausschalten. Sonst packt Safari das Paket selbst aus.';
const OHNE_PAKET = 'Hier geht alles direkt auf die SD-Karte. Ein Paket ist nur in Firefox und Safari nötig.';
const istAbbruch = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** **fett** in Texten der Anleitung. */
const Fett = ({ t }: { t: string }) => <>{t.split('**').map((s, i) => (i % 2 ? <strong key={i}>{s}</strong> : s))}</>;

/** Name der Karte im Finder: eine formatierte Karte heißt TONUINO, eine ohne Namen NO NAME. */
function finderName(mode: PackageMode, label: string | undefined): string {
  if (mode === 'full') return 'TONUINO';
  return !label || label === 'SD-Karte' ? 'NO NAME' : label;
}

// ---------- Die Karte hat sich anderswo geändert ----------
function AnderswoGeaendert({ fertig, kurz }: { fertig?: () => void; kurz?: boolean }) {
  const c = cardChangedElsewhere.value;
  const st = packageState.value;
  const p = plan.value;
  const [busy, setBusy] = useState(false);
  if (!c) return null;
  const own = st.kind === 'downloaded' ? st.at : undefined;
  const zeilen = changedElsewhereText({ packageName: c.packageName, pending: p?.count ?? 0, ownPackageAt: own });
  const nochmal = own === undefined && p ? firstLines(changeLines(p, catalog.value, true), 4, true) : [];
  const nehmen = async () => {
    setBusy(true);
    try { await takeChangedCard(); fertig?.(); } catch (e) { meldeFehler(`SD-Karte lässt sich nicht übernehmen: ${fehlerText(e)}`); } finally { setBusy(false); }
  };
  return (
    <div class="d-flex flex-column gap-2 paket-stapel" role="status">
      <Callout tone="warning" icon="exclamation-triangle">
        <strong class="d-block mb-1">SD-Karte geändert</strong>
        {zeilen.map((l) => <span key={l} class="d-block">{l}</span>)}
        {nochmal.length && !kurz ? <><span class="d-block mt-2">Geplant war:</span><ul class="mb-0 ps-3">{nochmal.map((l) => <li key={l}>{l}</li>)}</ul></> : null}
      </Callout>
      <div class="d-flex flex-wrap gap-2">
        <Knopf art="suggested" busy={busy} onClick={() => void nehmen()}>Neuen Stand übernehmen</Knopf>
        <Knopf icon="arrow-clockwise" disabled={busy} onClick={() => { rereadChangedCard(); fertig?.(); }}>SD-Karte neu einlesen</Knopf>
      </div>
    </div>
  );
}

// ---------- Anleitung: so kommt das Paket auf die SD-Karte ----------
const OS: { os: GuideOs; label: string }[] = [{ os: 'windows', label: 'Windows' }, { os: 'macos', label: 'Mac' }, { os: 'linux', label: 'Linux' }, { os: 'chromebook', label: 'Chromebook' }];

type AnleitungProps = {
  manifest: PackageManifest;
  download?: StartedDownload;
  fresh: boolean;
  cardName: string;
  onCardName: (n: string) => void;
  replacesOlder?: boolean;
  foreign?: boolean;
  verified?: boolean;
  removeOnly?: boolean;
  onStepsOpen?: (open: boolean) => void;
  /** Which computer's steps are shown (the Mac's are checked, its command can go wrong). */
  onOs?: (os: GuideOs) => void;
};

/** „Paket prüfen“: die heruntergeladene Datei zeigen, ich lese sie einmal ganz. */
function PaketPruefen({ manifest, erwartet, ok, uebersprungen, onOk, onSkip }: { manifest?: PackageManifest; erwartet: string; ok: boolean; uebersprungen: boolean; onOk: (name: string) => void; onSkip: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (ok) return <Callout tone="success" icon="check-circle">{packageCheckText({ ok: true }, erwartet)}</Callout>;
  const waehlen = async () => {
    setProblem(null);
    try {
      const [file] = await plat().pickFiles({ extensions: ['zip'], multiple: false });
      if (!file) return;
      setBusy(true);
      const r = await checkDownloadedPackage(file, manifest);
      if (r.ok) onOk(r.name); else setProblem(packageCheckText(r, erwartet));
    } catch (e) { if (!istAbbruch(e)) meldeFehler(`Paket nicht lesbar: ${fehlerText(e)}`); } finally { setBusy(false); }
  };
  return (
    <div class="d-flex flex-column gap-2 paket-stapel">
      <div class="d-flex flex-wrap align-items-center gap-2">
        <Knopf art={uebersprungen ? undefined : 'suggested'} icon="file-earmark-check" busy={busy} onClick={() => void waehlen()}>Paket prüfen</Knopf>
        {!uebersprungen ? <Knopf art="flat" onClick={onSkip}>Ohne Prüfung weiter</Knopf> : null}
      </div>
      {problem ? <Callout tone="warning">{problem}</Callout> : null}
    </div>
  );
}

function Schritt({ s, os, nr, cardName, onCardName, gate }: { s: GuideStep; os: GuideOs; nr: number; cardName: string; onCardName: (n: string) => void; gate?: ComponentChildren }) {
  const [mehr, setMehr] = useState(false);
  return (
    <li class="paket-schritt">
      <span class="paket-nr" aria-hidden="true">{nr}</span>
      <div class="d-flex flex-column gap-2 min-w-0 flex-grow-1 paket-stapel">
        <div><Fett t={s.text} /></div>
        {os === 'macos' && s.command ? (
          <label class="d-flex flex-column gap-1">
            <span class="caption dim-label">Name der SD-Karte im Finder</span>
            <input class="form-control" value={cardName} onInput={(e) => onCardName(e.currentTarget.value)} spellcheck={false} autocomplete="off" />
          </label>
        ) : null}
        {s.command ? <Befehl cmd={s.command} /> : null}
        {s.altCommands?.map((a) => <div key={a.command} class="d-flex flex-column gap-1"><span class="caption dim-label">{a.label}</span><Befehl cmd={a.command} /></div>)}
        {gate}
        {s.warnings?.map((w) => <Callout key={w} tone="warning" icon="exclamation-triangle"><Fett t={w} /></Callout>)}
        {s.troubleshoot?.length ? (
          <div>
            <Knopf art="flat" aria-expanded={mehr} onClick={() => setMehr(!mehr)}>Klappt das nicht? <Icon name={mehr ? 'chevron-up' : 'chevron-down'} /></Knopf>
            {mehr ? <div class="d-flex flex-column gap-2 mt-1">{s.troubleshoot.map((t) => <div key={t.text} class="d-flex flex-column gap-1"><span><Fett t={t.text} /></span>{t.command ? <Befehl cmd={t.command} /> : null}</div>)}</div> : null}
          </div>
        ) : null}
      </div>
    </li>
  );
}

function Anleitung(props: AnleitungProps) {
  const { manifest, download } = props;
  const [os, setOs] = useState<GuideOs>(() => defaultGuideOs(platform.peek()?.os ?? 'other'));
  const [zipName, setZipName] = useState(manifest.name);
  const [geprueft, setGeprueft] = useState(!!props.verified);
  const [uebersprungen, setUebersprungen] = useState(false);
  const meldeOs = useRef(props.onOs);
  meldeOs.current = props.onOs;
  useEffect(() => meldeOs.current?.(os), [os]);
  const steps = useMemo(() => {
    const alle = guideSteps({ os, mode: manifest.mode, fresh: props.fresh, zipName, cardLabel: props.cardName.trim() || 'NO NAME', deleteFirst: manifest.deleteFirst, deleteJunk: manifest.deleteJunk, replacesOlder: props.replacesOlder, foreign: props.foreign, files: manifest.files });
    if (props.removeOnly) return alle.filter((s) => s.kind === 'delete' || s.kind === 'check' || s.kind === 'eject' || os === 'chromebook');
    if (!download) return alle.filter((s) => s.kind !== 'wait' && !(props.verified && s.kind === 'verify-package'));
    return alle;
  }, [os, manifest, props.fresh, zipName, props.cardName, props.replacesOlder, props.foreign, props.removeOnly, download, props.verified]);
  const gateAt = steps.findIndex((s) => s.kind === 'verify-package');
  const offen = geprueft || uebersprungen || gateAt < 0;
  const gezeigt = offen ? steps : steps.slice(0, gateAt + 1);
  const meld = useRef(props.onStepsOpen);
  meld.current = props.onStepsOpen;
  useEffect(() => meld.current?.(offen), [offen, manifest.name]);
  return (
    <div class="d-flex flex-column gap-3 paket-stapel">
      {props.removeOnly ? <p class="mb-0">Dafür ist kein Paket nötig. Nur auf der SD-Karte löschen, was weg soll.</p>
        : download ? (
          <div class="list-group boxed">
            <div class="list-group-item row-item">
              <span class="row-prefix"><Icon name="file-earmark-zip" class="fs-4 text-accent" /></span>
              <span class="row-text">
                <span class="row-title text-break">{zipName}</span>
                <span class="row-sub">{formatBytes(manifest.size)} · im Download-Ordner</span>
              </span>
              <span class="row-suffix"><Knopf art="flat" icon="download" onClick={() => download.again()}>Noch einmal herunterladen</Knopf></span>
            </div>
          </div>
        ) : <p class="mb-0">Das Paket: <strong class="text-break">{zipName}</strong> ({formatBytes(manifest.size)}).{props.verified ? ' Es ist vollständig.' : ''}</p>}
      <div class="btn-group align-self-start flex-wrap" role="tablist" aria-label="Computer">
        {OS.map((t) => <button key={t.os} type="button" role="tab" aria-selected={os === t.os} class={`btn btn-secondary${os === t.os ? ' active' : ''}`} onClick={() => setOs(t.os)}>{t.label}</button>)}
      </div>
      <ol class="paket-schritte">
        {gezeigt.map((s, i) => (
          <Schritt key={`${os}-${i}`} s={s} os={os} nr={i + 1} cardName={props.cardName} onCardName={props.onCardName}
            gate={s.kind === 'verify-package' ? <PaketPruefen manifest={props.foreign ? undefined : manifest} erwartet={zipName} ok={geprueft} uebersprungen={uebersprungen} onOk={(n) => { setZipName(n); setGeprueft(true); }} onSkip={() => setUebersprungen(true)} /> : null} />
        ))}
      </ol>
      {props.removeOnly || os === 'macos' ? null : <p class="caption dim-label mb-0">In Chrome oder Edge geht es ohne Paket direkt auf die SD-Karte.</p>}
    </div>
  );
}

// ---------- Karte prüfen ----------
type Phase =
  | { kind: 'wait' }
  | { kind: 'thorough'; done: number; total: number; quick?: boolean }
  | { kind: 'problem'; text: string }
  | { kind: 'result'; ok: boolean; findings: FindingText[]; reading: SnapshotResult }
  | { kind: 'confirm-accept'; reading: SnapshotResult; back: Phase };

/** Spielt einen Titel einmal stumm durch: geht schief, wenn die Datei kaputt ist. */
async function einmalAbspielen(blob: Blob, path: string, signal?: AbortSignal): Promise<void> {
  const pcm = await plat().audio.openPcm(fileSource(blob, path.split('/').pop()));
  try { while (await pcm.next(65536)) signal?.throwIfAborted(); } finally { await pcm.close().catch(() => undefined); }
}

function useKartePruefen(o: { manifest: PackageManifest; cardName: string; onAccept?: (r: SnapshotResult) => Promise<void>; manualAccept?: boolean; zu: () => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'wait' });
  const [gruendlich, setGruendlich] = useState(false);
  const [nimmt, setNimmt] = useState(false);
  const seit = useRef(Date.now());
  const ctrl = useRef<AbortController | null>(null);
  const drop = useCardDrop('check');
  const opts = useRef(o);
  opts.current = o;
  const gr = useRef(gruendlich);
  gr.current = gruendlich;

  const reading = checkReading.value;
  useEffect(() => {
    if (!reading || reading.at < seit.current) return;
    seit.current = reading.at + 1;
    void lauf(reading.result).catch((e) => setPhase({ kind: 'problem', text: `Prüfung fehlgeschlagen: ${fehlerText(e)}` }));
  }, [reading]);
  useEffect(() => () => ctrl.current?.abort(), []);

  async function lauf(result: SnapshotResult | SnapshotProblem) {
    const { manifest, cardName, onAccept } = opts.current;
    let karte: SnapshotResult;
    if (isSnapshotProblem(result)) {
      if (result.kind !== 'empty') { setPhase({ kind: 'problem', text: problemText(result, checkReading.peek()?.source ?? 'chooser') }); return; }
      karte = { root: { kind: 'directory', name: result.label ?? '', children: [] }, label: result.label ?? '', takenAt: Date.now(), files: 0, bytes: 0, source: 'chooser' };
    } else karte = result;
    const c = new AbortController();
    ctrl.current = c;
    let res: CheckResult;
    setPhase({ kind: 'thorough', done: 0, total: 0, quick: true });
    try {
      res = await checkCardContent(karte.root, karte.label, manifest, { signal: c.signal, onProgress: (done, total) => setPhase({ kind: 'thorough', done, total, quick: true }) });
    } catch (e) {
      ctrl.current = null;
      if (istAbbruch(e)) { setPhase({ kind: 'wait' }); return; }
      throw e;
    }
    ctrl.current = null;
    const findings = res.findings.map((f) => findingText(f, cardName));
    let ok = res.ok;
    if (ok && gr.current) {
      ctrl.current = c;
      setPhase({ kind: 'thorough', done: 0, total: 0 });
      try {
        const t = await checkThoroughly(karte.root, manifest, { decode: einmalAbspielen, signal: c.signal, onProgress: (done, total) => setPhase({ kind: 'thorough', done, total }) });
        if (t.crcMismatch.length) findings.unshift({ text: crcMismatchText(t.crcMismatch) });
        if (t.decodeFailed.length) findings.unshift({ text: decodeFailedText(t.decodeFailed) });
        ok = !t.crcMismatch.length && !t.decodeFailed.length;
      } catch (e) {
        if (istAbbruch(e)) { setPhase({ kind: 'wait' }); return; }
        throw e;
      } finally { ctrl.current = null; }
    }
    if (ok && onAccept) {
      try { await onAccept(karte); } catch (e) { meldeFehler(`SD-Karte lässt sich nicht übernehmen: ${fehlerText(e)}`); }
    }
    setPhase({ kind: 'result', ok, findings, reading: karte });
  }

  const nochmal = () => { seit.current = Date.now(); setPhase({ kind: 'wait' }); chooseCardFolder('check'); };
  const uebernehmen = async (r: SnapshotResult) => {
    if (!o.onAccept) return;
    setNimmt(true);
    try { await o.onAccept(r); o.zu(); } catch (e) { meldeFehler(`SD-Karte lässt sich nicht übernehmen: ${fehlerText(e)}`); } finally { setNimmt(false); }
  };

  let body: ComponentChildren;
  let footer: ComponentChildren;
  const liest = cardReading.value?.purpose === 'check' ? cardReading.value : null;
  switch (phase.kind) {
    case 'wait':
    case 'problem':
      body = (
        <div class="d-flex flex-column gap-3 paket-stapel">
          <p class="mb-0">SD-Karte noch einmal auswählen.</p>
          {phase.kind === 'problem' ? <Callout tone="danger">{phase.text}</Callout> : null}
          <div class={`card paket-ablage${drop.over ? ' drueber' : ''}`} {...drop.handlers}>
            <Icon name="sd-card" class="fs-1 dim-label" />
            {liest ? <span class="d-flex align-items-center gap-2"><Spinner /> SD-Karte wird gelesen … {liest.files ? `${liest.files.toLocaleString('de-DE')} Dateien` : ''}</span> : null}
            <Knopf art="suggested" pill icon="folder2-open" disabled={!!liest} onClick={() => chooseCardFolder('check')}>SD-Karte auswählen</Knopf>
          </div>
          <div class="list-group boxed">
            <CheckRow title="Gründlich prüfen" subtitle="Spielt neue Titel testweise ab. Dauert länger." checked={gruendlich} onChange={setGruendlich} />
          </div>
          <p class="caption dim-label mb-0">{UPLOAD_HINT}</p>
        </div>
      );
      footer = <Knopf onClick={o.zu}>Schließen</Knopf>;
      break;
    case 'thorough':
      body = (
        <div class="d-flex flex-column gap-2 paket-stapel" role="status">
          <p class="mb-0"><strong>{phase.quick ? 'SD-Karte wird geprüft …' : 'Gründliche Prüfung …'}</strong> {phase.total ? `${formatBytes(phase.done)} von ${formatBytes(phase.total)}` : ''}</p>
          <Progress wert={phase.total ? phase.done / phase.total : undefined} label={phase.quick ? 'Prüfung' : 'Gründliche Prüfung'} />
          <p class="caption dim-label mb-0">SD-Karte stecken lassen, bis die Prüfung fertig ist.</p>
        </div>
      );
      footer = <Knopf onClick={() => ctrl.current?.abort()}>Abbrechen</Knopf>;
      break;
    case 'result': {
      const warn = phase.findings.filter((f) => f.warning);
      const err = phase.findings.filter((f) => !f.warning);
      const r = phase.reading;
      body = (
        <div class="d-flex flex-column gap-3 paket-stapel">
          {phase.ok ? <Callout tone="success" icon="check-circle">{CHECK_OK_TEXT}</Callout> : (
            <Callout tone="danger">
              <strong class="d-block mb-1">Auf der SD-Karte stimmt noch etwas nicht.</strong>
              <ul class="mb-0 ps-3 d-flex flex-column gap-2">{err.map((f) => <li key={f.text}><span>{f.text}</span>{f.command ? <div class="mt-1"><Befehl cmd={f.command} /></div> : null}</li>)}</ul>
            </Callout>
          )}
          {warn.map((f) => <Callout key={f.text} tone="warning">{f.text}</Callout>)}
          {/* Linux: mit Entf statt Umschalt+Entf gelöscht, liegt alles noch auf der SD-Karte. */}
          {r.root.children.some((c) => /^\.trash-\d+$/i.test(c.name)) ? <Callout tone="warning">Im Papierkorb der SD-Karte liegen noch gelöschte Dateien und belegen Platz. Papierkorb leeren.</Callout> : null}
          {!phase.ok && o.onAccept && o.manualAccept !== false ? <div><Knopf art="flat" onClick={() => setPhase({ kind: 'confirm-accept', reading: r, back: phase })}>SD-Karte so übernehmen, wie sie ist</Knopf></div> : null}
        </div>
      );
      footer = phase.ok ? <Knopf art="suggested" onClick={o.zu}>Fertig</Knopf> : <><Knopf onClick={o.zu}>Schließen</Knopf><Knopf art="suggested" icon="arrow-clockwise" onClick={nochmal}>Noch einmal prüfen</Knopf></>;
      break;
    }
    case 'confirm-accept':
      body = <div><strong class="d-block mb-1">SD-Karte so übernehmen, wie sie ist?</strong><p class="mb-0">Änderungen, die nicht auf der SD-Karte sind, gehen verloren.</p></div>;
      footer = <><Knopf disabled={nimmt} onClick={() => setPhase(phase.back)}>Abbrechen</Knopf><Knopf art="destructive" busy={nimmt} onClick={() => void uebernehmen(phase.reading)}>So übernehmen</Knopf></>;
      break;
  }
  return { body, footer, busy: phase.kind === 'thorough' };
}

function PruefDialog({ manifest, cardName, zu }: { manifest: PackageManifest; cardName: string; zu: () => void }) {
  const c = useKartePruefen({ manifest, cardName, onAccept: acceptCheckedCard, zu });
  return <Dialog titel="SD-Karte prüfen" zu={zu} fest={c.busy} footer={c.footer}>{c.body}</Dialog>;
}

// ---------- Wählen und packen ----------
function Gruende({ reasons }: { reasons: string[] }) {
  return <ul class="mb-0 mt-1 ps-3">{reasons.map((r) => <li key={r}>{REASON_TEXT[r as keyof typeof REASON_TEXT]}</li>)}</ul>;
}

/** Was auf der Karte gelöscht wird, wenn nichts zu entpacken ist; leer, wenn es etwas zu entpacken gibt. */
function nurLoeschen(c: PackageContent): string {
  if (c.files > 0) return '';
  return [c.deleteFirst.length ? foldersText(c.deleteFirst) : '', c.deleteJunk.length ? hiddenFilesText(c.deleteJunk.length) : ''].filter(Boolean).join(' und ');
}

function Waehlen({ fehler, start, zu, wartet }: { fehler: string | null; start: (mode: PackageMode, removeOnly: boolean) => void; zu: () => void; wartet: DownloadedPackage | null }) {
  const p = plan.value;
  const cat = catalog.value;
  const [gewaehlt, setGewaehlt] = useState<PackageMode | null>(null);
  const sizes = useMemo(() => ({ changes: previewPackage('changes'), full: previewPackage('full') }), [p]);
  if (!p || !sizes.changes || !sizes.full) {
    return <Dialog titel="Paket für die SD-Karte" zu={zu} footer={<Knopf onClick={zu}>Schließen</Knopf>}><p class="mb-0">SD-Karte noch nicht eingelesen.</p></Dialog>;
  }
  const beides = p.count > 0 && !p.fresh;
  const nichts = p.count === 0 && sizes.full.files === 0;
  const mode: PackageMode = p.count === 0 ? 'full' : p.fresh ? 'changes' : (gewaehlt ?? p.recommend);
  const removeOnly = mode === 'changes' && sizes.changes.files === 0 && (sizes.changes.deleteFirst.length > 0 || sizes.changes.deleteJunk.length > 0);
  const bytes = mode === 'full' ? sizes.full.bytes : sizes.changes.bytes;
  const limits = fat32Limits(mode === 'full' ? sizes.full : sizes.changes);
  const tree = copyOfCard();
  const unread = mode === 'full' && cat && tree ? knownFoldersMissing(Object.keys(cat.folders), tree) : [];
  const zeilen = firstLines(changeLines(p, cat, true), 8, true);
  const busy = copyBusy.value;
  const nurWeg = nurLoeschen(sizes.changes);
  const ersetzt = wartet && (wartet.manifest.deleteFirst.length || wartet.manifest.mode === 'full');
  return (
    <Dialog titel="Paket für die SD-Karte" zu={zu} groesse="md"
      footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" icon={removeOnly ? undefined : 'download'} disabled={busy || nichts || limits.tooBig.length > 0} onClick={() => start(mode, removeOnly)}>{removeOnly ? 'Weiter' : 'Paket herunterladen'}</Knopf></>}>
      <div class="d-flex flex-column gap-3 paket-stapel">
        {busy ? <Callout>{BUSY_TEXT}</Callout> : null}
        {wartet ? <Callout tone={ersetzt ? 'warning' : 'info'}>{ersetzt ? `Das neue Paket ersetzt das Paket ${fromText(wartet.at)}. Wurde dafür auf der SD-Karte schon gelöscht oder formatiert, ist das nur noch im Paket ${fromText(wartet.at)}.` : `Das neue Paket ersetzt das Paket ${fromText(wartet.at)}.`}</Callout> : null}
        {p.count > 0 ? (
          <div>
            <h2 class="heading mb-1">Das kommt auf die SD-Karte</h2>
            <ul class="mb-0 ps-3">{zeilen.map((l) => <li key={l}>{l}</li>)}</ul>
          </div>
        ) : null}
        {nichts ? <p class="mb-0">Nichts auf der SD-Karte und nichts zu packen.</p>
          : p.fresh && p.count > 0 ? <p class="mb-0">Alles für die neue SD-Karte kommt in ein Paket ({formatBytes(sizes.changes.bytes)}).</p>
            : !beides ? <p class="mb-0">Alles Lesbare von der SD-Karte kommt sortiert in ein Paket ({formatBytes(sizes.full.bytes)}), zum Neuaufbauen oder Sichern.</p>
              : (
                <div class="list-group boxed" role="radiogroup" aria-label="Was kommt ins Paket?">
                  <CheckRow radio name="paket-art" checked={mode === 'changes'} onChange={() => setGewaehlt('changes')} title="Nur die Änderungen"
                    subtitle={nurWeg ? `Kein Paket nötig. Nur auf der SD-Karte löschen: ${nurWeg}.` : <>
                      <span class="d-block">Ein Paket mit dem Neuen ({formatBytes(sizes.changes.bytes)}), zum Entpacken auf die SD-Karte.</span>
                      {sizes.changes.deleteFirst.length ? <span class="d-block">Vorher auf der SD-Karte löschen: {foldersText(sizes.changes.deleteFirst)}.</span> : null}
                      {sizes.changes.deleteJunk.length ? <span class="d-block">Dazu von Hand löschen: {hiddenFilesText(sizes.changes.deleteJunk.length)}.</span> : null}
                    </>} />
                  <CheckRow radio name="paket-art" checked={mode === 'full'} onChange={() => setGewaehlt('full')}
                    title={<>SD-Karte komplett neu aufbauen {p.recommend === 'full' ? <span class="badge rounded-pill text-bg-primary bg-opacity-10 text-accent ms-1">Empfohlen</span> : null}</>}
                    subtitle={<>Alles, was auf die SD-Karte gehört ({formatBytes(sizes.full.bytes)}). SD-Karte formatieren, dann das Paket entpacken. Am gründlichsten, und zugleich eine Sicherung.{p.recommend === 'full' ? <Gruende reasons={p.reasons} /> : null}</>} />
                </div>
              )}
        {limits.tooBig.length ? <Callout tone="danger">{tooBigText(limits.tooBig)}</Callout> : null}
        {mode === 'full' && limits.overCard ? <Callout tone="warning">{OVER_CARD_TEXT}</Callout> : null}
        {unread.length ? <Callout tone="warning">{unreadText(unread)}</Callout> : null}
        {!nichts && !removeOnly && bytes > SAY_SPACE_FROM ? <p class="caption dim-label mb-0">{spaceText(bytes)}</p> : null}
        {!nichts && !removeOnly && platform.value?.os === 'macos' ? <Callout tone="warning">{SAFARI_NOTE}</Callout> : null}
        {fehler ? <Callout tone="danger">{fehler}</Callout> : null}
      </div>
    </Dialog>
  );
}

type Ansicht =
  | { kind: 'choose' }
  | { kind: 'build'; mode: PackageMode; done: number; total: number }
  | { kind: 'ready'; blob: Blob; manifest: PackageManifest }
  | { kind: 'guide' }
  | { kind: 'remove-only'; manifest: PackageManifest }
  | { kind: 'check'; manifest: PackageManifest };

export type PaketSchritt = 'choose' | 'guide' | 'check';

function PaketDialog({ schritt, zu }: { schritt: PaketSchritt; zu: () => void }) {
  const [view, setView] = useState<Ansicht>(() => {
    const st = packageState.peek();
    if (st.kind === 'downloaded' && schritt === 'guide') return { kind: 'guide' };
    if (st.kind === 'downloaded' && schritt === 'check') return { kind: 'check', manifest: st.manifest };
    return { kind: 'choose' };
  });
  const [fehler, setFehler] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [stepsOpen, setStepsOpen] = useState<{ name: string; open: boolean } | null>(null);
  const [guideOs, setGuideOs] = useState<GuideOs | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  const st = packageState.value;
  const label = snapshotOfCard.value?.label;
  const inHand = view.kind === 'build' || view.kind === 'ready';
  useEffect(() => (inHand ? holdForPackage() : undefined), [inHand]);

  const laden = (blob: Blob, manifest: PackageManifest) => {
    try { startPackageDownload(blob, manifest); setView({ kind: 'guide' }); } catch (e) { setFehler(fehlerText(e)); setView({ kind: 'choose' }); }
  };
  const packen = async (mode: PackageMode, removeOnly: boolean) => {
    setFehler(null);
    const c = new AbortController();
    ctrl.current = c;
    if (!removeOnly) setView({ kind: 'build', mode, done: 0, total: 0 });
    try {
      const built = await makePackage(mode, { signal: c.signal, onProgress: (done, total) => setView({ kind: 'build', mode, done, total }) });
      if (removeOnly) setView({ kind: 'remove-only', manifest: built.manifest });
      // Nur Safari verlangt nach dem Packen einen neuen Klick; Firefox lädt auch so herunter.
      else if (built.needsClick && 'GestureEvent' in window) setView({ kind: 'ready', blob: built.blob, manifest: built.manifest });
      else laden(built.blob, built.manifest);
    } catch (e) {
      if (!istAbbruch(e)) setFehler(fehlerText(e));
      setView({ kind: 'choose' });
    } finally { ctrl.current = null; }
  };

  if (cardChangedElsewhere.value && (view.kind === 'choose' || view.kind === 'ready')) {
    return <Dialog titel="Erst die SD-Karte neu übernehmen" zu={zu} footer={<Knopf onClick={zu}>Schließen</Knopf>}><AnderswoGeaendert fertig={zu} /></Dialog>;
  }
  switch (view.kind) {
    case 'choose':
      return <Waehlen fehler={fehler} start={(m, r) => void packen(m, r)} zu={zu} wartet={st.kind === 'downloaded' ? st : null} />;
    case 'build':
      return (
        <Dialog titel="Paket für die SD-Karte" zu={() => ctrl.current?.abort()} fest footer={<Knopf onClick={() => ctrl.current?.abort()}>Abbrechen</Knopf>}>
          <div class="d-flex flex-column gap-2 paket-stapel" role="status">
            <p class="mb-0"><strong>Paket wird gepackt …</strong> {view.total ? `${formatBytes(view.done)} von ${formatBytes(view.total)}` : ''}</p>
            <Progress wert={view.total ? view.done / view.total : undefined} label="Paket packen" />
            <p class="caption dim-label mb-0">{view.mode === 'full' ? 'Alle Dateien der SD-Karte werden gelesen. SD-Karte stecken lassen.' : 'Die geänderten Ordner werden gelesen. SD-Karte stecken lassen.'}</p>
          </div>
        </Dialog>
      );
    case 'ready':
      return (
        <Dialog titel="Paket für die SD-Karte" zu={zu} footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" icon="download" onClick={() => laden(view.blob, view.manifest)}>Paket speichern</Knopf></>}>
          <div class="paket-stapel"><Callout tone="success" icon="check-circle">Paket fertig ({formatBytes(view.manifest.size)}).</Callout></div>
        </Dialog>
      );
    case 'guide': {
      if (st.kind !== 'downloaded') return <Waehlen fehler={fehler} start={(m, r) => void packen(m, r)} zu={zu} wartet={null} />;
      const m = st.manifest;
      const offen = stepsOpen?.name === m.name ? stepsOpen.open : !needsPackageCheck(m);
      // Deleting, formatting or the Mac's command: checking is the way forward. Otherwise „Fertig“; the next reading checks quietly.
      const pruefenZuerst = m.mode === 'full' || m.deleteFirst.length > 0 || guideOs === 'macos';
      const pruefen = () => setView({ kind: 'check', manifest: m });
      return (
        <Dialog titel="Paket auf die SD-Karte bringen" zu={zu} groesse="lg"
          footer={<><Knopf onClick={zu}>Später</Knopf>{offen ? <>
            <Knopf art={pruefenZuerst ? 'suggested' : undefined} icon="check-circle" onClick={pruefen}>SD-Karte prüfen</Knopf>
            <Knopf art={pruefenZuerst ? undefined : 'suggested'} onClick={() => { if (finishPackage()) zu(); else pruefen(); }}>Fertig</Knopf>
          </> : null}</>}>
          <Anleitung manifest={m} download={st.download} fresh={plan.value?.fresh ?? false} cardName={name ?? finderName(m.mode, label)} onCardName={setName}
            replacesOlder={discardedPackages.value > 0} onStepsOpen={(o) => setStepsOpen({ name: m.name, open: o })} onOs={setGuideOs} />
        </Dialog>
      );
    }
    case 'remove-only':
      return (
        <Dialog titel={view.manifest.deleteFirst.length || view.manifest.removeOnly.length ? 'Ordner auf der SD-Karte löschen' : 'Versteckte Dateien auf der SD-Karte löschen'} zu={zu} groesse="lg"
          footer={<><Knopf onClick={zu}>Später</Knopf><Knopf art="suggested" icon="check-circle" onClick={() => setView({ kind: 'check', manifest: view.manifest })}>SD-Karte prüfen</Knopf></>}>
          <Anleitung manifest={view.manifest} fresh={false} cardName={name ?? finderName('changes', label)} onCardName={setName} removeOnly />
        </Dialog>
      );
    case 'check':
      return <PruefDialog manifest={view.manifest} cardName={name ?? finderName(view.manifest.mode, label)} zu={zu} />;
  }
}

/**
 * Das Paket für die eingelesene Karte (Box-Menü, Hauptmenü im Paket-Modus, „Paket herunterladen“ nach Reparaturen).
 * Ohne Schritt: die Anleitung, solange ein Paket wartet, sonst die Wahl. Wartet ein Paket und es soll etwas Neues
 * an die Karte, sagt zuerst paketWartet(), was zu tun ist.
 */
export function paket(schritt?: PaketSchritt) {
  if (card.peek()?.volume.access !== 'snapshot') { meldung(OHNE_PAKET); return; }
  const wartet = packageState.peek().kind === 'downloaded';
  void dialog((zu) => <PaketDialog schritt={schritt ?? (wartet ? 'guide' : 'choose')} zu={() => zu()} />);
}

// ---------- Ein Paket wartet: erst auf die SD-Karte bringen ----------
function deletedQuestion(m: PackageManifest): string | null {
  if (m.mode === 'full') return 'SD-Karte für dieses Paket schon formatiert?';
  if (!m.deleteFirst.length) return null;
  if (m.deleteFirst.length === 1) return `Ordner ${m.deleteFirst[0]} auf der SD-Karte schon gelöscht?`;
  return `Ordner auf der SD-Karte schon gelöscht (${namesList(m.deleteFirst)})?`;
}

function WartetDialog({ zu }: { zu: () => void }) {
  const st = packageState.value;
  const [frage, setFrage] = useState<'none' | 'ask-deleted' | 'keep' | 'discard'>('none');
  const geh = (s: PaketSchritt) => { zu(); paket(s); };
  if (cardChangedElsewhere.value) return <Dialog titel="Erst die SD-Karte neu übernehmen" zu={zu}><AnderswoGeaendert fertig={zu} kurz /></Dialog>;
  if (st.kind !== 'downloaded') return <Dialog titel="Paket" zu={zu} footer={<Knopf onClick={zu}>Schließen</Knopf>}><p class="mb-0">Kein Paket wartet mehr.</p></Dialog>;
  const q = deletedQuestion(st.manifest);
  if (frage === 'ask-deleted' && q) {
    return (
      <Dialog titel="Paket verwerfen?" zu={zu} footer={<><Knopf onClick={() => setFrage('none')}>Abbrechen</Knopf><Knopf onClick={() => setFrage('keep')}>Ja, schon {st.manifest.mode === 'full' ? 'formatiert' : 'gelöscht'}</Knopf><Knopf art="destructive" onClick={() => setFrage('discard')}>Nein, noch nicht</Knopf></>}>
        <p class="mb-0">{q}</p>
      </Dialog>
    );
  }
  if (frage === 'keep') {
    return (
      <Dialog titel="Das Paket wird noch gebraucht" zu={zu} footer={<Knopf art="suggested" icon="book" onClick={() => geh('guide')}>So geht’s</Knopf>}>
        <p class="mb-0">{st.manifest.mode === 'full' ? 'Was auf der SD-Karte war, ist jetzt nur noch im Paket.' : 'Was in diesen Ordnern war, ist jetzt nur noch im Paket.'}</p>
      </Dialog>
    );
  }
  if (frage === 'discard') {
    return (
      <Dialog titel="Paket verwerfen?" zu={zu} footer={<><Knopf onClick={() => setFrage('none')}>Abbrechen</Knopf><Knopf art="destructive" onClick={() => { discardPackage(); zu(); }}>Paket verwerfen</Knopf></>}>
        <p class="mb-0">{st.restored ? 'Was im Paket ist, kommt dann nicht auf die SD-Karte. Das Paket im Download-Ordner wird nicht mehr gebraucht.' : 'Die Änderungen bleiben und kommen ins nächste Paket. Das Paket im Download-Ordner wird nicht mehr gebraucht.'}</p>
      </Dialog>
    );
  }
  return (
    <Dialog titel="Erst das Paket auf die SD-Karte bringen" zu={zu}
      footer={<><Knopf icon="book" onClick={() => geh('guide')}>So geht’s</Knopf><Knopf art="suggested" icon="check-circle" onClick={() => geh('check')}>SD-Karte prüfen</Knopf></>}>
      <p>Paket {atText(st.at)} heruntergeladen{st.restored ? `: „${st.manifest.name}“` : ''}. Noch nicht entpackt und geprüft.</p>
      <Knopf art="flat" onClick={() => setFrage(q ? 'ask-deleted' : 'discard')}>Noch nicht entpackt? Paket verwerfen</Knopf>
    </Dialog>
  );
}

/** Statt einer Arbeit, die die Ordner der Karte ändert, solange ein Paket wartet (canChangeCard() ist falsch). */
export function paketWartet() {
  void dialog((zu) => <WartetDialog zu={() => zu()} />);
}

// ---------- Werkstatt: Paket auf die SD-Karte bringen ----------
type Werk = { kind: 'pick' } | { kind: 'guide'; manifest: PackageManifest; own: boolean } | { kind: 'check'; manifest: PackageManifest; own: boolean };

function Ersetzt({ r }: { r: { folders: string[]; appFiles: boolean } }) {
  const cat = catalog.value;
  const zeile = (name: string) => {
    const n = parseFolderNumber(name);
    const title = n !== null ? cat?.folders[name]?.title : undefined;
    const own = title && title !== `Ordner ${name}` ? ` („${title}“)` : '';
    if (n !== null) return `Ordner ${name}${own}`;
    return /^(mp3|advert)$/i.test(name) ? `Ordner ${name} (Systemansagen)` : `Ordner „${name}“`;
  };
  return (
    <Callout tone="warning" icon="exclamation-triangle">
      <strong class="d-block mb-1">Das Paket ersetzt etwas auf der SD-Karte</strong>
      <ul class="mb-1 ps-3">
        {r.folders.map((f) => <li key={f}>{zeile(f)}</li>)}
        {r.appFiles ? <li>Die Namen und Bilder der Box{cat?.name ? ` („${cat.name}“)` : ''}, auch für die anderen Ordner</li> : null}
      </ul>
      <span>Was ersetzt wird, ist danach weg.</span>
    </Callout>
  );
}

function FremdPruefen({ manifest, own, cardName, zu, zurueck }: { manifest: PackageManifest; own: boolean; cardName: string; zu: () => void; zurueck: ComponentChildren }) {
  const onAccept = async (r: SnapshotResult) => { if (own) return acceptCheckedCard(r); await foreignPackageChecked(r, manifest.name); };
  const c = useKartePruefen({ manifest, cardName, onAccept, manualAccept: own, zu });
  return (
    <Dialog titel="SD-Karte prüfen" zu={zu} fest={c.busy} start={zurueck} footer={c.footer}>
      <div class="d-flex flex-column gap-3 paket-stapel">{c.body}{own ? null : <AnderswoGeaendert fertig={zu} />}</div>
    </Dialog>
  );
}

function PaketAufKarte({ zu }: { zu: () => void }) {
  const [step, setStep] = useState<Werk>({ kind: 'pick' });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState<string | null>(null);
  const [ersetzOk, setErsetzOk] = useState(false);
  const reading = snapshotOfCard.value;
  const label = reading?.label;
  const neu = () => { setProblem(null); setStep({ kind: 'pick' }); };
  const zurueck = step.kind !== 'pick' ? <Knopf art="flat" circular icon="chevron-left" label="Anderes Paket" onClick={neu} /> : undefined;
  const waehlen = async () => {
    setProblem(null);
    try {
      const [file] = await plat().pickFiles({ extensions: ['zip'], multiple: false });
      if (!file) return;
      setBusy(true);
      setErsetzOk(false);
      const st = packageState.peek();
      if (st.kind === 'downloaded') {
        const mine = await checkDownloadedPackage(file, st.manifest);
        if (mine.ok) { setName(null); setStep({ kind: 'guide', manifest: mine.manifest, own: true }); return; }
      }
      const r = await checkDownloadedPackage(file);
      if (r.ok) { setName(null); setStep({ kind: 'guide', manifest: r.manifest, own: false }); }
      else setProblem(r.reason === 'not-finished' ? 'Paket nicht vollständig heruntergeladen.' : 'Das ist kein TonUINO-Paket.');
    } catch (e) { if (!istAbbruch(e)) meldeFehler(`Paket nicht lesbar: ${fehlerText(e)}`); } finally { setBusy(false); }
  };
  if (step.kind === 'pick') {
    return (
      <Dialog titel="Paket auf die SD-Karte bringen" zu={zu} footer={<Knopf art="suggested" icon="file-earmark-zip" busy={busy} onClick={() => void waehlen()}>Paket auswählen</Knopf>}>
        <p class={problem ? undefined : 'mb-0'}>Ein heruntergeladenes oder erhaltenes Paket entpacken und die SD-Karte damit vergleichen.</p>
        {problem ? <div class="paket-stapel"><Callout tone="warning">{problem}</Callout></div> : null}
      </Dialog>
    );
  }
  const cardName = name ?? finderName(step.manifest.mode, label);
  if (step.kind === 'check') return <FremdPruefen key={step.manifest.name} manifest={step.manifest} own={step.own} cardName={cardName} zu={zu} zurueck={zurueck} />;
  const pruefen = () => setStep({ kind: 'check', manifest: step.manifest, own: step.own });
  const ersetzt = !step.own && reading ? replacedByPackage(reading.root, step.manifest) : null;
  if (ersetzt && (ersetzt.folders.length || ersetzt.appFiles) && !ersetzOk) {
    return (
      <Dialog titel="Paket auf die SD-Karte bringen" zu={zu} start={zurueck} footer={<><Knopf onClick={neu}>Anderes Paket</Knopf><Knopf art="destructive" onClick={() => setErsetzOk(true)}>Verstanden, weiter</Knopf></>}>
        <div class="paket-stapel"><Ersetzt r={ersetzt} /></div>
      </Dialog>
    );
  }
  return (
    <Dialog titel="Paket auf die SD-Karte bringen" zu={zu} groesse="lg" start={zurueck} footer={<Knopf art="suggested" icon="check-circle" onClick={pruefen}>SD-Karte prüfen</Knopf>}>
      {!step.own && !reading ? <div class="mb-3"><Callout>SD-Karte nicht eingelesen: Ob das Paket etwas ersetzt, ist unbekannt.</Callout></div> : null}
      <Anleitung manifest={step.manifest} fresh={false} cardName={cardName} onCardName={setName} foreign={!step.own} verified />
    </Dialog>
  );
}

/** Werkstatt › Paket auf die SD-Karte bringen: ein früheres oder fremdes Paket entpacken und die Karte prüfen. */
export function paketAufKarte() {
  if (!plat().cardSnapshot) { meldung(`${OHNE_PAKET} Ein erhaltenes Paket wie jede ZIP-Datei auf die SD-Karte entpacken.`, undefined, 8); return; }
  void dialog((zu) => <PaketAufKarte zu={() => zu()} />);
}

fotoModus('paket', (a) => {
  // „einlesen“: die Karte wie in Firefox über die Ordnerauswahl einlesen (für Fotos ohne Ordnerzugriff).
  if (a === 'einlesen') chooseCardFolder('card');
  else if (a === 'aufkarte') paketAufKarte();
  else if (a === 'wartet') paketWartet();
  else paket(a === 'guide' || a === 'check' ? a : undefined);
});
