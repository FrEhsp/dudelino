/**
 * The Lötplan as a PDF, for the Android app: its WebView does nothing with
 * window.print() (Frank, 28.10.2026: "Drucken macht da gar nix am Handy"),
 * so the page hands this PDF to the phone's print service
 * (Platform.printPdf). An A4 sheet upright like the browser's print
 * (loetplan.css, @media print): the head, the whole picture, then the steps
 * with their wires; long lists go on to a second page.
 * The picture is drawn on a canvas from the same SVG as on screen, with the
 * few rules of loetplan.css it needs written into it (light paper).
 */
import type { jsPDF } from 'jspdf';
import { toWinAnsi } from '../../core/stickers/calibration';
import { DEFS, drahtLagen, listeVon, type Bild } from './loetplanBild';
import { firmwareText } from './loetplanVerdrahtung';
import { FARBNAMEN, type LoetplanWahl } from './loetplan';

const INK = '#1f1a16';
const PENCIL = '#6b5d50';
const PAGE_W = 210;
const PAGE_H = 297;
const MARGIN = 10;
const TEXT_W = PAGE_W - 2 * MARGIN;
/** Pixels per millimetre of the picture: about 250 dpi, sharp on paper and small enough for a phone. */
const PX_PER_MM = 10;

/** The rules of loetplan.css that the picture's own parts use, on white paper. */
const SVG_CSS = [
  // The handwriting of the old pictures is a web font, which a picture drawn from an SVG never loads.
  "text,tspan{font-family:Roboto,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif !important}",
  `.lp-ti{fill:${INK}}`,
  '.lp-hal{stroke:#fff;stroke-width:4px;stroke-linejoin:round;paint-order:stroke}',
  '.lp-zettel{fill:#fffbea}',
  '.lp-papier{fill:#fff}',
  `.lp-draht.schwarz .rand{stroke:${INK}}`,
].join('');

/** The whole picture as a standalone SVG document, every wire in full colour. */
export function loetplanSvg(b: Bild): string {
  const { x0: x, y0: y } = b.box;
  const w = b.box.x1 - b.box.x0;
  const h = b.box.y1 - b.box.y0;
  const lagen = drahtLagen(b, null);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}">` +
    `<style>${SVG_CSS}</style>` +
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff"/>` +
    DEFS +
    b.teile +
    lagen.blass +
    lagen.kraeftig +
    b.ueber +
    '</svg>'
  );
}

/** The picture as a JPEG data URL of the given size in pixels. */
async function bildJpeg(svg: string, width: number, height: number): Promise<string> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Das Bild ließ sich nicht zeichnen.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const out = canvas.toDataURL('image/jpeg', 0.9);
    // Give the memory back right away (tonuino-memory-budget): a phone keeps few big canvases.
    canvas.width = 0;
    canvas.height = 0;
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Text the PDF's standard font can show; "Ω" is not in WinAnsi. */
function t(text: string): string {
  return toWinAnsi(text.replace(/Ω/g, 'Ohm'));
}

/** The file name of the PDF, also the job's name at the printer. */
export function loetplanPdfName(b: Bild): string {
  const name = { classic: 'Classic', aio: 'AiO', aioplus: 'AiO-plus' }[b.platine];
  return `Loetplan-${name}.pdf`;
}

/** One line of text under the picture. */
interface Zeile {
  text: string;
  size: number;
  bold?: boolean;
  color?: string;
  indent?: number;
  /** Space after it, in mm. */
  gap?: number;
}

interface Blatt {
  titel: string;
  unter?: string;
  /** A standalone SVG document and its size in its own units. */
  svg: string;
  w: number;
  h: number;
  /** How high the picture may be on the sheet, in mm. */
  maxH: number;
  zeilen: Zeile[];
}

async function blattPdf(blatt: Blatt): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc: jsPDF = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = MARGIN + 5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.setTextColor(INK);
  doc.text(t(blatt.titel), MARGIN, y);
  y += 5;
  if (blatt.unter) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(PENCIL);
    doc.text(t(blatt.unter), MARGIN, y);
    y += 3;
  }

  // The picture across the page, no higher than the print of the page has it.
  const ratio = blatt.h / blatt.w;
  let bw = TEXT_W;
  let bh = bw * ratio;
  if (bh > blatt.maxH) {
    bh = blatt.maxH;
    bw = bh / ratio;
  }
  const jpeg = await bildJpeg(blatt.svg, Math.round(bw * PX_PER_MM), Math.round(bh * PX_PER_MM));
  doc.addImage(jpeg, 'JPEG', MARGIN + (TEXT_W - bw) / 2, y, bw, bh);
  y += bh + 5;

  for (const z of blatt.zeilen) {
    doc.setFont('helvetica', z.bold ? 'bold' : 'normal');
    doc.setFontSize(z.size);
    doc.setTextColor(z.color ?? INK);
    const indent = z.indent ?? 0;
    const lines: string[] = doc.splitTextToSize(t(z.text), TEXT_W - indent);
    const lh = z.size * 0.42;
    for (const line of lines) {
      if (y + lh > PAGE_H - MARGIN) {
        doc.addPage();
        y = MARGIN + 4;
      }
      doc.text(line, MARGIN + indent, y);
      y += lh;
    }
    y += z.gap ?? 0.4;
  }
  return doc.output('blob');
}

const LEGENDE = 'Durchgezogen: steht so in der Firmware. Mit „!“: vor dem Löten nachsehen. Gestrichelt mit „?“: noch nicht belegt.';

/** The picture of one board with its steps and their wires. */
export function loetplanPdf(b: Bild, wahl: LoetplanWahl): Promise<Blob> {
  const zeilen: Zeile[] = [{ text: LEGENDE, size: 8, color: PENCIL, gap: 1.5 }];
  for (const s of b.schritte) {
    zeilen.push({ text: `${s.nr}. ${s.titel}. ${s.kurz}`, size: 9, bold: true, gap: 0.3 });
    if (s.achtung) zeilen.push({ text: `Achtung: ${s.achtung}`, size: 8.5, color: '#9a2b1c', indent: 4, gap: 0.3 });
    const liste = listeVon(b, s.key);
    liste.forEach((z, i) => {
      const farbe = z.farbe ? (FARBNAMEN[z.farbe] ?? '') : 'frei';
      const zeichen = z.stufe === 'nachsehen' ? ' (!)' : z.stufe === 'ungeprueft' ? ' (?)' : '';
      zeilen.push({ text: `${z.nach ? `${z.von} → ${z.nach}` : z.von}${farbe ? `  (${farbe})` : ''}${zeichen}`, size: 8.5, indent: 4, gap: i === liste.length - 1 ? 1.2 : 0 });
    });
  }
  zeilen.push({ text: firmwareText(wahl), size: 7.5, color: PENCIL, gap: 0 });
  return blattPdf({ titel: `Lötplan: ${b.kopf}`, unter: b.unter, svg: loetplanSvg(b), w: b.box.x1 - b.box.x0, h: b.box.y1 - b.box.y0, maxH: 140, zeilen });
}

/**
 * The pictures of 0.5 (Classic without board, view from below), taken from
 * the page: their colours are written into the SVG, only the ink and the
 * paper come from the theme, so these are set to light paper here.
 */
export function altesSvg(svg: SVGSVGElement): { svg: string; w: number; h: number } {
  const vb = svg.viewBox.baseVal;
  const kopie = svg.cloneNode(true) as SVGSVGElement;
  kopie.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  kopie.setAttribute('width', String(vb.width));
  kopie.setAttribute('height', String(vb.height));
  kopie.removeAttribute('class');
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = SVG_CSS;
  kopie.insertBefore(style, kopie.firstChild);
  const text = new XMLSerializer()
    .serializeToString(kopie)
    .replace(/var\(--text[a-z-]*\)/g, INK)
    .replace(/var\(--surface[a-z-]*\)/g, '#fff');
  return { svg: text, w: vb.width, h: vb.height };
}

export function altPdf(svg: SVGSVGElement, titel: string, hinweise: string[], warnung: string): Promise<Blob> {
  const bild = altesSvg(svg);
  const zeilen: Zeile[] = hinweise.map((text) => ({ text: `• ${text}`, size: 9, gap: 0.8 }));
  zeilen.push({ text: `Achtung: ${warnung}`, size: 9, bold: true, color: '#9a2b1c', gap: 0 });
  return blattPdf({ titel: `Lötplan: ${titel}`, ...bild, maxH: 180, zeilen });
}
