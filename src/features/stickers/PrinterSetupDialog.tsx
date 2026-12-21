/**
 * „Drucker einrichten“ (0.7, 07-entwuerfe 06-drucker-einrichten; Frank,
 * 29.10.2026): where a printed sticker shows a white strip at its edge, and
 * how wide, measured on the label sheet. Kept per printer and paper. What
 * stands in the fields is what counts: the kept correction shows in them,
 * and saving replaces it instead of adding to it. The white margin of the
 * stickers is taken off by the app. No trial on plain paper, no question
 * after each print: label programs do it this way (funde/audit-0.7/
 * druckversatz-recherche.md).
 */
import { useState } from 'preact/hooks';
import { calibrationFromStrip, describeShift, FIT_MAX_MM, lessMargin, movesPrint, stripFromCalibration, type FitAnswer } from '../../core/stickers/fitcheck';
import { NO_CALIBRATION, normalizeCalibration } from '../../core/stickers/calibration';
import { Dialog } from '../../ui/components/Dialog';
import { Button, Segmented } from '../../ui/components/controls';
import { toast } from '../../ui/components/Toast';
import { calibration, printOptions, saveCalibration, template } from './design';
import { activePrinter, ANY_PRINTER, printerLabel } from './printers';
import { paperName } from './summary';

type Vertical = 'none' | 'top' | 'bottom';
type Horizontal = 'none' | 'left' | 'right';

/** One line for the sticker page: what the printer correction does now. */
export function printerLine(): string {
  const c = normalizeCalibration(calibration.value);
  const name = activePrinter.value !== ANY_PRINTER ? `${printerLabel(activePrinter.value)}: ` : '';
  const shift = describeShift({
    vertical: c.offsetYMm ? { side: c.offsetYMm < 0 ? 'top' : 'bottom', mm: Math.abs(c.offsetYMm) } : undefined,
    horizontal: c.offsetXMm ? { side: c.offsetXMm < 0 ? 'left' : 'right', mm: Math.abs(c.offsetXMm) } : undefined,
  });
  // „Der Druck rückt 2 mm nach links.“ → „2 mm nach links“
  const words = shift.replace(/^Der Druck rückt /, '').replace(/\.$/, '');
  return `${name}${words || 'passt so'}`;
}

/** The mm a person types: a comma is fine, nothing or rubbish is 0. */
function readMm(text: string): number {
  const v = Number(text.replace(',', '.').trim());
  return Number.isFinite(v) && v > 0 ? Math.round(v * 10) / 10 : 0;
}

function mmText(v: number | undefined): string {
  return v ? String(v).replace('.', ',') : '';
}

export function PrinterSetupDialog({ onClose, onTestPage }: { onClose: () => void; onTestPage?: () => void }) {
  const t = template.value;
  const margin = printOptions.value.marginMm;
  const kept = calibration.value;
  const start = stripFromCalibration(kept, margin);
  const [vSide, setVSide] = useState<Vertical>(start.vertical?.side ?? 'none');
  const [vMm, setVMm] = useState(mmText(start.vertical?.mm));
  const [hSide, setHSide] = useState<Horizontal>(start.horizontal?.side ?? 'none');
  const [hMm, setHMm] = useState(mmText(start.horizontal?.mm));

  const answer: FitAnswer = {};
  if (vSide !== 'none' && readMm(vMm)) answer.vertical = { side: vSide, mm: readMm(vMm) };
  if (hSide !== 'none' && readMm(hMm)) answer.horizontal = { side: hSide, mm: readMm(hMm) };
  const net = lessMargin(answer, margin);
  // More than a few mm is no printer that sits off a little, but the print dialog (fit to page, Letter).
  const tooFar = Math.max(net.vertical?.mm ?? 0, net.horizontal?.mm ?? 0) > FIT_MAX_MM;
  const result = movesPrint(net)
    ? `${describeShift(net)}${!net.vertical?.mm ? ' Oben und unten passt es schon.' : !net.horizontal?.mm ? ' Links und rechts passt es schon.' : ''}`
    : Object.keys(answer).length
      ? 'Das ist nur der weiße Rand. Nichts wird verschoben.'
      : 'Ich verschiebe nichts.';
  const named = activePrinter.value !== ANY_PRINTER ? printerLabel(activePrinter.value) : null;

  const save = () => {
    saveCalibration(t.id, calibrationFromStrip(kept, answer, margin));
    toast.success('Gemerkt', movesPrint(net) ? `${describeShift(net)} Das gilt ab dem nächsten Druck.` : 'Ab dem nächsten Druck wird nichts verschoben.');
    onClose();
  };
  const reset = () => {
    setVSide('none');
    setVMm('');
    setHSide('none');
    setHMm('');
    saveCalibration(t.id, { ...NO_CALIBRATION, ...(kept.scaleX && kept.scaleX !== 1 ? { scaleX: kept.scaleX } : {}), ...(kept.scaleY && kept.scaleY !== 1 ? { scaleY: kept.scaleY } : {}) });
  };

  return (
    <Dialog
      title="Drucker einrichten"
      onClose={onClose}
      width="wide"
      footer={
        <>
          <button type="button" class="link-button drucker-zurueck" onClick={reset}>
            Zurücksetzen
          </button>
          <Button onClick={onClose}>Abbrechen</Button>
          <Button variant="primary" disabled={tooFar} onClick={save}>
            Speichern
          </Button>
        </>
      }
    >
      <div class="stack drucker-einrichten">
        <p>
          Für {named ? <b>{named}</b> : 'deinen Drucker'} mit <b>{paperName(t)}</b>. Gilt ab jetzt für jeden Druck.
        </p>
        <div class="drucker-frage">
          <StripPicture v={vSide} h={hSide} />
          <p>Schaue dir einen gedruckten Sticker auf dem Etikettenbogen an. Wo ist am Rand ein weißer Streifen, und wie breit?</p>
        </div>
        <div class="drucker-zeilen">
          <span class="drucker-label">Oben oder unten</span>
          <Segmented<Vertical>
            label="Oben oder unten"
            value={vSide}
            options={[
              { value: 'none', label: 'Keiner' },
              { value: 'top', label: 'Oben' },
              { value: 'bottom', label: 'Unten' },
            ]}
            onChange={setVSide}
          />
          <span class="drucker-mm">
            <input class="input" inputMode="decimal" aria-label="Streifen oben oder unten in mm" value={vMm} disabled={vSide === 'none'} onInput={(e) => setVMm(e.currentTarget.value)} /> mm
          </span>
          <span class="drucker-label">Links oder rechts</span>
          <Segmented<Horizontal>
            label="Links oder rechts"
            value={hSide}
            options={[
              { value: 'none', label: 'Keiner' },
              { value: 'left', label: 'Links' },
              { value: 'right', label: 'Rechts' },
            ]}
            onChange={setHSide}
          />
          <span class="drucker-mm">
            <input class="input" inputMode="decimal" aria-label="Streifen links oder rechts in mm" value={hMm} disabled={hSide === 'none'} onInput={(e) => setHMm(e.currentTarget.value)} /> mm
          </span>
        </div>
        <p class="soft small">
          Miss den ganzen Streifen.{margin ? ` Deinen weißen Rand von ${String(margin).replace('.', ',')} mm ziehe ich selbst ab.` : ''} Was hier steht, gilt, es wird nicht dazugezählt.
        </p>
        <p class={`drucker-ergebnis ${tooFar ? 'zu-weit' : ''}`} aria-live="polite">
          {tooFar ? `Mehr als ${FIT_MAX_MM} mm liegt meist am Druckfenster: dort „Tatsächliche Größe“ oder 100 % wählen und A4 statt Letter.` : result}
        </p>
        {onTestPage ? (
          <p class="soft small">
            Druckt er auch zu groß oder zu klein?{' '}
            <button type="button" class="link-button" onClick={onTestPage}>
              Mit einer Testseite ausmessen
            </button>
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** A sticker with its white strip where it was chosen, as on the sheet: the drawing says the question. */
function StripPicture({ v, h }: { v: Vertical; h: Horizontal }) {
  const x = h === 'left' ? 14 : 4;
  const y = v === 'top' ? 12 : 4;
  const w = 112 - (h === 'none' ? 0 : 10);
  const hh = 72 - (v === 'none' ? 0 : 8);
  return (
    <svg class="drucker-bild" width="120" height="80" viewBox="0 0 120 80" aria-hidden="true">
      <rect x="2" y="2" width="116" height="76" rx="6" fill="#fff" stroke="#2a1f16" stroke-width="2" />
      <rect x={x} y={y} width={w} height={hh} rx="3" fill="#f39c33" />
      {h !== 'none' ? <path d={h === 'left' ? 'M8 14v52' : 'M112 14v52'} stroke="#9c5d98" stroke-width="2" /> : null}
      {v !== 'none' ? <path d={v === 'top' ? 'M16 7h88' : 'M16 73h88'} stroke="#9c5d98" stroke-width="2" /> : null}
    </svg>
  );
}
