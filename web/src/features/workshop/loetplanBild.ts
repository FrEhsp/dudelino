/**
 * Lötplan 0.6: one big, colourful picture per board (Classic v1.7, AiO,
 * AiO+), with every chosen extra drawn into the same picture
 * (design/06-umbau/loetplan, entwurf-loetplan-*.png, quelle/plan.js).
 *
 * The picture is plain data: SVG strings for the parts that never change,
 * and the wires as points with their colour, step and proofs, so the page
 * can light up one step and fade the rest, and the tests can check every
 * wire against the pin table of the firmware (tngPins.ts).
 *
 * How sure a wire is decides how it is drawn (loetplanBelege.ts):
 * - geprueft: solid, the colour of the wire with an ink edge;
 * - nachsehen: solid, with a note slip "!" (check before soldering);
 * - ungeprueft: pencil, dashed, with a "?" (not proven yet). Never solid.
 *
 * Pins: TonUINO TNG d527ca5 (src/constants.hpp, tests/fixtures/tng). The
 * geometry of the Classic is the board in its true size (3D data, see
 * loetplan.ts), ×8.6 px per mm; the AiO boards are simplified.
 * The Classic without board and the view from below keep their old
 * pictures (LoetplanSchema.tsx, LoetplanSketch.tsx).
 */
import { ALARM_TEXT } from '../../core/firmware/baukasten';
import { F, LINKS_INNEN, type ExtraId, type LoetplanWahl } from './loetplan';
import { stufeVon, type BelegId, type Stufe } from './loetplanBelege';
import { extras as extraPlaene, type ExtraPlan } from './loetplanVerdrahtung';
import type { TngFunktion, TngPlatine } from './tngPins';

export type Pkt = [number, number];
export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A pad or pin someone solders to. `pin`: the pin of the microcontroller as TNG names it, when the pad is one. */
export interface Anker {
  p: Pkt;
  label: string;
  pin?: string;
}

export interface Draht {
  pts: Pkt[];
  farbe: string;
  /** The key of its step (BildSchritt.key). */
  schritt: string;
  belege: BelegId[];
  stufe: Stufe;
  /** For the list: from where to where, e.g. "A0" → "Taste Play/Pause, ein Bein". */
  von: string;
  nach: string;
  /** The anchors at its ends, where it sits on a pad of the picture. */
  a?: string;
  b?: string;
  /** The pin of the microcontroller it ends at, as TNG has it (checked against tngPins.ts). */
  tng?: { platine: TngPlatine; funktion: TngFunktion; pin: string };
  dick?: boolean;
  /** Not a row of its own in the list: the row of the wire before says it for both (the two speaker wires, audit R3 Lötplan). */
  ohneZeile?: true;
  /** Where the "!" or "?" sits; else halfway. */
  marke?: Pkt;
}

/** A line of the list that is not a wire: a pin that stays free. */
export interface Frei {
  schritt: string;
  text: string;
  belege: BelegId[];
}

export interface BildSchritt {
  key: string;
  nr: number;
  titel: string;
  /** One line for the list next to the picture. */
  kurz: string;
  /** All that the old steps said, for the step view and the print. */
  text: string[];
  /** One short hint under the wires of the step view. */
  hinweis?: string;
  achtung?: string;
  /** Where on the board, for the step view: "Classic v1.7 · linke Lötreihe". */
  ort: string;
  extra?: ExtraId;
  /** The part of the picture the step view zooms to. */
  bereich: Rect;
  /**
   * The step's pins and wire ends with their names: what a phone must show
   * at the least, also when the parts around do not fit (Prüfrunde 1, bastler 8).
   */
  kern?: Rect;
}

/** Something in the picture that is not proven yet, or to check before soldering. */
export interface Offen {
  stufe: 'nachsehen' | 'ungeprueft';
  /** The extra it belongs to; none for the board itself. */
  extra?: ExtraId;
  titel: string;
  warum: string;
  bitte?: string;
}

/** A part a wire must not cross (only start or end at). */
export interface Hindernis {
  was: string;
  rect?: Rect;
  kreis?: { cx: number; cy: number; r: number };
}

export interface Bild {
  platine: 'classic' | 'aio' | 'aioplus';
  /** "Classic v1.7 · Nano · MP3-Player · 3 Tasten · 2 Extras" */
  kopf: string;
  /** The muted line beside it. */
  unter: string;
  /** Where the picture is cropped to (viewBox). */
  box: Rect;
  teile: string;
  ueber: string;
  drahte: Draht[];
  frei: Frei[];
  schritte: BildSchritt[];
  offen: Offen[];
  anker: Record<string, Anker>;
  /** The smallest text in the picture, in picture units: the phone zooms so it is at least 14 px. */
  minSchrift: number;
  /** The extras drawn (chosen, possible on this board). */
  extras: ExtraPlan[];
  hindernisse: Hindernis[];
}

/* ------------------------------------------------------------------ colours of the picture */

/** Ink of outlines and labels on paper; the page sets it by class (dark mode). */
const INK = '#1f1a16';
/** Pencil: not proven yet. */
export const BLEI = '#8a8174';
/** Wire colours (plan.js): the ones of loetplan.ts plus the extras. */
export const C = {
  ...F,
  din: '#1f6fd1',
  clk: '#9b3fc8',
  dt: '#12b5b0',
  weck: '#ff7a00',
  led: '#e64980',
  hp: F.busy,
  stumm: '#9b3fc8',
  aus: '#9b3fc8',
  akku: '#d62828',
} as const;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const n1 = (v: number) => (Math.round(v * 10) / 10).toString();

/* ------------------------------------------------------------------ the drawing context */

interface TextOpt {
  fs?: number;
  fw?: number;
  a?: 'start' | 'middle' | 'end';
  /** A fixed colour (print on a board); without: ink, by class. */
  fill?: string;
  /** Ink with a paper edge, drawn above the wires. */
  hal?: boolean;
  rot?: number;
  op?: number;
}

class Zeichnung {
  teile: string[] = [];
  ueber: string[] = [];
  halos: string[] = [];
  drahte: Draht[] = [];
  frei: Frei[] = [];
  anker: Record<string, Anker> = {};
  rects: Rect[] = [];
  bereiche = new Map<string, Rect[]>();
  /** Per step: its pins and wire ends only (BildSchritt.kern). */
  kerne = new Map<string, Rect[]>();
  /** Per step: its own parts, without the routes of its wires. */
  teileJe = new Map<string, Rect[]>();
  min = 99;
  offen: Offen[] = [];
  /** What a wire must not run through: buttons with their names, resistors with their values, boxes (Bild.hindernisse). */
  hindernisse: Hindernis[] = [];

  constructor(readonly platine: TngPlatine) {}

  /** A text; ink by class unless it has its own colour. */
  t(x: number, y: number, s: string, o: TextOpt = {}): string {
    const fs = o.fs ?? 12;
    this.min = Math.min(this.min, fs);
    const cls = o.fill ? '' : o.hal ? ' class="lp-ti lp-hal"' : ' class="lp-ti"';
    const fill = o.fill ? ` fill="${o.fill}"` : '';
    const rot = o.rot ? ` transform="rotate(${o.rot} ${n1(x)} ${n1(y)})"` : '';
    const op = o.op ? ` opacity="${o.op}"` : '';
    const out = `<text x="${n1(x)}" y="${n1(y)}" text-anchor="${o.a ?? 'middle'}" font-size="${fs}" font-weight="${o.fw ?? 700}"${fill}${cls}${rot}${op}>${esc(s)}</text>`;
    if (o.hal) this.halos.push(out);
    return o.hal ? '' : out;
  }

  /** Marks a rectangle as used by a part, and by a step's view. */
  platz(r: Rect, schritt?: string) {
    this.rects.push(r);
    if (!schritt) return;
    this.bereich(schritt, r);
    const l = this.teileJe.get(schritt) ?? [];
    l.push(r);
    this.teileJe.set(schritt, l);
  }

  bereich(schritt: string, r: Rect, kern = false) {
    for (const map of kern ? [this.bereiche, this.kerne] : [this.bereiche]) {
      const l = map.get(schritt) ?? [];
      l.push(r);
      map.set(schritt, l);
    }
  }

  /** A pad: gold ring, dark hole, its name beside it. */
  auge(x: number, y: number, label = '', seite: 'o' | 'u' | 'l' | 'r' = 'o', o: { fs?: number; schrift?: string; eckig?: boolean; ink?: boolean } = {}): string {
    const fs = o.fs ?? 11;
    const dx = { o: 0, u: 0, l: -9, r: 9 }[seite];
    const dy = { o: -10, u: 18, l: 4, r: 4 }[seite];
    const a = ({ o: 'middle', u: 'middle', l: 'end', r: 'start' } as const)[seite];
    const pad = o.eckig
      ? `<rect x="${n1(x - 5.5)}" y="${n1(y - 5.5)}" width="11" height="11" rx="1" fill="#e2c675" stroke="${INK}" stroke-width="1.4"/>`
      : `<circle cx="${n1(x)}" cy="${n1(y)}" r="5.6" fill="#e2c675" stroke="${INK}" stroke-width="1.4"/>`;
    const txt = label ? this.t(x + dx, y + dy, label, { fs, a, ...(o.ink ? {} : { fill: o.schrift ?? '#fff' }) }) : '';
    return `${pad}<circle cx="${n1(x)}" cy="${n1(y)}" r="2.1" fill="${INK}"/>${txt}`;
  }

  /** A part as a box with its name (board look: colour, ink edge, a hard shadow). `offen`: not proven, hatched in pencil. */
  kasten(x: number, y: number, w: number, h: number, farbe: string, name: string, o: { sub?: string; nameY?: number; fs?: number; schrift?: string; offen?: boolean; r?: number; schritt?: string } = {}): string {
    const r = o.r ?? 7;
    this.hindernisse.push({ was: `Kasten ${name}`, rect: { x0: x, y0: y, x1: x + w, y1: y + h } });
    this.platz({ x0: x, y0: y, x1: x + w + 4, y1: y + h + 5 }, o.schritt);
    const offen = !!o.offen;
    const fill = offen ? '#fbf8f2' : farbe;
    const schrift = offen ? INK : (o.schrift ?? '#fff');
    const nameY = o.nameY ?? y + 22;
    const dash = offen ? ' stroke-dasharray="9 6"' : '';
    const hatch = offen ? `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" fill="url(#lp-schraffur)"/>` : '';
    const name1 = name ? this.t(x + w / 2, nameY, name, { fs: o.fs ?? 15, fw: 800, fill: schrift }) : '';
    const sub = o.sub ? this.t(x + w / 2, nameY + 17, o.sub, { fs: 12, fw: 600, fill: schrift, op: 0.92 }) : '';
    return `<rect x="${n1(x + 4)}" y="${n1(y + 5)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" fill="rgb(31 26 22 / 0.16)"/><rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="${r}" fill="${fill}" stroke="${offen ? BLEI : INK}" stroke-width="2.6"${dash}/>${hatch}${name1}${sub}`;
  }

  taste(cx: number, cy: number, farbe: string, name: string, schritt: string, r = 27): string {
    this.hindernisse.push({ was: `Taste ${name}`, kreis: { cx, cy, r: r + 3 } });
    if (name) this.hindernisse.push({ was: `Name ${name}`, rect: { x0: cx - name.length * 4.3, y0: cy + r + 12, x1: cx + name.length * 4.3, y1: cy + r + 28 } });
    this.platz({ x0: cx - r - 3, y0: cy - r - 3, x1: cx + r + 6, y1: cy + r + (name ? 30 : 6) }, schritt);
    return `<circle cx="${cx + 2}" cy="${cy + 4}" r="${r + 3}" fill="rgb(31 26 22 / 0.18)"/><circle cx="${cx}" cy="${cy}" r="${r + 3}" fill="#2a2622" stroke="${INK}" stroke-width="2"/><circle cx="${cx}" cy="${cy}" r="${r - 3}" fill="${farbe}" stroke="${INK}" stroke-width="2.4"/>${name ? this.t(cx, cy + r + 24, name, { fs: 14, fw: 800 }) : ''}`;
  }

  lautsprecher(cx: number, cy: number, r: number, schritt: string): string {
    this.platz({ x0: cx - r, y0: cy - r, x1: cx + r + 5, y1: cy + r + 28 }, schritt);
    let holes = '';
    for (const [a, rr] of [[0, 0], ...[0, 60, 120, 180, 240, 300].map((x) => [x, r * 0.42])]) {
      holes += `<circle cx="${n1(cx + rr * Math.cos((a * Math.PI) / 180))}" cy="${n1(cy + rr * Math.sin((a * Math.PI) / 180))}" r="4" fill="${INK}"/>`;
    }
    return `<circle cx="${cx + 3}" cy="${cy + 5}" r="${r}" fill="rgb(31 26 22 / 0.16)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="#4a4540" stroke="${INK}" stroke-width="2.6"/><circle cx="${cx}" cy="${cy}" r="${n1(r * 0.72)}" fill="#6d665e" stroke="${INK}" stroke-width="2"/>${holes}${this.t(cx, cy + r + 22, 'Lautsprecher', { fs: 14, fw: 800 })}`;
  }

  ring(cx: number, cy: number, r: number, schritt: string): string {
    this.hindernisse.push({ was: 'Leuchtring', kreis: { cx, cy, r } });
    this.platz({ x0: cx - r, y0: cy - r, x1: cx + r + 4, y1: cy + r + 30 }, schritt);
    const farben = ['#e5483b', '#f7941d', '#f6c12c', '#58ad46', '#12a89d', '#3f8fd6', '#7b4fc8', '#ed207b'];
    let leds = '';
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      leds += `<rect x="${n1(cx + r * 0.8 * Math.cos(a) - 5)}" y="${n1(cy + r * 0.8 * Math.sin(a) - 5)}" width="10" height="10" rx="1.5" fill="${farben[i % 8]}" stroke="${INK}" stroke-width="1.2"/>`;
    }
    return `<circle cx="${cx + 3}" cy="${cy + 5}" r="${r}" fill="rgb(31 26 22 / 0.14)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="#1f1f1f" stroke="${INK}" stroke-width="2.4"/><circle cx="${cx}" cy="${cy}" r="${n1(r * 0.6)}" class="lp-papier" stroke="${INK}" stroke-width="2.2"/>${leds}${this.t(cx, cy + r + 24, 'Leuchtring', { fs: 14, fw: 800 })}`;
  }

  /** Three pins in a row, the names small under them (between pin and part). */
  stifte(x0: number, y: number, namen: string[], schritt: string, dx = 20, ankerPrefix = ''): string {
    let s = '';
    namen.forEach((t, i) => {
      const x = x0 + i * dx;
      s += this.auge(x, y) + this.t(x, y + 15, t, { fs: 9.5, fw: 800, hal: true });
      if (ankerPrefix) this.anker[`${ankerPrefix}:${t}`] = { p: [x, y], label: t };
    });
    this.bereich(schritt, { x0: x0 - 10, y0: y - 10, x1: x0 + (namen.length - 1) * dx + 10, y1: y + 18 }, true);
    return s;
  }

  /** A resistor; its value beside it: right of a standing one (or `l` left), above a lying one (or `r` right). */
  widerstand(x: number, y: number, w: number, wert: string, schritt: string, senkrecht = false, seite?: 'l' | 'r'): string {
    const lw = wert.length * 7.2;
    if (senkrecht) {
      const links = seite === 'l';
      const tx = links ? x - 12 : x + 12;
      this.hindernisse.push({ was: `Widerstand ${wert}`, rect: { x0: x - 7, y0: y + 4, x1: x + 7, y1: y + w - 4 } }, { was: `Wert ${wert}`, rect: links ? { x0: tx - lw, y0: y + w / 2 - 6, x1: tx + 2, y1: y + w / 2 + 7 } : { x0: tx - 2, y0: y + w / 2 - 6, x1: tx + lw, y1: y + w / 2 + 7 } });
      this.platz(links ? { x0: x - 50, y0: y, x1: x + 7, y1: y + w } : { x0: x - 7, y0: y, x1: x + 50, y1: y + w }, schritt);
      return `<rect x="${n1(x - 7)}" y="${n1(y)}" width="14" height="${n1(w)}" rx="6" fill="#d8b98a" stroke="${INK}" stroke-width="1.8"/>${[0.25, 0.42, 0.59].map((tt, i) => `<rect x="${n1(x - 7)}" y="${n1(y + w * tt)}" width="14" height="4" fill="${['#e5483b', '#1b1b1b', '#f6c12c'][i]}"/>`).join('')}${this.t(tx, y + w / 2 + 5, wert, { fs: 12.5, fw: 800, a: links ? 'end' : 'start', hal: true })}`;
    }
    const rechts = seite === 'r';
    this.hindernisse.push({ was: `Widerstand ${wert}`, rect: { x0: x + 4, y0: y - 7, x1: x + w - 4, y1: y + 7 } }, { was: `Wert ${wert}`, rect: rechts ? { x0: x + w + 4, y0: y - 7, x1: x + w + 8 + lw, y1: y + 7 } : { x0: x + w / 2 - lw / 2, y0: y - 22, x1: x + w / 2 + lw / 2, y1: y - 9 } });
    this.platz(rechts ? { x0: x, y0: y - 8, x1: x + w + 8 + lw, y1: y + 8 } : { x0: x, y0: y - 26, x1: x + w, y1: y + 7 }, schritt);
    const wertText = rechts ? this.t(x + w + 6, y + 5, wert, { fs: 12.5, fw: 800, a: 'start', hal: true }) : this.t(x + w / 2, y - 12, wert, { fs: 12.5, fw: 800, hal: true });
    return `<rect x="${n1(x)}" y="${n1(y - 7)}" width="${n1(w)}" height="14" rx="6" fill="#d8b98a" stroke="${INK}" stroke-width="1.8"/>${[0.25, 0.42, 0.59].map((tt, i) => `<rect x="${n1(x + w * tt)}" y="${n1(y - 7)}" width="4" height="14" fill="${['#f6c12c', '#7b4fc8', '#8d5524'][i]}"/>`).join('')}${wertText}`;
  }

  /** A capacitor standing, + on top; its name under it (`tief`: lower) or `links` beside it. */
  elko(x: number, y: number, schritt: string, tief = false, links = false): string {
    const name = links ? { x0: x - 44, y0: y + 6, x1: x - 12, y1: y + 20 } : { x0: x - 16, y0: y + (tief ? 48 : 36), x1: x + 16, y1: y + (tief ? 62 : 50) };
    this.hindernisse.push({ was: 'Elko', rect: { x0: x - 10, y0: y + 3, x1: x + 10, y1: y + 27 } }, { was: 'Name Elko', rect: name });
    this.platz(links ? { x0: x - 44, y0: y, x1: x + 10, y1: y + 30 } : { x0: x - 10, y0: y, x1: x + 10, y1: y + (tief ? 62 : 50) }, schritt);
    const label = links ? this.t(x - 14, y + 18, 'Elko', { fs: 12, a: 'end', hal: true }) : this.t(x, tief ? y + 58 : y + 46, 'Elko', { fs: 12, hal: true });
    return `<rect x="${n1(x - 10)}" y="${n1(y)}" width="20" height="30" rx="4" fill="#2f5fb3" stroke="${INK}" stroke-width="1.8"/><rect x="${n1(x + 4)}" y="${n1(y)}" width="6" height="30" fill="#cfd8e8" opacity="0.9"/>${this.t(x + 7, y + 19, '−', { fs: 11, fw: 900, fill: INK })}${label}`;
  }

  /** A paper label; `dash`: drawn in pencil (something that is missing). */
  etikett(x: number, y: number, text: string, o: { fs?: number; fw?: number; dash?: boolean; schritt?: string } = {}): string {
    const fs = o.fs ?? 13;
    const w = text.length * fs * 0.56 + 18;
    this.platz({ x0: x, y0: y, x1: x + w, y1: y + fs + 12 }, o.schritt);
    return `<g><rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${fs + 12}" rx="3" class="lp-zettel" stroke="${o.dash ? BLEI : INK}" stroke-width="1.6"${o.dash ? ' stroke-dasharray="6 4"' : ''}/>${this.t(x + 9, y + fs + 3, text, { fs, fw: o.fw ?? 700, a: 'start' })}</g>`;
  }

  /** A pencil note where no ready firmware has this extra; `text` says what there is instead. */
  firmwareFehlt(x: number, y: number, schritt: string, text = 'Firmware fehlt noch'): string {
    return this.etikett(x, y, text, { fs: 12.5, dash: true, schritt });
  }

  /** A wire; its level comes from its proofs. */
  w(pts: Pkt[], farbe: string, schritt: string, belege: BelegId[], o: Omit<Draht, 'pts' | 'farbe' | 'schritt' | 'belege' | 'stufe'>): Draht {
    const d: Draht = { pts, farbe, schritt, belege, stufe: stufeVon(belege), ...o };
    this.drahte.push(d);
    // The names of the pins stand up to about 40 above or 22 below a pad (auge, rotated labels of a module).
    for (const p of pts) this.bereich(schritt, { x0: p[0] - 6, y0: p[1] - 6, x1: p[0] + 6, y1: p[1] + 6 });
    const [a, e] = [pts[0], pts[pts.length - 1]];
    for (const p of [a, e]) this.bereich(schritt, { x0: p[0] - 12, y0: p[1] - 40, x1: p[0] + 12, y1: p[1] + 22 }, true);
    return d;
  }

  /** The point of an anchor; throws on a typo, so a wire never ends nowhere. */
  at(id: string): Pkt {
    const a = this.anker[id];
    if (!a) throw new Error(`Lötplan: kein Anker ${id}`);
    return a.p;
  }

  tng(funktion: TngFunktion, pin: string) {
    return { platine: this.platine, funktion, pin };
  }
}

/* ------------------------------------------------------------------ helpers for the wires */

/** Rounded polyline through the points. */
export function weg(pts: Pkt[], r = 16): string {
  if (pts.length === 2) return `M${n1(pts[0][0])} ${n1(pts[0][1])}L${n1(pts[1][0])} ${n1(pts[1][1])}`;
  let d = `M${n1(pts[0][0])} ${n1(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i];
    const [cx, cy] = pts[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay) || 1;
    const l2 = Math.hypot(cx - bx, cy - by) || 1;
    const k1 = Math.min(r, l1 / 2);
    const k2 = Math.min(r, l2 / 2);
    d += `L${n1(bx - ((bx - ax) / l1) * k1)} ${n1(by - ((by - ay) / l1) * k1)}`;
    d += `Q${n1(bx)} ${n1(by)} ${n1(bx + ((cx - bx) / l2) * k2)} ${n1(by + ((cy - by) / l2) * k2)}`;
  }
  const z = pts[pts.length - 1];
  return `${d}L${n1(z[0])} ${n1(z[1])}`;
}

/** The point halfway along a polyline. */
export function mitte(pts: Pkt[]): Pkt {
  let total = 0;
  const seg: number[] = [];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    seg.push(l);
    total += l;
  }
  let d = total / 2;
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i]) {
      const t = d / (seg[i] || 1);
      return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
    }
    d -= seg[i];
  }
  return pts[0];
}

const DUNKEL = new Set<string>([F.gnd, F.minus, '#1b1b1b']);

/** One wire as SVG: ink edge and colour; in pencil and dashed when it is not proven; with its mark. */
export function drahtSvg(d: Draht): string {
  const path = weg(d.pts);
  let s = `<g class="lp-draht${DUNKEL.has(d.farbe) ? ' schwarz' : ''}">`;
  if (d.stufe === 'ungeprueft') {
    s += `<path d="${path}" fill="none" stroke="${BLEI}" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="11 8"/>`;
  } else {
    s += `<path class="rand" d="${path}" fill="none" stroke="${INK}" stroke-width="${d.dick ? 13 : 7.5}" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<path d="${path}" fill="none" stroke="${d.farbe}" stroke-width="${d.dick ? 9 : 4.6}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  if (d.stufe !== 'geprueft') {
    const [x, y] = d.marke ?? mitte(d.pts);
    s += d.stufe === 'nachsehen' ? markeAusruf(x, y) : markeFrage(x, y);
  }
  return `${s}</g>`;
}

/** Check before soldering: a small note slip with "!" (paper, no signal colour). */
export function markeAusruf(x: number, y: number): string {
  return `<g transform="translate(${n1(x)} ${n1(y)}) rotate(-6)"><rect x="-10" y="-11" width="20" height="22" rx="1.5" fill="#fffbea" stroke="${INK}" stroke-width="2"/><path d="M0 -6V2" stroke="${INK}" stroke-width="2.8" stroke-linecap="round"/><circle cy="6" r="1.7" fill="${INK}"/></g>`;
}

/** Not proven yet: a pencil circle with "?". */
export function markeFrage(x: number, y: number): string {
  return `<g transform="translate(${n1(x)} ${n1(y)})"><circle r="11" class="lp-papier" stroke="${BLEI}" stroke-width="2.4" stroke-dasharray="4 3"/><text y="5.6" text-anchor="middle" font-size="16" font-weight="800" class="lp-ti">?</text></g>`;
}

export const DEFS = `<defs><pattern id="lp-schraffur" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="9" stroke="${BLEI}" stroke-width="1.6" stroke-opacity="0.7"/></pattern><marker id="lp-pfeil" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="${INK}" stroke-width="2"/></marker></defs>`;

/* ------------------------------------------------------------------ the extras of each board */

/** The extras of the chooser above the picture, with a short name for the chip. */
export const CHIP_NAMEN: Record<ExtraId, string> = {
  drehgeber: 'Drehregler',
  poti: 'Poti',
  ring: 'Leuchtring',
  ledtasten: 'LED-Tasten',
  schalter: 'Ein/Aus-Schalter',
  pololu: 'Ein/Aus-Schalter',
  dauerled: 'Dauerlicht',
  akku: 'Akku',
  lsaus: 'Stumm',
  hperkennung: 'Kopfhörer-Erkennung',
  wecker: 'Wecker',
  akkumessung: 'Akku-Anzeige',
  usbc: 'USB-C',
};

/** The chips of a board, in the order of the design (pololu is an answer of „Ein/Aus-Schalter“). */
export function chipsVon(platine: LoetplanWahl['platine']): ExtraId[] {
  return platine === 'aio' || platine === 'aioplus'
    ? ['drehgeber', 'poti', 'ring', 'akku']
    : ['drehgeber', 'poti', 'ring', 'ledtasten', 'schalter', 'akku', 'akkumessung', 'hperkennung', 'lsaus', 'wecker', 'usbc', 'dauerled'];
}

/** Whether a chip is chosen (the switch chip also when the Pololu answer is). */
export function chipAn(w: LoetplanWahl, id: ExtraId): boolean {
  return id === 'schalter' ? w.extras.includes('schalter') || w.extras.includes('pololu') : w.extras.includes(id);
}

/* ------------------------------------------------------------------ Classic v1.7 */

const S = 8.6;
const X0 = 232;
const Y0 = 196;
const P = (u: number, v: number): Pkt => [+(X0 + u * S).toFixed(1), +(Y0 + v * S).toFixed(1)];
const R = 2.54;
const rf = (i: number) => P(8.04 + i * R, 2.56);
const au = (i: number) => P(44.07 + i * R, 2.64);
const li = (i: number) => P(8.05 + i * R, 26.55);
const lg = (i: number) => P(8.03 + i * R, 29.09);

const RFID = ['3V3', 'RST', 'GND', 'IRQ', 'SO', 'SI', 'SCK', 'SDA'];
const AUDIO = ['5V', 'GND', 'GND', 'R', 'L', '+', '−'];
const NR = ['D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'GND', 'RST', 'RX0', 'TX1'];
const NL = ['D13', '3V3', 'AREF', 'A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', '5V', 'RST', 'GND', 'VIN'];
const DFO = ['VCC', 'RX', 'TX', 'DAC_R', 'DAC_L', 'SPK1', 'GND', 'SPK2'];
const DFU = ['BUSY', 'USB−', 'USB+', 'ADK2', 'ADK1', 'IO2', 'GND', 'IO1'];
/** The ids of the pads of the left row: GND has three (index 8, 9, 14). */
const LI_ID = LINKS_INNEN.map((n, i) => (n === 'GND' ? `GND${i}` : n));

/** Picks the extra plans of the chosen extras, in the order of the chips. */
function gewaehlt(w: LoetplanWahl): ExtraPlan[] {
  return extraPlaene(w).filter((x) => w.extras.includes(x.id) && !x.gesperrt);
}

function classic(w: LoetplanWahl): Bild {
  const z = new Zeichnung('classic');
  const xs = gewaehlt(w);
  const has = (id: ExtraId) => xs.some((x) => x.id === id);
  const every = w.nano === 'every';
  const nanoName = every ? 'Nano Every' : 'Nano';
  const schalter = has('schalter') ? w.schalter : undefined;
  const fremdStrom = has('pololu') || has('akku') || has('usbc');

  // --- the board
  const [bx0, by0] = P(0, 0);
  const [bx1, by1] = P(67.31, 30.48);
  z.platz({ x0: bx0, y0: by0, x1: bx1 + 5, y1: by1 + 6 }, 'buchsen');
  let b = `<rect x="${bx0 + 5}" y="${by0 + 6}" width="${n1(bx1 - bx0)}" height="${n1(by1 - by0)}" rx="10" fill="rgb(31 26 22 / 0.2)"/><rect x="${bx0}" y="${by0}" width="${n1(bx1 - bx0)}" height="${n1(by1 - by0)}" rx="10" fill="#1d1d1f" stroke="${INK}" stroke-width="3"/>`;
  for (const [u, v] of [
    [2.53, 2.54],
    [2.53, 27.94],
    [64.76, 2.54],
    [64.76, 27.94],
    [55.7, 25.08],
  ]) {
    const [x, y] = P(u, v);
    b += `<circle cx="${x}" cy="${y}" r="${n1(1.55 * S)}" fill="#f6f1e8" stroke="#8a8174" stroke-width="2"/>`;
  }
  const [nx0, ny0] = P(3.6, 5.4);
  const [nx1, ny1] = P(43.0, 24.6);
  const [ux0, uy0] = P(0.6, 12.0);
  const [ux1, uy1] = P(6.4, 18.0);
  b += `<rect x="${nx0}" y="${ny0}" width="${n1(nx1 - nx0)}" height="${n1(ny1 - ny0)}" rx="4" fill="#20578f" stroke="${INK}" stroke-width="2.2"/><rect x="${ux0}" y="${uy0}" width="${n1(ux1 - ux0)}" height="${n1(uy1 - uy0)}" rx="2" fill="#b9bcc2" stroke="${INK}" stroke-width="2"/>`;
  b += z.t((nx0 + nx1) / 2 + 10, (ny0 + ny1) / 2 + 6, every ? 'Arduino Nano Every' : 'Arduino Nano', { fs: 17, fw: 800, fill: '#fff' });
  b += z.t((nx0 + nx1) / 2 + 10, (ny0 + ny1) / 2 + 24, 'USB-Buchse nach links', { fs: 12, fw: 600, fill: '#dbe7f5' });
  NR.forEach((t, i) => {
    const [x, y] = P(5.53 + i * R, 7.41);
    b += z.auge(x, y) + z.t(x, y + 17, t, { fs: 9, fill: '#cfe0f2' });
  });
  NL.forEach((t, i) => {
    const [x, y] = P(5.53 + i * R, 22.66);
    b += z.auge(x, y) + z.t(x, y - 10, t, { fs: 9, fill: '#cfe0f2' });
  });
  // The MP3 player, plugged in: its pins with their numbers 1–16 (data sheet FN-M16P), so BUSY (16) and SPK (6, 8) can be found.
  const [dx0, dy0] = P(45.4, 4.8);
  const [dx1, dy1] = P(66.2, 25.4);
  const dmx = (dx0 + dx1) / 2;
  b += `<rect x="${dx0}" y="${dy0}" width="${n1(dx1 - dx0)}" height="${n1(dy1 - dy0)}" rx="4" fill="#b8322a" stroke="${INK}" stroke-width="2.2"/><rect x="${n1(dmx - 28)}" y="${n1(dy0 + 42)}" width="56" height="62" rx="3" fill="#d8d3c9" stroke="${INK}" stroke-width="1.6"/>`;
  b += z.t(dmx, dy0 + 66, 'MP3-', { fs: 13, fw: 800, fill: INK }) + z.t(dmx, dy0 + 82, 'Player', { fs: 13, fw: 800, fill: INK }) + z.t(dmx, dy0 + 98, 'SD-Karte', { fs: 9.5, fw: 600, fill: INK });
  DFO.forEach((t, i) => {
    const [x, y] = P(46.91, 6.12 + i * R);
    b += z.auge(x, y, '', 'r', { eckig: i === 0 }) + z.t(x + 9, y + 4, `${i + 1} ${t}`, { fs: 9, a: 'start', fill: '#ffe1dc' });
  });
  DFU.forEach((t, i) => {
    const [x, y] = P(64.68, 6.12 + i * R);
    b += z.auge(x, y) + z.t(x - 9, y + 4, `${t} ${16 - i}`, { fs: 9, a: 'end', fill: '#ffe1dc' });
  });
  // The rows to solder.
  RFID.forEach((t, i) => {
    const [x, y] = rf(i);
    b += z.auge(x, y, t, 'u', { fs: 10 });
    z.anker[`rf:${t}`] = { p: [x, y], label: t };
  });
  AUDIO.forEach((t, i) => {
    const [x, y] = au(i);
    b += z.auge(x, y, t, 'u', { fs: 11 });
    z.anker[`au:${i === 1 ? 'GNDa' : i === 2 ? 'GNDb' : t}`] = { p: [x, y], label: t };
  });
  LINKS_INNEN.forEach((t, i) => {
    const [x, y] = li(i);
    b += z.auge(x, y, t, 'o', { fs: 10.5 });
    z.anker[`li:${LI_ID[i]}`] = { p: [x, y], label: t, ...(t === 'GND' ? {} : { pin: t }) };
  });
  for (let i = 0; i < 6; i++) {
    const [x, y] = lg(i);
    // The name of the first ground pad sits further out: the Play/Pause wire passes between pad and name (Prüfrunde 1, bastler 5).
    b += z.auge(x, y, '', 'l', { fs: 10 }) + (i === 0 ? z.t(x - 16, y + 4, 'GND', { fs: 10, a: 'end', fill: '#fff' }) : '');
    z.anker[`lg:${i}`] = { p: [x, y], label: 'GND' };
  }
  const [r7x, r7y] = P(38.43, 4.51);
  b += `<rect x="${n1(r7x - 6)}" y="${n1(r7y - 3)}" width="12" height="6" fill="#d8d3c9" stroke="#000" stroke-width="1"/>` + z.t(r7x - 9, r7y + 4, 'R7 1 kΩ', { fs: 9, a: 'end', fill: '#cfe0f2' });
  b += z.t(X0 + 61.4 * S, by1 - 28, 'TonUINO Classic v1.7', { fs: 12, a: 'end', fill: '#9a958d' });
  z.teile.push(b);

  // --- card reader: 7 wires, same names (print of the board v1.7, photos)
  const r0x = rf(0)[0];
  const r7xx = rf(7)[0];
  const rcX = r0x - 30;
  const rcW = r7xx - r0x + 60;
  z.teile.push(z.kasten(rcX, 38, rcW, 104, '#2a63b8', 'Kartenleser RC522', { nameY: 62, schritt: 'rfid' }));
  const RCN = ['3.3V', 'RST', 'GND', 'IRQ', 'MISO', 'MOSI', 'SCK', 'SDA'];
  const rfC = [C.v33, C.rst, C.gnd, null, C.so, C.si, C.sck, C.sda];
  RCN.forEach((t, i) => {
    const x = rf(i)[0];
    z.ueber.push(z.auge(x, 130) + z.t(x - 2, 118, t, { fs: 10, fill: '#fff', a: 'start', rot: -50 }));
    z.anker[`rc:${t}`] = { p: [x, 130], label: t };
    const farbe = rfC[i];
    if (farbe)
      z.w([[x, 130], rf(i)], farbe, 'rfid', RFID[i] === 'SO' || RFID[i] === 'SI' ? ['v17-foto-rfid', 'v17-so-si'] : ['v17-foto-rfid'], {
        von: RFID[i],
        nach: `Kartenleser ${t}`,
        a: `rf:${RFID[i]}`,
        b: `rc:${t}`,
        marke: [x, 166 + (i % 2) * 6],
      });
  });
  z.frei.push({ schritt: 'rfid', text: 'IRQ bleibt frei', belege: ['cl-v15'] });
  z.ueber.push(z.etikett(rcX + rcW + 8, 96, 'IRQ bleibt frei', { fs: 12, fw: 600, schritt: 'rfid' }));

  // --- buttons: one leg at A…, the other at the GND beside it
  const tasten: [string, string, string, BelegId, TngFunktion][] =
    w.tasten === 5
      ? [
          ['A0', 'Play/Pause', C.play, 'cl-v16', 'pause'],
          ['A1', 'Lauter', C.laut, 'cl-v20a', 'four5'],
          ['A2', 'Leiser', C.leis, 'cl-v20b', 'five5'],
          ['A3', 'Vor', C.vor, 'cl-v20c', 'up5'],
          ['A4', 'Zurück', C.zur, 'cl-v20d', 'down5'],
        ]
      : [
          ['A0', 'Play/Pause', C.play, 'cl-v16', 'pause'],
          ['A1', 'Vor / lauter', C.vor, 'cl-v17', 'up3'],
          ['A2', 'Zurück / leiser', C.zur, 'cl-v18', 'down3'],
        ];
  const tastenX = w.tasten === 5 ? [96, 176, 256, 336, 416] : [126, 224, 322];
  const TY = 566;
  tasten.forEach(([pin, name, farbe, beleg, fn], i) => {
    const cx = tastenX[i];
    z.teile.push(z.taste(cx, TY, farbe, name, 'tasten'));
    z.anker[`taste${i}:a`] = { p: [cx - 12, TY - 28], label: name };
    z.anker[`taste${i}:b`] = { p: [cx + 13, TY - 28], label: name };
    const [ax, ay] = li(i);
    const [gx, gy] = lg(i);
    z.w(
      [
        [ax, ay],
        [ax - 10, ay + 12],
        [ax - 10, 488 + i * 6],
        [cx - 12, 506 + i * 4],
        [cx - 12, TY - 28],
      ],
      farbe,
      'tasten',
      ['v17-foto-links', beleg],
      { von: pin, nach: `Taste ${name}, ein Bein`, a: `li:${pin}`, b: `taste${i}:a`, tng: z.tng(fn, pin) },
    );
    // With the Pololu switch the other leg of Play/Pause goes to its A, not to ground.
    if (i === 0 && has('pololu')) return;
    z.w(
      [
        [gx, gy],
        [gx + 4, 472],
        [cx + 13, 520 + i * 3],
        [cx + 13, TY - 28],
      ],
      C.gnd,
      'tasten',
      ['v17-foto-links', 'cl-v19'],
      { von: 'GND', nach: 'das andere Bein jeder Taste', a: `lg:${i}`, b: `taste${i}:b` },
    );
  });

  // --- sound: headphone board, single socket or speaker alone
  const lsx = 905;
  const lsy = 96;
  z.teile.push(z.lautsprecher(lsx, lsy, 40, 'ton'));
  z.anker['ls:+'] = { p: [lsx - 40, 84], label: '+' };
  z.anker['ls:−'] = { p: [lsx - 40, 104], label: '−' };
  // The speaker wires pass the box of „Stumm“ when that extra is chosen.
  const stummX = has('lsaus') ? 800 : 0;
  const zumLautsprecher = (from: Pkt, y: number): Pkt[] => (stummX && from[0] < stummX ? [from, [stummX - 4, y]] : [from, [lsx - 40, y]]);
  if (w.kh === 'platine') {
    const khPins = ['G', 'DR', 'DL', 'SK', 'SK'];
    // The board says SK twice: + goes to the first, − to the second (audit R2 Lötplan 9).
    const khNamen = ['G', 'DR', 'DL', 'SK 1', 'SK 2'];
    const khC = [C.gnd, C.r, C.l, C.plus, C.minus];
    const k0x = au(2)[0];
    const k4x = au(6)[0];
    z.teile.push(z.kasten(k0x - 14, 52, k4x - k0x + 48, 90, '#3f8a54', 'Kopfhörerplatine', { nameY: 78, fs: 13, schritt: 'ton' }));
    khPins.forEach((t, i) => {
      const [x, y] = au(i + 2);
      z.ueber.push(z.auge(x, 130, t, 'o', { fs: 10.5 }));
      z.anker[`kh:${i}`] = { p: [x, 130], label: khNamen[i] };
      z.w([[x, 130], [x, y]], khC[i], 'ton', ['v17-foto-audio', 'oas-v10'], { von: AUDIO[i + 2], nach: `Kopfhörerplatine ${khNamen[i]}`, a: `au:${i === 0 ? 'GNDb' : AUDIO[i + 2]}`, b: `kh:${i}` });
    });
    z.w(zumLautsprecher([k4x + 34, 84], 84), C.plus, 'ton', ['oas-v14'], { von: 'Speaker', nach: 'Lautsprecher, beide Kabel' });
    z.w(zumLautsprecher([k4x + 34, 104], 104), C.minus, 'ton', ['oas-v14'], { von: 'Speaker', nach: 'Lautsprecher, beide Kabel', ohneZeile: true });
    // With „Stumm“ its box stands there instead.
    if (!stummX) z.ueber.push(z.t(k4x + 40, 76, 'Speaker', { fs: 11, a: 'start', hal: true }));
  } else if (w.kh === 'buchse') {
    // Socket FC68129: GND to 1, R to 4, L to 3, + to 5; 7 to the speaker (forum 96 #146).
    // Left edge right of GND of the audio row: the GND wires of the power extras come down there.
    const bx = au(2)[0] - 14;
    const bw = au(5)[0] + 14 - bx;
    z.teile.push(z.kasten(bx, 52, bw, 90, '#3f8a54', 'Buchse', { nameY: 76, fs: 14, sub: 'FC68129', schritt: 'ton' }));
    const pins: [number, string, string, BelegId, string][] = [
      [2, '1', C.gnd, 'oas-v64', 'Masse'],
      [3, '4', C.r, 'oas-v63', 'rechts'],
      [4, '3', C.l, 'oas-v62', 'links'],
      [5, '5', C.plus, 'oas-v60', 'Schalter'],
    ];
    pins.forEach(([i, t, farbe, beleg, was]) => {
      const [x, y] = au(i);
      z.ueber.push(z.auge(x, 130, t, 'o', { fs: 10.5 }));
      z.anker[`kh:${t}`] = { p: [x, 130], label: t };
      z.w([[x, 130], [x, y]], farbe, 'ton', ['v17-foto-audio', beleg], { von: AUDIO[i], nach: `Buchse Pin ${t} (${was})`, a: `au:${i === 2 ? 'GNDb' : AUDIO[i]}`, b: `kh:${t}` });
    });
    z.ueber.push(z.auge(bx + bw, 84, '7', 'l', { fs: 10.5 }));
    z.w(zumLautsprecher([bx + bw, 84], 84), C.plus, 'ton', ['oas-v61'], { von: 'Buchse Pin 7', nach: 'Lautsprecher' });
    const [mx, my] = au(6);
    z.w([[mx, my], [mx, 104], ...zumLautsprecher([mx, 104], 104).slice(1)], C.minus, 'ton', ['v17-foto-audio', 'oas-v03'], { von: '−', nach: 'Lautsprecher, anderes Kabel', a: 'au:−' });
  } else {
    const [px, py] = au(5);
    const [mx, my] = au(6);
    z.w([[px, py], [px, 84], ...zumLautsprecher([px, 84], 84).slice(1)], C.plus, 'ton', ['v17-foto-audio', 'oas-v03'], { von: '+', nach: 'Lautsprecher', a: 'au:+' });
    z.w([[mx, my], [mx, 104], ...zumLautsprecher([mx, 104], 104).slice(1)], C.minus, 'ton', ['v17-foto-audio', 'oas-v03'], { von: '−', nach: 'Lautsprecher', a: 'au:−' });
  }

  // --- power: mains adapter or power bank into the Nano (unless an extra brings it)
  if (!fremdStrom) {
    z.teile.push(z.kasten(24, 300, 150, 62, '#4a4a4a', 'Netzteil oder', { sub: 'Powerbank, 5 V', nameY: 325, schritt: 'strom' }));
    // With the switch, only the red wire of this cable runs through it (extra „Ein/Aus-Schalter“ below).
    z.w([[174, 331], [ux0 - 2, 331]], C.usb, 'strom', ['usb'], { von: 'Netzteil', nach: `USB-Buchse am ${nanoName}`, dick: true });
  }
  z.bereich('strom', { x0: nx0, y0: ny0, x1: dx1, y1: dy1 });

  /* ---------------- extras ---------------- */
  const v5: Pkt = au(0);
  const gndA: Pkt = au(1);
  /** From a point below the board up the right side to 5V of the audio row (the "5V-Schiene" of the design). */
  const nach5V = (from: Pkt, lane: number, y = 532): Pkt[] => [from, [from[0], y], [lane, y], [lane, 168], [v5[0] + 4, 168], v5];

  // Below the board the extras share the room right of the buttons (Franks Fund 28.10.2026: nothing through a button,
  // a resistor or a name). A5 runs down beside the last button; GND of the extras comes in from the right at GND14.
  const fuenf = w.tasten === 5;
  const [a5x, a5y] = li(5);
  const a5X = fuenf ? 476 : a5x + 11;
  const a5Weg = (bis: number): Pkt[] => (fuenf ? [[a5x, a5y], [a5x + 11, a5y + 12], [a5x + 11, 492], [a5X, 492], [a5X, bis]] : [[a5x, a5y], [a5x + 11, a5y + 12], [a5X, bis]]);
  const [g14x, g14y] = li(14);
  /** Up the lane at x to the GND row of the extras (y 436) and into GND14 from the right. */
  const zuGnd14 = (x: number): Pkt[] => [[x, 436], [g14x + 14, 436], [g14x, g14y]];

  if (has('drehgeber')) {
    const kx = 454;
    const ky = 548;
    z.teile.push(z.kasten(kx, ky, 128, 86, '#2d6a3e', 'Drehregler', { nameY: ky + 78, fs: 14, schritt: 'drehgeber' }));
    z.teile.push(`<circle cx="${kx + 64}" cy="${ky + 46}" r="12" fill="#9a958d" stroke="${INK}" stroke-width="2"/><path d="M${kx + 64} ${ky + 35}V${ky + 46}" stroke="${INK}" stroke-width="3"/>`);
    const pinx = (i: number) => kx + 16 + i * 24;
    ['CLK', 'DT', 'SW', '+', 'GND'].forEach((t, i) => {
      z.ueber.push(z.auge(pinx(i), ky, t, 'u', { schrift: '#fff', fs: 10 }));
      z.anker[`ky:${t}`] = { p: [pinx(i), ky], label: t };
    });
    const [a3x, a3y] = li(3);
    const [a4x, a4y] = li(4);
    const [g3x, g3y] = lg(3);
    z.w([[a3x, a3y], [a3x + 11, a3y + 12], [a3x + 11, 480], [pinx(0), 508], [pinx(0), ky]], C.clk, 'drehgeber', ['cl-enc-clk'], { von: 'A3', nach: 'Drehregler CLK', a: 'li:A3', b: 'ky:CLK', tng: z.tng('encClk', 'A3') });
    z.w([[a4x, a4y], [a4x + 11, a4y + 12], [a4x + 11, 474], [pinx(1), 500], [pinx(1), ky]], C.dt, 'drehgeber', ['cl-enc-dt'], { von: 'A4', nach: 'Drehregler DT', a: 'li:A4', b: 'ky:DT', tng: z.tng('encDt', 'A4') });
    z.w([[g3x, g3y], [g3x + 5, 466], [pinx(4) + 6, 466], [pinx(4), ky]], C.gnd, 'drehgeber', ['v17-foto-links', 'cl-enc-gnd'], { von: 'GND', nach: 'Drehregler GND', a: 'lg:3', b: 'ky:GND' });
    z.w(nach5V([pinx(3), ky], 944, 528), C.v5, 'drehgeber', ['cl-enc-plus', 'v17-5v'], { von: '5V', nach: 'Drehregler +', a: 'ky:+', b: 'au:5V', marke: [944, 360] });
    z.frei.push({ schritt: 'drehgeber', text: 'Drehregler SW bleibt frei (oder an A0, parallel zur Play/Pause-Taste)', belege: ['cl-enc-sw'] });
  }
  if (has('poti')) {
    const kx = 454;
    const ky = 548;
    z.teile.push(z.kasten(kx, ky, 128, 86, '#2f4f7f', 'Poti 10 kΩ', { nameY: ky + 78, fs: 14, schritt: 'poti' }));
    z.teile.push(`<rect x="${kx + 52}" y="${ky + 30}" width="24" height="18" rx="2" fill="#9a958d" stroke="${INK}" stroke-width="2"/><path d="M${kx + 64} ${ky + 20}V${ky + 36}" stroke="${INK}" stroke-width="4"/>`);
    const pinx = (i: number) => kx + 24 + i * 40;
    ['Ende', 'Mitte', 'Ende'].forEach((t, i) => {
      z.ueber.push(z.auge(pinx(i), ky, t, 'u', { schrift: '#fff', fs: 10 }));
      z.anker[`poti:${i}`] = { p: [pinx(i), ky], label: t };
    });
    const [a3x, a3y] = li(3);
    const [g3x, g3y] = lg(3);
    z.w([[a3x, a3y], [a3x + 11, a3y + 12], [a3x + 11, 480], [pinx(1), 506], [pinx(1), ky]], C.sda, 'poti', ['cl-poti-s'], { von: 'A3', nach: 'Poti, Mitte', a: 'li:A3', b: 'poti:1', tng: z.tng('poti', 'A3') });
    z.w([[g3x, g3y], [g3x + 5, 466], [pinx(2) + 6, 466], [pinx(2), ky]], C.gnd, 'poti', ['v17-foto-links', 'cl-poti-gnd'], { von: 'GND', nach: 'Poti, ein äußeres Bein', a: 'lg:3', b: 'poti:2' });
    if (every) {
      // Nano Every: 3V3 is the better end (it measures against 2.5 V), derived from the source, not tried (recherche-extras.md 6).
      const [tx, ty] = rf(0);
      // Round the outside of everything on the right, over the top to the reader's row.
      z.w([[pinx(0), ky], [pinx(0), 532], [1100, 532], [1100, 8], [262, 8], [262, 176], [tx - 4, 176], [tx, ty]], C.v33, 'poti', ['ev-poti-3v3'], { von: '3V3', nach: 'Poti, anderes äußeres Bein', a: 'poti:0', b: 'rf:3V3', marke: [1100, 300] });
    } else z.w(nach5V([pinx(0), ky], 944, 528), C.v5, 'poti', ['cl-poti-vcc', 'v17-5v'], { von: '5V', nach: 'Poti, anderes äußeres Bein', a: 'poti:0', b: 'au:5V', marke: [944, 360] });
  }
  if (has('ring')) {
    // Lower than the knob's 5V (y 528), so that it runs over the ring's wires, not through the ring.
    const rx = 790;
    const ry = 614;
    const sy = ry - 66;
    z.teile.push(z.ring(rx, ry, 52, 'ring'));
    const [d5x, d5y] = li(13);
    z.teile.push(z.widerstand(652, 508, 46, '470 Ω', 'ring'));
    z.ueber.push(z.stifte(rx - 20, sy, ['DIN', '5V', 'GND'], 'ring', 20, 'ring'));
    z.anker['r470:a'] = { p: [652, 508], label: '470 Ω' };
    z.anker['r470:b'] = { p: [698, 508], label: '470 Ω' };
    z.w([[d5x, d5y], [d5x, 508], [652, 508]], C.din, 'ring', ['cl-neo-din'], { von: 'D5', nach: 'Widerstand 470 Ω', a: 'li:D5', b: 'r470:a', tng: z.tng('ring', 'D5') });
    z.w([[698, 508], [rx - 20, 508], [rx - 20, sy]], C.din, 'ring', ['neo-widerstand'], { von: 'Widerstand 470 Ω', nach: 'Leuchtring DIN', a: 'r470:b', b: 'ring:DIN' });
    z.w([[g14x, g14y], [g14x + 4, 478], [rx + 20, 478], [rx + 20, sy]], C.gnd, 'ring', ['cl-neo-gnd'], { von: 'GND', nach: 'Leuchtring GND', a: 'li:GND14', b: 'ring:GND' });
    z.w([v5, [v5[0] + 4, 168], [930, 168], [930, 466], [rx, 466], [rx, sy]], C.v5, 'ring', ['cl-neo-5v', 'v17-5v'], { von: '5V', nach: 'Leuchtring 5V', a: 'au:5V', b: 'ring:5V', marke: [930, 300] });
    // Its name beside it: under it runs the 5V of knob or poti (y 528).
    z.teile.push(z.elko(884, 480, 'ring', false, true));
    z.w([[884, 480], [884, 466]], C.v5, 'ring', ['cl-neo-elko'], { von: 'Elko +', nach: '5V des Rings (langes Bein)' });
    z.w([[884, 510], [884, 516], [824, 516], [824, 478], [rx + 20, 478]], C.gnd, 'ring', ['cl-neo-elko'], { von: 'Elko −', nach: 'GND des Rings (Streifen)' });
    z.frei.push({ schritt: 'ring', text: 'Leuchtring DOUT (Daten raus) bleibt frei', belege: ['cl-neo-din'] });
  }
  if (has('ledtasten')) {
    // The LEDs inside the buttons: + through 1 kΩ to A5 (Play/Pause), D6 (Vor), D5 (Zurück), − of all three to GND (TNG constants.hpp:508–510).
    // The resistors stand under the + pads; each LED has its own lane below them, so no wire runs through a button or a name.
    const leds: [string, number, string, BelegId, TngFunktion, number][] = [
      ['A5', 0, 'Play/Pause', 'cl-led-play', 'ledPlay', 740],
      ['D6', fuenf ? 3 : 1, 'Vor', 'cl-led-vor', 'ledUp', 726],
      ['D5', fuenf ? 4 : 2, 'Zurück', 'cl-led-zurueck', 'ledDown', 712],
    ];
    const ly = 644;
    const gndLane = 754;
    leds.forEach(([pin, ti, name, beleg, fn, lane], k) => {
      const cx = tastenX[ti];
      z.ueber.push(z.auge(cx - 12, ly, '+', 'l', { fs: 11, ink: true }) + z.auge(cx + 12, ly, '−', 'r', { fs: 11, ink: true }));
      z.anker[`led${k}:+`] = { p: [cx - 12, ly], label: '+' };
      z.anker[`led${k}:−`] = { p: [cx + 12, ly], label: '−' };
      z.bereich('ledtasten', { x0: cx - 30, y0: TY - 30, x1: cx + 30, y1: ly + 12 });
      z.teile.push(z.widerstand(cx - 12, 662, 34, '1 kΩ', 'ledtasten', true, 'l'));
      const riser = pin === 'A5' ? a5X : pin === 'D6' ? 612 : 626;
      const [px, py] = li(LI_ID.indexOf(pin));
      // D6 and D5 first straight down, past the wire of „Kopfhörer erkennen“, then to their lanes right of the knob.
      const start: Pkt[] = pin === 'A5' ? a5Weg(lane) : [[px, py], [px, pin === 'D6' ? 470 : 458], [riser, pin === 'D6' ? 490 : 474], [riser, lane]];
      z.w([...start, [cx - 12, lane], [cx - 12, 696]], C.led, 'ledtasten', [beleg], { von: pin, nach: `Widerstand 1 kΩ, LED ${name}`, a: `li:${pin}`, tng: z.tng(fn, pin) });
      z.w([[cx - 12, 662], [cx - 12, ly]], C.led, 'ledtasten', [beleg], { von: 'Widerstand 1 kΩ', nach: `LED + in der Taste ${name}`, b: `led${k}:+` });
    });
    // − chained from button to button above the pads, from Play/Pause down to the lowest lane and up to GND14.
    const minus = leds.map(([, ti]) => tastenX[ti] + 12);
    for (let k = 0; k < 2; k++) z.w([[minus[k], ly], [minus[k], ly - 14], [minus[k + 1] - 6, ly - 14], [minus[k + 1], ly]], C.gnd, 'ledtasten', ['cl-led-gnd'], { von: `LED − ${leds[k][2]}`, nach: `LED − ${leds[k + 1][2]}` });
    z.w([[minus[0], ly], [minus[0], gndLane], [636, gndLane], ...zuGnd14(636)], C.gnd, 'ledtasten', ['cl-led-gnd'], { von: 'GND', nach: 'LED − aller Tasten', b: 'li:GND14' });
  }
  if (has('wecker')) {
    // A6 with 100 kΩ to GND8 (TNG author, forum 13947 #2), the resistor right under the pads; the relay contact of the alarm clock
    // puts the power bank's 5 V on Pololu ON and, through 10 kΩ, on A6 (sixth check, 13.11.2026): derived, nobody built it, so "?".
    const [a6x, a6y] = li(6);
    const [g8x, g8y] = li(8);
    const rx = 440;
    const ry = 446;
    const rw = 24;
    z.teile.push(z.widerstand(rx, ry, rw, '100 kΩ', 'wecker', false, 'r'));
    z.anker['r100:a'] = { p: [rx, ry], label: '100 kΩ' };
    z.anker['r100:b'] = { p: [rx + rw, ry], label: '100 kΩ' };
    z.w([[a6x, a6y], [a6x, a6y + 10], [rx, ry]], C.weck, 'wecker', ['wecker-pulldown'], { von: 'A6', nach: 'Widerstand 100 kΩ', a: 'li:A6', b: 'r100:a', tng: z.tng('specialStart', 'A6') });
    z.w([[rx + rw, ry], [rx + rw, ry - 12], [g8x, g8y]], C.gnd, 'wecker', ['wecker-pulldown'], { von: 'Widerstand 100 kΩ', nach: 'GND', a: 'r100:b', b: 'li:GND8' });
    // The box below the buttons, clear of the LED lanes and of „Akku-Anzeige“ (Prüfrunde 1, bastler 5); with 5 buttons the
    // wire passes right of the last one.
    const wx = 200;
    const wy = has('ledtasten') ? 790 : 672;
    const quer = wy - 16;
    const kx = fuenf ? 456 : rx;
    z.teile.push(z.kasten(wx, wy, 150, 50, '#fff', 'Wecker', { offen: true, nameY: wy + 22, sub: 'nicht gebaut', fs: 14, schritt: 'wecker' }));
    const kontakt: Pkt[] = fuenf ? [[rx, ry], [rx, ry + 10], [kx, ry + 26], [kx, quer]] : [[rx, ry], [kx, quer]];
    z.w([...kontakt, [wx + 120, quer], [wx + 120, wy]], C.weck, 'wecker', ['wecker-kontakt'], { von: 'A6', nach: 'über 10 kΩ an den Relaiskontakt des Weckers', a: 'r100:a', tng: z.tng('specialStart', 'A6'), marke: [(kx + wx + 120) / 2, quer] });
    z.frei.push({ schritt: 'wecker', text: 'Relaiskontakt des Weckers: dieselbe Seite auch an Pololu ON, die andere Seite an Pololu VIN (Plus der Powerbank)', belege: ['wecker-kontakt'] });
  }
  if (has('akkumessung')) {
    // A5 between two 100 kΩ: one to the cell (+), one to GND (TNG constants.hpp:405, 415).
    // The values left of the resistors: right of them runs the wire of „Kopfhörer erkennen“.
    const mx = 490;
    const top = 700;
    const mr = mx + 74;
    z.teile.push(z.widerstand(mx, top, 36, '100 kΩ', 'akkumessung', true, 'l'));
    z.teile.push(z.widerstand(mr, top, 36, '100 kΩ', 'akkumessung', true, 'l'));
    z.w([...a5Weg(top - 20), [mx + 37, top - 20], [mx + 37, top], [mr, top]], C.dt, 'akkumessung', ['akkumessung-teiler'], { von: 'A5', nach: 'zwischen die beiden 100 kΩ', a: 'li:A5', tng: z.tng('batVoltage', 'A5') });
    z.w([[mx, top], [mx + 37, top]], C.dt, 'akkumessung', ['akkumessung-teiler'], { von: '100 kΩ', nach: '100 kΩ' });
    z.w([[mr, top + 36], [mr, top + 50], [636, top + 50], ...zuGnd14(636)], C.gnd, 'akkumessung', ['akkumessung-teiler'], { von: 'Widerstand 100 kΩ', nach: 'GND', b: 'li:GND14' });
    if (has('akku')) z.w([[mx, top + 36], [mx, 770], [12, 770], [12, 214], [40, 214]], C.akku, 'akkumessung', ['akkumessung-zelle'], { von: 'Widerstand 100 kΩ', nach: 'Akku + (an der Zelle, nicht hinter dem Wandler)', b: 'akku:+', marke: [12, 500] });
    else {
      // Below the resistor, clear of the box of „Kopfhörer erkennen“ (Prüfrunde 1, bastler 5).
      z.teile.push(z.kasten(mx - 75, 790, 150, 46, '#fff', 'Akku +', { offen: true, nameY: 810, sub: 'an der Zelle', fs: 13, schritt: 'akkumessung' }));
      z.w([[mx, top + 36], [mx, 790]], C.akku, 'akkumessung', ['akkumessung-zelle'], { von: 'Widerstand 100 kΩ', nach: 'Akku + (an der Zelle)', marke: [mx, 764] });
    }
  }
  if (has('hperkennung')) {
    // A socket with a switch contact (CUI SJ-3571N): pin 4 to D8, pin 5 to GND. TNG reads D8 with pull-up, LOW = no headphones; the
    // data sheet closes 4–5 without a plug (sixth check, 13.11.2026). Not pin 6 (JD of „Easy Headphone“, forum 13613): that is reversed.
    // Its wires run below the ring and, with LED buttons, below their lanes.
    const [d8x, d8y] = li(10);
    const lane = has('ledtasten') ? 770 : 716;
    const hx = 700;
    const hy = lane + 14;
    z.teile.push(z.kasten(hx, hy, 170, 70, '#3f8a54', 'Buchse mit', { nameY: hy + 24, sub: 'Schaltkontakt (SJ-3571N)', fs: 13, schritt: 'hperkennung' }));
    // The pin names beside the wires that come down onto them, not under them.
    z.ueber.push(z.auge(hx + 30, hy) + z.t(hx + 39, hy - 7, 'Pin 4', { fs: 10.5, a: 'start' }) + z.auge(hx + 130, hy) + z.t(hx + 121, hy - 7, 'Pin 5', { fs: 10.5, a: 'end' }));
    z.anker['hp:JD'] = { p: [hx + 30, hy], label: 'Pin 4' };
    z.anker['hp:GND'] = { p: [hx + 130, hy], label: 'Pin 5' };
    z.w([[d8x, d8y], [d8x + 8, d8y + 16], [598, 446], [598, lane], [hx + 30, lane], [hx + 30, hy]], C.hp, 'hperkennung', ['hp-pj307'], { von: 'D8', nach: 'Buchse Pin 4 (ohne Stecker an Pin 5)', a: 'li:D8', b: 'hp:JD', tng: z.tng('hpDetect', 'D8'), marke: [660, lane] });
    z.w([[hx + 130, hy], [hx + 130, lane], [960, lane], ...zuGnd14(960)], C.gnd, 'hperkennung', ['hp-gnd-seite'], { von: 'GND', nach: 'Buchse Pin 5 (gemeinsamer Kontakt)', a: 'hp:GND', b: 'li:GND14', marke: [960, 600] });
  }
  if (has('lsaus')) {
    // D6 HIGH = speaker on (TNG constants.hpp:284). Between them two IRLML2502, source to source, in the − line (Thomas Lehnert,
    // forum 5549 #28; the same with D8 and 300 Ω in 1357 #34), gates through 330 Ω at D6; + goes straight through.
    const sx = stummX;
    // Right of the white LED of „Dauerlicht“, not through its resistor.
    const lx = has('dauerled') ? 1070 : 1010;
    z.teile.push(z.kasten(sx, 58, 60, 72, '#3d3d3d', '2×FET', { nameY: 98, fs: 12, schritt: 'lsaus' }));
    z.w([[sx + 60, 84], [lsx - 40, 84]], C.plus, 'lsaus', ['spkonoff-schaltung'], { von: '+ der Audio-Leiste (geht nur durch)', nach: 'Lautsprecher +' });
    z.w([[sx + 60, 104], [lsx - 40, 104]], C.minus, 'lsaus', ['spkonoff-schaltung'], { von: 'Drain des zweiten MOSFET (Beinchen 3)', nach: 'Lautsprecher −' });
    z.frei.push({ schritt: 'lsaus', text: '− der Audio-Leiste → Drain des ersten MOSFET (Beinchen 3); die Sources (Beinchen 2) beider MOSFETs zusammen', belege: ['spkonoff-schaltung'] });
    const [d6x, d6y] = li(12);
    z.w([[d6x, d6y], [d6x, 456], [lx, 456], [lx, 22], [sx + 30, 22], [sx + 30, 58]], C.stumm, 'lsaus', ['spkonoff-schaltung'], { von: 'D6', nach: 'über 330 Ω an beide Gates (Beinchen 1)', a: 'li:D6', tng: z.tng('spkOnOff', 'D6'), marke: [lx, 240] });
  }
  if (has('dauerled')) {
    // A white LED with 120 Ω between 5V and GND keeps many power banks awake (Ohm's law, forum 6179).
    const lx = 980;
    z.teile.push(z.widerstand(lx, 196, 40, '120 Ω', 'dauerled', true));
    z.teile.push(`<path d="M${lx - 12} 270h24l-12 18z" fill="#fff8d6" stroke="${INK}" stroke-width="1.8"/><path d="M${lx - 12} 288h24" stroke="${INK}" stroke-width="2.4"/>` + z.t(lx + 18, 284, 'LED weiß', { fs: 12, a: 'start', hal: true }));
    z.platz({ x0: lx - 14, y0: 266, x1: lx + 80, y1: 292 }, 'dauerled');
    z.hindernisse.push({ was: 'LED weiß', rect: { x0: lx - 12, y0: 270, x1: lx + 70, y1: 290 } });
    z.w([v5, [v5[0] - 4, 176], [lx, 176], [lx, 196]], C.v5, 'dauerled', ['ohm-led', 'v17-5v'], { von: '5V', nach: 'Widerstand 120 Ω', a: 'au:5V', marke: [lx - 60, 176] });
    z.w([[lx, 236], [lx, 270]], C.v5, 'dauerled', ['ohm-led'], { von: 'Widerstand 120 Ω', nach: 'LED + (langes Bein)' });
    // Up beside the board and over the audio row, not across the MP3 player (Prüfrunde 1, bastler 5).
    z.w([[lx, 288], [lx, 304], [lx - 22, 304], [lx - 22, 190], [gndA[0] + 4, 190], gndA], C.gnd, 'dauerled', ['ohm-led'], { von: 'LED − (kurzes Bein)', nach: 'GND', b: 'au:GNDa' });
  }

  // --- the power extras: one way for the power (they exclude each other, loetplan.ts SCHLIESST_AUS)
  if (has('pololu')) {
    // Above the buttons' wires (from y 488); its power wires go up beside the board, D7 comes in under them.
    const px = 24;
    const py = 300;
    z.teile.push(z.kasten(px, py, 170, 120, '#2a6db0', 'Pololu-Schalter', { nameY: py + 24, fs: 13, schritt: 'pololu' }));
    ['A', 'OFF', 'VOUT', 'GND'].forEach((t, i) => {
      const x = px + 22 + i * 40;
      z.ueber.push(z.auge(x, py + 120, t, 'o', { fs: 10, schrift: '#fff' }));
      z.anker[`pol:${t}`] = { p: [x, py + 120], label: t };
    });
    ['VIN', 'GND'].forEach((t, i) => {
      z.ueber.push(z.auge(px, py + 50 + i * 26, t, 'r', { fs: 10, schrift: '#fff' }));
      z.anker[`pol:${t}in`] = { p: [px, py + 50 + i * 26], label: t };
    });
    z.teile.push(z.kasten(24, 190, 150, 62, '#4a4a4a', 'Powerbank', { sub: 'Kabel aufgeschnitten', nameY: 215, schritt: 'pololu' }));
    z.w([[40, 252], [12, 272], [12, py + 50], [px, py + 50]], C.v5, 'pololu', ['oas-v30'], { von: 'Powerbank + (rot)', nach: 'Pololu VIN', b: 'pol:VINin' });
    z.w([[60, 252], [4, 286], [4, py + 76], [px, py + 76]], C.gnd, 'pololu', ['oas-v31'], { von: 'Powerbank −', nach: 'Pololu GND', b: 'pol:GNDin' });
    const play = z.at('taste0:b');
    z.w([[px + 22, py + 120], [px + 22, 520], [play[0], 520], play], C.pbn, 'pololu', every ? ['oas-v35', 'ev-pololu-a'] : ['oas-v35'], { von: 'Pololu A', nach: 'Taste Play/Pause, anderes Bein (statt GND)', a: 'pol:A', b: 'taste0:b' });
    const [d7x, d7y] = li(11);
    z.w([[d7x, d7y], [d7x, d7y + 18], [d7x - 10, 456], [px + 62, 456], [px + 62, py + 120]], C.aus, 'pololu', ['oas-v34'], { von: 'D7', nach: 'Pololu OFF', a: 'li:D7', b: 'pol:OFF', tng: z.tng('shutdown', 'D7') });
    z.w([[px + 102, py + 120], [px + 102, py + 132], [206, py + 132], [206, 24], [v5[0] - 8, 24], [v5[0] - 8, 186], v5], C.v5, 'pololu', every ? ['oas-v32', 'v17-5v', 'ev-5v-rein'] : ['oas-v32', 'v17-5v'], { von: 'Pololu VOUT', nach: '5V der Audio-Leiste', a: 'pol:VOUT', b: 'au:5V', marke: [206, 120] });
    z.w([[px + 142, py + 120], [px + 142, py + 144], [218, py + 144], [218, 30], [gndA[0] - 6, 30], [gndA[0] - 6, 186], gndA], C.gnd, 'pololu', ['oas-v33'], { von: 'Pololu GND', nach: 'GND der Audio-Leiste', a: 'pol:GND', b: 'au:GNDa' });
  }
  if (has('akku')) {
    // Cell, charger with protection (TP4056), switch, step-up to 5 V (forum 744), into 5V and GND of the audio row.
    z.teile.push(z.kasten(24, 190, 120, 50, '#c9b458', 'Akku', { sub: '1 Zelle', nameY: 210, fs: 14, schrift: INK, schritt: 'akku' }));
    z.anker['akku:+'] = { p: [40, 214], label: '+' };
    z.teile.push(z.kasten(24, 270, 150, 56, '#2a6db0', 'Lademodul', { sub: 'mit Schutz (TP4056)', nameY: 292, fs: 13, schritt: 'akku' }));
    z.teile.push(z.kasten(24, 420, 150, 56, '#3f8a54', 'Wandler', { sub: 'MT3608 auf 5 V', nameY: 442, fs: 13, schritt: 'akku' }));
    z.teile.push(z.kasten(120, 352, 70, 40, '#e5483b', 'Schalter', { nameY: 377, fs: 12, schritt: 'akku' }));
    z.w([[100, 240], [100, 270]], C.akku, 'akku', ['akku-module'], { von: 'Akku +', nach: 'Lademodul B+' });
    z.w([[124, 240], [124, 270]], C.gnd, 'akku', ['akku-module'], { von: 'Akku −', nach: 'Lademodul B−' });
    z.w([[150, 326], [150, 352]], C.akku, 'akku', ['akku-module'], { von: 'Lademodul OUT+', nach: 'Schalter' });
    z.w([[150, 392], [150, 420]], C.akku, 'akku', ['akku-module'], { von: 'Schalter', nach: 'Wandler VIN+' });
    z.w([[60, 326], [60, 420]], C.gnd, 'akku', ['akku-module'], { von: 'Lademodul OUT−', nach: 'Wandler VIN−' });
    z.w([[174, 448], [206, 448], [206, 24], [v5[0] - 8, 24], [v5[0] - 8, 186], v5], C.v5, 'akku', every ? ['akku-module', 'v17-5v', 'ev-5v-rein'] : ['akku-module', 'v17-5v'], { von: 'Wandler VOUT+ (5 V)', nach: '5V der Audio-Leiste', b: 'au:5V', marke: [206, 120] });
    z.w([[174, 462], [218, 462], [218, 30], [gndA[0] - 6, 30], [gndA[0] - 6, 186], gndA], C.gnd, 'akku', ['akku-module'], { von: 'Wandler VOUT−', nach: 'GND der Audio-Leiste', b: 'au:GNDa' });
  }
  if (has('usbc')) {
    // USB-C socket on a small board: VBUS to 5V, GND to GND, CC1 and CC2 each 5.1 kΩ to GND (USB-C spec, forum 12878).
    z.teile.push(z.kasten(24, 300, 150, 62, '#4a4a4a', 'USB-C-Netzteil', { sub: '5 V', nameY: 325, schritt: 'usbc' }));
    z.teile.push(z.kasten(40, 400, 134, 80, '#20578f', 'USB-C-Buchse', { nameY: 422, fs: 13, schritt: 'usbc' }));
    z.teile.push(z.widerstand(56, 452, 34, '5,1 kΩ', 'usbc') + z.widerstand(124, 452, 34, '5,1 kΩ', 'usbc'));
    z.ueber.push(z.t(73, 474, 'CC1', { fs: 10, fill: '#fff' }) + z.t(141, 474, 'CC2', { fs: 10, fill: '#fff' }));
    z.w([[100, 362], [100, 400]], C.usb, 'usbc', ['usb'], { von: 'Netzteil', nach: 'USB-C-Buchse', dick: true });
    z.w([[174, 420], [206, 420], [206, 24], [v5[0] - 8, 24], [v5[0] - 8, 186], v5], C.v5, 'usbc', every ? ['usbc-einbau', 'v17-5v', 'ev-5v-rein'] : ['usbc-einbau', 'v17-5v'], { von: 'VBUS', nach: '5V der Audio-Leiste', b: 'au:5V', marke: [206, 120] });
    z.w([[174, 440], [218, 440], [218, 30], [gndA[0] - 6, 30], [gndA[0] - 6, 186], gndA], C.gnd, 'usbc', ['usbc-einbau'], { von: 'GND', nach: 'GND der Audio-Leiste', b: 'au:GNDa' });
    z.frei.push({ schritt: 'usbc', text: 'CC1 und CC2 je mit 5,1 kΩ an GND (oft schon auf der Buchsen-Platine)', belege: ['usbc-rd'] });
  }
  if (schalter) {
    // In the USB cable between power bank and box only the red wire runs through the switch.
    const sx = 96;
    const sy = 390;
    const offen4 = schalter === 4;
    z.teile.push(z.kasten(sx, sy, 90, 48, '#e5483b', schalter === 3 ? 'Umschalter' : 'Schalter', { nameY: sy + 30, fs: 12.5, schritt: 'schalter' }));
    const beleg: BelegId[] = offen4 ? ['schalter-rot', 'schalter-4'] : schalter === 3 ? ['schalter-rot', 'schalter-mitte'] : ['schalter-rot'];
    z.w([[150, 331], [150, 360], [sx + 20, 360], [sx + 20, sy]], C.v5, 'schalter', beleg, { von: 'Rote Ader, Ende zur Powerbank', nach: schalter === 3 ? 'Umschalter, mittleres Bein' : 'Schalter, ein Bein' });
    z.w([[sx + 70, sy], [sx + 70, 370], [206, 370], [206, 331]], C.v5, 'schalter', beleg, { von: schalter === 3 ? 'Umschalter, äußeres Bein' : 'Schalter, anderes Bein', nach: 'Rote Ader, Ende zur Box' });
    z.frei.push({ schritt: 'schalter', text: 'Schwarz, Grün und Weiß: nicht durchschneiden, sie bleiben ganz', belege: ['schalter-rot'] });
    if (offen4) {
      z.frei.push({ schritt: 'schalter', text: 'LED + des beleuchteten Schalters über 470 Ω an das Schalter-Beinchen zur Box', belege: ['schalter-4'] });
      z.frei.push({ schritt: 'schalter', text: 'LED − an die schwarze Ader (nur abisolieren, nicht durchtrennen)', belege: ['schalter-rot', 'schalter-4'] });
    }
  }

  // --- steps
  const schritte: Omit<BildSchritt, 'nr' | 'bereich' | 'kern'>[] = [
    {
      key: 'buchsen',
      titel: 'Buchsenleisten',
      kurz: `Buchsenleisten für ${nanoName} und MP3-Player einlöten`,
      text: [
        '2 lange Buchsenleisten (15 Löcher) für den Arduino Nano.',
        '2 kurze Buchsenleisten (8 Löcher) für den MP3-Player (DFPlayer).',
        'Leisten von oben einstecken, von unten löten. Erst ein Beinchen löten, gerade richten, dann den Rest.',
        'Die kleinen Bauteile R1 bis R8 sind schon drauf. Nicht anfassen.',
        'Darunter ist R7: der Widerstand mit 1 kΩ für die Leitung zum MP3-Player. Der muss nicht selbst eingelötet werden.',
      ],
      hinweis: 'Erst ein Beinchen löten, die Leiste gerade richten, dann den Rest.',
      achtung: 'Vor dem Löten Strom ab. Vor dem ersten Einschalten: Lötstellen ansehen, keine Brücken zwischen Nachbarn.',
      ort: 'Classic v1.7 · Mitte',
    },
    {
      key: 'rfid',
      titel: 'Kartenleser',
      kurz: '7 Drähte, gleiche Namen. IRQ bleibt frei. SO = MISO, SI = MOSI',
      text: [
        '7 Kabel, jedes geht zum gleichnamigen Anschluss am Kartenleser. SO heißt am Leser MISO, SI heißt MOSI.',
        'Das gilt für jede Classic v1.7 und jeden RC522: SO ist der Ausgang des Lesers (MISO), SI sein Eingang (MOSI).',
        'Immer nach dem Aufdruck am Leser verbinden, nicht nach der Lage. Je nachdem, wie herum der Leser liegt, ist die Reihenfolge umgedreht. Leser von Conrad (joy-it, TRU COMPONENTS) sind anders sortiert, dort sitzt IRQ ganz außen.',
        'IRQ bleibt frei.',
        'Orange ist 3,3 Volt: Der Kartenleser darf nie an 5 Volt.',
      ],
      hinweis: 'Immer nach dem Aufdruck am Leser verbinden, nicht nach der Lage.',
      achtung: 'Kartenleser nur an 3V3 (orange). 5 Volt machen ihn kaputt.',
      ort: 'Classic v1.7 · obere Lötreihe, links',
    },
    {
      key: 'tasten',
      titel: 'Tasten',
      kurz: w.tasten === 5 ? 'Je ein Bein an A0 bis A4, das andere an GND daneben' : 'Je ein Bein an A0, A1, A2, das andere an GND daneben',
      text: ['Jede Taste hat zwei Beinchen. Ein Kabel zum A-Anschluss, das andere (schwarz) zum GND direkt daneben.', 'Bei Tasten ist egal, welches Beinchen wohin.'],
      hinweis: 'Tasten haben keine Richtung: Welches Bein, ist egal.',
      ...(w.tasten === 5 ? { achtung: '5 Tasten gehen nur mit der Firmware-Variante für 5 Tasten (Classic, 5 Tasten). Mit der normalen Firmware tun A3 und A4 nichts.' } : {}),
      ort: 'Classic v1.7 · linke Lötreihe',
    },
    {
      key: 'ton',
      titel: w.kh === 'platine' ? 'Kopfhörer und Lautsprecher' : w.kh === 'buchse' ? 'Buchse und Lautsprecher' : 'Lautsprecher',
      kurz:
        w.kh === 'platine'
          ? 'GND, R, L, +, − an die Kopfhörerplatine, Lautsprecher an „Speaker“'
          : w.kh === 'buchse'
            ? 'GND, R, L, + an die Buchse, Lautsprecher an Pin 7 und −'
            : 'Lautsprecher an + und − der Audio-Leiste',
      text: [...tonTextVon(w.kh), 'Lautsprecher: ein passiver mit mindestens 3 Watt und 4 oder 8 Ohm.'],
      hinweis: w.kh === 'platine' ? 'Der Lautsprecher kommt an „Speaker“ der Kopfhörerplatine. 5V ganz außen bleibt frei.' : w.kh === 'buchse' ? 'Die Nummern gelten für die Buchse FC68129: vorher durchpiepen.' : 'Lautsprecher nur an + und −.',
      achtung:
        w.kh === 'platine'
          ? 'Nach dem Aufdruck auf der Kopfhörerplatine verbinden (G, DR, DL, SK, SK). JD und NC frei lassen. SK nie an GND.'
          : w.kh === 'buchse'
            ? 'Nur eine Buchse mit getrennten Schaltkontakten nehmen (z. B. FC68129). Bei einer einfachen Buchse landet der Lautsprecher-Ausgang an Masse, das kann den Verstärker zerstören.'
            : 'Lautsprecher nur an + und −, nie an GND.',
      ort: 'Classic v1.7 · obere Lötreihe, rechts',
    },
    ...xs.map((x) => extraSchritt(x, w, 'classic')),
    {
      key: 'strom',
      titel: 'Einstecken und Strom',
      kurz: fremdStrom ? `${nanoName} und MP3-Player einstecken. Der Strom kommt über ${has('akku') ? 'den Akku' : has('pololu') ? 'den Pololu-Schalter' : 'die USB-C-Buchse'}` : `${nanoName} und MP3-Player einstecken, Netzteil oder Powerbank an die USB-Buchse vom ${nanoName}`,
      text: [
        'Arduino Nano einstecken: USB-Buchse zeigt nach links zum Rand (siehe Umriss).',
        'MP3-Player einstecken: Pin 1 (eckiges Lötauge) zeigt zum Kartenleser, der SD-Karten-Schlitz zur Seite mit „SD Card“.',
        fremdStrom ? 'SD-Karte rein. Kein USB-Kabel im Nano, solange der Strom über das Extra kommt.' : 'SD-Karte rein, USB-Kabel mit Netzteil oder Powerbank in den Nano (graues Kabel im Bild). Fertig.',
        'Am Computer reicht der Strom bei großer Lautstärke oft nicht. Besser ein Handy-Netzteil mit 5 Volt.',
      ],
      hinweis: 'Am Computer reicht der Strom oft nicht: besser ein Handy-Netzteil mit 5 Volt.',
      ort: 'Classic v1.7 · Nano und MP3-Player',
    },
  ];
  const n = xs.length;
  return fertig(z, w, schritte, {
    kopf: `Classic v1.7 · ${nanoName} · MP3-Player · ${w.tasten} Tasten${n ? ` · ${n} ${n === 1 ? 'Extra' : 'Extras'}` : ''}`,
    unter: 'Pins aus der Firmware TNG 3.3.3 · Platine vergrößert',
    xs,
  });
}

/** The lines of the sound step (loetplan.ts tonText, kept word for word). */
function tonTextVon(kh: LoetplanWahl['kh']): string[] {
  if (kh === 'buchse')
    return [
      '4 Kabel von der Audio-Leiste zur Buchse: GND an 1, R an 4, L an 3, + an 5.',
      'Pin 7 der Buchse an den Lautsprecher, das andere Lautsprecherkabel an −.',
      'Die Nummern gelten für die Buchse FC68129. Andere Buchsen sind anders nummeriert. Vorher durchpiepen: Ohne Stecker hat 5 mit 7 Durchgang, mit Stecker nicht. 5 und 7 dürfen nie Durchgang zu 1, 3 oder 4 haben.',
      'Zu laut im Kopfhörer? Je einen Widerstand 470 Ω bis 1 kΩ in die Kabel L und R löten.',
      '5V ganz außen bleibt frei.',
    ];
  return kh === 'platine'
    ? [
        'Kopfhörerplatine mit 5 Kabeln an die Audio-Leiste: GND, R, L, +, − (der Reihe nach, 1:1).',
        'Der Lautsprecher kommt an „Speaker“ der Kopfhörerplatine, nicht an die Hauptplatine. Sonst schaltet er beim Einstecken nicht ab.',
        '5V ganz außen bleibt frei.',
        'Die Buchse gehört auf die Seite mit dem Logo der Kopfhörerplatine.',
      ]
    : ['Lautsprecher an + und − der Audio-Leiste.', 'Nie an GND: Das kann den Verstärker im MP3-Player zerstören.'];
}

const SCHRITT_TITEL: Partial<Record<ExtraId, string>> = {
  pololu: 'Pololu-Schalter',
  lsaus: 'Lautsprecher stumm',
  wecker: ALARM_TEXT.label,
  hperkennung: 'Kopfhörer erkennen',
};

/** The step of an extra: its one line for the list from the design, its text from loetplanVerdrahtung.ts. */
function extraSchritt(x: ExtraPlan, w: LoetplanWahl, platine: 'classic' | 'aio' | 'aioplus'): Omit<BildSchritt, 'nr' | 'bereich' | 'kern'> {
  const plus = platine === 'aioplus';
  const aio = platine === 'aio';
  const every = w.nano === 'every';
  const KURZ: Partial<Record<ExtraId, string>> = {
    drehgeber: aio
      ? 'CLK an V− (A3), DT an V+ (A4), + an 3V3 der Leiste „Diverse“, GND am Button-Adapter. Nur mit 3 Tasten'
      : plus
        ? 'CLK an PF2, DT an PF3, + an 3V3 und GND derselben Stiftleiste. Die Firmware dafür selbst bauen'
        : 'CLK an A3, DT an A4, + an 5V oben, GND daneben. SW bleibt frei',
    poti: aio ? 'Mitte an V− (A3), Enden an 3V3 und GND der Leiste „Diverse“. Nur mit 3 Tasten' : plus ? 'Mitte an PF4, Enden an 3V3 und GND derselben Stiftleiste. Die Firmware dafür selbst bauen' : `Mitte an A3, Enden an ${every ? '3V3' : '5V'} und GND`,
    ring: aio
      ? 'D5 über 470 Ω an DIN, 5V und GND von „Diverse“, Elko dazwischen. Firmware fehlt (zu wenig Speicher)'
      : plus
        ? `PB2 über 470 Ω an DIN, 5V und GND derselben Leiste, Elko dazu. Nicht an WS. ${w.tasten === 5 ? 'Firmware: „5 Tasten mit allen Extras“' : 'Fertige Firmware nur mit 5 Tasten'}`
        : 'D5 über 470 Ω an DIN, 5V und GND, Elko dazwischen',
    ledtasten: 'LED + über 1 kΩ an A5, D6, D5; LED − an GND',
    schalter: w.schalter === 4 ? 'Beleuchteter Schalter, rastend (z. B. Adafruit 1442): Schalter in die Plus-Ader, LED + über 470 Ω dahinter, LED − an Schwarz' : 'Nur die Plus-Ader (meist rot) im USB-Kabel durch den Schalter',
    pololu: 'D7 an OFF, Play/Pause an A, VOUT an 5V, Powerbank an VIN',
    akku: aio ? 'Nur LiFePO4 mit Schutzschaltung, in BATTERY (11), + ist markiert' : plus ? 'In BATTERY, + ist markiert. Welche Akkuart: Anleitung der AiO+ ansehen' : 'Akku, Lademodul, Schalter und Wandler auf 5 V an 5V und GND',
    akkumessung: 'A5 zwischen zwei Widerstände 100 kΩ: einer an GND, einer an Akku +',
    hperkennung: 'D8 an Pin 4, GND an Pin 5 der Buchse SJ-3571N: Ohne Stecker sind 4 und 5 verbunden. Der Lautsprecher über Pin 8 und 7. Nur mit Ton „Lautsprecher“',
    lsaus: 'D6 über 330 Ω an zwei MOSFETs IRLML2502 in der Leitung „−“ zum Lautsprecher. Nur mit Ton „Lautsprecher“',
    wecker: 'A6 mit 100 kΩ an GND. Vorschlag, nicht gebaut: über 10 kΩ an den Relaiskontakt des Weckers, der auch Pololu ON schaltet',
    usbc: 'VBUS an 5V, GND an GND, CC1 und CC2 je 5,1 kΩ an GND',
    dauerled: 'Weiße LED mit 120 Ω zwischen 5V und GND',
  };
  const HINWEIS: Partial<Record<ExtraId, string>> = {
    drehgeber: 'Die Anschlüsse am Modul nach dem Aufdruck verbinden, nicht abzählen.',
    poti: 'Dreht er falsch herum, die beiden äußeren Beine tauschen.',
    ring: 'Elko richtig herum: Minus (Streifen) an GND.',
    ledtasten: 'Leuchtet eine LED nicht, sind + und − vertauscht.',
    schalter: 'Vorher messen, welche Ader +5 V hat (meist Rot). Die anderen bleiben ganz.',
    pololu: 'Beim Testen kein USB-Kabel im Nano.',
    akku: 'Den Wandler vorher mit dem Messgerät auf 5,0–5,2 V einstellen.',
    akkumessung: 'An die Zelle, nicht hinter den Wandler.',
    hperkennung: 'Pin 4 und Pin 6 liegen spiegelbildlich um Pin 5: Vor dem Löten muss Pin 4 gegen Pin 5 ohne Stecker piepen. Pin 6 liegt erst mit Stecker an GND.',
    lsaus: 'Nicht zusammen mit LED-Tasten: beide brauchen D6.',
    wecker: 'Die Box schaut nur beim Einschalten auf A6: Der Kontakt muss mindestens 10 Sekunden zu sein. Nur mit Pololu-Schalter.',
    usbc: 'Ohne die Widerstände an CC liefern viele USB-C-Netzteile keinen Strom.',
    dauerled: 'Nur weiß oder blau: rote und gelbe LEDs bekommen zu viel Strom.',
  };
  return {
    key: x.id,
    titel: SCHRITT_TITEL[x.id] ?? CHIP_NAMEN[x.id],
    kurz: KURZ[x.id] ?? x.kurz,
    text: x.text,
    ...(HINWEIS[x.id] ? { hinweis: HINWEIS[x.id] } : {}),
    ...(x.warnung ? { achtung: x.warnung } : {}),
    ort: platine === 'classic' ? `Classic v1.7 · Extra` : `${platine === 'aio' ? 'AiO' : 'AiO+'} · Extra`,
    extra: x.id,
  };
}

/* ------------------------------------------------------------------ AiO and AiO+ */

/*
 * Both boards in their true size, seen from above as in the makers' 2D drawings
 * (Leiterkartenpiraten ALLinONE_001S_20201129 and ALLinONE_Plus_20220704; pins
 * measured from them to 0.1 mm, print read on the product photos:
 * belege-pruefung/platinen-aio.json), ×8.6 px per mm like the Classic.
 * Millimetres from the top left corner of the board.
 */
const AX = 330;
const AY = 200;
const AQ = (u: number, v: number): Pkt => [+(AX + u * S).toFixed(1), +(AY + v * S).toFixed(1)];
const RQ = (u0: number, v0: number, u1: number, v1: number): Rect => {
  const [x0, y0] = AQ(u0, v0);
  const [x1, y1] = AQ(u1, v1);
  return { x0, y0, x1, y1 };
};
/** The two rows at the top edge, 2.54 mm apart: audio (6 pins) and the extension row (8, „Diverse“ on the AiO). */
const audioX = (i: number) => 20.15 + i * R;
const leisteX = (i: number) => 37.87 + i * R;
const LEISTE_AIO = ['GND', 'A7', 'A6', 'D5', 'RX', 'TX', '3V3', '5V'];
const LEISTE_PLUS = ['GND', 'PA3/SCL', 'PA2/SDA', 'PB2', 'RX1', 'TX1', '3V3', '5V'];
const AUDIO_PLUS = ['OUR', 'GND', 'OUL', 'INR', 'GND', 'INL'];
const NFC_PINS = ['(SS)SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', '3V3'];
const TASTEN_PLUS = ['WS', '5V', 'GND', '3V3', 'V+', 'FB', 'PBN', 'PBP', 'BB', 'V−'];
/** The OPT row of the AiO+ (2×6 pins at the right edge), each column from the top. */
const OPT_L = ['GND', 'GND', 'PF5', 'PF3', 'PF1', 'PE3'];
const OPT_R = ['3V3', '3V3', 'GND', 'PF4', 'PF2', 'PF0'];
const optY = (i: number) => 21.31 + i * 2.546;
/** Print on the board. */
const SILK = '#e9e4da';

function aioBild(w: LoetplanWahl, plus: boolean): Bild {
  const platine = plus ? 'aioplus' : 'aio';
  const z = new Zeichnung(platine);
  const xs = gewaehlt(w);
  const has = (id: ExtraId) => xs.some((x) => x.id === id);
  const name = plus ? 'AiO+' : 'AiO';
  const fl = (u0: number, v0: number, u1: number, v1: number, fill: string, o: { stroke?: string; sw?: number; rx?: number } = {}) => {
    const r = RQ(u0, v0, u1, v1);
    return `<rect x="${n1(r.x0)}" y="${n1(r.y0)}" width="${n1(r.x1 - r.x0)}" height="${n1(r.y1 - r.y0)}" rx="${n1((o.rx ?? 0.4) * S)}" fill="${fill}" stroke="${o.stroke ?? INK}" stroke-width="${o.sw ?? 1.6}"/>`;
  };
  const tq = (u: number, v: number, s: string, o: TextOpt = {}) => {
    const [x, y] = AQ(u, v);
    return z.t(x, y, s, { fs: 9, fill: SILK, ...o });
  };
  /** A name under (or over) a pin, standing upright like the print on the board. */
  const hoch = (u: number, v: number, s: string, unter = true) => {
    const [x, y] = AQ(u, v);
    return z.t(x + 3.2, y, s, { fs: 9, fill: SILK, rot: -90, a: unter ? 'end' : 'start' });
  };
  /** A pin of a white plug socket. */
  const stift = (u: number, v: number, g = 4.4) => {
    const [x, y] = AQ(u, v);
    return `<rect x="${n1(x - g / 2)}" y="${n1(y - g / 2)}" width="${g}" height="${g}" fill="#4a4540"/>`;
  };
  const steckplatz = (u0: number, v0: number, u1: number, v1: number) => fl(u0, v0, u1, v1, '#f2efe8', { sw: 1.6, rx: 0.3 });
  const leiste = (u0: number, v0: number, u1: number, v1: number) => fl(u0, v0, u1, v1, '#111', { stroke: '#6d665e', sw: 1.4, rx: 0.2 });
  const loch = (u: number, v: number, d: number) => {
    const [x, y] = AQ(u, v);
    return `<circle cx="${x}" cy="${y}" r="${n1((d / 2) * S)}" fill="#f6f1e8" stroke="${BLEI}" stroke-width="2"/>`;
  };
  const klein = (u: number, v: number) => {
    const [x, y] = AQ(u, v);
    return `<circle cx="${x}" cy="${y}" r="${n1(0.75 * S)}" fill="#e2c675" stroke="${INK}" stroke-width="1.2"/><circle cx="${x}" cy="${y}" r="1.8" fill="${INK}"/>`;
  };

  // --- the board
  const brett = RQ(0, 0, 70, 80);
  z.platz({ x0: brett.x0 - 30, y0: brett.y0 - 4, x1: brett.x1 + 5, y1: brett.y1 + 6 });
  let b = `<rect x="${brett.x0 + 5}" y="${brett.y0 + 6}" width="${n1(brett.x1 - brett.x0)}" height="${n1(brett.y1 - brett.y0)}" rx="8" fill="rgb(31 26 22 / 0.2)"/><rect x="${brett.x0}" y="${brett.y0}" width="${n1(brett.x1 - brett.x0)}" height="${n1(brett.y1 - brett.y0)}" rx="8" fill="#1d1d1f" stroke="${INK}" stroke-width="3"/>`;
  for (const [u, v] of [
    [6, 5],
    [64, 5],
    [6, 75],
    [64, 75],
  ])
    b += loch(u, v, 3.1);
  if (plus) b += loch(20.65, 23.3, 2.5);
  // The left edge: SD card, headphones, reset, charge light, USB switch, USB-C.
  b += fl(0.5, 10.6, 15, 26.4, '#b9bcc2', { sw: 1.8, rx: 0.8 }) + fl(1.6, 11.8, 13.8, 25.2, '#a7abb2', { stroke: 'none' }) + tq(7.6, 19.4, 'SD-Karte', { fs: 11, fw: 800, fill: INK });
  const jr = plus ? 12 : 18.6;
  b += fl(plus ? -3 : -2, 31.4, 1.2, 38.9, '#3a3a3d', { rx: 0.3 }) + fl(1, 29, jr, 41.3, '#2b2b2e') + tq((1 + jr) / 2, 35.6, 'Kopfhörer', { fs: 10.5, fw: 800, fill: '#fff' });
  b += fl(4.4, 45.3, 6.6, 47.5, '#d8d3c9', { sw: 1.2, rx: 0.3 }) + tq(1.2, 44.5, plus ? 'RESET' : 'SW1', { a: 'start' });
  b += fl(2.8, 52.9, 4.2, 54.1, '#f0b54a', { sw: 1, rx: 0.2 }) + (plus ? tq(1.2, 52.2, 'CHARGE', { a: 'start' }) : '');
  if (plus) b += leiste(7.7, 49.9, 10.4, 55) + klein(9.03, 51.24) + klein(9.03, 53.8) + tq(9.05, 57.0, 'USB') + tq(9.05, 58.3, 'SWITCH');
  else b += klein(9, 50.2) + klein(9, 52.7) + tq(10.4, 52.4, 'USB_SW', { a: 'start' });
  b += fl(-1.2, 59.1, 6.6, 68.4, '#b9bcc2', { sw: 2, rx: 1.2 }) + fl(0.3, 61.7, 5.1, 65.8, '#55524d', { stroke: 'none', rx: 1.5 }) + tq(8.2, 64.4, 'USB-C', { a: 'start', fs: 10.5, fw: 800, fill: '#fff' });
  z.platz(RQ(-1.2, 59.1, 13, 68.4), 'strom');
  // The rows at the top edge: audio, and the extension row the extras of the AiO+ and the ring of the AiO use.
  b += leiste(18.6, 1.8, 34.4, 4.4) + leiste(36.3, 1.8, 57.3, 4.4);
  for (let i = 0; i < 6; i++) {
    const [x, y] = AQ(audioX(i), 3.1);
    b += z.auge(x, y) + (plus ? hoch(audioX(i), 5.3, AUDIO_PLUS[i]) : '');
  }
  const LEISTE = plus ? LEISTE_PLUS : LEISTE_AIO;
  LEISTE.forEach((t, i) => {
    const [x, y] = AQ(leisteX(i), 3.1);
    b += z.auge(x, y) + hoch(leisteX(i), 5.3, t);
    z.anker[`${plus ? 'erw' : 'div'}:${t}`] = { p: [x, y], label: t, ...((plus ? /^P[A-F]\d$/ : /^[AD]\d$/).test(t) ? { pin: t } : {}) };
  });
  b += tq(26.5, 11.8, 'Audio', { fs: 10, fill: '#9a958d' }) + tq(46.8, 11.8, plus ? 'Erweiterung' : 'Diverse', { fs: 10, fill: '#9a958d' });
  // The speaker socket at the right edge, the card reader's socket in the middle, the buttons' socket bottom right.
  b += steckplatz(62.9, 10, 68.9, 17.4) + stift(65.2, 12.4, 5.2) + stift(65.2, 14.9, 5.2) + tq(65.9, 19.0, plus ? '4/8 OHM' : 'SPEAKER');
  z.platz(RQ(62.9, 10, 68.9, 19), 'ton');
  b += steckplatz(35.5, 24.9, 47.3, 28.3) + tq(41.4, 24.0, 'NFC');
  NFC_PINS.forEach((t, i) => (b += stift(36.97 + i * 1.248, 26.75, 3.6) + hoch(36.97 + i * 1.248, 29.3, t)));
  z.platz(RQ(35.5, 23, 47.3, 34), 'rfid');
  b += steckplatz(65, 50.6, 68.4, 65.2);
  for (let i = 0; i < 10; i++) {
    const v = 52.15 + i * 1.246;
    b += stift(66.39, v, 3.6);
    if (plus) b += tq(64.5, v + 0.37, TASTEN_PLUS[i], { a: 'end' });
  }
  if (!plus) b += tq(64.4, 58.3, 'Tasten', { a: 'end', fs: 10 });
  z.platz(RQ(61, 50.6, 68.4, 65.2), 'tasten');
  // Battery plug at the bottom edge, + on its right.
  const bp = plus ? [22.0, 24.0] : [25.68, 27.67];
  const bh = plus ? [20.0, 26.0] : [23.7, 29.7];
  const wc = plus ? [16.15, 18.15] : [15.75, 17.75];
  b += steckplatz(bh[0], 73.3, bh[1], 77.9) + stift(bp[0], 75.1, 5.2) + stift(bp[1], 75.1, 5.2) + tq(bh[1] + 0.5, 76.4, plus ? 'BATTERY +' : '+', { a: 'start' });
  b += klein(wc[0], 75.05) + klein(wc[1], 75.05) + tq((wc[0] + wc[1]) / 2, 78.2, 'WCI');
  b += tq(1.4, 78.8, plus ? 'VERSION: 2.0' : 'Version: 1.0', { a: 'start', fs: 9.5 }) + tq(68.6, 78.8, `PARTNUMBER: ${plus ? 'TU_ALLinONE_PLUS' : 'TU_ALLinONE_001S'}`, { a: 'end', fs: 9.5 });
  b += tq(27, 60.3, 'MP3-Player, Verstärker und', { fs: 11, fw: 600, fill: '#9a958d' }) + tq(27, 62.0, 'Kopfhörerbuchse sind schon drauf', { fs: 11, fw: 600, fill: '#9a958d' });
  if (plus) {
    b += leiste(61.2, 20, 66.2, 35.3);
    OPT_L.forEach((t, i) => {
      const [x, y] = AQ(62.43, optY(i));
      b += z.auge(x, y) + z.t(x - 9, y + 3.5, t, { fs: 9.5, a: 'end', fill: SILK });
      z.anker[`opt:L${i}`] = { p: [x, y], label: t, ...(/^P[A-F]\d$/.test(t) ? { pin: t } : {}) };
    });
    OPT_R.forEach((t, i) => {
      const [x, y] = AQ(64.95, optY(i));
      b += z.auge(x, y) + z.t(x + 9, y + 3.5, t, { fs: 9.5, a: 'start', fill: SILK });
      z.anker[`opt:R${i}`] = { p: [x, y], label: t, ...(/^P[A-F]\d$/.test(t) ? { pin: t } : {}) };
    });
    b += leiste(53.4, 27.3, 55.4, 34.9) + tq(54.4, 26.3, 'ISP');
    ['GND', '3V3', 'UPDI'].forEach((t, i) => {
      const [x, y] = AQ(54.4, 28.55 + i * 2.55);
      b += z.auge(x, y) + z.t(x - 9, y + 3.5, t, { fs: 9, a: 'end', fill: SILK });
    });
    const [cx, cy] = AQ(46.4, 40.6);
    const h = 3.5 * S;
    b += `<rect x="${n1(cx - h)}" y="${n1(cy - h)}" width="${n1(2 * h)}" height="${n1(2 * h)}" rx="2" fill="#2a2a2c" stroke="#6d665e" stroke-width="1.4" transform="rotate(45 ${n1(cx)} ${n1(cy)})"/>`;
    b += steckplatz(52.3, 48.6, 60.3, 52) + tq(51.7, 50.0, 'Rotary', { a: 'end' }) + tq(51.7, 51.4, 'Encoder', { a: 'end' });
    ['PE1/CLK', 'PE2/DT', 'PE0/SW', '3V3', 'GND'].forEach((t, i) => (b += stift(53.75 + i * 1.257, 50.51, 3.6) + hoch(53.75 + i * 1.257, 48.1, t, false)));
    b += leiste(50.4, 53.6, 60.4, 56.1) + tq(49.9, 55.6, 'I2CMUX', { a: 'end' });
    ['GND', '3V3', 'SCL', 'SDA'].forEach((t, i) => {
      const [x, y] = AQ(51.56 + i * 2.546, 54.83);
      b += z.auge(x, y) + hoch(51.56 + i * 2.546, 56.6, t);
    });
    const [sx, sy] = AQ(55, 62.7);
    b += fl(53.5, 61.2, 56.5, 64.2, '#d8d3c9', { sw: 1.2, rx: 0.3 }) + `<circle cx="${sx}" cy="${sy}" r="${n1(0.8 * S)}" fill="#4a4540"/>` + tq(55, 66.0, 'POWER ON');
    b += fl(65.9, 70.1, 67.3, 71.1, '#e85d4a', { sw: 1, rx: 0.2 }) + tq(66.6, 73.2, 'POWER');
  } else {
    b += leiste(58.9, 22.7, 64, 35.3) + tq(61.4, 21.9, 'ISP');
    ['SWC', 'RST', 'SWD', '3V3', 'NC'].forEach((t, i) => {
      const [x, y] = AQ(60.15, 23.94 + i * 2.535);
      b += z.auge(x, y) + z.t(x - 9, y + 3.5, t, { fs: 9, a: 'end', fill: SILK });
    });
    ['GND', '3V3', 'NC', 'NC', 'GND'].forEach((t, i) => {
      const [x, y] = AQ(62.69, 23.94 + i * 2.535);
      b += z.auge(x, y) + z.t(x + 9, y + 3.5, t, { fs: 9, a: 'start', fill: SILK });
    });
  }
  z.teile.push(b);

  // --- card reader: header strip, plugged onto the NFC adapter, its cable into the socket NFC
  const nx = 48;
  const ny = 226;
  z.teile.push(z.kasten(nx - 8, ny + 10, 230, 104, '#2a63b8', 'Kartenleser RC522', { nameY: ny + 38, schritt: 'rfid' }));
  z.teile.push(z.kasten(nx + 20, ny + 118, 176, 44, '#3f8a54', 'NFC-Adapter', { nameY: ny + 146, fs: 13.5, schritt: 'rfid' }));
  let pins = '';
  ['SDA', 'SCK', 'MOSI', 'MISO', 'IRQ', 'GND', 'RST', '3.3V'].forEach((t, i) => {
    const x = nx + 24 + i * 24;
    pins += z.auge(x, ny + 104) + z.t(x, ny + 96, t, { fs: 9, fill: '#fff', rot: -50 });
  });
  z.ueber.push(`${pins}<path d="M${nx + 206} ${ny + 96} q14 8 0 24" fill="none" stroke="${INK}" stroke-width="2.4" marker-end="url(#lp-pfeil)"/>${z.t(nx + 224, ny + 112, 'aufstecken', { fs: 11.5, fw: 800, a: 'start', hal: true })}`);
  z.platz({ x0: nx + 200, y0: ny + 96, x1: AX - 4, y1: ny + 124 }, 'rfid');
  const nfcY = AQ(0, 27.75)[1];
  z.w([[nx + 196, ny + 140], [AX - 30, ny + 140], [AX - 30, nfcY], AQ(35.5, 27.75)], C.usb, 'rfid', [plus ? 'ap-nfc-kabel' : 'aio-nfc-kabel', 'aio-aufstecken'], { von: 'NFC-Adapter', nach: 'Buchse NFC (Kabel liegt bei)', dick: true });

  // --- power
  const usbY = AQ(0, 63.75)[1];
  z.teile.push(z.kasten(40, usbY - 31, 160, 62, '#4a4a4a', 'USB-Netzteil', { sub: '5 V, 2–3 A', nameY: usbY - 5, schritt: 'strom' }));
  z.w([[200, usbY], AQ(-1.2, 63.75)], C.usb, 'strom', [plus ? 'ap-usb' : 'aio-usb'], { von: 'USB-Netzteil', nach: 'USB-C', dick: true });

  // --- speaker
  const lsx = 1050;
  const lsy = 296;
  z.teile.push(z.lautsprecher(lsx, lsy, 40, 'ton'));
  z.w([AQ(65.2, 12.4), [lsx - 40, lsy - 9]], C.plus, 'ton', [plus ? 'ap-lautsprecher' : 'aio-lautsprecher'], { von: plus ? '4/8 OHM' : 'SPEAKER', nach: 'Lautsprecher, ein Kabel (liegt bei)' });
  z.w([AQ(65.2, 14.9), [lsx - 40, lsy + 9]], C.minus, 'ton', [plus ? 'ap-lautsprecher' : 'aio-lautsprecher'], { von: plus ? '4/8 OHM' : 'SPEAKER', nach: 'Lautsprecher, anderes Kabel' });

  // --- button adapter under the board, the buttons under it
  const gab = 70;
  const aw = 30 + 4 * gab + 22 + 30;
  const ax = 940 - aw;
  const ay = 930;
  const ah = plus ? 104 : 92;
  const gruppen: [string, string][] = [
    ['V−', 'A3'],
    ['<', 'A1'],
    ['PBP', 'A0'],
    ['>', 'A2'],
    ['V+', 'A4'],
  ];
  z.teile.push(z.kasten(ax, ay, aw, ah, '#3f8a54', '', { schritt: 'tasten' }));
  z.teile.push(z.t(ax + 4, ay - 10, 'Button-Adapter', { fs: 13.5, fw: 800, a: 'start' }));
  const padY = ay + ah - 16;
  const gx = (i: number) => ax + 30 + i * gab;
  gruppen.forEach(([s, pin], i) => {
    const g = s === 'PBP' ? 'PBN' : 'GND';
    z.ueber.push(z.auge(gx(i), padY, s, 'o', { fs: 11 }) + z.auge(gx(i) + 22, padY, g, 'o', { fs: 10 }));
    z.anker[`ba:${s}`] = { p: [gx(i), padY], label: s, pin };
    z.anker[`ba:${s}g`] = { p: [gx(i) + 22, padY], label: g };
  });
  if (plus)
    ['3,3V', 'GND', '5V', 'WS'].forEach((t, i) => {
      const x = ax + 40 + i * 60;
      z.ueber.push(z.auge(x, ay + 16, t, 'u', { fs: 10 }));
      z.anker[`ba:L${t}`] = { p: [x, ay + 16], label: t };
    });
  z.w([AQ(68.4, 57.9), [952, AQ(0, 57.9)[1]], [952, ay + ah / 2], [ax + aw, ay + ah / 2]], C.usb, 'tasten', [plus ? 'ap-button-kabel' : 'aio-button-kabel'], { von: 'Button-Adapter', nach: 'Buchse Tasten (Kabel liegt bei)', dick: true });
  const sig: BelegId = plus ? 'ap-taster' : 'aio-taster-signal';
  const playB: BelegId = plus ? 'ap-taster-play' : 'aio-taster-play';
  const gndB: BelegId = plus ? 'ap-taster' : 'aio-taster-gnd';
  const tf: Record<string, [string, string, TngFunktion, BelegId]> = {
    '<': [C.zur, 'Zurück', 'down3', sig],
    PBP: [C.play, 'Play/Pause', 'pause', playB],
    '>': [C.vor, 'Vor', 'up3', sig],
    'V−': [C.leis, 'Leiser', 'five5', sig],
    'V+': [C.laut, 'Lauter', 'four5', sig],
  };
  const reihe = w.tasten === 5 ? ['V−', '<', 'PBP', '>', 'V+'] : ['<', 'PBP', '>'];
  const ty = ay + ah + 56;
  reihe.forEach((s) => {
    const [farbe, tname, fn, beleg] = tf[s];
    const i = gruppen.findIndex((g) => g[0] === s);
    const pin = gruppen[i][1];
    const x = gx(i);
    const cx = x + 11;
    z.teile.push(z.taste(cx, ty, farbe, '', 'tasten', 22));
    z.teile.push(z.t(cx, ty + 44, tname, { fs: 13, fw: 800 }));
    z.platz({ x0: cx - 40, y0: ty + 30, x1: cx + 40, y1: ty + 48 }, 'tasten');
    z.anker[`taste${s}:a`] = { p: [x, ty - 25], label: tname };
    z.anker[`taste${s}:b`] = { p: [x + 22, ty - 25], label: tname };
    z.w([[x, padY], [x, ty - 25]], farbe, 'tasten', [beleg], { von: `${s} (${pin})`, nach: `Taste ${tname}, ein Bein`, a: `ba:${s}`, b: `taste${s}:a`, tng: z.tng(fn === 'down3' && w.tasten === 5 ? 'down5' : fn === 'up3' && w.tasten === 5 ? 'up5' : fn, pin) });
    z.w([[x + 22, padY], [x + 22, ty - 25]], s === 'PBP' ? C.pbn : C.gnd, 'tasten', s === 'PBP' ? [playB] : [gndB], { von: s === 'PBP' ? 'PBN' : 'GND', nach: s === 'PBP' ? 'Taste Play/Pause, anderes Bein (nicht an GND)' : 'das andere Bein jeder Taste', a: `ba:${s}g`, b: `taste${s}:b`, marke: [x + 22, padY + 22] });
  });

  /* ---------------- extras ---------------- */
  const knopf = (id: 'drehgeber' | 'poti') => {
    const dreh = id === 'drehgeber';
    // The AiO+: beside the OPT row it uses. The AiO: beside the V+ group of the Button-Adapter.
    const kx = plus ? 1000 : 960;
    const ky = plus ? 520 : ty + 12;
    z.teile.push(z.kasten(kx, ky, 128, 60, dreh ? '#2d6a3e' : '#2f4f7f', dreh ? 'Drehregler' : 'Poti 10 kΩ', { nameY: ky + 44, fs: 14, schritt: id }));
    const namen = dreh ? ['CLK', 'DT', 'SW', '+', 'GND'] : ['Ende', 'Mitte', 'Ende'];
    const pinx = (i: number) => (dreh ? kx + 16 + i * 24 : kx + 24 + i * 40);
    namen.forEach((t, i) => {
      z.ueber.push(z.auge(pinx(i), ky, t, 'u', { schrift: '#fff', fs: 10 }));
      z.anker[`kn:${i}`] = { p: [pinx(i), ky], label: t };
    });
    if (plus) {
      z.platz(RQ(59, 20, 70, 35.3), id);
      /** From a pin of the OPT row straight down between two rows, then out to the right and down to the knob. */
      const aus = (seite: 'L' | 'R', i: number, k: number): Pkt[] => {
        const u = seite === 'L' ? 62.43 : 64.95;
        const [, lane] = AQ(0, optY(i) + 1.273);
        return [AQ(u, optY(i)), [AQ(u, 0)[0], lane], [pinx(k), lane], [pinx(k), ky]];
      };
      const strom: BelegId[] = ['ap-foto-leisten'];
      if (dreh) {
        z.w(aus('R', 4, 0), C.clk, id, ['ap-enc-pf', 'ap-foto-leisten'], { von: 'PF2', nach: 'Drehregler CLK', a: 'opt:R4', b: 'kn:0', tng: z.tng('encClk', 'PF2') });
        z.w(aus('L', 3, 1), C.dt, id, ['ap-enc-pf', 'ap-foto-leisten'], { von: 'PF3', nach: 'Drehregler DT', a: 'opt:L3', b: 'kn:1', tng: z.tng('encDt', 'PF3') });
        z.w(aus('R', 1, 3), C.v33, id, strom, { von: '3V3 der OPT-Leiste', nach: 'Drehregler +', a: 'opt:R1', b: 'kn:3' });
        z.w(aus('L', 0, 4), C.gnd, id, strom, { von: 'GND der OPT-Leiste', nach: 'Drehregler GND', a: 'opt:L0', b: 'kn:4' });
        z.frei.push({ schritt: id, text: 'Drehregler SW bleibt frei', belege: ['ap-enc-pf'] });
      } else {
        z.w(aus('R', 3, 1), C.sda, id, ['ap-poti-pf4', 'ap-foto-leisten'], { von: 'PF4', nach: 'Poti, Mitte', a: 'opt:R3', b: 'kn:1', tng: z.tng('poti', 'PF4') });
        z.w(aus('R', 1, 0), C.v33, id, strom, { von: '3V3 der OPT-Leiste', nach: 'Poti, ein äußeres Bein', a: 'opt:R1', b: 'kn:0' });
        z.w(aus('L', 0, 2), C.gnd, id, strom, { von: 'GND der OPT-Leiste', nach: 'Poti, anderes äußeres Bein', a: 'opt:L0', b: 'kn:2' });
      }
      z.teile.push(z.firmwareFehlt(kx - 4, ky + 72, id, 'Firmware: selbst bauen'));
      return;
    }
    z.platz(RQ(36, 0, 58, 6), id);
    const iPlus = dreh ? 3 : 2;
    const iGnd = dreh ? 4 : 0;
    const iSig = dreh ? 0 : 1;
    const [vmx, vmy] = z.at('ba:V−');
    const [vpx, vpy] = z.at('ba:V+');
    const [vgx, vgy] = z.at('ba:V+g');
    // A3 goes round the knob and under the buttons to V−, whose place stays free with 3 buttons.
    z.w([[pinx(iSig), ky], [pinx(iSig), ky - 10], [kx - 14, ky - 10], [kx - 14, ty + 92], [vmx, ty + 92], [vmx, vmy]], dreh ? C.clk : C.sda, id, ['aio-v-a3-a4'], { von: 'V− (A3)', nach: dreh ? 'Drehregler CLK' : 'Poti, Mitte', a: 'ba:V−', b: `kn:${iSig}`, tng: z.tng(dreh ? 'encClk' : 'poti', 'A3') });
    if (dreh) z.w([[pinx(1), ky], [pinx(1), ky - 28], [vpx, ky - 28], [vpx, vpy]], C.dt, id, ['aio-v-a3-a4'], { von: 'V+ (A4)', nach: 'Drehregler DT', a: 'ba:V+', b: 'kn:1', tng: z.tng('encDt', 'A4') });
    z.w([[pinx(iGnd), ky], [pinx(iGnd), ky - 50], [vgx, ky - 50], [vgx, vgy]], C.gnd, id, dreh ? ['aio-taster-gnd'] : ['aio-taster-gnd', 'aio-poti-enden'], { von: 'GND', nach: dreh ? 'Drehregler GND' : 'Poti, ein äußeres Bein', a: 'ba:V+g', b: `kn:${iGnd}` });
    // + to 3V3 of „Diverse“ at the top: up beside the board, over the board between the speaker socket and the ISP row, in between the names of the pins.
    const [d3x, d3y] = z.at('div:3V3');
    const gasse = AQ(leisteX(6) + R / 2, 20.2);
    z.w([[pinx(iPlus), ky], [pinx(iPlus), ky - 10], [1110, ky - 10], [1110, gasse[1]], gasse, [gasse[0], AQ(0, 4.6)[1]], [d3x, d3y]], C.v33, id, dreh ? ['aio-diverse-3v3'] : ['aio-diverse-3v3', 'aio-poti-enden'], { von: '3V3 (Diverse)', nach: dreh ? 'Drehregler +' : 'Poti, anderes äußeres Bein', a: 'div:3V3', b: `kn:${iPlus}` });
    if (dreh) z.frei.push({ schritt: id, text: 'Drehregler SW bleibt frei (TNG nutzt ihn an der AiO nicht)', belege: ['aio-v-a3-a4'] });
  };
  if (has('drehgeber')) knopf('drehgeber');
  if (has('poti')) knopf('poti');
  if (has('ring')) {
    // Above the board, right: the three wires come from the extension row („Diverse“ on the AiO).
    const rx = 1060;
    const ry = 136;
    z.teile.push(z.ring(rx, ry, 50, 'ring'));
    const pinY = ry - 64;
    z.ueber.push(z.stifte(rx - 20, pinY, ['DIN', '5V', 'GND'], 'ring', 20, 'ring'));
    z.platz(RQ(36, 0, 58, 10), 'ring');
    const k = plus ? 'erw' : 'div';
    const daten = plus ? 'PB2' : 'D5';
    const [dx, dy] = z.at(`${k}:${daten}`);
    const [vx, vy] = z.at(`${k}:5V`);
    const [gx0, gy0] = z.at(`${k}:GND`);
    const leisteB: BelegId[] = plus ? ['ap-foto-leisten', 'ap-5v-strom'] : ['aio-neo-d5'];
    const wo = plus ? 'Erweiterungsleiste' : 'Diverse';
    z.teile.push(z.widerstand(dx, 120, 44, '470 Ω', 'ring', true));
    z.w([[dx, dy], [dx, 164]], C.din, 'ring', [plus ? 'ap-ring-din' : 'aio-neo-d5'], { von: daten, nach: 'Widerstand 470 Ω', a: `${k}:${daten}`, tng: z.tng('ring', daten) });
    z.w([[dx, 120], [dx, 38], [rx - 20, 38], [rx - 20, pinY]], C.din, 'ring', ['neo-widerstand'], { von: 'Widerstand 470 Ω', nach: 'Leuchtring DIN', b: 'ring:DIN' });
    z.teile.push(z.elko(1140, 60, 'ring', false, true));
    z.w([[vx, vy], [vx, 52], [1140, 52], [1140, 60]], C.v5, 'ring', leisteB, { von: `5V (${wo})`, nach: 'Leuchtring 5V und Elko +', a: `${k}:5V` });
    z.w([[rx, 52], [rx, pinY]], C.v5, 'ring', ['cl-neo-elko'], { von: '5V', nach: 'Leuchtring 5V', b: 'ring:5V' });
    z.w([[gx0, gy0], [gx0, 24], [1162, 24], [1162, 100], [1140, 100], [1140, 90]], C.gnd, 'ring', leisteB, { von: `GND (${wo})`, nach: 'Leuchtring GND und Elko −', a: `${k}:GND` });
    z.w([[rx + 20, 24], [rx + 20, pinY]], C.gnd, 'ring', ['cl-neo-elko'], { von: 'GND', nach: 'Leuchtring GND', b: 'ring:GND' });
    if (plus) {
      const [wsx, wsy] = z.at('ba:LWS');
      z.ueber.push(z.etikett(wsx + 12, wsy - 12, 'WS frei', { fs: 11.5, schritt: 'ring' }));
      z.frei.push({ schritt: 'ring', text: 'WS am Button-Adapter bleibt frei: TNG nutzt PB2', belege: ['ap-ring-din'] });
      if (w.tasten !== 5) z.teile.push(z.firmwareFehlt(rx - 64, ry + 82, 'ring', 'Fertig nur mit 5 Tasten'));
    } else z.teile.push(z.firmwareFehlt(rx - 64, ry + 82, 'ring'));
    // The source of the board's own ring pin, not the Classic's D5 (Prüfrunde 2, bastler 7).
    z.frei.push({ schritt: 'ring', text: 'Leuchtring DOUT (Daten raus) bleibt frei', belege: [plus ? 'ap-ring-din' : 'aio-neo-d5'] });
  }
  if (has('akku')) {
    const beleg: BelegId = plus ? 'ap-akku' : 'aio-akku';
    z.teile.push(z.kasten(380, 940, 140, 70, '#c9b458', 'Akku', { schrift: INK, sub: plus ? 'Art laut Anleitung' : 'LiFePO4, 1 Zelle', nameY: 968, schritt: 'akku' }));
    z.platz(RQ(bh[0], 73.3, bh[1] + 7, 77.9), 'akku');
    const [mx, my] = AQ(bp[0], 75.1);
    const [px, py] = AQ(bp[1], 75.1);
    z.w([[px, py], [px, 918], [490, 918], [490, 940]], C.plus, 'akku', [beleg], { von: 'BATTERY +', nach: 'Akku + (rotes Kabel)' });
    z.w([[mx, my], [mx, 906], [410, 906], [410, 940]], C.minus, 'akku', [beleg], { von: 'BATTERY −', nach: 'Akku −' });
    z.ueber.push(z.t(450, 1032, 'rotes Kabel = +', { fs: 12.5, fw: 800, hal: true }));
  }
  const schritte: Omit<BildSchritt, 'nr' | 'bereich' | 'kern'>[] = [
    {
      key: 'rfid',
      titel: 'Kartenleser',
      kurz: 'Stiftleiste an den Leser löten, auf den NFC-Adapter stecken, Kabel in die weiße Buchse NFC',
      text: [
        'Der Kartenleser wird nicht mit einzelnen Drähten verlötet: Die beiliegende Stiftleiste an den Leser löten und ihn auf den NFC-Adapter stecken.',
        'Die Beschriftung auf dem Adapter ist dieselbe wie auf dem Leser (SDA SCK MOSI MISO IRQ GND RST 3.3V). Passt sie nicht, nach der Beschriftung verbinden, nicht nach der Lage.',
        'Dann das 8-adrige Kabel in die weiße Buchse NFC in der Mitte der Platine.',
      ],
      hinweis: 'Beschriftung von Leser und Adapter vor dem Stecken vergleichen.',
      achtung: 'Den Kartenleser nie an 5 Volt.',
      ort: `${name} · NFC-Adapter`,
    },
    {
      key: 'tasten',
      titel: 'Tasten',
      kurz: 'Zurück an <, Vor an >, je GND daneben. Play/Pause an PBP und PBN',
      text: [
        'Play/Pause kommt an PBP und PBN. Die anderen Tasten an ihr Zeichen und an GND daneben.',
        ...(w.tasten === 3 ? ['Bei 3 Tasten bleiben V+ und V− frei.'] : ['Lauter kommt an V+, Leiser an V−.']),
        'Den Jumper auf dem Button-Adapter nach dem Aufspielen der Firmware abziehen, sonst reagieren die Tasten nicht.',
      ],
      hinweis: 'Das 10-adrige Kabel kommt in die weiße Buchse rechts unten.',
      achtung: 'Play/Pause nie an GND: Sonst lässt sich die Box nicht einschalten.',
      ort: `${name} · Button-Adapter`,
    },
    {
      key: 'ton',
      titel: 'Lautsprecher',
      kurz: `Beiliegendes Kabel in die Buchse oben rechts (${plus ? '„4/8 OHM“' : '„SPEAKER“'}), Enden an den Lautsprecher`,
      text: [`Das beiliegende Kabel in die weiße Buchse oben rechts (${plus ? 'Aufdruck „4/8 OHM“' : 'Aufdruck „SPEAKER“'}), die Enden an den Lautsprecher.`, 'Lautsprecher: 4 bis 8 Ohm.', 'Die Kopfhörerbuchse ist schon eingebaut.'],
      hinweis: 'Lautsprecher mit 4 bis 8 Ohm.',
      ort: `${name} · Lautsprecher-Buchse`,
    },
    ...xs.map((x) => extraSchritt(x, w, platine)),
    {
      key: 'strom',
      titel: 'Strom',
      kurz: 'USB-Netzteil an USB-C. Kein Schnellladegerät',
      text: ['Netzteil: 5 Volt, 2 bis 3 Ampere, kein Schnellladegerät.', `Nur die Firmware für die ${name} aufspielen.`],
      hinweis: 'Kein Schnellladegerät: Es kann die Ladeelektronik beschädigen.',
      ort: `${name} · USB-C`,
    },
  ];
  const n = xs.length;
  return fertig(z, w, schritte, {
    kopf: `${name} · ${w.tasten} Tasten${n ? ` · ${n} ${n === 1 ? 'Extra' : 'Extras'}` : ''}`,
    unter: 'Pins aus der Firmware TNG 3.3.3 · Platine wie das Original, nach der Maßzeichnung',
    xs,
  });
}

/* ------------------------------------------------------------------ putting it together */

function vereinige(rs: Rect[]): Rect {
  return rs.reduce((a, r) => ({ x0: Math.min(a.x0, r.x0), y0: Math.min(a.y0, r.y0), x1: Math.max(a.x1, r.x1), y1: Math.max(a.y1, r.y1) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
}

/** What to check before soldering and what is not proven yet, for the box next to the steps. */
function offenVon(z: Zeichnung, w: LoetplanWahl, xs: ExtraPlan[]): Offen[] {
  const out: Offen[] = [];
  for (const x of xs) {
    if (z.drahte.some((d) => d.schritt === x.id && d.stufe === 'ungeprueft')) {
      const titel: Partial<Record<ExtraId, string>> = {
        wecker: 'Wecker an A6',
        drehgeber: '3,3 V und GND am Button-Adapter',
        poti: '3,3 V und GND am Button-Adapter',
      };
      out.push({
        stufe: 'ungeprueft',
        extra: x.id,
        titel: titel[x.id] ?? CHIP_NAMEN[x.id],
        warum: x.fehlt?.warum ?? 'In keiner geprüften Quelle beschrieben.',
        ...(x.fehlt?.beweis ? { bitte: x.fehlt.beweis } : {}),
      });
    }
  }
  const nach = (schritt: string, titel: string, warum: string, extra?: ExtraId) => {
    if (z.drahte.some((d) => d.schritt === schritt && d.stufe === 'nachsehen')) out.push({ stufe: 'nachsehen', titel, warum, ...(extra ? { extra } : {}) });
  };
  if (w.platine === 'classic') {
    nach('rfid', 'SO und SI am Kartenleser', 'Mit dem Durchgangsprüfer: SO muss zu D12 am Nano piepen, SI zu D11.');
    nach('ton', 'Kopfhörerplatine', 'Die Reihenfolge G, DR, DL, SK, SK steht so im Forum: nach dem Aufdruck auf der Kopfhörerplatine verbinden.');
  } else nach('tasten', 'GND neben den Tasten', 'GND neben den Tasten am Button-Adapter: so im Forum beschrieben, Aufdruck prüfen.');
  for (const x of xs) {
    // What is not proven at all says enough for that extra.
    if (out.some((o) => o.extra === x.id)) continue;
    const t: Partial<Record<ExtraId, string>> = {
      drehgeber: w.platine === 'classic' ? '+ des Drehreglers an 5V: Durchgang vom Punkt 5V zum Pin 5V am Nano prüfen.' : 'GND am Button-Adapter: Aufdruck prüfen.',
      poti: w.platine === 'classic' ? (w.nano === 'every' ? 'Beim Nano Every an 3V3: mit einem linearen Poti (B10K) ist es ab drei Vierteln des Drehwegs ganz laut, mit einem logarithmischen (A10K) erst kurz vor dem Anschlag.' : 'Dreht er falsch herum, die beiden äußeren Beine tauschen.') : 'Die Enden an 3V3 und GND: abgeleitet, nicht ausprobiert.',
      pololu: `VOUT an 5V und die Adern im Kabel: vor dem Löten mit dem Messgerät prüfen.${w.nano === 'every' ? ' Dass Play/Pause die Box einschaltet, ist nur mit dem alten Nano berichtet: Box aus, Taste drücken, sie muss angehen.' : ''}`,
      akkumessung: 'Der Teiler kommt an die Zelle, nicht hinter den Wandler.',
      schalter: 'Meist ist die rote Ader das Plus (rot, schwarz, grün, weiß), vorgeschrieben ist es nicht. Vorher messen: rote Messspitze an die Ader, schwarze an die andere, die Anzeige zeigt +5 V ohne Minus. Nur diese Ader trennen.',
      ring: w.platine === 'classic' ? '5V für den Ring: Durchgang vom Punkt 5V zum Pin 5V am Nano prüfen.' : w.platine === 'aio' ? '5V an der Leiste für den Ring: Aufdruck prüfen.' : 'Was der 5V-Pin für den Ring hergibt, nennt LKP nicht. Mit TNG zieht ein Ring mit 24 LEDs rund 0,2 A. Ring an: 5V gegen GND muss über 4,8 V bleiben.',
      usbc: 'Hat die USB-C-Platine schon zwei winzige Widerstände an CC1/CC2 (Aufdruck 512 oder 5.1k), braucht es keine. Bei einer nackten Buchse je 5,1 kΩ von CC1 und CC2 an GND, sonst liefert das Netzteil keinen Strom.',
      dauerled: 'Ob die LED die Powerbank wach hält, hängt vom Chip darin ab: Viele gehen unter etwa 45 mA nach einer halben Minute aus. Am besten zwei Minuten ohne Musik ausprobieren.',
    };
    const text = t[x.id];
    if (text) nach(x.id, CHIP_NAMEN[x.id], text, x.id);
  }
  return out;
}

function fertig(z: Zeichnung, w: LoetplanWahl, schritte: Omit<BildSchritt, 'nr' | 'bereich' | 'kern'>[], o: { kopf: string; unter: string; xs: ExtraPlan[] }): Bild {
  // Every point of every wire is part of the picture, too.
  const alle = [...z.rects, ...z.drahte.flatMap((d) => d.pts.map(([x, y]) => ({ x0: x - 8, y0: y - 8, x1: x + 8, y1: y + 8 })))];
  const r = vereinige(alle);
  const box = { x0: Math.floor(r.x0 - 14), y0: Math.floor(r.y0 - 14), x1: Math.ceil(r.x1 + 14), y1: Math.ceil(r.y1 + 14) };
  const mitBereich = schritte.map((s, i) => {
    const rs = z.bereiche.get(s.key) ?? [];
    const b = rs.length ? vereinige(rs) : box;
    // An extra's step shows its own parts too, not only the pins: on a phone the part at the far end of a wire
    // (the poti, the USB-C socket) lay outside the view (Prüfrunde 2, bastler 2).
    const ks = [...(z.kerne.get(s.key) ?? []), ...(s.extra && z.kerne.get(s.key)?.length ? (z.teileJe.get(s.key) ?? []) : [])];
    const k = ks.length ? vereinige(ks) : undefined;
    const bereich = { x0: b.x0 - 24, y0: b.y0 - 24, x1: b.x1 + 24, y1: b.y1 + 24 };
    return { ...s, nr: i + 1, bereich, kern: k ? { x0: k.x0 - 12, y0: k.y0 - 12, x1: k.x1 + 12, y1: k.y1 + 12 } : undefined };
  });
  return {
    platine: z.platine,
    kopf: o.kopf,
    unter: o.unter,
    box,
    teile: z.teile.join(''),
    ueber: z.ueber.join('') + z.halos.join(''),
    drahte: z.drahte,
    frei: z.frei,
    schritte: mitBereich,
    offen: offenVon(z, w, o.xs),
    anker: z.anker,
    minSchrift: z.min,
    hindernisse: z.hindernisse,
    extras: o.xs,
  };
}

/** The picture of a choice; null for the Classic without board and the view from below (they keep their old pictures). */
export function bild(w: LoetplanWahl): Bild | null {
  if (w.platine === 'frei' || (w.platine === 'classic' && w.ansicht === 'unten')) return null;
  return w.platine === 'classic' ? classic(w) : aioBild(w, w.platine === 'aioplus');
}

/** The wires of the picture with one step lit: the others fade. */
export function drahtLagen(b: Bild, schritt: string | null): { blass: string; kraeftig: string } {
  let blass = '';
  let kraeftig = '';
  for (const d of b.drahte) {
    if (schritt && d.schritt !== schritt) blass += drahtSvg(d);
    else kraeftig += drahtSvg(d);
  }
  return { blass, kraeftig };
}

/** One row of the wire list of a step: the same colour, start and end only once (three GND legs are one row). */
export interface ListenZeile {
  farbe: string | null;
  von: string;
  nach: string;
  stufe: Stufe;
  belege: BelegId[];
}

export function listeVon(b: Bild, schritt: string): ListenZeile[] {
  const out: ListenZeile[] = [];
  for (const d of b.drahte.filter((x) => x.schritt === schritt)) {
    if (d.ohneZeile) continue;
    const da = out.find((r) => r.farbe === d.farbe && r.von === d.von && r.nach === d.nach);
    if (da) {
      for (const id of d.belege) if (!da.belege.includes(id)) da.belege.push(id);
      da.stufe = stufeVon(da.belege);
      // A wire shared by several parts (GND of each button) comes after the parts' own wires.
      out.splice(out.indexOf(da), 1);
      out.push(da);
    } else out.push({ farbe: d.farbe, von: d.von, nach: d.nach, stufe: d.stufe, belege: [...d.belege] });
  }
  for (const f of b.frei.filter((x) => x.schritt === schritt)) out.push({ farbe: null, von: f.text, nach: '', stufe: stufeVon(f.belege), belege: f.belege });
  return out;
}

/** How many marks of each kind the picture has (the line at the bottom of a phone). */
export function zaehle(b: Bild): { nachsehen: number; offen: number } {
  return { nachsehen: b.drahte.filter((d) => d.stufe === 'nachsehen').length, offen: b.drahte.filter((d) => d.stufe === 'ungeprueft').length };
}

/* ------------------------------------------------------------------ small pictures for the chips */

const MINI: Record<ExtraId, string> = {
  drehgeber: '<circle cx="12" cy="13" r="8" fill="#9a958d"/><path d="M12 5v8" stroke-width="2.6"/>',
  poti: '<rect x="4" y="8" width="16" height="11" rx="2" fill="#5f8fd6"/><path d="M12 3v6" stroke-width="3"/>',
  ring: '<circle cx="12" cy="12" r="8.5" fill="#1f1f1f"/><circle cx="12" cy="12" r="4.5" fill="#fff"/><circle cx="12" cy="3.8" r="1.6" fill="#e5483b" stroke="none"/><circle cx="20" cy="12" r="1.6" fill="#58ad46" stroke="none"/><circle cx="12" cy="20" r="1.6" fill="#3f8fd6" stroke="none"/><circle cx="4" cy="12" r="1.6" fill="#f6c12c" stroke="none"/>',
  ledtasten: '<circle cx="12" cy="12" r="8" fill="#f6c12c"/><path d="M12 1.5v2.5M3 4.5l1.8 1.8M21 4.5l-1.8 1.8" stroke-width="1.8"/>',
  schalter: '<rect x="4" y="6" width="16" height="12" rx="2" fill="#e5483b"/><path d="M9 12h6" stroke-width="2.4"/>',
  pololu: '<rect x="4" y="5" width="16" height="14" rx="1.5" fill="#3f8a54"/><circle cx="9" cy="12" r="2.2" fill="#fff"/>',
  dauerled: '<path d="M8 15c0-5 8-5 8 0v3H8z" fill="#ffd43b"/><path d="M8 18v3M16 18v3" stroke-width="2"/>',
  akku: '<rect x="3" y="7" width="16" height="11" rx="2" fill="#c9b458"/><path d="M21 10.5v4" stroke-width="2.6"/>',
  lsaus: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="#9a958d"/><path d="M16 9l5 6M21 9l-5 6" stroke-width="2.2"/>',
  hperkennung: '<path d="M5 15a7 7 0 0 1 14 0" fill="none" stroke-width="2.4"/><rect x="3" y="14" width="4" height="6" rx="1.5" fill="#12b5b0"/><rect x="17" y="14" width="4" height="6" rx="1.5" fill="#12b5b0"/>',
  wecker: '<circle cx="12" cy="13" r="7.5" fill="#fff4f2"/><path d="M12 9v4.5l3 1.8M5 5l3-2M19 5l-3-2" stroke-width="2"/>',
  akkumessung: '<rect x="3" y="7" width="16" height="11" rx="2" fill="#fff"/><rect x="5.5" y="9.5" width="7" height="6" fill="#58ad46" stroke="none"/><path d="M21 10.5v4" stroke-width="2.6"/>',
  usbc: '<rect x="4" y="8.5" width="16" height="7.5" rx="3.7" fill="#b9bcc2"/><path d="M8 12.2h8" stroke-width="2"/>',
};

/** The small drawing of an extra (ink, one colour as accent), as SVG markup. */
export function miniSvg(id: ExtraId): string {
  return `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${MINI[id]}</svg>`;
}

/**
 * Extras with places not proven yet: their chip carries a "?" (design: TEILWEISE_OFFEN). Since the sixth check (13.11.2026) only the
 * alarm clock: the speaker switch, the headphone detection and the 4-leg switch are decided, the clock's contact nobody built.
 */
export function teilsOffen(w: LoetplanWahl, id: ExtraId): boolean {
  return w.platine === 'classic' && id === 'wecker';
}
