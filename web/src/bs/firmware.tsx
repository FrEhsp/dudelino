// Firmware aufspielen (firmware.ts der GTK-App, FirmwareTool.tsx und FirmwareBaukasten.tsx in 0.7.4): Platine, Tasten,
// Extras oder Firmware, Verhalten, Aufspielen. Die Regeln sind wizard.ts, das Aufspielen flashsession.ts.
// Ohne die gezeichneten Bilder der Extras (Baukasten-Regel): Auswahl als Listen. Im Browser wählt man die Box einmal im
// Auswahlfenster des Browsers (wie PortPicker.tsx).
import type { ComponentChildren } from 'preact';
import { effect } from '@preact/signals';
import { useEffect, useRef, useState } from 'preact/hooks';
import { FirmwareDownloadError, describeFlashError, describePortError, downloadFirmwareFile, type FlashProblem } from '../core/firmware/flash';
import { toIntelHex } from '../core/firmware/intelhex';
import { BOARDS, VARIANTS, askShutdown, firmwareFileName, getBoard, usbFiltersFor, usesCh340, type BoardInfo, type Stk500Board } from '../core/firmware/variants';
import { WRITE_CARD_TEXT, choiceStatus, tngOfChoice, normalizeChoice, choiceSummary, isBaukastenBoard, type BaukastenManifest, type ExtrasChoice } from '../core/firmware/baukasten';
import { CHIP_SYMPTOM_TEXT, CHIP_TEXTS, MH2024K16SS_TEXT } from '../core/firmware/mp3chip';
import { CHECKED_TNG, standTitle, invertKind } from '../core/firmware/tngstands';
import { normalizeBoxAddress } from '../core/tonuino/esp32';
import { keyCount } from '../core/tonuino/adminkeys';
import { noteBoxFirmware, plat, profile, setProfile, settings } from '../app/state';
import { formatBytes } from '../app/format';
import { probeBox } from '../features/workshop/detect';
import { dateTime } from '../features/workshop/logbook';
import { flashSession as session, type SavedFirmware } from '../features/workshop/flashsession';
import { logSession } from '../features/workshop/logsession';
import { knownBuild, knownChoice } from '../features/workshop/boxbuild';
import { baukastenManifest, localFetch, APP_BASE } from '../features/workshop/ExtrasPanel';
import { baukasten, firmwareName, firmwareTeile, knopfName, knopfPins, lichtName, lichtPins, loetplanFuer, wahlAusLoetplan, type Teil } from '../features/workshop/baukastenWahl';
import { loetplanWahl, waehle } from '../features/workshop/loetplan';
import { boxPunkte, draftFrom, knowledge, verhalten, visibleParts, wishOf, type Draft } from '../features/workshop/verhalten';
import { readStartSettings, judgeSettings, type SettingsVerdict } from '../features/workshop/aftercheck';
import { needsChooser, noChooserHint, portDetail, preselectPort, rankPorts, suggestBoards } from '../features/workshop/ports';
import { chooserMissHint, nextChooserMiss, type ChooserMiss } from '../features/workshop/usbhelp';
import {
  ASK_SHUTDOWN_FIRST, SHUTDOWN_CHOICES, acceptUnchecked, baukastenChoice, baukastenProblem, boxMayBeChanged, chooseBoard, chooseExtras, chooseFirmware, chooseShutdown, chooseVariant,
  esp32Guide, firmwareLabel, firmwareVersion, flashHints, flashPhases, goTo, guessFromInfo, guessText, holdAgainFits, keepsText, loadBaukasten, loadReadyMade, nextStep, nextSteps,
  percent, phaseIndex, pickReadyMade, previousStep, readOwnFirmware, readyMadeAllowed, shutdownAdvice, sourceBlocker, stepsFor, successFacts, successTechnical, uncheckedText,
  variantAdvice, variantsFor, versionFacts, versionText, wantedBuildId, type FirmwareChoice, type WizardState, type WizardStep,
} from '../features/workshop/wizard';
import type { SerialPortInfo } from '../platform/types';
import { fehlerText, linkOeffnen, meldeFehler, meldung, push, schmal } from './fenster';
import { fotoModus } from './foto';
import { Callout, CheckRow, ExpanderRow, Group, Icon, Knopf, Page, Progress, Row, SchrittNr, Spinner, SwitchRow } from './ui';
import { Saetze, WoMarke } from './saetze';
import { Kopf, Knoepfe, useAnschluesse } from './leser';
import { bastler, logbuch } from './bastler';
import { loetplanSeite } from './loetplan';
import { usbHilfe } from './usbhilfe';
import { systemAnsagen } from './ansagen';
import { boxEinstellen } from './boxeinstellen';
import { boxTesten } from './boxpruefen';
import { spezialkarten } from './spezialkarten';
import './bastler.css';

const SHUTDOWN_SHORT: Record<string, string> = { switch: 'Schalter oder Powerbank', pololu: 'Pololu-Schalter', traeger: 'CubieKid- oder Trägerplatine', unknown: 'Unbekannt' };
const TITLES: Record<WizardStep, string> = { board: 'Welche Platine steckt in der Box?', variant: 'Wie viele Tasten hat die Box?', source: 'Welche Firmware soll auf die Box?', verhalten: 'Verhalten der Box', flash: 'Box anschließen und aufspielen' };
const set = (w: WizardState) => (session.wizard.value = w);
const now = () => session.wizard.value;

// Was nur diese Seite weiß (0.7.4: useState); bleibt beim Zurückgehen erhalten wie in der GTK-App.
interface Lokal {
  probe: { kind: 'idle' | 'busy' | 'unnamed' | 'silent' } | { kind: 'failed'; problem: FlashProblem };
  quelle: 'download' | 'file' | null;
  /** Für welche Platine `quelle` gilt, und für welche Platine mit wie vielen Tasten zuletzt geladen wurde. */
  quelleFuer: string; laedFuer: string; laed: object | boolean; problem: FlashProblem | null; fileProblem: FlashProblem | null; liest: boolean; gehalten: boolean;
  build: { busy: boolean; problem: FlashProblem | null; wofuer: string };
  pruefung: null | { step: 'wait' | 'reading' } | { step: 'error'; message: string } | { step: 'done'; verdict: SettingsVerdict };
  mehrOffen?: boolean;
}
const lokal: Lokal = { probe: { kind: 'idle' }, quelle: null, quelleFuer: '', laedFuer: '', laed: false, problem: null, fileProblem: null, liest: false, gehalten: false, build: { busy: false, problem: null, wofuer: '' }, pruefung: null };
let neu = () => {};
// Jeder Lauf fängt neu an: die Einstellungen danach neu lesen, auch wenn die alte Firmware zurückkommt, und Play/Pause
// für den nächsten neu bestätigen (K8).
let lief = false;
effect(() => {
  const laeuft = session.run.value.phase === 'running';
  if (laeuft && !lief) lokal.pruefung = null;
  if (!laeuft && lief) lokal.gehalten = false;
  lief = laeuft;
});
let manifest: BaukastenManifest | null | 'failed' = null;

// ====================================================================== Bausteine

interface Eintrag { id: string; titel: string; text?: string; suffix?: string; sperre?: string }
/** Eine Auswahl als Zeilen mit Kreis (wie die Kacheln in 0.7.4). */
function Auswahl({ eintraege, wert, onPick, name }: { eintraege: Eintrag[]; wert: string | undefined; onPick: (id: string) => void; name: string }) {
  // Am Handy steht der Zusatz (z. B. der Chip) unter dem Text statt daneben, sonst quetscht er den Titel (Audit Web 1, Nr. 61).
  const eng = schmal.value;
  return (
    <>
      {eintraege.map((e) => {
        // Steht der Chip schon im Text („… mit LGT8F328P.“), nicht noch einmal darunter (Audit 2, Nr. 51).
        const unter = [e.text, eng && e.suffix && !e.text?.includes(e.suffix) ? e.suffix : undefined, e.sperre].filter(Boolean);
        return (
          <CheckRow key={e.id} radio name={name} checked={e.id === wert} disabled={!!e.sperre} onChange={(v) => { if (v && e.id !== wert) onPick(e.id); }}
            title={e.titel} subtitle={unter.length ? <span class="text-pre">{unter.join('\n')}</span> : undefined}
            suffix={e.suffix && !eng ? <span class="dim-label caption">{e.suffix}</span> : undefined} />
        );
      })}
    </>
  );
}

/** Ein Problem wie ProblemView in 0.7.4: was passiert ist, was du tun kannst, Knöpfe, Details. */
function Problem({ problem, children, onFlashAnyway }: { problem: FlashProblem; children?: ComponentChildren; onFlashAnyway?: () => void }) {
  const a = problem.action;
  const serial = plat().serial as any;
  const extra = a?.kind === 'link' ? <Knopf art="suggested" pill icon="box-arrow-up-right" onClick={() => linkOeffnen(a.url)}>{a.label}</Knopf>
    : a?.kind === 'usb-access-setup' && serial.setupAccess ? <Knopf art="suggested" pill onClick={() => void serial.setupAccess().then(() => meldung('USB-Zugriff eingerichtet. Box neu einstecken.'), (e: unknown) => meldeFehler(`Das Einrichten hat nicht geklappt: ${fehlerText(e)}`))}>{a.label}</Knopf>
    : a?.kind === 'flash-anyway' && onFlashAnyway ? <Knopf pill onClick={onFlashAnyway}>{a.label}</Knopf> : null;
  return (
    <>
      <Kopf titel={problem.title} text={problem.explanation} ton={problem.code === 'aborted' ? 'neutral' : 'error'} />
      {problem.steps?.length ? (
        <Group title="Was hilft">
          {problem.steps.map((s, i) => <Row key={i} prefix={<SchrittNr n={i + 1} />} title={s} />)}
          {problem.link ? <Row title={problem.link.label} extern onClick={() => linkOeffnen(problem.link!.url)} /> : null}
          {problem.code?.startsWith('port-') ? <Row title="Mehr Hilfe bei USB-Problemen" chevron onClick={usbHilfe} /> : null}
        </Group>
      ) : null}
      {extra || children ? <Knoepfe>{extra}{children}</Knoepfe> : null}
      {problem.technical ? <Group><ExpanderRow title="Technische Details"><Row title={<span class="font-monospace small text-break">{problem.technical}</span>} /></ExpanderRow></Group> : null}
    </>
  );
}

/** Anschluss der Box wählen (PortPicker.tsx): am Computer alle Anschlüsse, im Browser die einmal erlaubten. */
function Anschluss({ board, children }: { board?: BoardInfo; children?: ComponentChildren }) {
  const p = plat();
  const web = needsChooser(p.serial);
  const { ports, neu: liesNeu, geladen } = useAnschluesse();
  const ranked = rankPorts(ports, board);
  const gewaehlt = session.port.value;
  const [fragt, setFragt] = useState(false);
  const [verfehlt, setVerfehlt] = useState<ChooserMiss>(null);
  const [gesperrt, setGesperrt] = useState(false);
  useEffect(() => {
    if (!geladen) return;
    const behalten = gewaehlt ? ranked.find((r) => r.port.id === gewaehlt.id)?.port : undefined;
    const next = behalten ?? preselectPort(ranked, gewaehlt?.id);
    if (next?.id !== gewaehlt?.id) session.port.value = next;
  }, [ports, geladen]);
  if (!p.capabilities.serial) return <Row icon="exclamation-triangle" iconTone="warning" title="Dieser Browser kann nicht mit der Box sprechen" subtitle="Geht mit Chrome, Edge oder Firefox ab Version 151 auf einem Computer." chevron onClick={usbHilfe} />;
  const waehlen = async (alle: boolean) => {
    if (!p.serial.request) return;
    setFragt(true); setGesperrt(false);
    const start = Date.now();
    try {
      const filters = alle ? [] : board && board.usb.length ? usbFiltersFor(board) : undefined;
      const info = await p.serial.request(filters);
      const keinFenster = !info && noChooserHint(Date.now() - start, p.serial.mayAskForAddon);
      setGesperrt(keinFenster);
      if (!keinFenster) setVerfehlt((m) => nextChooserMiss(m, { kind: 'chooser-closed', chosen: !!info, filtered: !!filters?.length }));
      if (info) { try { localStorage.setItem('tonuino-studio:serial-picked', '1'); } catch { /* egal */ } await liesNeu(); session.port.value = info; }
    } catch (e) { meldeFehler(`Auswahl fehlgeschlagen: ${fehlerText(e)}`); }
    setFragt(false);
  };
  const hinweis = verfehlt ? chooserMissHint({ os: p.os, filtered: verfehlt.filtered, ch340: usesCh340(undefined, board), desktop: !web, phone: !!p.mobile }) : null;
  return (
    <>
      <div class="list-group boxed" role="radiogroup" aria-label="USB-Anschluss der Box">
        {ranked.map((r) => (
          <CheckRow key={r.port.id} radio name="bs-fw-anschluss" checked={r.port.id === gewaehlt?.id} onChange={() => (session.port.value = r.port)}
            title={r.port.label} subtitle={portDetail(r.port) || undefined} suffix={r.fits ? <span class="badge text-bg-success">{board ? 'passt' : 'wohl die Box'}</span> : undefined} />
        ))}
        {!ranked.length ? <Row icon={web ? 'usb-plug' : undefined} prefix={web ? undefined : <Spinner />} title={!geladen ? 'Suche nach Anschlüssen …' : web ? 'Noch keine Box ausgewählt' : 'Noch keine Box gefunden'} /> : null}
        <Row title="Box wird nicht erkannt?" chevron onClick={usbHilfe} />
      </div>
      <div class="d-flex flex-wrap gap-2 mt-3 align-items-center">
        {web ? <Knopf pill busy={fragt} icon="usb-symbol" onClick={() => void waehlen(false)}>{ranked.length ? 'Andere Box …' : 'Box verbinden …'}</Knopf> : null}
        {children}
        {web ? <Knopf art="flat" disabled={fragt} onClick={() => void waehlen(true)}>Alle USB-Geräte zeigen</Knopf> : <Knopf art="flat" icon="arrow-clockwise" onClick={() => void liesNeu()}>Aktualisieren</Knopf>}
      </div>
      {hinweis ? <div class="mt-3" aria-live="polite"><Callout tone="info"><div class="fw-semibold">{hinweis.title}</div>{hinweis.lines.map((l) => <div key={l}>{l}</div>)}</Callout></div> : null}
      {gesperrt ? <div class="mt-3"><Callout tone="warning">Kein Auswahlfenster: Zugriff für diese Seite vielleicht gesperrt. <Knopf art="flat" onClick={usbHilfe}>Hilfe</Knopf></Callout></div> : null}
    </>
  );
}

/** Die Schritte oben; fertige Schritte führen zurück. */
function Kopfzeile({ s, board, run }: { s: WizardState; board?: BoardInfo; run: 'idle' | 'running' | 'done' }) {
  const steps = stepsFor(board).filter((x) => !(x.id === 'verhalten' && s.firmware?.kind === 'file'));
  const i = run === 'done' ? steps.length : run === 'running' ? steps.length - 1 : steps.findIndex((x) => x.id === s.step);
  // Am Handy bleibt die Leiste in einer Zeile und rollt waagerecht; der jetzige Schritt rollt ins Bild (Audit Web 1, Nr. 61).
  const leiste = useRef<HTMLElement>(null);
  useEffect(() => { leiste.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [i]);
  // Am Handy passt die Leiste nicht („… › Aufsp“): dort nur „Schritt 3 von 5: Extras“ (Audit 2, Nr. 51).
  if (schmal.value && i < steps.length) {
    return <div class="fw-schritte caption-heading dim-label" aria-live="polite">Schritt {i + 1} von {steps.length}: <span class="text-accent">{steps[i].label}</span></div>;
  }
  return (
    <nav class="fw-schritte" aria-label="Schritte" ref={leiste}>
      {steps.map((x, n) => {
        const wahl = ({ board: board?.shortName, variant: s.variant ? VARIANTS[s.variant].label : undefined } as Record<string, string | undefined>)[x.id];
        const name = wahl && n < i ? wahl : x.label;
        return (
          <span key={x.id} class="d-inline-flex align-items-center">
            {n < i && run === 'idle' ? <button type="button" class="btn btn-flat btn-sm text-nowrap" title="Zurück zu diesem Schritt" onClick={() => set(goTo(now(), x.id))}>{name}</button>
              : <span class={`px-2 text-nowrap ${n === i ? 'heading text-accent' : 'dim-label'}`} aria-current={n === i ? 'step' : undefined}>{name}</span>}
            {n < steps.length - 1 ? <Icon name="chevron-right" class="dim-label small" /> : null}
          </span>
        );
      })}
    </nav>
  );
}

function NavLeiste({ s, weiterText = 'Weiter', blocker }: { s: WizardState; weiterText?: string; blocker?: string }) {
  const prev = previousStep(s), next = nextStep(s);
  return (
    <div class="fw-nav">
      {prev ? <Knopf pill onClick={() => set(goTo(now(), prev))}>Zurück</Knopf> : null}
      <span class="flex-grow-1" />
      {blocker && !next ? <span class="dim-label caption text-end">{blocker}</span> : null}
      <Knopf art="suggested" pill disabled={!next} onClick={() => next && set(goTo(now(), next))}>{weiterText}</Knopf>
    </div>
  );
}

const datei = async (board: BoardInfo, danach: (fw: FirmwareChoice) => void) => {
  let file;
  try { [file] = await plat().pickFiles({ extensions: ['hex'], multiple: false }); } catch (e) { meldeFehler(`Dateiauswahl fehlgeschlagen: ${fehlerText(e)}`); return; }
  if (!file) return;
  lokal.fileProblem = null; lokal.liest = true; neu();
  const read = await readOwnFirmware(file, board);
  lokal.liest = false;
  if ('problem' in read) { lokal.fileProblem = read.problem; set(chooseFirmware(now(), undefined)); }
  else danach(read.firmware);
  neu();
};

/** Der Baukasten-Build passend zur Auswahl (useBaukastenBuild). */
const baueBuild = (board: BoardInfo) => {
  const s = now();
  const want = wantedBuildId(s);
  const has = s.firmware?.kind === 'download' && s.firmware.baukasten?.id === want;
  const b = baukastenChoice(s);
  const m = manifest;
  const ok = !!b && !!m && m !== 'failed' && choiceStatus(m, b.board, b.buttons, b.choice)?.kind === 'ok';
  if (s.firmware?.kind === 'file' || !readyMadeAllowed(board, s.shutdown) || !ok || has || lokal.build.wofuer === want) return;
  lokal.build = { busy: true, problem: null, wofuer: want ?? '' };
  loadBaukasten(localFetch, APP_BASE, m, s).then((fw) => {
    const n = now();
    if (wantedBuildId(n) === want && n.firmware?.kind !== 'file') set(chooseFirmware(n, fw));
    lokal.build = { busy: false, problem: null, wofuer: want ?? '' }; neu();
  }, (e) => { if (lokal.build.wofuer === want) { lokal.build = { busy: false, problem: baukastenProblem(e, { offline: navigator.onLine === false }), wofuer: '' }; neu(); } });
};

// ====================================================================== Schritte

async function erkennen() {
  const port = session.port.value; if (!port) return;
  lokal.probe = { kind: 'busy' }; neu();
  await logSession.disconnect();
  try {
    const { info, heard } = await probeBox(plat().serial, port, {});
    const guess = guessFromInfo(info);
    if (info.firmware) void noteBoxFirmware(info).catch(() => undefined);
    if (guess.board) { session.useGuess(guess, 'probe'); lokal.probe = { kind: 'idle' }; }
    else lokal.probe = { kind: heard ? 'unnamed' : 'silent' };
  } catch (e) { lokal.probe = { kind: 'failed', problem: describePortError(e, { os: plat().os, port }) }; }
  neu();
}

function BoardSchritt({ s, ports }: { s: WizardState; ports: SerialPortInfo[] }) {
  const busy = lokal.probe.kind === 'busy';
  const known = session.guess.value;
  const found = known?.from === 'probe' && known.guess.board && known.guess.board === s.board ? known.guess : undefined;
  const seen = suggestBoards(ports).boards;
  const eintrag = (b: BoardInfo): Eintrag => ({ id: b.id, titel: b.name, suffix: b.mcu, text: [b.description, seen.includes(b.id) ? 'Passt zum eingesteckten Gerät' : '', b.method === 'esp32' ? 'Update über WLAN' : '', b.method === 'unsupported' ? 'Geht noch nicht mit Dudelino' : ''].filter(Boolean).join('\n') });
  const pick = (id: string) => set(chooseBoard(now(), id as any));
  const later = BOARDS.filter((b) => b.method === 'unsupported');
  const board = s.board ? getBoard(s.board) : undefined;
  return (
    <>
      <Group title="Box anstecken und auslesen" ohneListe>
        <Anschluss>
          {session.port.value ? <Knopf pill busy={busy} icon="search" onClick={() => void erkennen()}>{busy ? 'Start der Box wird gelesen …' : 'Box erkennen'}</Knopf> : null}
        </Anschluss>
        <div class="mt-3" aria-live="polite">
          {lokal.probe.kind === 'idle' && found ? <Callout tone="success">Erkannt: {guessText(found)}.</Callout>
            : lokal.probe.kind === 'unnamed' ? <Callout tone="warning">Die Box hat sich gemeldet, aber ohne Platine. Vielleicht eine ältere oder selbst gebaute Firmware.</Callout>
            : lokal.probe.kind === 'silent' ? <Callout tone="warning">Keine Meldung von der Box. Vielleicht ausgeschaltet oder noch ohne Firmware.</Callout> : null}
          {known?.from === 'logbook' && known.guess.board && known.guess.board === s.board ? <Callout tone="success">Erkannt im Box-Logbuch: {guessText(known.guess)}.</Callout> : null}
        </div>
      </Group>
      {lokal.probe.kind === 'failed' ? <Problem problem={lokal.probe.problem} /> : null}
      <Group title={TITLES.board} desc="Ohne Aufdruck meist ein Arduino Nano. Version 1.x ist die AiO, 2.x die AiO+.">
        <Auswahl name="bs-fw-platine" eintraege={BOARDS.filter((b) => b.method !== 'unsupported').map(eintrag)} wert={s.board} onPick={pick} />
        {later.length ? (
          <ExpanderRow title={`Noch ${later.length === 1 ? 'eine Platine' : `${later.length} Platinen`}, die nicht gehen`} offen={later.some((b) => b.id === s.board)}>
            <Auswahl name="bs-fw-platine" eintraege={later.map(eintrag)} wert={s.board} onPick={pick} />
          </ExpanderRow>
        ) : null}
      </Group>
      {board?.method === 'unsupported' ? <Kopf titel={board.reason ?? ''} text={board.alternative} ton="warn" /> : null}
      <NavLeiste s={s} />
    </>
  );
}

function VariantSchritt({ s, board }: { s: WizardState; board: BoardInfo }) {
  const known = session.guess.value?.guess;
  const advice = variantAdvice(board, known?.board === board.id ? known.buttons : undefined);
  return (
    <>
      <Group title={TITLES.variant} desc="Die Firmware muss zur Zahl der Tasten passen.">
        {advice ? <Row icon="info-circle" iconTone="accent" title={advice} /> : null}
        <Auswahl name="bs-fw-tasten" eintraege={variantsFor(board).map((v) => ({ id: v.id, titel: v.label, text: v.description }))} wert={s.variant} onPick={(id) => set(chooseVariant(now(), id as any))} />
      </Group>
      <NavLeiste s={s} />
    </>
  );
}

function AuswahlKasten({ s, b, choice, asked }: { s: WizardState; b: { board: 'classic' | 'aio'; buttons: string }; choice: ExtrasChoice; asked: boolean }) {
  const zusatz: string[] = [];
  if (choice.speakerOff) zusatz.push(`Lautsprecher stumm${b.board === 'classic' ? ' · D6' : ''}`);
  if (choice.headphones) zusatz.push('Kopfhörer-Erkennung · D8');
  if (choice.chip && choice.chip !== 'standard') zusatz.push('anderer MP3-Chip');
  if (choice.alarm) zusatz.push('Wecker-Start · A6');
  if (choice.writeCard) zusatz.push('Karten über die Box einrichten');
  const P = ({ t, w, dim }: { t: string; w: string; dim?: boolean }) => <Row title={t} suffix={<span class={dim ? 'dim-label' : ''}>{w}</span>} />;
  const m = manifest;
  return (
    <Group title="Auswahl" desc={m && m !== 'failed' ? firmwareName(tngOfChoice(m, choice).version, b.board, b.buttons as any, choice) : undefined}>
      <P t="Platine" w={b.board === 'classic' ? 'Classic mit Nano' : 'AiO'} />
      <P t="Tasten" w={VARIANTS[s.variant!].label} />
      <P t="Knopf" w={choice.knob ? `${knopfName(choice.knob)} · ${knopfPins(b.board, choice.knob)}` : 'keiner'} dim={!choice.knob} />
      <P t="Licht" w={choice.light ? `${lichtName(choice.light)} · ${lichtPins(b.board, choice.light)}` : 'keins'} dim={!choice.light} />
      {zusatz.length ? <P t="Zusatz" w={zusatz.join(', ')} /> : null}
      {asked || b.board === 'classic' ? <P t="Ausschalten" w={s.shutdown ? SHUTDOWN_SHORT[s.shutdown] : 'noch offen'} dim={!s.shutdown} /> : null}
    </Group>
  );
}

function ExtrasSchritt({ s, board, m }: { s: WizardState; board: BoardInfo; /** Als Wert, damit der Schritt neu zeichnet, wenn die Liste da ist. */ m: typeof manifest }) {
  const b = baukastenChoice(s);
  // Erst ein fertiger Standard, Anpassen nur bei Bedarf (Frank 14.11.: „wär doch gut, wenn ein Standard ausgewählt ist“):
  // was im Lötplan gewählt ist, sonst keine Extras und „Schalter oder Powerbank“.
  const [anpassen, setAnpassen] = useState(false);
  const vorgewaehlt = !!b && (s.extras !== undefined || s.firmware?.kind === 'file');
  useEffect(() => {
    if (!b || vorgewaehlt) return;
    const w = wahlAusLoetplan(loetplanWahl.peek(), b.board, b.buttons);
    let n = chooseExtras(pickReadyMade(now()), normalizeChoice(b.board, b.buttons, w.extras));
    if (askShutdown(board) && !n.shutdown) n = chooseShutdown(n, w.shutdown);
    set(n);
  }, [vorgewaehlt]);
  if (!b) return null;
  const choice = b.choice, value = s.extras ?? {};
  const own = s.firmware?.kind === 'file' ? s.firmware : undefined;
  const asked = askShutdown(board);
  if (m === 'failed') return <Problem problem={baukastenProblem(new Error('manifest'), { offline: navigator.onLine === false })} />;
  if (!m) return <Kopf titel="Extras werden geladen …" />;
  baueBuild(board);
  const change = (patch: Partial<ExtrasChoice>) => { const n = now(); set(chooseExtras(pickReadyMade(n), normalizeChoice(b.board, b.buttons, { ...(n.extras ?? {}), ...patch }))); };
  const bk = baukasten(m, b.board, b.buttons, value, !!choice.traeger);
  const status = choiceStatus(m, b.board, b.buttons, choice);
  const k = knownBuild.value;
  const bekannt = k && k.board === board.id && k.buttons === s.variant ? choiceSummary(knownChoice(k)) : undefined;
  const TeilZeile = ({ t }: { t: Teil }) => {
    const an = !!(choice as any)[t.id], off = !!t.sperre && !an;
    return <SwitchRow title={<>{t.pin ? <span class="dim-label caption numeric me-2">{t.pin}</span> : null}{t.name}</>} subtitle={[t.klein, off ? t.sperre : ''].filter(Boolean).join(' · ')} checked={an} disabled={off} onChange={(v) => change({ [t.id]: v })} />;
  };
  const mehrNamen = [bk.chips ? 'anderer MP3-Player-Chip' : '', ...bk.mehr.map((x) => x.name)].filter(Boolean);
  const blocker = own ? undefined : asked && !s.shutdown ? 'Ausschalten noch offen.' : !readyMadeAllowed(board, s.shutdown) ? 'Für diese Box nur „Eigene Datei“.' : status && status.kind !== 'ok' ? 'Diese Zusammenstellung gibt es nicht.' : undefined;
  // Offen, wenn angepasst wird oder die Auswahl so nicht geht (dann muss man sie sehen).
  const offen = anpassen || (!!status && status.kind !== 'ok') || (asked && !s.shutdown) || !!choice.chip || !!choice.alarm || !!choice.writeCard;
  const eigeneDatei = () => datei(board, (fw) => set(goTo(chooseFirmware(now(), fw), 'flash')));
  return (
    <>
      {bekannt ? <p class="dim-label">{k!.from === 'read' ? 'Auf der Box erkannt' : 'Zuletzt aufgespielt'}: {bekannt}.</p> : null}
      <AuswahlKasten s={s} b={b} choice={choice} asked={asked} />
      {!offen ? (
        <Group><Row title="Anpassen" subtitle={[bk.knopf ? 'Knopf' : '', bk.licht ? 'Licht' : '', bk.teile.length ? 'Zusatzteile' : '', asked ? 'Ausschalten' : '', mehrNamen.length ? 'Mehr' : ''].filter(Boolean).join(', ')} chevron onClick={() => setAnpassen(true)} /></Group>
      ) : null}
      {offen && bk.knopf ? <Group title="Knopf für die Lautstärke"><Auswahl name="bs-fw-knopf" eintraege={bk.knopf.map((x) => ({ id: x.id ?? '', titel: x.name, text: x.id === choice.knob ? x.text : '', sperre: x.sperre }))} wert={choice.knob ?? ''} onPick={(id) => change({ knob: (id || undefined) as any })} /></Group> : null}
      {offen && bk.licht ? <Group title="Licht"><Auswahl name="bs-fw-licht" eintraege={bk.licht.map((x) => ({ id: x.id ?? '', titel: x.name, text: x.id === choice.light ? x.text : '', sperre: x.sperre }))} wert={choice.light ?? ''} onPick={(id) => change({ light: (id || undefined) as any })} /></Group> : null}
      {offen && bk.teile.length ? (
        <Group title="Zusatzteile">
          {bk.teile.map((t) => <TeilZeile key={t.id} t={t} />)}
          {b.board === 'classic' && (choice.speakerOff || choice.light === 'ledButtons') ? <Row icon="exclamation-triangle" iconTone="warning" title="D6 ist jetzt belegt. Dort nichts anderes anschließen, auch kein Bluetooth-Modul." /> : null}
        </Group>
      ) : null}
      {offen && asked ? (
        <Group title="Wie geht die Box aus?">
          <Auswahl name="bs-fw-aus" eintraege={SHUTDOWN_CHOICES.map((c) => ({ id: c.id, titel: SHUTDOWN_SHORT[c.id] }))} wert={s.shutdown} onPick={(kind) => set(chooseShutdown(pickReadyMade(now()), kind as any))} />
          {(() => { const adv = shutdownAdvice(board, s.shutdown); return adv ? <Row icon={adv.tone === 'warning' ? 'exclamation-triangle' : 'info-circle'} iconTone={adv.tone === 'warning' ? 'warning' : undefined} title={adv.text} /> : null; })()}
        </Group>
      ) : null}
      {offen && mehrNamen.length ? (
        <Group>
          <ExpanderRow title="Mehr" subtitle={mehrNamen.join(', ')} offen={!!choice.chip || !!choice.alarm || !!choice.writeCard}>
            {bk.chips ? (
              <>
                <Row title="MP3-Player-Chip" subtitle={CHIP_SYMPTOM_TEXT} titleClass="heading" />
                <Auswahl name="bs-fw-chip" wert={choice.chip ?? 'standard'} onPick={(id) => change({ chip: id === 'standard' ? undefined : (id as any) })} eintraege={[
                  { id: 'standard', titel: CHIP_TEXTS.standard.label, text: CHIP_TEXTS.standard.text },
                  ...bk.chips.map((c) => ({ id: c.id, titel: c.name, text: [CHIP_TEXTS[c.id].text, CHIP_TEXTS[c.id].look].filter(Boolean).join('\n'), sperre: c.sperre })),
                  { id: 'mh', titel: MH2024K16SS_TEXT.label, text: [MH2024K16SS_TEXT.text, MH2024K16SS_TEXT.look].join('\n'), sperre: MH2024K16SS_TEXT.why },
                ]} />
              </>
            ) : null}
            {bk.mehr.map((t) => <TeilZeile key={t.id} t={t} />)}
            {bk.mehr.some((x) => x.id === 'writeCard') ? <Row title={WRITE_CARD_TEXT.text} titleClass="dim-label" /> : null}
          </ExpanderRow>
        </Group>
      ) : null}
      {offen && bk.gehtNicht.length ? (
        <Group>
          <ExpanderRow title={`Geht gerade nicht (${bk.gehtNicht.length})`} subtitle={bk.gehtNicht.map((x) => x.name).join(', ')}>
            {bk.gehtNicht.map((x) => <Row key={x.name} title={x.name} subtitle={x.warum} />)}
          </ExpanderRow>
        </Group>
      ) : null}
      <Group>
        {status?.kind === 'ok' && status.build.needsNewBootloader ? <Row icon="info-circle" title="Diese Firmware braucht einen Nano mit neuem Startprogramm (Bootloader). Wird beim Aufspielen geprüft." /> : null}
        <Row title="Lötplan mit diesen Extras ansehen" chevron onClick={() => { waehle(loetplanFuer(loetplanWahl.value, b.board, b.buttons, choice, s.shutdown)); loetplanSeite(); }} />
        <Row title="Eigene .hex-Datei aufspielen" subtitle={own ? `Gewählt: „${own.fileName}“` : 'Selbst gebaut oder aus dem Forum'} suffix={<Icon name="folder2-open" />} onClick={() => void eigeneDatei()} />
        {own ? <Row title="Doch die fertige Firmware" onClick={() => set(pickReadyMade(now()))} /> : null}
        {lokal.liest ? <Row prefix={<Spinner />} title="Datei wird gelesen …" /> : null}
      </Group>
      {lokal.fileProblem ? <Problem problem={lokal.fileProblem}><Knopf pill onClick={() => void eigeneDatei()}>Andere Datei wählen</Knopf></Problem> : null}
      {lokal.build.problem && !own ? <Problem problem={lokal.build.problem}><Knopf pill onClick={() => { lokal.build = { busy: false, problem: null, wofuer: '' }; neu(); }}>Noch einmal versuchen</Knopf></Problem> : null}
      <NavLeiste s={s} weiterText={own ? 'Weiter: Aufspielen' : 'Weiter: Verhalten'} blocker={blocker ?? (own ? undefined : 'Die Firmware liegt fertig in der App.')} />
    </>
  );
}

function VerhaltenSchritt({ s, board }: { s: WizardState; board: BoardInfo }) {
  baueBuild(board);
  const b = baukastenChoice(s);
  const box = knowledge(), keys = keyCount(s.variant);
  const m = manifest;
  const invert = m && m !== 'failed' && (s.variant === '3' || s.variant === '5' || s.variant === '3x3') ? invertKind({ buttons: s.variant, ...tngOfChoice(m, b?.choice) }) : undefined;
  const d: Draft = verhalten.value ?? draftFrom(box.values, invert);
  const setDraft = (patch: Partial<Draft>) => { verhalten.value = { ...(verhalten.value ?? d), ...patch }; };
  const fits = (c: ExtrasChoice) => !!b && !!m && m !== 'failed' && choiceStatus(m, b.board, b.buttons, c)?.kind === 'ok';
  const kontext = { board: board.id, prof: 'tng' as const, bau: b ? { choice: b.choice, fits, ownFile: false } : undefined };
  const weiterAn = s.extras?.preset === 'weiter';
  const setWeiter = (v: boolean | undefined) => { verhalten.value = { ...d, weiter: v }; const n = now(); set(chooseExtras(n, { ...(n.extras ?? {}), preset: v ? 'weiter' : 'standard' })); };
  const visible = visibleParts('tng', keys, invert);
  const teile = b ? firmwareTeile(b.choice) : [];
  const alle = weiterAn ? [...teile, 'Weitermachen'] : teile;
  const punkte = boxPunkte(wishOf(d, visible));
  return (
    <>
      <Group title={TITLES.verhalten} ohneListe>
        <Saetze d={d} set={setDraft} kontext={kontext} visible={visible} values={box.values} keys={keys} invert={invert}
          weiter={{ value: d.weiter !== undefined || weiterAn ? weiterAn : undefined, onChange: setWeiter }} mehrOffen={lokal.mehrOffen} onMehr={(o) => (lokal.mehrOffen = o)} adminKarte={spezialkarten} />
      </Group>
      <Group title="Was dafür passiert">
        <Row title="1. Firmware aufspielen" subtitle={<span class="text-pre">{`${alle.length ? `Mit ${alle.length === 1 ? alle[0] : `${alle.slice(0, -1).join(', ')} und ${alle[alle.length - 1]}`}.` : 'Ohne Extras, so wie TonUINO TNG ab Werk ist.'}\nPer USB-Kabel, dauert etwa eine Minute.`}</span>} suffix={<WoMarke wo="firmware" />} />
        <Row title="2. An der Box einstellen" subtitle={<span class="text-pre">{punkte.length ? `${punkte.join('\n')}\nDie Schritte dafür kommen nach dem Aufspielen.` : 'Nichts.'}</span>} suffix={<WoMarke wo="box" />} />
      </Group>
      {lokal.build.problem ? <Problem problem={lokal.build.problem}><Knopf pill onClick={() => { lokal.build = { busy: false, problem: null, wofuer: '' }; neu(); }}>Noch einmal versuchen</Knopf></Problem> : null}
      <NavLeiste s={s} weiterText="Weiter: Aufspielen" blocker={lokal.build.busy ? 'Firmware wird bereitgelegt …' : undefined} />
    </>
  );
}

function QuelleSchritt({ s, board }: { s: WizardState; board: BoardInfo }) {
  const variant = s.variant!, wofuer = `${board.id}/${variant}`;
  // Die Wahl gilt für diese Platine; mit einer anderen (oder nach „Andere Platine oder Firmware“) wird neu gefragt.
  if (lokal.quelleFuer !== board.id) { lokal.quelleFuer = board.id; lokal.quelle = null; lokal.problem = null; lokal.fileProblem = null; }
  const kind = lokal.quelle ?? (s.firmware?.kind === 'download' || s.firmware?.kind === 'file' ? s.firmware.kind : null);
  const fetchReadyMade = async () => {
    lokal.quelle = 'download'; lokal.problem = null;
    set(pickReadyMade(now()));
    if (!readyMadeAllowed(board, now().shutdown)) { neu(); return; }
    const have = now().firmware;
    if (have?.kind === 'download' && have.board === board.id && have.variant === variant) { neu(); return; }
    set(chooseFirmware(now(), undefined));
    const lauf = {};
    lokal.laed = lauf; lokal.laedFuer = wofuer; neu();
    let fw: FirmwareChoice | undefined, problem: FlashProblem | null = null;
    try { fw = await loadReadyMade(plat().fetch, board, variant); }
    catch (e) { problem = e instanceof FirmwareDownloadError ? e.problem : describeFlashError(e, { board }); }
    // Inzwischen andere Tasten oder eine andere Platine: diese Firmware gehört nicht mehr dazu (K4).
    if (lokal.laed !== lauf) return;
    lokal.laed = false;
    const jetzt = now();
    if (jetzt.board === board.id && jetzt.variant === variant && lokal.quelle === 'download') {
      lokal.problem = problem;
      if (fw) set(chooseFirmware(jetzt, fw));
    }
    neu();
  };
  // „Fertige Firmware“ ist gewählt, aber die passende fehlt (nach dem Laden andere Tasten gewählt): gleich laden (K3).
  const passt = s.firmware?.kind === 'download' && s.firmware.variant === variant;
  const fehlt = kind === 'download' && !passt && readyMadeAllowed(board, s.shutdown) && !(lokal.laedFuer === wofuer && (lokal.laed || lokal.problem));
  useEffect(() => { if (fehlt) void fetchReadyMade(); }, [fehlt, wofuer]);
  const asked = kind === 'download' && askShutdown(board);
  const blocked = kind === 'download' && !readyMadeAllowed(board, s.shutdown);
  const fw = s.firmware, shown = fw && fw.kind === kind ? fw : undefined;
  const known = session.guess.value?.guess;
  const v = shown ? versionFacts(firmwareVersion(shown.image), known?.board === board.id ? known.version : undefined) : undefined;
  const adv = shutdownAdvice(board, s.shutdown);
  return (
    <>
      <Group title={TITLES.source}>
        <Auswahl name="bs-fw-quelle" wert={kind ?? undefined} onPick={(id) => { if (id === 'download') void fetchReadyMade(); else void datei(board, (x) => { lokal.quelle = 'file'; set(chooseFirmware(now(), x)); }); }} eintraege={[
          { id: 'download', titel: 'Fertige Firmware (für die meisten Boxen)', text: `Neuester Stand von TonUINO TNG für „${board.shortName}“ mit ${VARIANTS[variant].label}, von der Seite des TNG-Teams.` },
          { id: 'file', titel: 'Eigene Datei', text: 'Eine .hex-Datei, selbst gebaut oder aus dem Forum.' },
        ]} />
      </Group>
      {asked ? (
        <Group title="Wie geht die Box aus?">
          <Auswahl name="bs-fw-aus" eintraege={SHUTDOWN_CHOICES.map((c) => ({ id: c.id, titel: c.label, text: c.description }))} wert={s.shutdown} onPick={(sh) => { set(chooseShutdown(now(), sh as any)); if (readyMadeAllowed(board, sh as any)) void fetchReadyMade(); else neu(); }} />
          {adv ? <Row icon={adv.tone === 'warning' ? 'exclamation-triangle' : 'info-circle'} iconTone={adv.tone === 'warning' ? 'warning' : undefined} title={adv.text} /> : null}
        </Group>
      ) : null}
      {!blocked ? (
        lokal.laed || lokal.liest ? <Kopf titel={kind === 'file' ? 'Datei wird gelesen …' : 'Firmware wird geladen …'}><div class="mt-2"><Progress /></div></Kopf>
        : lokal.problem || lokal.fileProblem ? <Problem problem={(lokal.problem ?? lokal.fileProblem)!}>{kind === 'file' ? <Knopf pill onClick={() => void datei(board, (x) => set(chooseFirmware(now(), x)))}>Andere Datei wählen</Knopf> : <Knopf pill onClick={() => void fetchReadyMade()}>Noch einmal versuchen</Knopf>}</Problem>
        : shown && v ? (
          <>
            <Group title={shown.fileName} desc={`${formatBytes(shown.image.byteCount)} Firmware · ${shown.kind === 'download' ? 'geladen von tonuino.github.io' : 'eigene Datei'}`}>
              {v.facts.map((x) => <Row key={x.label} title={x.label} suffix={<span class="dim-label">{x.value}</span>} />)}
              {v.note ? <Row title={v.note} /> : null}
            </Group>
            {shown.kind === 'download' && shown.unchecked ? (() => {
              const t = uncheckedText(shown.unchecked);
              return <Group title={t.title} desc={t.text}><SwitchRow title={t.confirm} checked={!!s.uncheckedOk} onChange={(on) => set(acceptUnchecked(now(), on))} /></Group>;
            })() : null}
          </>
        ) : null
      ) : null}
      {kind === 'download' && !blocked ? <Group title="Gut zu wissen" desc="Passt zu Boxen nach Anleitung, auch mit Pololu-Schalter. Umbauten wie anderer MP3-Chip, Drehregler oder LED-Ring fehlen danach. Die alte Firmware wird vorher gesichert." ohneListe /> : null}
      <NavLeiste s={s} blocker={sourceBlocker(board, kind, s.shutdown)} />
    </>
  );
}

function Esp32Schritt({ s, board }: { s: WizardState; board: BoardInfo }) {
  const allowed = readyMadeAllowed(board, s.shutdown), unfitting = !allowed && !!s.shutdown;
  const address = normalizeBoxAddress(settings.value.boxAddress);
  const guide = esp32Guide(board as any, unfitting ? null : firmwareFileName(board, s.variant!), address);
  const adv = shutdownAdvice(board, s.shutdown);
  const laden = async () => {
    lokal.laed = true; lokal.problem = null; neu();
    try { const file = await downloadFirmwareFile(plat().fetch, board, s.variant!); if (await plat().files.save(file.fileName, new Blob([file.bytes as BlobPart], { type: 'application/octet-stream' }))) meldung(`Firmware gespeichert: „${file.fileName}“.`); }
    catch (e) { lokal.problem = e instanceof FirmwareDownloadError ? e.problem : { code: 'unknown' as any, title: 'Speichern fehlgeschlagen', explanation: fehlerText(e), steps: ['Mit einem anderen Ordner noch einmal versuchen.'] }; }
    lokal.laed = false; neu();
  };
  return (
    <>
      <Group title="Update über WLAN" ohneListe desc={`Boxen mit ESP32 bekommen die Firmware über ihre eigene Webseite im WLAN, ohne USB-Kabel. Die Datei ist der neueste Entwicklungsstand des TNG-Teams, nicht von Dudelino geprüft. Geprüft ist ${standTitle(CHECKED_TNG)}.`} />
      {askShutdown(board) ? (
        <Group title="Wie geht die Box aus?">
          <Auswahl name="bs-fw-aus" eintraege={SHUTDOWN_CHOICES.map((c) => ({ id: c.id, titel: c.label, text: c.description }))} wert={s.shutdown} onPick={(sh) => set(chooseShutdown(now(), sh as any))} />
          {adv ? <Row icon={adv.tone === 'warning' ? 'exclamation-triangle' : 'info-circle'} iconTone={adv.tone === 'warning' ? 'warning' : undefined} title={adv.text} /> : null}
        </Group>
      ) : null}
      <Group title="So geht’s">
        {guide.steps.map((st, i) => (
          <Row key={i} prefix={<SchrittNr n={i + 1} />} title={st.text} subtitle={i === 0 && !allowed ? ASK_SHUTDOWN_FIRST : st.command ? <code class="text-break">{st.command}</code> : undefined}
            suffix={<>
              {i === 0 && !unfitting ? <Knopf art="suggested" busy={!!lokal.laed} disabled={!allowed} icon="download" onClick={() => void laden()}>Firmware herunterladen</Knopf> : null}
              {st.link ? <Knopf icon="box-arrow-up-right" onClick={() => linkOeffnen(st.link!.url)}>{st.link.label}</Knopf> : null}
            </>} />
        ))}
      </Group>
      {lokal.problem ? <Problem problem={lokal.problem} /> : null}
      {guide.notes.length ? <Group>{guide.notes.map((n, i) => <Row key={i} title={n.text} subtitle={n.command ? <code class="text-break">{n.command}</code> : undefined} />)}</Group> : null}
      <NavLeiste s={s} />
    </>
  );
}

function Gesichert({ saved, onRestore, earlier }: { saved: SavedFirmware; onRestore?: () => void; earlier: boolean }) {
  if (!saved.backup.data.length) return <Group><Row icon="info-circle" title="Vor dem letzten Aufspielen war keine Firmware auf der Box." /></Group>;
  const v = firmwareVersion(saved.backup);
  const sichern = async () => {
    try { if (await plat().files.save(saved.fileName, new Blob([toIntelHex(saved.backup.data, saved.backup.startAddress)], { type: 'text/plain' }))) meldung('Sicherung gespeichert.'); }
    catch (e) { meldeFehler(`Speichern fehlgeschlagen: ${fehlerText(e)}`); }
  };
  return (
    <>
      <Group>
        <Row icon="clock-history" title={earlier ? 'Gesicherte Firmware vom letzten Aufspielen' : 'Die alte Firmware ist gesichert'}
          subtitle={`${v ? `${versionText(v)}, ` : ''}gelesen am ${dateTime(saved.at)} Uhr. ${earlier ? 'Von der zuletzt bespielten Box. Nur auf genau diese Box zurückspielen.' : 'Bleibt nur bis zum Schließen der App.'}`} />
      </Group>
      <Knoepfe>
        {onRestore ? <Knopf pill onClick={onRestore}>Alte Firmware wieder aufspielen</Knopf> : null}
        <Knopf pill icon="download" onClick={() => void sichern()}>Sicherung speichern</Knopf>
      </Knoepfe>
    </>
  );
}

function FlashSchritt({ s, board }: { s: WizardState; board: Stk500Board }) {
  const fw = s.firmware!, port = session.port.value;
  const saved = session.saved.value?.board === board.id ? session.saved.value : null;
  const known = session.guess.value?.guess;
  const ready = !!port && (!board.holdPlayPause || lokal.gehalten);
  const req = () => (port ? { serial: plat().serial, port, board, os: plat().os } : undefined);
  const hints = flashHints(board, plat().os, port);
  const prev = previousStep(s);
  const los = async () => { const r = req(); if (r && ready) { await logSession.disconnect(); void session.start({ ...r, firmware: fw, backup: session.backupWanted.value }); } };
  return (
    <>
      <Group title="Das kommt auf die Box" desc={keepsText(known?.board === board.id ? known.version?.family : undefined)}>
        <Row property title="Platine" subtitle={board.name} />
        {s.variant ? <Row property title="Tasten" subtitle={VARIANTS[s.variant].label} /> : null}
        <Row property title="Firmware" subtitle={firmwareLabel(fw)} />
        {fw.kind === 'download' && fw.baukasten?.summary ? <Row property title="Extras" subtitle={fw.baukasten.summary} /> : null}
        {s.shutdown && askShutdown(board) ? <Row property title="Ausschalten" subtitle={SHUTDOWN_SHORT[s.shutdown]} /> : null}
        {fw.kind === 'download' && fw.baukasten?.needsNewBootloader ? <Row icon="info-circle" title="Diese Firmware braucht einen Nano mit neuem Startprogramm (Bootloader). Wird vor dem Schreiben geprüft." /> : null}
      </Group>
      <Group title="Box per USB-Kabel anschließen" ohneListe>
        {session.portGone.value ? <Callout tone="warning">Die Box war kurz weg und hat jetzt einen neuen Anschluss.</Callout> : null}
        <Anschluss board={board} />
      </Group>
      {board.holdPlayPause ? (
        <Group title="Play/Pause gedrückt halten" desc="Vor dem Start drücken, erst bei „Fertig“ loslassen. Sonst geht die Platine mittendrin aus.">
          <SwitchRow title="Taste wird gedrückt gehalten" checked={lokal.gehalten} onChange={(v) => { lokal.gehalten = v; neu(); }} />
        </Group>
      ) : null}
      <Group>
        <SwitchRow title="Alte Firmware vorher sichern" subtitle="Dauert ein paar Sekunden länger." checked={session.backupWanted.value} onChange={(v) => (session.backupWanted.value = v)} />
        {hints.map((h) => <Row key={h} icon="info-circle" title={h} titleClass="dim-label" />)}
      </Group>
      {saved ? <Gesichert saved={saved} earlier onRestore={ready ? () => { const r = req(); if (r) void session.restore(r); } : undefined} /> : null}
      <div class="fw-nav">
        {prev ? <Knopf pill onClick={() => set(goTo(now(), prev))}>Zurück</Knopf> : null}
        <span class="flex-grow-1" />
        {!ready ? <span class="dim-label caption text-end">{!port ? 'Kein Anschluss gewählt.' : 'Play/Pause noch nicht bestätigt.'}</span> : null}
        <Knopf art="suggested" pill icon="cpu" disabled={!ready} onClick={() => void los()}>Firmware aufspielen</Knopf>
      </div>
    </>
  );
}

function Laeuft({ run }: { run: Extract<typeof session.run.value, { phase: 'running' }> }) {
  const { status, request } = run;
  const backup = !!request.backup, restoring = request.firmware.kind === 'backup';
  const index = phaseIndex(status.step, backup);
  return (
    <>
      <Group title={restoring ? 'Die alte Firmware wird wieder aufgespielt' : 'Die Firmware wird aufgespielt'} ohneListe>
        <div class="d-flex align-items-center gap-3"><div class="flex-grow-1"><Progress wert={percent(status) / 100} label="Fortschritt" /></div><span class="heading numeric">{percent(status)} %</span></div>
        <div class="dim-label mt-2" aria-live="polite">{status.message}</div>
      </Group>
      <Group title="Ablauf">
        {flashPhases(backup).map((p, i) => <Row key={p.id} prefix={i === index ? <Spinner /> : <Icon name={i < index ? 'check-circle-fill' : 'circle'} class={i < index ? 'text-success-adw' : 'dim-label'} />} title={p.label} titleClass={i > index ? 'dim-label' : undefined} />)}
      </Group>
      {request.board.method === 'stk500' && (request.board as any).holdPlayPause ? <Callout tone="warning">Play/Pause bis „Fertig“ gedrückt halten.</Callout> : null}
      <Callout tone="warning">USB-Kabel nicht abziehen und Dudelino nicht schließen, bis „Fertig“ erscheint.</Callout>
      <Knoepfe><Knopf pill onClick={() => session.cancel()}>Abbrechen</Knopf></Knoepfe>
    </>
  );
}

function Fertig({ run }: { run: Extract<typeof session.run.value, { phase: 'done' }> }) {
  const { result, request } = run;
  const restored = request.firmware.kind === 'backup';
  const hold = request.board.method === 'stk500' && !!(request.board as any).holdPlayPause;
  const pruefen = request.board.method === 'stk500' && request.serial.supported !== false;
  const lies = async () => {
    if (session.run.value !== run) return;
    lokal.pruefung = { step: 'reading' }; neu();
    let was: Lokal['pruefung'];
    try { const read = await readStartSettings(request.serial, request.port, {}); was = { step: 'done', verdict: judgeSettings(read, request.board.id) }; }
    catch (e) { was = { step: 'error', message: fehlerText(e) }; }
    // Inzwischen läuft schon wieder ein Aufspielen: das hier war die Firmware davor.
    if (session.run.value !== run) return;
    lokal.pruefung = was; neu();
  };
  useEffect(() => {
    if (!pruefen || lokal.pruefung) return;
    lokal.pruefung = { step: 'wait' };
    if (!hold) { const t = setTimeout(() => void lies(), 600); return () => clearTimeout(t); }
    neu();
  }, []);
  const pr = lokal.pruefung;
  const saved = session.saved.value?.board === request.board.id ? session.saved.value : null;
  const wizard = now();
  const shutdown = wizard.board === request.board.id ? wizard.shutdown : undefined;
  const backup = !!saved && !restored && saved.backup.data.length > 0;
  const fw = request.firmware;
  const einstellen = fw.kind === 'download' && fw.baukasten && verhalten.value ? boxPunkte(wishOf(verhalten.value, visibleParts(profile.value, keyCount(fw.variant), knowledge().invert))) : [];
  const next = nextSteps(request.board, request.firmware, profile.value, { shutdown, backup, einstellen }).filter((n) => n.id !== 'release');
  const LINKS: Record<string, [string, () => void]> = { '#/werkstatt/einstellen': ['Box einstellen', boxEinstellen], '#/werkstatt/testen': ['Box testen', boxTesten], '#/werkstatt/logbuch': ['Box-Logbuch öffnen', logbuch], '#/werkstatt/ansagen': ['Zu den Systemansagen', systemAnsagen] };
  return (
    <>
      <Kopf titel={restored ? 'Fertig. Die alte Firmware ist wieder auf der Box.' : 'Fertig. Die neue Firmware ist auf der Box.'} ton="ok"
        text={`${hold ? `Play/Pause jetzt loslassen. Die Box startet dann mit der ${restored ? 'alten' : 'neuen'} Firmware.` : `Die Box startet jetzt mit der ${restored ? 'alten' : 'neuen'} Firmware.`}${restored ? '' : ` ${keepsText()}`}`} />
      <Group>
        {successFacts(result, request.board, request.firmware).map((x) => <Row key={x.label} property title={x.label} subtitle={x.value} />)}
        <ExpanderRow title="Technische Details"><Row title={<span class="font-monospace small text-pre text-break">{successTechnical(result)}</span>} /></ExpanderRow>
      </Group>
      {pruefen ? (
        <Group title="Einstellungen der Box">
          {pr?.step === 'wait' ? <Row title={hold ? 'Play/Pause loslassen.' : 'Start der Box wird gleich gelesen.'} suffix={<Knopf onClick={() => void lies()}>Einstellungen prüfen</Knopf>} /> : null}
          {pr?.step === 'reading' ? <Row prefix={<Spinner />} title="Die Box startet neu. Einstellungen werden gelesen …" /> : null}
          {pr?.step === 'error' ? <Row icon="exclamation-triangle" iconTone="warning" title={`Fehlgeschlagen: ${pr.message}`} suffix={<Knopf onClick={() => void lies()}>Noch einmal prüfen</Knopf>} /> : null}
          {pr?.step === 'done' ? (
            <>
              {pr.verdict.facts.map((x) => <Row key={x.label} title={x.label} suffix={<span class="dim-label">{x.value}</span>} />)}
              {pr.verdict.findings.map((x, i) => <Row key={i} icon={x.tone === 'ok' ? 'check-circle-fill' : x.tone === 'warning' ? 'exclamation-triangle-fill' : 'info-circle'} iconTone={x.tone === 'ok' ? 'success' : x.tone === 'warning' ? 'warning' : undefined} title={x.text} />)}
              <Row title="Noch einmal lesen" onClick={() => void lies()} suffix={pr.verdict.findings.some((x) => x.tone !== 'ok') && !pr.verdict.silent ? <Knopf onClick={(e: Event) => { e.stopPropagation(); boxEinstellen(); }}>Box einstellen</Knopf> : undefined} />
            </>
          ) : null}
        </Group>
      ) : null}
      {saved && !restored ? <Gesichert saved={saved} earlier={run.before !== saved} onRestore={() => void session.restore()} /> : null}
      <Group title="Nächste Schritte">
        {next.map((n) => {
          const ziel: [string, () => void] | undefined = n.id === 'sounds' ? ['Zu den Systemansagen', systemAnsagen] : n.id === 'logbook' ? ['Box-Logbuch öffnen', logbuch] : n.link ? LINKS[n.link.href] : undefined;
          const knopf = n.id === 'profile' ? <Knopf onClick={() => setProfile('tng').then(() => meldung('Umgestellt auf TonUINO TNG'), (e) => meldeFehler(`Umstellen fehlgeschlagen: ${fehlerText(e)}`))}>Auf TNG umstellen</Knopf>
            : ziel ? <Knopf onClick={ziel[1]}>{n.link?.label ?? ziel[0]}</Knopf> : undefined;
          return <Row key={n.id} title={n.title} subtitle={[n.text, n.note].filter(Boolean).length ? <span class="text-pre">{[n.text, n.note].filter(Boolean).join('\n')}</span> : undefined} suffix={knopf} />;
        })}
      </Group>
      <Knoepfe>
        <Knopf art="suggested" pill onClick={() => session.dismiss()}>Nächste Box bespielen</Knopf>
        <Knopf pill onClick={() => { lokal.quelle = null; session.reset(); }}>Andere Platine oder Firmware</Knopf>
      </Knoepfe>
    </>
  );
}

function Fehlgeschlagen({ run }: { run: Extract<typeof session.run.value, { phase: 'failed' }> }) {
  const { problem, request } = run;
  const saved = session.saved.value?.board === request.board.id ? session.saved.value : null;
  const again = (patch = {}) => void session.retry(patch);
  const backTo = (step: WizardStep) => { session.dismiss(); set(goTo(now(), step)); };
  let kn: ComponentChildren;
  if (problem.code === 'wrong-board') kn = <Knopf art="suggested" pill onClick={() => backTo('board')}>Platine ändern</Knopf>;
  else if (problem.code === 'extras-lost') {
    const k = knownBuild.value;
    kn = (
      <>
        {k?.from === 'read' && now().board === k.board && now().variant === k.buttons
          ? <Knopf art="suggested" pill onClick={() => { const { traeger, ...extras } = knownChoice(k); let w = chooseExtras(now(), extras); if (traeger) w = chooseShutdown(w, 'traeger'); session.dismiss(); set(goTo(w, 'source')); }}>Extras übernehmen</Knopf>
          : <Knopf art="suggested" pill onClick={() => backTo('source')}>Extras wählen</Knopf>}
        <Knopf pill onClick={() => again({ skipExtrasCheck: true })}>Trotzdem aufspielen</Knopf>
      </>
    );
  } else if (problem.code === 'too-large' || problem.code === 'bad-image') kn = <Knopf art="suggested" pill onClick={() => backTo('source')}>Andere Firmware wählen</Knopf>;
  else kn = (
    <>
      <Knopf art="suggested" pill onClick={() => again()}>{problem.code === 'aborted' ? 'Noch einmal aufspielen' : 'Noch einmal versuchen'}</Knopf>
      {problem.code === 'backup-failed' ? <Knopf pill onClick={() => again({ backup: false })}>Ohne Sicherung aufspielen</Knopf> : null}
      <Knopf pill onClick={() => backTo('flash')}>Zurück</Knopf>
    </>
  );
  return (
    <>
      <Problem problem={problem} onFlashAnyway={() => again({ ignoreUsbMismatch: true })}>{kn}</Problem>
      {holdAgainFits(request.board, problem) ? <Callout tone="warning">Vor dem nächsten Versuch Play/Pause wieder gedrückt halten.</Callout> : null}
      {saved && request.firmware.kind !== 'backup' ? <Gesichert saved={saved} earlier={run.before !== saved} onRestore={boxMayBeChanged(problem) ? () => void session.restore() : undefined} /> : null}
    </>
  );
}

// ====================================================================== Seite

function FirmwareSeite() {
  const [, setN] = useState(0);
  neu = () => setN((x) => x + 1);
  const { ports } = useAnschluesse();
  useEffect(() => {
    if (!manifest) baukastenManifest().then((m) => { manifest = m; neu(); }, () => { manifest = 'failed'; neu(); });
    // Was die Box schon gemeldet hat, wählt die Platine vor.
    if (!now().board) {
      const info = logSession.source.kind === 'live' ? logSession.book.info : undefined;
      const logged = info ? guessFromInfo(info) : undefined;
      if (logged?.board) session.useGuess(logged, 'logbook');
    }
  }, []);
  const s = session.wizard.value, run = session.run.value;
  void session.port.value; void session.guess.value; void session.saved.value; void session.portGone.value; void verhalten.value; void knownBuild.value;
  const board = s.board ? getBoard(s.board) : undefined;
  const stk = board?.method === 'stk500' ? board : undefined;
  const bauk = !!stk && isBaukastenBoard(stk.id) && !!s.variant;
  let inhalt: ComponentChildren;
  if (run.phase === 'running') inhalt = <Laeuft run={run} />;
  else if (run.phase === 'done') inhalt = <Fertig run={run} />;
  else if (run.phase === 'failed') inhalt = <Fehlgeschlagen run={run} />;
  else if (s.step === 'board' || !board) inhalt = <BoardSchritt s={s} ports={ports} />;
  else if (s.step === 'variant') inhalt = <VariantSchritt s={s} board={board} />;
  else if (s.step === 'source' && board.method === 'esp32' && s.variant) inhalt = <Esp32Schritt s={s} board={board} />;
  else if (s.step === 'source' && bauk) inhalt = <><h2 class="pref-group-title fw-titel">{TITLES.source}</h2><ExtrasSchritt s={s} board={stk!} m={manifest} /></>;
  else if (s.step === 'source' && stk && s.variant) inhalt = <QuelleSchritt s={s} board={stk} />;
  else if (s.step === 'verhalten' && bauk) inhalt = <VerhaltenSchritt s={s} board={stk!} />;
  else if (s.step === 'flash' && stk && s.firmware) inhalt = <><h2 class="pref-group-title fw-titel">{TITLES.flash}</h2><FlashSchritt s={s} board={stk} /></>;
  else inhalt = <BoardSchritt s={s} ports={ports} />;
  return (
    <Page titel="Firmware aufspielen" breit>
      <Kopfzeile s={s} board={board} run={run.phase === 'done' ? 'done' : run.phase === 'idle' ? 'idle' : 'running'} />
      {inhalt}
    </Page>
  );
}

export function firmwareAufspielen() {
  push('Firmware aufspielen', () => <FirmwareSeite />, 'firmware');
}

/** Für Fotos: der Assistent auf einem Schritt, z. B. „classic-3-source“ oder „aioplus-5-flash“. */
export function fotoWizard(arg: string) {
  const [b, v, step] = arg.split('-') as [string, string, WizardStep];
  let w = chooseVariant(chooseBoard(now(), b as any), v as any);
  if (step !== 'source' && askShutdown(getBoard(b as any)!)) w = chooseShutdown(w, 'switch');
  set(goTo(w, step === 'flash' ? 'verhalten' : step));
  if (step === 'flash') baukastenManifest().then((m) => loadBaukasten(localFetch, APP_BASE, m, now())).then((fw) => set(goTo(chooseFirmware(now(), fw), 'flash')), (e) => console.error('BAUKASTEN', e));
}

fotoModus('firmware', (a) => { bastler(); if (a) fotoWizard(a); firmwareAufspielen(); });
