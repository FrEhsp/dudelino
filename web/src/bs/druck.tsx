// Drucken in echter Größe, wie druck.ts der GTK-App und print.ts / SystemPrintDialog.tsx in 0.7.4:
//   im Browser der Druckdialog des Browsers mit den Blättern als Bildern (100 % = echte Größe),
//   in der Android-App das PDF an den Druckdienst, in der Desktop-App der kleine Dialog „Drucken“
//   (Drucker, Farbe, Qualität) und das PDF ohne Skalieren an den Drucker.
// Dazu die Dialoge rund um den Drucker: „Drucker einrichten“ (weißer Streifen), „Drucker ausrichten“
// (Testseite, CalibrationDialog) und „Sitzen die Sticker?“ (FitCheckDialog).
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { plat } from '../app/state';
import type { PaperKind, PrinterList, PrinterPaper } from '../platform/types';
import { printSheets, printWay, type PrintWay } from '../features/stickers/print';
import { firstChoice, paperName as druckerPapier, paperWarning, sheetPaper, storedLook, type PrintLook } from '../features/stickers/SystemPrintDialog';
import { activePrinter, ANY_PRINTER, printerLabel, storedPrinter, storePrinter } from '../features/stickers/printers';
import { calibration, calibrationOf, calibrations, printOptions, saveCalibration, setMargin, template } from '../features/stickers/design';
import { paperName } from '../features/stickers/summary';
import { markFitAsked, fitQuestion, type FitQuestion } from '../features/stickers/FitCheckDialog';
import {
  buildTestPagePdf,
  calibrationFromReadings,
  describeCalibration,
  isIdentityCalibration,
  measureLinePlacement,
  NO_CALIBRATION,
  normalizeCalibration,
  readingsFromFields,
  scaleOff,
  testPagePicture,
  validateCalibration,
} from '../core/stickers/calibration';
import { calibrationFromStrip, describeShift, FIT_MAX_MM, lessMargin, movesPrint, stripFromCalibration, type FitAnswer } from '../core/stickers/fitcheck';
import { marginChoices } from '../core/stickers/margin';
import { slotsPerSheet } from '../core/stickers/slots';
import { dialog, fehlerText, meldeFehler, meldung, schmal, zeigeHilfe } from './fenster';
import { Callout, ComboRow, Dialog, ExpanderRow, Group, Icon, Knopf, Row, SpinRow } from './ui';
import './sticker.css';

// ---------- kleine Bausteine, die ui.tsx nicht hat ----------

/** Umschalter aus verbundenen Knöpfen (Adw „linked“ / ToggleGroup). */
/** `betont`: die gewählte Seite blau (Adw suggested-action), wo sie eine Einstellung zeigt (GTK 0.4.96, Firmware). */
export function Umschalter<T extends string | number>({ wert, optionen, onWahl, label, disabled, voll, betont }: { wert: T; optionen: { value: T; label: string }[]; onWahl: (v: T) => void; label: string; disabled?: boolean; voll?: boolean; betont?: boolean }) {
  return (
    <div class={`btn-group umschalter${voll ? ' d-flex' : ''}`} role="radiogroup" aria-label={label}>
      {optionen.map((o) => (
        <button key={String(o.value)} type="button" role="radio" aria-checked={o.value === wert} disabled={disabled} class={`btn ${betont && o.value === wert ? 'btn-primary' : 'btn-secondary'}${o.value === wert ? ' active' : ''}${voll ? ' flex-fill' : ''}`} onClick={() => onWahl(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Zeile mit Zahl in Millimetern (Adw.EntryRow mit Einheit). */
export function MmZeile({ titel, wert, onInput, platzhalter, disabled }: { titel: string; wert: string; onInput: (v: string) => void; platzhalter?: string; disabled?: boolean }) {
  return (
    <label class={`list-group-item row-item${disabled ? ' disabled-row' : ''}`}>
      <span class="row-text"><span class="row-title">{titel}</span></span>
      <span class="row-suffix">
        <input class="form-control text-end numeric mm-feld" inputMode="decimal" autoComplete="off" value={wert} placeholder={platzhalter ?? '0'} disabled={disabled} onInput={(e) => onInput(e.currentTarget.value)} />
        <span class="dim-label">mm</span>
      </span>
    </label>
  );
}

// ---------- Drucken ----------

export interface DruckAuftrag {
  /** Name des PDFs, auch der Name des Auftrags am Drucker. */
  name: string;
  page: { widthMm: number; heightMm: number };
  twoSided?: boolean;
  /** Seiten des PDFs, für den Dialog. */
  pages?: number;
  /** Das PDF in echter Größe; erst gemacht, wenn der Drucker gewählt ist (seine Korrektur zählt). */
  pdf: () => Promise<Blob>;
  /** Die Seiten als Bilder, für den Druckdialog des Browsers. Ohne: im Browser kein Drucken. */
  bilder?: () => Promise<Blob[]>;
  /** Gleich kommt ein Dialog (Drucker, Druckdialog des Browsers, PDF-Programm): „Wird vorbereitet …“ ist vorbei. */
  bereit?: () => void;
}

// Die Druckerliste dauert einen Moment: schon vorher holen und kurz merken (GTK 0.4.40, Frank 14.11.: „dauert es kurz,
// bis das Menü kommt“). Der Dialog nimmt die gemerkte und holt im Hintergrund eine frische.
type Druckerliste = Awaited<ReturnType<NonNullable<ReturnType<typeof plat>['printer']>['list']>>;
let vorab: { wann: number; liste: Promise<Druckerliste> } | null = null;
export function druckerVorladen(neu = false) {
  const p = plat();
  if (druckWeg() !== 'system' || !p.printer) return;
  if (!neu && vorab && Date.now() - vorab.wann < 60_000) return;
  const liste = p.printer.list();
  liste.catch(() => { if (vorab?.liste === liste) vorab = null; });
  vorab = { wann: Date.now(), liste };
}

/** Wie diese App druckt: Druckdialog des Browsers, PDF an den Druckdienst, an den Drucker, oder gar nicht. */
export function druckWeg(): PrintWay {
  try { return printWay(plat()); } catch { return null; }
}

/** Kann hier gedruckt werden? Im Browser nur, wenn es die Seiten als Bilder gibt. */
export function kannDrucken(mitBildern = true): boolean {
  const w = druckWeg();
  return w === 'dialog' ? mitBildern : w !== null;
}

/**
 * Druckt so, wie diese App druckt. true: ging an den Drucker, den Druckdialog oder das PDF-Programm;
 * false: im Dialog abgebrochen.
 */
export async function drucken(a: DruckAuftrag): Promise<boolean> {
  const p = plat();
  const weg = printWay(p);
  if (weg === 'pdf') {
    const pdf = await a.pdf();
    a.bereit?.();
    await p.printPdf!(a.name, pdf);
    return true;
  }
  if (weg === 'system') {
    const gemerkt = vorab && Date.now() - vorab.wann < 10 * 60_000 ? vorab.liste : null;
    const liste = await (gemerkt ?? p.printer!.list());
    if (gemerkt) druckerVorladen(true); // fürs nächste Mal frisch
    if (liste.way === 'open') {
      // Windows: Der Druckdialog des Fensters kennt alle Drucker und druckt die Blätter in echter Größe, wie Edge.
      if (p.os === 'windows' && a.bilder && kannDruckdialog()) {
        a.bereit?.();
        return (await dialog<boolean>((zu) => <WieDrucken a={a} zu={zu} />)) === true;
      }
      const pdf = await a.pdf();
      a.bereit?.();
      await p.printer!.print({ name: a.name, page: a.page, twoSided: !!a.twoSided, pdf, open: true });
      meldung('PDF im PDF-Programm geöffnet. Druckgröße: „Tatsächliche Größe“ (100 %).');
      return true;
    }
    a.bereit?.();
    return (await dialog<boolean>((zu) => <DruckDialog a={a} liste={liste} zu={zu} />)) === true;
  }
  if (weg === 'dialog' && a.bilder) {
    const bilder = await a.bilder();
    a.bereit?.();
    await printSheets(bilder, a.page);
    return true;
  }
  throw new Error('Drucken ist hier nicht möglich.');
}

/** Wie druckDialog() der GTK-App: mit Arbeit (Fortschritt), „gedruckt“ und „ohne Drucker“ (z. B. speichern). */
export async function druckDialog(a: DruckAuftrag & { arbeit?: (f: (fortschritt: (p: any) => void) => Promise<void>) => Promise<void>; gedruckt?: () => void; ohneDrucker?: () => void }) {
  if (!kannDrucken(!!a.bilder)) return a.ohneDrucker?.();
  const los = async () => {
    try {
      if (await drucken(a)) a.gedruckt?.();
    } catch (e) {
      meldeFehler(`Drucken hat nicht geklappt: ${fehlerText(e)}`);
    }
  };
  if (a.arbeit) await a.arbeit(() => los());
  else await los();
}

const kannDruckdialog = () => typeof window !== 'undefined' && typeof window.print === 'function';
/** Windows: über den Druckdialog von Windows oder mit dem PDF-Programm. */
function WieDrucken({ a, zu }: { a: DruckAuftrag; zu: (w?: boolean) => void }) {
  const p = plat();
  const [busy, setBusy] = useState<'print' | 'open' | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const los = async (was: 'print' | 'open') => {
    setBusy(was); setFehler(null);
    try {
      if (was === 'print') await printSheets(await a.bilder!(), a.page);
      else {
        await p.printer!.print({ name: a.name, page: a.page, twoSided: !!a.twoSided, pdf: await a.pdf(), open: true });
        meldung('PDF im PDF-Programm geöffnet. Druckgröße: „Tatsächliche Größe“ (100 %).');
      }
      zu(true);
    } catch (e) { setFehler(fehlerText(e)); setBusy(null); }
  };
  return (
    <Dialog titel="Drucken" zu={() => zu(false)} fest={!!busy} groesse="sm"
      footer={<>
        <Knopf busy={busy === 'open'} disabled={!!busy} onClick={() => void los('open')}>Im PDF-Programm öffnen</Knopf>
        <Knopf art="suggested" icon="printer" busy={busy === 'print'} disabled={!!busy} onClick={() => void los('print')}>Drucker wählen …</Knopf>
      </>}>
      <p class="mb-0">{a.pages ? (a.pages === 1 ? '1 Seite, ' : `${a.pages} Seiten, `) : ''}in echter Größe: Skalierung 100 %.{a.twoSided ? ' Beidseitig, an der langen Kante gewendet.' : ''}</p>
      {fehler ? <Callout tone="danger">{fehler}</Callout> : null}
    </Dialog>
  );
}

const LOOK_KEY = 'tonuino-studio:druck-art';
const PAPIERART: Record<PaperKind, string> = { plain: 'Normal', photo: 'Foto', labels: 'Etiketten' };

/** Der kleine Dialog „Drucken“ der Desktop-App (SystemPrintDialog in 0.7.4, druck.ts in GTK). */
function DruckDialog({ a, liste, zu }: { a: DruckAuftrag; liste: PrinterList; zu: (w?: boolean) => void }) {
  const p = plat();
  const [wahl, setWahl] = useState(() => firstChoice(liste, storedPrinter()));
  const [look, setLook] = useState<PrintLook>(storedLook);
  const [papier, setPapier] = useState<PrinterPaper | null>(null);
  const [busy, setBusy] = useState<'print' | 'open' | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const keiner = !liste.printers.length;
  useEffect(() => {
    setPapier(null);
    if (!wahl || !p.printer?.paper) return;
    let an = true;
    p.printer.paper(wahl).then((x) => an && setPapier(x)).catch(() => undefined);
    return () => { an = false; };
  }, [wahl]);
  const arten = papier?.kinds ?? [];
  const warnung = paperWarning(sheetPaper(a.page), druckerPapier(papier?.size));

  const schicken = async () => {
    if (!wahl) return;
    setBusy('print'); setFehler(null);
    try {
      // Erst der Drucker: seine Korrektur setzt die Sticker in das PDF, das jetzt entsteht.
      storePrinter(wahl);
      const { paper: art, ...rest } = look;
      await p.printer!.print({ name: a.name, page: a.page, twoSided: !!a.twoSided, pdf: await a.pdf(), printer: wahl, ...rest, ...(arten.includes(art) ? { paper: art } : {}) });
      try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* nächstes Mal neu */ }
      meldung(`An „${printerLabel(wahl)}“ geschickt, in echter Größe.`);
      zu(true);
    } catch (e) { setFehler(fehlerText(e)); setBusy(null); }
  };
  const oeffnen = async () => {
    setBusy('open'); setFehler(null);
    try {
      await p.printer!.print({ name: a.name, page: a.page, twoSided: !!a.twoSided, pdf: await a.pdf(), open: true });
      meldung('PDF im PDF-Programm geöffnet. Druckgröße: „Tatsächliche Größe“ (100 %).');
      zu(true);
    } catch (e) { setFehler(fehlerText(e)); setBusy(null); }
  };
  return (
    <Dialog titel="Drucken" zu={() => zu(false)} fest={!!busy} groesse="sm"
      footer={<>
        <Knopf busy={busy === 'open'} disabled={!!busy} onClick={oeffnen}>Im PDF-Programm öffnen</Knopf>
        {keiner ? null : <Knopf art="suggested" icon="printer" busy={busy === 'print'} disabled={!!busy || !wahl} onClick={schicken}>Drucken</Knopf>}
      </>}>
      {keiner ? (
        <p>Kein Drucker eingerichtet.</p>
      ) : (
        <Group desc={`${a.pages ? (a.pages === 1 ? '1 Seite, ' : `${a.pages} Seiten, `) : ''}in echter Größe (100 %).${a.twoSided ? ' Beidseitig, an der langen Kante gewendet.' : ''}`}>
          <ComboRow title="Drucker" value={wahl ?? ''} options={liste.printers.map((x) => ({ value: x, label: printerLabel(x) + (x === liste.default ? ' (Standard)' : '') }))} onChange={setWahl} disabled={!!busy} />
          <ComboRow title="Farbe" value={look.color ? 'c' : 'm'} options={[{ value: 'c', label: 'Farbig' }, { value: 'm', label: 'Schwarzweiß' }]} onChange={(v) => setLook({ ...look, color: v === 'c' })} />
          <ComboRow title="Qualität" value={look.quality} options={[{ value: 'normal', label: 'Normal' }, { value: 'high', label: 'Hoch' }]} onChange={(quality) => setLook({ ...look, quality })} />
          {arten.length > 1 ? <ComboRow title="Papierart" value={arten.includes(look.paper) ? look.paper : arten[0]} options={arten.map((k) => ({ value: k, label: PAPIERART[k] }))} onChange={(paper) => setLook({ ...look, paper })} /> : null}
          {warnung ? <Row title={warnung} icon="exclamation-triangle" iconTone="warning" titleClass="text-wrap" /> : null}
        </Group>
      )}
      {fehler ? <Callout tone="danger">{fehler}</Callout> : null}
    </Dialog>
  );
}

// ---------- Drucker einrichten (weißer Streifen) ----------

const mmText = (v?: number) => (v ? String(v).replace('.', ',') : '');

/** Was die Korrektur des Druckers gerade tut, in einer Zeile (printerLine in 0.7.4). */
export function druckerZeile(): string {
  const c = normalizeCalibration(calibration.value);
  const name = activePrinter.value !== ANY_PRINTER ? `${printerLabel(activePrinter.value)}: ` : '';
  const shift = describeShift({
    vertical: c.offsetYMm ? { side: c.offsetYMm < 0 ? 'top' : 'bottom', mm: Math.abs(c.offsetYMm) } : undefined,
    horizontal: c.offsetXMm ? { side: c.offsetXMm < 0 ? 'left' : 'right', mm: Math.abs(c.offsetXMm) } : undefined,
  });
  return `${name}${shift.replace(/^Der Druck rückt /, '').replace(/\.$/, '') || 'eingerichtet'}`;
}

const STREIFEN = 'dudelo-drucker-streifen';
const streifenGemerkt = (): Record<string, FitAnswer> => { try { return JSON.parse(localStorage.getItem(STREIFEN) ?? '{}') ?? {}; } catch { return {}; } };
const streifenMerken = (v: Record<string, FitAnswer>) => { try { localStorage.setItem(STREIFEN, JSON.stringify(v)); } catch { /* gilt dann nur die Korrektur */ } };

const SCHRAEG = { 'top-left': 'arrow-up-left', 'top-right': 'arrow-up-right', 'bottom-left': 'arrow-down-left', 'bottom-right': 'arrow-down-right' } as const;

/** „Drucker einrichten“ (PrinterSetupDialog in 0.7.4): wo am gedruckten Sticker ein weißer Streifen ist. */
export function druckerEinrichten() {
  return dialog((zu) => <DruckerEinrichten zu={zu} />);
}

function DruckerEinrichten({ zu }: { zu: () => void }) {
  const t = template.value;
  const rand = printOptions.value.marginMm;
  const gemerkt = calibration.value;
  // Was eingetragen war, so wie es eingetragen war (GTK 0.4.39): ein Streifen nur so breit wie der weiße Rand verschiebt
  // nichts und ließ sich aus der Korrektur nicht zurücklesen, dann stand wieder „Keiner“ da (Frank 14.11.).
  const schluessel = `${activePrinter.value}|${t.id}`;
  const eingaben = streifenGemerkt();
  const roh = eingaben[schluessel];
  const passt = (a: FitAnswer) => {
    try { const c = calibrationFromStrip(gemerkt, a, rand), b = normalizeCalibration(gemerkt); return c.offsetXMm === b.offsetXMm && c.offsetYMm === b.offsetYMm; } catch { return false; }
  };
  const start = roh && passt(roh) ? roh : stripFromCalibration(gemerkt, rand);
  // Eine Frage, je Seite ein Feld, eine Skizze; den eingeplanten weißen Rand rechnet Dudelino selbst ab (GTK 0.4.56,
  // Frank 15.11.: „Ohne Visualisierung kapier ich hier nicht, was ich angeben soll“, „muss viel eindeutiger“).
  const vorher = (seite: string) => (start.vertical?.side === seite ? start.vertical.mm : start.horizontal?.side === seite ? start.horizontal.mm : 0);
  const [oben, setOben] = useState(vorher('top'));
  const [unten, setUnten] = useState(vorher('bottom'));
  const [links, setLinks] = useState(vorher('left'));
  const [rechts, setRechts] = useState(vorher('right'));
  const r1 = (v: number) => Math.round(v * 10) / 10;
  /** Zwei Gegenseiten zu einer Antwort: Streifen auf beiden heißt, der Druck sitzt um die halbe Differenz schief. */
  const paar = <S extends string>(x: number, y: number, sx: S, sy: S) => {
    if (!x && !y) return undefined;
    if (x && y) return x === y ? { side: sx, mm: rand } : x > y ? { side: sx, mm: r1((x - y) / 2 + rand) } : { side: sy, mm: r1((y - x) / 2 + rand) };
    return x ? { side: sx, mm: x } : { side: sy, mm: y };
  };
  const antwort: FitAnswer = {};
  const v = paar(oben, unten, 'top' as const, 'bottom' as const), h = paar(links, rechts, 'left' as const, 'right' as const);
  if (v) antwort.vertical = v;
  if (h) antwort.horizontal = h;
  const netto = lessMargin(antwort, rand);
  const zuWeit = Math.max(netto.vertical?.mm ?? 0, netto.horizontal?.mm ?? 0) > FIT_MAX_MM;
  const etwas = Object.keys(antwort).length > 0;
  const ergebnis = zuWeit
    ? `Mehr als ${FIT_MAX_MM} mm liegt meist am Druckfenster: dort „Tatsächliche Größe“ oder 100 % wählen und A4 statt Letter.`
    : movesPrint(netto) ? describeShift(netto)
      : etwas ? 'Passt. Nichts zu verschieben.' : 'Kein Streifen. Nichts zu verschieben.';
  const vs = netto.vertical?.mm ? netto.vertical.side : null, hs = netto.horizontal?.mm ? netto.horizontal.side : null;
  // Pfeil: wohin der Druck rückt, bei zwei Richtungen schräg.
  const pfeil = zuWeit ? null : vs && hs ? SCHRAEG[`${vs}-${hs}`] : vs === 'top' ? 'arrow-up' : vs === 'bottom' ? 'arrow-down' : hs === 'left' ? 'arrow-left' : hs === 'right' ? 'arrow-right' : null;
  const name = activePrinter.value !== ANY_PRINTER ? printerLabel(activePrinter.value) : null;
  const speichern = () => {
    saveCalibration(t.id, calibrationFromStrip(gemerkt, antwort, rand));
    streifenMerken({ ...eingaben, [schluessel]: antwort });
    meldung(movesPrint(netto) ? `Gespeichert. ${describeShift(netto)}` : 'Gespeichert. Nichts zu verschieben.');
    zu();
  };
  const zuruecksetzen = () => {
    setOben(0); setUnten(0); setLinks(0); setRechts(0);
    const rest = { ...eingaben }; delete rest[schluessel]; streifenMerken(rest);
    saveCalibration(t.id, { ...NO_CALIBRATION, ...(gemerkt.scaleX && gemerkt.scaleX !== 1 ? { scaleX: gemerkt.scaleX } : {}), ...(gemerkt.scaleY && gemerkt.scaleY !== 1 ? { scaleY: gemerkt.scaleY } : {}) });
  };
  const feld = (titel: string, wert: number, setze: (v: number) => void) => <SpinRow title={titel} value={wert} min={0} max={15} step={0.5} einheit="mm" onChange={setze} />;
  return (
    <Dialog titel="Drucker einrichten" zu={zu} groesse="md"
      footer={<>{/* Am Handy als Symbol: sonst stünde „Speichern“ allein in Zeile zwei (Audit 2, Nr. 52). */}{schmal.value ? <Knopf art="flat" class="me-auto" icon="arrow-counterclockwise" label="Zurücksetzen" onClick={zuruecksetzen} /> : <Knopf art="flat" class="me-auto" onClick={zuruecksetzen}>Zurücksetzen</Knopf>}<Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={zuWeit} onClick={speichern}>Speichern</Knopf></>}>
      <Group title="Weißer Streifen auf dem gedruckten Sticker" desc={`${name ?? 'Drucker'} mit ${paperName(t)}. Breite in mm, nur wo ein Streifen ist.`}>
        {feld('Oben', oben, setOben)}
        {feld('Unten', unten, setUnten)}
        {feld('Links', links, setLinks)}
        {feld('Rechts', rechts, setRechts)}
      </Group>
      <div class="d-flex gap-3 align-items-center my-3 streifen-skizze-zeile">
        <div class="d-flex flex-column align-items-center gap-1 flex-none">
          <StreifenSkizze oben={oben} unten={unten} links={links} rechts={rechts} pfeil={pfeil} />
          <span class="caption dim-label">Gedruckter Sticker</span>
        </div>
        <div class="d-flex flex-column gap-1 min-w-0">
          <p class={`m-0 title-4${zuWeit ? ' text-danger-adw' : ''}`} aria-live="polite">{ergebnis}</p>
          {etwas && !zuWeit ? <p class="m-0 dim-label">Der eingeplante weiße Rand ({mmText(rand) || '0'} mm) ist schon abgezogen.</p> : null}
        </div>
      </div>
      <Group>
        <Row title="Druckt er zu groß oder zu klein?" subtitle="Mit einer Testseite ausmessen" chevron onClick={() => { zu(); void druckerAusrichten(); }} />
      </Group>
    </Dialog>
  );
}

/** Skizze: weißer Sticker, darin der Druck, so weit verrutscht wie eingetragen (1 mm = 6 px, höchstens 30), mit Pfeil. */
function StreifenSkizze({ oben, unten, links, rechts, pfeil }: { oben: number; unten: number; links: number; rechts: number; pfeil: string | null }) {
  const px = (mm: number) => Math.round(Math.min(30, mm * 6));
  return (
    <div class="streifen-skizze" aria-hidden="true">
      <div class="streifen-druck" style={{ top: px(oben), bottom: px(unten), left: px(links), right: px(rechts) }}>
        {pfeil ? <Icon name={pfeil} /> : null}
      </div>
    </div>
  );
}

// ---------- Drucker ausrichten (Testseite) ----------

/** "+1,5", "-0,5", "–2" → Zahl; leer → undefined; Unsinn → NaN (wie parseMm in 0.7.4). */
function parseMm(text: string): number | undefined {
  const t = text.trim().replace(/[–−]/g, '-').replace(',', '.').replace(/\s*mm$/i, '');
  if (!t) return undefined;
  return /^[+-]?\d+(\.\d+)?$/.test(t) ? Number(t) : NaN;
}

/** „Drucker ausrichten“ mit Testseite (CalibrationDialog in 0.7.4). */
export function druckerAusrichten() {
  return dialog((zu) => <Ausrichten zu={zu} />);
}

function Ausrichten({ zu }: { zu: () => void }) {
  const t = template.value;
  const jetzt = calibration.value;
  const [x, setX] = useState(''), [y, setY] = useState(''), [x2, setX2] = useState(''), [y2, setY2] = useState('');
  const [busy, setBusy] = useState<'print' | 'pdf' | null>(null);
  const letztes = slotsPerSheet(t);
  const linie = measureLinePlacement(t);
  const druckt = kannDrucken(true);
  const echt = druckWeg() === 'system';
  const werte = [x, y, x2, y2].map(parseMm);
  const falsch = werte.some((v) => Number.isNaN(v));
  const ablesung = falsch ? null : readingsFromFields(werte);
  const neu = ablesung ? calibrationFromReadings(t, jetzt, ablesung.topLeft, ablesung.bottomRight) : null;
  const probleme = neu ? validateCalibration(neu) : [];
  const zuGross = neu ? scaleOff(neu) : null;
  const gemerkteGroesse = neu ? null : scaleOff(jetzt);
  const datei = `Testseite ${t.name.replace(/[\\/:*?"<>|]+/g, ' ')}.pdf`;
  const rand = printOptions.value.marginMm;
  const randVorschlag = Math.max(...marginChoices(t.label).filter((m) => m <= 2));

  const testDrucken = async () => {
    setBusy('print');
    try { await drucken({ name: datei, page: t.page, pages: 1, pdf: () => buildTestPagePdf(t, calibration.value), bilder: async () => [await testPagePicture(t, calibration.value)] }); }
    catch (e) { meldeFehler(`Testseite lässt sich nicht drucken: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const testSpeichern = async () => {
    setBusy('pdf');
    try { if (await plat().files.save(datei, await buildTestPagePdf(t, jetzt))) meldung('Testseite gespeichert.'); }
    catch (e) { meldeFehler(`Testseite lässt sich nicht erstellen: ${fehlerText(e)}`); }
    finally { setBusy(null); }
  };
  const nochmal = () => { for (const s of [setX, setY, setX2, setY2]) s(''); void (druckt ? testDrucken() : testSpeichern()); };
  const speichern = () => {
    if (!neu) return;
    saveCalibration(t.id, neu);
    meldung('Korrektur gespeichert.');
    zu();
  };
  const Schritt = ({ n, titel, children }: { n: number; titel: string; children?: ComponentChildren }) => (
    <div class="d-flex gap-3 mb-3">
      <span class="schritt-nr heading" aria-hidden="true">{n}</span>
      <div class="flex-grow-1 min-w-0"><div class="heading">{titel}</div>{children}</div>
    </div>
  );
  return (
    <Dialog titel="Drucker ausrichten" zu={zu} groesse="lg"
      footer={zuGross ? (
        <><Knopf disabled={falsch} onClick={speichern}>Trotzdem speichern</Knopf><Knopf art="suggested" busy={busy !== null} onClick={nochmal}>{druckt ? 'Testseite noch mal drucken' : 'Testseite noch mal speichern'}</Knopf></>
      ) : (
        <><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" disabled={!neu || falsch} onClick={speichern}>Korrektur speichern</Knopf></>
      )}>
      <Schritt n={1} titel="Testseite drucken">
        <div class="dim-label">{echt ? 'Auf normales Papier, in echter Größe.' : 'Auf normales Papier. Im Druckdialog „Tatsächliche Größe“ (100 %) wählen.'}</div>
        <div class="d-flex flex-wrap gap-2 mt-2">
          {druckt ? <Knopf icon="printer" busy={busy === 'print'} disabled={busy !== null} onClick={testDrucken}>Testseite drucken</Knopf> : null}
          <Knopf art={druckt ? 'flat' : 'default'} icon="file-earmark-arrow-down" busy={busy === 'pdf'} disabled={busy !== null} onClick={testSpeichern}>Als PDF speichern</Knopf>
        </div>
      </Schritt>
      {linie ? (
        <Schritt n={2} titel={`${linie.lengthMm / 10}-cm-Linie nachmessen`}>
          <div class="dim-label">{echt ? 'Kürzer oder länger? Dann in den Einstellungen des Druckers „An Seite anpassen“ und „Randlos“ ausschalten.' : 'Kürzer oder länger? Dann im Druckdialog 100 % einstellen und neu drucken.'}</div>
        </Schritt>
      ) : null}
      <Schritt n={linie ? 3 : 2} titel="Auf ein Stickerblatt legen">
        <div class="dim-label">Ausdruck genau auf ein Blatt „{t.name}“ legen und gegen ein Fenster halten.</div>
      </Schritt>
      <Schritt n={linie ? 4 : 3} titel="Zahlen an Etikett 1 ablesen">
        <div class="dim-label mb-2">Zahl an der echten Kante von Etikett 1. Genau: 0.</div>
        <div class="list-group boxed">
          <MmZeile titel="Waagerecht (linke Kante)" wert={x} onInput={setX} />
          <MmZeile titel="Senkrecht (obere Kante)" wert={y} onInput={setY} />
        </div>
        {letztes > 1 ? (
          <div class="list-group boxed mt-2">
            <ExpanderRow title="Letztes Etikett weiter verrutscht?" subtitle={`Dann auch die Zahlen an Etikett ${letztes}`} offen={!!(x2 || y2)}>
              <MmZeile titel="Waagerecht (rechte Kante)" wert={x2} onInput={setX2} />
              <MmZeile titel="Senkrecht (untere Kante)" wert={y2} onInput={setY2} />
            </ExpanderRow>
          </div>
        ) : null}
      </Schritt>
      {t.output !== 'images' && randVorschlag > 0 && !rand ? (
        <p class="dim-label">
          Manche Sticker genau, andere daneben?{' '}
          <button type="button" class="btn btn-link p-0 align-baseline" onClick={() => { setMargin(t.id, randVorschlag); meldung(`Weißer Rand: ${randVorschlag} mm`); }}>{`${randVorschlag} mm Rand einstellen`}</button>
        </p>
      ) : null}
      {falsch ? <Callout tone="warning">Zahl nicht lesbar. Beispiel: 1,5 oder -0,5.</Callout> : null}
      {probleme.map((p) => <Callout tone="warning" key={p}>{p}</Callout>)}
      {gemerkteGroesse ? <Callout tone="warning">{`Die gespeicherte Korrektur gleicht etwa ${gemerkteGroesse.percent} % ${gemerkteGroesse.smaller ? 'zu klein' : 'zu groß'} aus. ${echt ? 'Ursache meist: „An Seite anpassen“ in den Einstellungen des Druckers.' : 'Ursache meist: Druckdialog nicht auf 100 %.'}`}</Callout> : null}
      <div class="d-flex align-items-center gap-2 flex-wrap">
        <span class="dim-label flex-grow-1">
          {isIdentityCalibration(jetzt) ? 'Ohne Korrektur.' : `Aktuelle Korrektur: ${describeCalibration(jetzt)}.`}
          {neu ? ` Neu: ${describeCalibration(neu)}.` : ''}
          {activePrinter.value !== ANY_PRINTER ? ` Gilt für „${printerLabel(activePrinter.value)}“.` : ''}
        </span>
        {!isIdentityCalibration(jetzt) ? <Knopf art="flat" icon="arrow-counterclockwise" onClick={() => { saveCalibration(t.id, { ...NO_CALIBRATION }); meldung('Korrektur zurückgesetzt.'); }}>Zurücksetzen</Knopf> : null}
      </div>
    </Dialog>
  );
}

// ---------- Sitzen die Sticker? ----------

/** „Sitzen die Sticker?“ (FitCheckDialog in 0.7.4): nach dem ersten Druck auf einem Papier, oder wann man will. */
export function sitztEs(q: FitQuestion = fitQuestion(template.value)) {
  return dialog((zu) => <SitztEs q={q} zu={zu} />);
}

function SitztEs({ q, zu }: { q: FitQuestion; zu: () => void }) {
  const jetzt = calibrationOf(calibrations.value, q.printer, q.templateId);
  const benannt = q.printer !== ANY_PRINTER;
  // A white strip is what „Drucker einrichten“ asks for; doubled letters need the printer itself (help page). Nothing twice (S16).
  const weiter = (f: () => void) => () => { markFitAsked(q); zu(); f(); };
  return (
    <Dialog titel="Sitzen die Sticker?" zu={() => { markFitAsked(q); zu(); }} groesse="sm">
      <p>Liegen die Bilder genau auf den Etiketten?{benannt ? <span class="dim-label">{` Gilt für „${printerLabel(q.printer)}“.`}</span> : null}</p>
      <div class="list-group boxed">
        <Row class="zeile-klar" title="Ja, alles sitzt" icon="check-circle" iconTone="success" onClick={weiter(() => meldung('Alles bleibt so.'))} />
        <Row class="zeile-klar" title="Weißer Streifen am Rand" subtitle="Ein Stück Etikett ist weiß." icon="rulers" chevron onClick={weiter(() => void druckerEinrichten())} />
        <Row class="zeile-klar" title="Schrift doppelt oder Streifen" subtitle="Buchstaben doppelt oder Linien im Bild." icon="layout-three-columns" chevron onClick={weiter(() => zeigeHilfe('druckkopf'))} />
      </div>
      {!isIdentityCalibration(jetzt) ? <p class="dim-label mt-3 mb-0">Korrektur für diesen Drucker vorhanden.</p> : null}
    </Dialog>
  );
}

