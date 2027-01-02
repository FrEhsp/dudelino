// Canvas 2D für GJS auf Cairo, Pango und GdkPixbuf: damit malt die Sticker-Technik
// (src/features/stickers, src/core/stickers, src/core/covers) hier genauso wie in der WebView.
// Abgedeckt ist, was diese Module brauchen; Schatten und Weichzeichner sind angenähert.
import Cairo from 'cairo';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import Pango from 'gi://Pango';
import PangoCairo from 'gi://PangoCairo';
import { pixbufLesen, texturAusPixbuf } from './bilder';
import { setPrintQuality } from '../../src/core/stickers/image';

const g = globalThis as any;

// ---------- Farben ----------
const NAMEN: Record<string, string> = { white: '#ffffff', black: '#000000', red: '#ff0000', green: '#008000', blue: '#0000ff', gray: '#808080', grey: '#808080', yellow: '#ffff00', orange: '#ffa500', purple: '#800080', silver: '#c0c0c0', transparent: '#0000' };
export function farbe(s: any): [number, number, number, number] {
  if (typeof s !== 'string') return [0, 0, 0, 1];
  let t = s.trim().toLowerCase();
  t = NAMEN[t] ?? t;
  if (t.startsWith('#')) {
    let h = t.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('');
    const n = (i: number) => parseInt(h.substr(i, 2), 16) / 255;
    return [n(0), n(2), n(4), h.length === 8 ? n(6) : 1];
  }
  const m = t.match(/^(rgba?|hsla?)\(([^)]*)\)$/);
  if (m) {
    const teile = m[2].split(/[\s,/]+/).filter(Boolean);
    const zahl = (v: string, max: number) => (v.endsWith('%') ? (parseFloat(v) / 100) * max : parseFloat(v));
    const a = teile[3] !== undefined ? zahl(teile[3], 1) : 1;
    if (m[1].startsWith('rgb')) return [zahl(teile[0], 255) / 255, zahl(teile[1], 255) / 255, zahl(teile[2], 255) / 255, a];
    const hh = ((parseFloat(teile[0]) % 360) + 360) % 360 / 360, ss = zahl(teile[1], 1), ll = zahl(teile[2], 1);
    const q = ll < 0.5 ? ll * (1 + ss) : ll + ss - ll * ss, p = 2 * ll - q;
    const k = (x: number) => { x = (x + 1) % 1; return x < 1 / 6 ? p + (q - p) * 6 * x : x < 0.5 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p; };
    return [k(hh + 1 / 3), k(hh), k(hh - 1 / 3), a];
  }
  return [0, 0, 0, 1];
}

class Verlauf {
  muster: any;
  constructor(m) { this.muster = m; }
  addColorStop(o: number, c: string) { const [r, gg, b, a] = farbe(c); this.muster.addColorStopRGBA(o, r, gg, b, a); }
}

// ---------- Matrix ----------
type M = [number, number, number, number, number, number];
const mal = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];

// ---------- Schriften ----------
function schrift(css: string) {
  if ((__PROBEN__ ? GLib.getenv('LEINWAND_SCHRIFT') : null)) printerr('schrift ' + css);
  // z. B. "800 24.00px 'TS Figtree', sans-serif" oder "bold italic 12px Arial"
  const m = css.match(/^\s*(.*?)\s*([\d.]+)px\s*(?:\/[\d.]+\w*)?\s+(.+)$/);
  const d = new Pango.FontDescription();
  let px = 10, familie = 'sans-serif', vorn = '';
  if (m) { vorn = m[1]; px = parseFloat(m[2]); familie = m[3]; }
  const fam = familie.split(',').map((f) => f.trim().replace(/^['"]|['"]$/g, '').replace(/^TS /, '')).map((f) => (f === 'sans-serif' ? 'Sans' : f === 'serif' ? 'Serif' : f));
  d.set_family(fam.join(','));
  let gewicht = 400;
  for (const w of vorn.split(/\s+/)) {
    if (/^\d+$/.test(w)) gewicht = parseInt(w);
    else if (w === 'bold') gewicht = 700;
    else if (w === 'italic' || w === 'oblique') d.set_style(Pango.Style.ITALIC);
  }
  d.set_weight(gewicht);
  d.set_absolute_size(px * Pango.SCALE);
  return d;
}

// ---------- Bilder ----------
/** Ein fertiges Bild (wie ImageBitmap): eine Cairo-Fläche. */
export class Bitmap {
  flaeche: any; width: number; height: number;
  constructor(f, w, h) { this.flaeche = f; this.width = w; this.height = h; }
  close() {}
  /** Die Pixel (RGBA) für einen anderen Prozess (encoderprozess.ts). */
  pixel() { const pb = pixbufVon(this.flaeche); return { breite: this.width, hoehe: this.height, zeile: pb.get_rowstride(), daten: pb.read_pixel_bytes().toArray() as Uint8Array }; }
  static ausPixel(p: { breite: number; hoehe: number; zeile: number; daten: Uint8Array }): Bitmap {
    return ausPixbuf(GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(p.daten), GdkPixbuf.Colorspace.RGB, true, 8, p.breite, p.hoehe, p.zeile));
  }
}

function ausPixbuf(pb): Bitmap {
  const w = pb.get_width(), h = pb.get_height();
  const f = new Cairo.ImageSurface(Cairo.Format.ARGB32, w, h);
  const cr = new Cairo.Context(f);
  Gdk.cairo_set_source_pixbuf(cr, pb, 0, 0);
  cr.paint();
  cr.$dispose();
  return new Bitmap(f, w, h);
}

/** Mehr braucht kein Druck: 4096 Pixel sind auf A4 quer noch 350 dpi. */
const KANTE_MAX = 4096;
const pixbufAusBytes = (b: Uint8Array, kante = KANTE_MAX) => pixbufLesen(b, kante);

/** Die Pixel einer Cairo-Fläche als Pixbuf, ohne Umweg über eine Datei. */
function pixbufVon(f) {
  f.flush?.();
  return Gdk.pixbuf_get_from_surface(f, 0, 0, f.getWidth(), f.getHeight());
}

/** PNG-Bytes einer Cairo-Fläche. */
function pngVon(f): Uint8Array {
  const [, b] = pixbufVon(f).save_to_bufferv('png', [], []);
  return b;
}

/** Eine Cairo-Fläche als GTK-Textur: die Pixel direkt, ohne PNG. */
function texturVon(f): Gdk.Texture { return texturAusPixbuf(pixbufVon(f)); }

async function bytesVon(quelle: any): Promise<Uint8Array> {
  if (quelle instanceof Uint8Array) return quelle;
  if (quelle instanceof ArrayBuffer) return new Uint8Array(quelle);
  if (quelle && typeof quelle.arrayBuffer === 'function') return new Uint8Array(await quelle.arrayBuffer());
  throw new TypeError('Kein Bild');
}

async function bytesAusUrl(url: string): Promise<Uint8Array> {
  if (url.startsWith('data:')) {
    const i = url.indexOf(',');
    const kopf = url.slice(5, i), daten = url.slice(i + 1);
    if (kopf.endsWith(';base64')) return GLib.base64_decode(daten);
    return new TextEncoder().encode(decodeURIComponent(daten));
  }
  if (url.startsWith('blob:')) return bytesVon(g.__blobAus(url));
  if (url.startsWith('file:')) return GLib.file_get_contents(GLib.filename_from_uri(url)[0])[1];
  return bytesVon(await g.fetch(url));
}

/**
 * Ein Bild (Blob oder URL wie in StickerItem.picture) als GTK-Textur, gedreht wie es die EXIF-Angabe will und
 * höchstens `kante` Pixel lang: für die Ebene, die „Sticker anpassen“ beim Ziehen verschiebt.
 */
export async function texturAusQuelle(quelle: any, kante: number): Promise<Gdk.Texture> {
  return texturAusPixbuf(await pixbufAusBytes(typeof quelle === 'string' ? await bytesAusUrl(quelle) : await bytesVon(quelle), kante));
}

export class ImageDaten {
  data: Uint8ClampedArray; width: number; height: number; colorSpace = 'srgb';
  constructor(a, b?, c?) {
    if (a instanceof Uint8ClampedArray) { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; }
    else { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); }
  }
}

// ---------- Vorschau oder Druck ----------
// Die Vorschau zeichnet mit dem schnelleren Bildfilter. Läuft daneben ein Druck oder ein PDF, gilt für alles der beste.
let vorschauen = 0, drucke = 0;
const inVorschau = () => vorschauen > 0 && drucke === 0;
/** Zeichnet f() als Vorschau (schneller Bildfilter). */
export async function alsVorschau<T>(f: () => Promise<T>): Promise<T> {
  vorschauen++;
  try { return await f(); } finally { vorschauen--; }
}
/** Zeichnet f() für Druck oder Datei (bester Bildfilter, auch wenn daneben eine Vorschau läuft). */
export async function fuerDruck<T>(f: () => Promise<T>): Promise<T> {
  drucke++;
  try { return await f(); } finally { drucke--; }
}
// Farben, die eine Messung entscheidet (Textfarbe bei Klassisch), misst der Kern auch in der Vorschau wie für den Druck:
// an der Grenze kippte sonst die Schrift zwischen Vorschau (GOOD) und PDF (BEST).
setPrintQuality((f) => { drucke++; try { return f(); } finally { drucke--; } });

// Zwischen zwei Stickern kommt die Oberfläche dran: die App wartet mit nextTask() (ui/quiet.ts)
// auf scheduler.yield. Mit setTimeout(0) liefe der nächste Sticker vor dem Neuzeichnen des Fensters,
// der Leerlauf-Vorrang lässt GTK erst zeichnen und auf Klicks antworten.
g.scheduler ??= {};
g.scheduler.yield ??= () => new Promise<void>((r) => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { r(); return GLib.SOURCE_REMOVE; }));

// ---------- Leinwand ----------
export class Leinwand {
  nodeName = 'CANVAS'; tagName = 'CANVAS'; nodeType = 1; // jsPDF erkennt eine Leinwand daran
  _w: number; _h: number; flaeche: any; _ctx: Kontext | null = null;
  constructor(w = 300, h = 150) { this._w = Math.max(1, Math.floor(w)); this._h = Math.max(1, Math.floor(h)); this.flaeche = new Cairo.ImageSurface(Cairo.Format.ARGB32, this._w, this._h); }
  get width() { return this._w; }
  set width(v) { this._w = Math.max(1, Math.floor(v)); this._neu(); }
  get height() { return this._h; }
  set height(v) { this._h = Math.max(1, Math.floor(v)); this._neu(); }
  _neu() { this.flaeche = new Cairo.ImageSurface(Cairo.Format.ARGB32, this._w, this._h); if (this._ctx) this._ctx._neu(); }
  getContext(art: string) { if (art !== '2d') return null; return (this._ctx ??= new Kontext(this)); }
  /** Die Leinwand als JPEG-Bytes, sofort. Danach ist sie leer: So liegen die Pixel nie dreimal im Speicher. */
  letztesJpeg(q: number): Uint8Array { return alsJpeg(pixbufVon(this.flaeche), q, () => this.freigeben()); }
  async convertToBlob(o: any = {}) { return new Blob([kodiere(this.flaeche, o.type, o.quality) as BlobPart], { type: o.type === 'image/jpeg' ? 'image/jpeg' : 'image/png' }); }
  toBlob(cb, type?, q?) { Promise.resolve().then(() => cb(new Blob([kodiere(this.flaeche, type, q) as BlobPart], { type: type === 'image/jpeg' ? 'image/jpeg' : 'image/png' }))); }
  toDataURL(type?, q?) { const t = type === 'image/jpeg' ? 'image/jpeg' : 'image/png'; return `data:${t};base64,${GLib.base64_encode(kodiere(this.flaeche, type, q))}`; }
  transferToImageBitmap() { const b = new Bitmap(this.flaeche, this._w, this._h); this.flaeche = new Cairo.ImageSurface(Cairo.Format.ARGB32, this._w, this._h); if (this._ctx) this._ctx._neu(); return b; }
  /** Für GTK: das Bild als Textur. */
  textur() { return texturVon(this.flaeche); }
  /**
   * Gibt die Pixel sofort frei: Cairo-Flächen hängen sonst am GC von GJS, der ihre Größe
   * nicht kennt. Danach ist die Leinwand leer und 1 x 1 groß.
   */
  freigeben() {
    try { this.flaeche?.finish?.(); } catch { /* schon frei */ }
    this._w = this._h = 1;
    this.flaeche = new Cairo.ImageSurface(Cairo.Format.ARGB32, 1, 1);
    if (this._ctx) this._ctx._neu();
  }
  get style() { return {}; }
  addEventListener() {} removeEventListener() {}
}

function kodiere(f, type?: string, q?: number): Uint8Array {
  return type === 'image/jpeg' ? alsJpeg(pixbufVon(f), q) : pngVon(f);
}

/** `gelesen`: Die Pixel stecken im Pixbuf, ihre Fläche braucht niemand mehr. */
function alsJpeg(pb: GdkPixbuf.Pixbuf, q = 0.92, gelesen?: () => void): Uint8Array {
  gelesen?.();
  // JPEG kennt keine Transparenz: auf Weiß.
  const weiss = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, false, 8, pb.get_width(), pb.get_height());
  weiss.fill(0xffffffff);
  pb.composite(weiss, 0, 0, pb.get_width(), pb.get_height(), 0, 0, 1, 1, GdkPixbuf.InterpType.NEAREST, 255);
  const [, buf] = weiss.save_to_bufferv('jpeg', ['quality'], [String(Math.round(q * 100))]);
  return buf;
}

const OPS: Record<string, any> = {
  'source-over': Cairo.Operator.OVER, 'source-in': Cairo.Operator.IN, 'source-out': Cairo.Operator.OUT, 'source-atop': Cairo.Operator.ATOP,
  'destination-over': Cairo.Operator.DEST_OVER, 'destination-in': Cairo.Operator.DEST_IN, 'destination-out': Cairo.Operator.DEST_OUT, 'destination-atop': Cairo.Operator.DEST_ATOP,
  copy: Cairo.Operator.SOURCE, lighter: Cairo.Operator.ADD, xor: Cairo.Operator.XOR, multiply: Cairo.Operator.MULTIPLY, screen: Cairo.Operator.SCREEN,
  overlay: Cairo.Operator.OVERLAY, darken: Cairo.Operator.DARKEN, lighten: Cairo.Operator.LIGHTEN,
};

interface Zustand {
  m: M; fillStyle: any; strokeStyle: any; lineWidth: number; lineCap: string; lineJoin: string; miterLimit: number; dash: number[];
  font: string; textAlign: string; textBaseline: string; globalAlpha: number; gco: string; filter: string;
  shadowColor: string; shadowBlur: number; shadowOffsetX: number; shadowOffsetY: number; imageSmoothingEnabled: boolean; imageSmoothingQuality: string; letterSpacing: string;
}
const START = (): Zustand => ({ m: [1, 0, 0, 1, 0, 0], fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', miterLimit: 10, dash: [],
  font: '10px sans-serif', textAlign: 'start', textBaseline: 'alphabetic', globalAlpha: 1, gco: 'source-over', filter: 'none',
  shadowColor: 'rgba(0,0,0,0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, imageSmoothingEnabled: true, imageSmoothingQuality: 'low', letterSpacing: '0px' });

export class Kontext {
  canvas: Leinwand; cr: any; z: Zustand = START(); stapel: Zustand[] = [];
  // Der Pfad in Gerätekoordinaten (so wie Canvas ihn beim Zeichnen schon umrechnet).
  pfad: any[] = []; punkt: [number, number] | null = null; start: [number, number] | null = null;
  constructor(c: Leinwand) { this.canvas = c; this._neu(); }
  _neu() { this.cr?.$dispose?.(); this.cr = new Cairo.Context(this.canvas.flaeche); this.z = START(); this.stapel = []; this.pfad = []; }
  getContextAttributes() { return { alpha: true }; }

  // Zustand
  save() { this.stapel.push({ ...this.z, m: [...this.z.m] as M, dash: [...this.z.dash] }); this.cr.save(); }
  restore() { const z = this.stapel.pop(); if (z) { this.z = z; this.cr.restore(); } }
  reset() { this._neu(); }
  get fillStyle() { return this.z.fillStyle; } set fillStyle(v) { this.z.fillStyle = v; }
  get strokeStyle() { return this.z.strokeStyle; } set strokeStyle(v) { this.z.strokeStyle = v; }
  get lineWidth() { return this.z.lineWidth; } set lineWidth(v) { if (v > 0) this.z.lineWidth = v; }
  get lineCap() { return this.z.lineCap; } set lineCap(v) { this.z.lineCap = v; }
  get lineJoin() { return this.z.lineJoin; } set lineJoin(v) { this.z.lineJoin = v; }
  get miterLimit() { return this.z.miterLimit; } set miterLimit(v) { this.z.miterLimit = v; }
  get font() { return this.z.font; } set font(v) { this.z.font = v; }
  get textAlign() { return this.z.textAlign; } set textAlign(v) { this.z.textAlign = v; }
  get textBaseline() { return this.z.textBaseline; } set textBaseline(v) { this.z.textBaseline = v; }
  get globalAlpha() { return this.z.globalAlpha; } set globalAlpha(v) { this.z.globalAlpha = Math.max(0, Math.min(1, v)); }
  get globalCompositeOperation() { return this.z.gco; } set globalCompositeOperation(v) { if (OPS[v] !== undefined) this.z.gco = v; }
  get filter() { return this.z.filter; } set filter(v) { this.z.filter = v; }
  get shadowColor() { return this.z.shadowColor; } set shadowColor(v) { this.z.shadowColor = v; }
  get shadowBlur() { return this.z.shadowBlur; } set shadowBlur(v) { this.z.shadowBlur = v; }
  get shadowOffsetX() { return this.z.shadowOffsetX; } set shadowOffsetX(v) { this.z.shadowOffsetX = v; }
  get shadowOffsetY() { return this.z.shadowOffsetY; } set shadowOffsetY(v) { this.z.shadowOffsetY = v; }
  get imageSmoothingEnabled() { return this.z.imageSmoothingEnabled; } set imageSmoothingEnabled(v) { this.z.imageSmoothingEnabled = v; }
  get imageSmoothingQuality() { return this.z.imageSmoothingQuality; } set imageSmoothingQuality(v) { this.z.imageSmoothingQuality = v; }
  get letterSpacing() { return this.z.letterSpacing; } set letterSpacing(v) { this.z.letterSpacing = v; }
  setLineDash(d: number[]) { this.z.dash = [...d]; }
  getLineDash() { return [...this.z.dash]; }

  // Matrix
  setTransform(a?, b?, c?, d?, e?, f?) {
    if (a === undefined) this.z.m = [1, 0, 0, 1, 0, 0];
    else if (typeof a === 'object') this.z.m = [a.a ?? a.m11, a.b ?? a.m12, a.c ?? a.m21, a.d ?? a.m22, a.e ?? a.m41, a.f ?? a.m42];
    else this.z.m = [a, b, c, d, e, f];
  }
  resetTransform() { this.z.m = [1, 0, 0, 1, 0, 0]; }
  getTransform() { const [a, b, c, d, e, f] = this.z.m; return { a, b, c, d, e, f, m11: a, m12: b, m21: c, m22: d, m41: e, m42: f, is2D: true, isIdentity: a === 1 && b === 0 && c === 0 && d === 1 && !e && !f }; }
  transform(a, b, c, d, e, f) { this.z.m = mal(this.z.m, [a, b, c, d, e, f]); }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(w) { const c = Math.cos(w), s = Math.sin(w); this.transform(c, s, -s, c, 0, 0); }
  _p(x, y): [number, number] { const m = this.z.m; return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]; }
  /** Setzt die Cairo-Matrix auf die aktuelle (für Text und Bilder). */
  _matrix() {
    const [a, b, c, d, e, f] = this.z.m;
    this.cr.identityMatrix();
    this.cr.translate(e, f);
    const w = Math.atan2(b, a);
    const sx = Math.hypot(a, b);
    const det = a * d - b * c;
    const sy = sx ? det / sx : Math.hypot(c, d);
    this.cr.rotate(w);
    this.cr.scale(sx || 1e-9, sy || 1e-9);
  }

  // Pfade (in Gerätekoordinaten gespeichert)
  beginPath() { this.pfad = []; this.punkt = null; this.start = null; }
  moveTo(x, y) { const p = this._p(x, y); this.pfad.push(['M', ...p]); this.punkt = p; this.start = p; }
  lineTo(x, y) { const p = this._p(x, y); if (!this.punkt) { this.moveTo(x, y); return; } this.pfad.push(['L', ...p]); this.punkt = p; }
  closePath() { if (this.start) { this.pfad.push(['Z']); this.punkt = this.start; } }
  bezierCurveTo(x1, y1, x2, y2, x, y) {
    if (!this.punkt) this.moveTo(x1, y1);
    const a = this._p(x1, y1), b = this._p(x2, y2), c = this._p(x, y);
    this.pfad.push(['C', ...a, ...b, ...c]); this.punkt = c;
  }
  quadraticCurveTo(cx, cy, x, y) {
    if (!this.punkt) this.moveTo(cx, cy);
    const inv = this._inv(), [px, py] = inv(this.punkt);
    this.bezierCurveTo(px + (2 / 3) * (cx - px), py + (2 / 3) * (cy - py), x + (2 / 3) * (cx - x), y + (2 / 3) * (cy - y), x, y);
  }
  _inv() {
    const [a, b, c, d, e, f] = this.z.m, det = a * d - b * c || 1e-12;
    return ([X, Y]: [number, number]): [number, number] => [(d * (X - e) - c * (Y - f)) / det, (-b * (X - e) + a * (Y - f)) / det];
  }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); this.moveTo(x, y); }
  roundRect(x, y, w, h, r: any = 0) {
    const rr = Array.isArray(r) ? r : [r];
    const [tl, tr = tl, br = tl, bl = tr] = rr.map((v) => (typeof v === 'number' ? v : v?.x ?? 0));
    this.moveTo(x + tl, y);
    this.arcTo(x + w, y, x + w, y + h, tr); this.arcTo(x + w, y + h, x, y + h, br);
    this.arcTo(x, y + h, x, y, bl); this.arcTo(x, y, x + w, y, tl); this.closePath();
  }
  /** Bogen als Bezierkurven in Nutzerkoordinaten (so stimmt er auch unter schiefen Matrizen). */
  ellipse(cx, cy, rx, ry, rot, a0, a1, ccw = false) {
    let d = a1 - a0;
    if (!ccw && d < 0) d = (d % (2 * Math.PI)) + 2 * Math.PI;
    if (ccw && d > 0) d = (d % (2 * Math.PI)) - 2 * Math.PI;
    if (!ccw && a1 - a0 >= 2 * Math.PI) d = 2 * Math.PI;
    if (ccw && a0 - a1 >= 2 * Math.PI) d = -2 * Math.PI;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const pt = (t) => { const x = rx * Math.cos(t), y = ry * Math.sin(t); return [cx + x * cr - y * sr, cy + x * sr + y * cr]; };
    const [sx, sy] = pt(a0);
    if (this.punkt) this.lineTo(sx, sy); else this.moveTo(sx, sy);
    const n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI / 2)));
    const s = d / n, k = (4 / 3) * Math.tan(s / 4);
    for (let i = 0; i < n; i++) {
      const t0 = a0 + i * s, t1 = t0 + s;
      const e0 = [-rx * Math.sin(t0), ry * Math.cos(t0)], e1 = [-rx * Math.sin(t1), ry * Math.cos(t1)];
      const r0 = [e0[0] * cr - e0[1] * sr, e0[0] * sr + e0[1] * cr], r1 = [e1[0] * cr - e1[1] * sr, e1[0] * sr + e1[1] * cr];
      const p0 = pt(t0), p1 = pt(t1);
      this.bezierCurveTo(p0[0] + k * r0[0], p0[1] + k * r0[1], p1[0] - k * r1[0], p1[1] - k * r1[1], p1[0], p1[1]);
    }
  }
  arc(x, y, r, a0, a1, ccw = false) { this.ellipse(x, y, r, r, 0, a0, a1, ccw); }
  arcTo(x1, y1, x2, y2, r) {
    if (!this.punkt) { this.moveTo(x1, y1); return; }
    const [x0, y0] = this._inv()(this.punkt);
    const d0x = x0 - x1, d0y = y0 - y1, d2x = x2 - x1, d2y = y2 - y1;
    const l0 = Math.hypot(d0x, d0y), l2 = Math.hypot(d2x, d2y);
    if (!r || !l0 || !l2) { this.lineTo(x1, y1); return; }
    const cos = (d0x * d2x + d0y * d2y) / (l0 * l2);
    const w = Math.acos(Math.max(-1, Math.min(1, cos)));
    if (Math.abs(Math.sin(w)) < 1e-9) { this.lineTo(x1, y1); return; }
    const t = r / Math.tan(w / 2);
    const p0 = [x1 + (d0x / l0) * t, y1 + (d0y / l0) * t], p2 = [x1 + (d2x / l2) * t, y1 + (d2y / l2) * t];
    const bis = [d0x / l0 + d2x / l2, d0y / l0 + d2y / l2], lb = Math.hypot(bis[0], bis[1]);
    const dc = r / Math.sin(w / 2);
    const c = [x1 + (bis[0] / lb) * dc, y1 + (bis[1] / lb) * dc];
    const a0 = Math.atan2(p0[1] - c[1], p0[0] - c[0]), a1 = Math.atan2(p2[1] - c[1], p2[0] - c[0]);
    const kreuz = d0x * d2y - d0y * d2x;
    this.lineTo(p0[0], p0[1]);
    this.arc(c[0], c[1], r, a0, a1, kreuz > 0);
  }
  _baue() {
    const cr = this.cr;
    cr.identityMatrix(); cr.newPath();
    for (const s of this.pfad) {
      if (s[0] === 'M') cr.moveTo(s[1], s[2]);
      else if (s[0] === 'L') cr.lineTo(s[1], s[2]);
      else if (s[0] === 'C') cr.curveTo(s[1], s[2], s[3], s[4], s[5], s[6]);
      else cr.closePath();
    }
  }
  _quelle(stil) {
    if (stil instanceof Verlauf) { this.cr.setSource(stil.muster); return; }
    if (stil && stil.muster) { this.cr.setSource(stil.muster); return; }
    const [r, gg, b, a] = farbe(stil);
    this.cr.setSourceRGBA(r, gg, b, a * this.z.globalAlpha);
  }
  _schatten(male: (versatz: number, farbe: number[]) => void) {
    const [r, gg, b, a] = farbe(this.z.shadowColor);
    if (a <= 0 || (!this.z.shadowBlur && !this.z.shadowOffsetX && !this.z.shadowOffsetY)) return;
    // Angenähert: ein paar versetzte, durchsichtige Kopien statt echter Unschärfe.
    const n = this.z.shadowBlur ? 4 : 1;
    for (let i = 0; i < n; i++) {
      const s = this.z.shadowBlur * (i / n) * 0.5;
      this.cr.save();
      this.cr.identityMatrix();
      this.cr.translate(this.z.shadowOffsetX, this.z.shadowOffsetY);
      male(s, [r, gg, b, (a * this.z.globalAlpha) / n]);
      this.cr.restore();
    }
  }
  fill(a?, b?) {
    const regel = typeof a === 'string' ? a : b;
    this._schatten((_s, [r, gg, bb, al]) => { this._baue(); this.cr.setSourceRGBA(r, gg, bb, al); this.cr.fill(); });
    this._baue();
    this.cr.setFillRule(regel === 'evenodd' ? Cairo.FillRule.EVEN_ODD : Cairo.FillRule.WINDING);
    this.cr.setOperator(OPS[this.z.gco]);
    this._quelle(this.z.fillStyle);
    this.cr.fill();
    this.cr.setOperator(Cairo.Operator.OVER);
  }
  stroke() {
    this._baue();
    // Linien in Nutzerkoordinaten dicken: Breite mit der Matrix skalieren.
    const [a, b, c, d] = this.z.m;
    const s = Math.sqrt(Math.abs(a * d - b * c)) || 1;
    this.cr.setLineWidth(this.z.lineWidth * s);
    this.cr.setLineCap({ butt: Cairo.LineCap.BUTT, round: Cairo.LineCap.ROUND, square: Cairo.LineCap.SQUARE }[this.z.lineCap] ?? Cairo.LineCap.BUTT);
    this.cr.setLineJoin({ miter: Cairo.LineJoin.MITER, round: Cairo.LineJoin.ROUND, bevel: Cairo.LineJoin.BEVEL }[this.z.lineJoin] ?? Cairo.LineJoin.MITER);
    this.cr.setMiterLimit(this.z.miterLimit);
    this.cr.setDash(this.z.dash.map((x) => x * s), 0);
    this.cr.setOperator(OPS[this.z.gco]);
    this._quelle(this.z.strokeStyle);
    this.cr.stroke();
    this.cr.setDash([], 0);
    this.cr.setOperator(Cairo.Operator.OVER);
  }
  clip(a?, b?) {
    const regel = typeof a === 'string' ? a : b;
    this._baue();
    this.cr.setFillRule(regel === 'evenodd' ? Cairo.FillRule.EVEN_ODD : Cairo.FillRule.WINDING);
    this.cr.clip();
  }
  isPointInPath() { return false; }
  fillRect(x, y, w, h) { const alt = this.pfad; this.beginPath(); this.rect(x, y, w, h); this.fill(); this.pfad = alt; }
  strokeRect(x, y, w, h) { const alt = this.pfad; this.beginPath(); this.rect(x, y, w, h); this.stroke(); this.pfad = alt; }
  clearRect(x, y, w, h) {
    const alt = this.pfad; this.beginPath(); this.rect(x, y, w, h); this._baue(); this.pfad = alt;
    this.cr.setOperator(Cairo.Operator.CLEAR); this.cr.fill(); this.cr.setOperator(Cairo.Operator.OVER);
  }
  createLinearGradient(x0, y0, x1, y1) {
    const a = this._p(x0, y0), b = this._p(x1, y1);
    return new Verlauf(new Cairo.LinearGradient(a[0], a[1], b[0], b[1]));
  }
  createRadialGradient(x0, y0, r0, x1, y1, r1) {
    const a = this._p(x0, y0), b = this._p(x1, y1), s = Math.sqrt(Math.abs(this.z.m[0] * this.z.m[3] - this.z.m[1] * this.z.m[2])) || 1;
    return new Verlauf(new Cairo.RadialGradient(a[0], a[1], r0 * s, b[0], b[1], r1 * s));
  }
  createPattern(img) { return { muster: (() => { const p = new Cairo.SurfacePattern(flaecheVon(img)); p.setExtend(Cairo.Extend.REPEAT); return p; })() }; }

  // Text
  _layout(text: string) {
    this._matrix();
    const l = PangoCairo.create_layout(this.cr);
    l.set_font_description(schrift(this.z.font));
    const sp = parseFloat(this.z.letterSpacing) || 0;
    if (sp) { const al = new Pango.AttrList(); al.insert(Pango.attr_letter_spacing_new(Math.round(sp * Pango.SCALE))); l.set_attributes(al); }
    l.set_text(String(text), -1);
    return l;
  }
  _maße(l) {
    const [tinte, logisch] = l.get_extents();
    const S = Pango.SCALE;
    const basis = l.get_baseline() / S;
    const met = l.get_context().get_metrics(l.get_font_description(), null);
    const auf = met.get_ascent() / S, ab = met.get_descent() / S;
    return { breite: logisch.width / S, basis, auf, ab, tinte: { x: tinte.x / S, y: tinte.y / S, w: tinte.width / S, h: tinte.height / S } };
  }
  measureText(text: string) {
    this.cr.save();
    const l = this._layout(text); const m = this._maße(l);
    this.cr.restore();
    const ausr = this.z.textAlign;
    const links = ausr === 'center' ? m.breite / 2 : ausr === 'right' || ausr === 'end' ? m.breite : 0;
    return {
      width: m.breite,
      actualBoundingBoxAscent: m.basis - m.tinte.y,
      actualBoundingBoxDescent: m.tinte.y + m.tinte.h - m.basis,
      actualBoundingBoxLeft: links - m.tinte.x,
      actualBoundingBoxRight: m.tinte.x + m.tinte.w - links,
      fontBoundingBoxAscent: m.auf,
      fontBoundingBoxDescent: m.ab,
      emHeightAscent: m.auf, emHeightDescent: m.ab,
      hangingBaseline: m.auf * 0.8, alphabeticBaseline: 0, ideographicBaseline: -m.ab,
    };
  }
  _text(text: string, x: number, y: number, maxW: number | undefined, malen: (l) => void) {
    this.cr.save();
    const l = this._layout(text);
    // Bei wenigen Pixeln je mm macht das Runden auf ganze Pixel eine Zeile bis 3 % breiter oder schmaler als im Druck:
    // die Vorschau setzt die Buchstaben genau. Gemessen wird überall in Druckgröße.
    if (inVorschau()) l.get_context().set_round_glyph_positions(false);
    const m = this._maße(l);
    let sx = 1;
    if (maxW !== undefined && m.breite > maxW && maxW > 0) sx = maxW / m.breite;
    const a = this.z.textAlign;
    const dx = a === 'center' ? -m.breite / 2 : a === 'right' || a === 'end' ? -m.breite : 0;
    const b = this.z.textBaseline;
    // Pango legt die Oberkante der Zeile auf y; Canvas meint die gewählte Grundlinie.
    const oben = m.basis - m.auf; // Abstand Zeilenoberkante → Oberkante der Schrift
    const dy = b === 'top' || b === 'hanging' ? -oben : b === 'middle' ? -(m.basis - (m.auf - m.ab) / 2) : b === 'bottom' || b === 'ideographic' ? -(m.basis + m.ab) : -m.basis;
    this.cr.translate(x, y);
    // Erst einpassen, dann stauchen: Nach dem Stauchen setzte Pango die Buchstaben wieder auf volle
    // Breite, ein zu langer Titel lief aus dem Papierstreifen und über den Stickerrand.
    PangoCairo.update_layout(this.cr, l);
    this.cr.scale(sx, 1);
    this.cr.translate(dx, dy);
    this.cr.setOperator(OPS[this.z.gco]);
    malen(l);
    this.cr.restore();
  }
  fillText(text, x, y, maxW?) {
    if (farbe(this.z.shadowColor)[3] > 0 && (this.z.shadowOffsetX || this.z.shadowOffsetY || this.z.shadowBlur)) {
      const [r, gg, b, a] = farbe(this.z.shadowColor);
      const alt = this.z.m; this.z.m = mal([1, 0, 0, 1, this.z.shadowOffsetX, this.z.shadowOffsetY], alt);
      this._text(text, x, y, maxW, (l) => { this.cr.setSourceRGBA(r, gg, b, a * this.z.globalAlpha * 0.6); PangoCairo.show_layout(this.cr, l); });
      this.z.m = alt;
    }
    this._text(text, x, y, maxW, (l) => {
      const st = this.z.fillStyle;
      if (st instanceof Verlauf) { this.cr.identityMatrix(); }
      this._quelle(st);
      if (st instanceof Verlauf) this._matrix();
      PangoCairo.show_layout(this.cr, l);
    });
  }
  strokeText(text, x, y, maxW?) {
    this._text(text, x, y, maxW, (l) => {
      PangoCairo.layout_path(this.cr, l);
      this.cr.setLineWidth(this.z.lineWidth);
      this.cr.setLineJoin({ miter: Cairo.LineJoin.MITER, round: Cairo.LineJoin.ROUND, bevel: Cairo.LineJoin.BEVEL }[this.z.lineJoin] ?? Cairo.LineJoin.MITER);
      this._quelle(this.z.strokeStyle);
      this.cr.stroke();
    });
  }

  // Bilder
  drawImage(img, ...a) {
    const f = flaecheVon(img);
    if (!f) return;
    const W = img.width ?? img.naturalWidth, H = img.height ?? img.naturalHeight;
    let sx = 0, sy = 0, sw = W, sh = H, dx, dy, dw, dh;
    if (a.length === 2) { [dx, dy] = a; dw = W; dh = H; }
    else if (a.length === 4) { [dx, dy, dw, dh] = a; }
    else { [sx, sy, sw, sh, dx, dy, dw, dh] = a; }
    if (!sw || !sh || !dw || !dh) return;
    let quelle = f, q = 1;
    const blur = /blur\(([\d.]+)px\)/.exec(this.z.filter ?? '');
    if (blur && parseFloat(blur[1]) > 0) {
      // Weichzeichnen angenähert: klein rechnen und wieder groß ziehen.
      q = Math.max(1, parseFloat(blur[1]) / 2);
      const kw = Math.max(1, Math.round(sw / q)), kh = Math.max(1, Math.round(sh / q));
      const k = new Cairo.ImageSurface(Cairo.Format.ARGB32, kw, kh);
      const kc = new Cairo.Context(k);
      kc.scale(kw / sw, kh / sh); kc.setSourceSurface(f, -sx, -sy); kc.getSource().setFilter?.(Cairo.Filter.GOOD); kc.paint(); kc.$dispose();
      quelle = k; sx = 0; sy = 0; sw = kw; sh = kh;
    }
    const male = (alpha: number, farbig?: number[]) => {
      this.cr.save();
      this._matrix();
      this.cr.rectangle(dx, dy, dw, dh);
      this.cr.clip();
      this.cr.translate(dx, dy);
      this.cr.scale(dw / sw, dh / sh);
      if (farbig) { this.cr.setSourceRGBA(farbig[0], farbig[1], farbig[2], 1); this.cr.maskSurface(quelle, -sx, -sy); }
      else {
        this.cr.setSourceSurface(quelle, -sx, -sy);
        const p = this.cr.getSource();
        // BEST ist rund dreimal so langsam wie GOOD: nur für PDF und Druck, nicht für die Vorschau,
        // und nur, wo es etwas bringt: Zwischen halber und gleicher Größe rechnet GOOD gleich gut
        // (bei 1:1 ist es ein Kopieren, bei 1:2 ein Mittel aus 2 x 2 Pixeln). Die Sticker-Technik verkleinert selbst
        // in Halbschritten und kopiert oft 1:1, so geht ein PDF mit 47 Stickern in etwa der halben Zeit.
        const fein = (this.z.imageSmoothingQuality === 'high' || q > 1) && !inVorschau() && (q > 1 || !gutGenug(this.z.m, dw / sw, dh / sh));
        p.setFilter?.(!this.z.imageSmoothingEnabled ? Cairo.Filter.NEAREST : fein ? Cairo.Filter.BEST : Cairo.Filter.GOOD);
        p.setExtend?.(Cairo.Extend.PAD);
        this.cr.setOperator(OPS[this.z.gco]);
        this.cr.paintWithAlpha(alpha);
      }
      this.cr.restore();
    };
    const [r, gg, b, sa] = farbe(this.z.shadowColor);
    if (sa > 0 && (this.z.shadowBlur || this.z.shadowOffsetX || this.z.shadowOffsetY)) {
      const alt = this.z.m; this.z.m = mal([1, 0, 0, 1, this.z.shadowOffsetX, this.z.shadowOffsetY], alt);
      male(sa * this.z.globalAlpha * 0.5, [r, gg, b]);
      this.z.m = alt;
    }
    male(this.z.globalAlpha);
  }
  getImageData(x, y, w, h) {
    x = Math.floor(x); y = Math.floor(y); w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
    const teil = new Cairo.ImageSurface(Cairo.Format.ARGB32, w, h);
    const c = new Cairo.Context(teil); c.setSourceSurface(this.canvas.flaeche, -x, -y); c.setOperator(Cairo.Operator.SOURCE); c.paint(); c.$dispose();
    const pb = pixbufVon(teil);
    const px = pb.get_pixels(), rs = pb.get_rowstride(), n = pb.get_n_channels();
    const out = new Uint8ClampedArray(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const s = j * rs + i * n, d = (j * w + i) * 4;
      out[d] = px[s]; out[d + 1] = px[s + 1]; out[d + 2] = px[s + 2]; out[d + 3] = n === 4 ? px[s + 3] : 255;
    }
    return new ImageDaten(out, w, h);
  }
  putImageData(daten: ImageDaten, x, y) {
    const pb = GdkPixbuf.Pixbuf.new_from_bytes(new GLib.Bytes(new Uint8Array(daten.data.buffer, daten.data.byteOffset, daten.data.byteLength)), GdkPixbuf.Colorspace.RGB, true, 8, daten.width, daten.height, daten.width * 4);
    this.cr.save(); this.cr.identityMatrix();
    this.cr.rectangle(x, y, daten.width, daten.height); this.cr.clip();
    this.cr.setOperator(Cairo.Operator.SOURCE);
    Gdk.cairo_set_source_pixbuf(this.cr, pb, x, y);
    this.cr.paint();
    this.cr.restore();
  }
  createImageData(w, h) { return typeof w === 'object' ? new ImageDaten(w.width, w.height) : new ImageDaten(w, h); }
}

/** Ob GOOD beim Zeichnen mit dieser Matrix und diesem Maßstab so gut ist wie BEST: ohne Drehung, zwischen 1:2 und 1:1. */
function gutGenug(m: M, kx: number, ky: number): boolean {
  if (Math.abs(m[1]) > 1e-9 || Math.abs(m[2]) > 1e-9) return false;
  const sx = Math.abs(m[0] * kx), sy = Math.abs(m[3] * ky);
  return sx >= 0.499 && sx <= 1.001 && sy >= 0.499 && sy <= 1.001;
}

function flaecheVon(img) {
  if (!img) return null;
  if (img instanceof Leinwand) return img.flaeche;
  if (img instanceof Bitmap) return img.flaeche;
  if (img instanceof Bild) return img._bitmap?.flaeche ?? null;
  if (img instanceof ImageDaten) { const l = new Leinwand(img.width, img.height); l.getContext('2d').putImageData(img, 0, 0); return l.flaeche; }
  return null;
}

/** new Image(): lädt data:, blob: und http(s). */
export class Bild {
  _src = ''; _bitmap: Bitmap | null = null; onload: any = null; onerror: any = null; complete = false; crossOrigin: any = null; decoding = 'async'; _warte: Promise<void> | null = null;
  get width() { return this._bitmap?.width ?? 0; } get height() { return this._bitmap?.height ?? 0; }
  get naturalWidth() { return this.width; } get naturalHeight() { return this.height; }
  get src() { return this._src; }
  set src(u: string) {
    this._src = u; this.complete = false;
    this._warte = (async () => {
      try {
        const b = await bytesAusUrl(u);
        this._bitmap = ausPixbuf(await pixbufAusBytes(b));
        this.complete = true;
        this.onload?.({ type: 'load', target: this });
      } catch (e) {
        this.complete = true;
        this.onerror?.({ type: 'error', target: this, error: e });
        throw e;
      }
    })();
    this._warte.catch(() => {});
  }
  decode() { return this._warte ?? Promise.resolve(); }
  addEventListener(t, f) { if (t === 'load') this.onload = f; if (t === 'error') this.onerror = f; }
  removeEventListener() {}
}

g.OffscreenCanvas = Leinwand;
g.HTMLCanvasElement = Leinwand;
g.ImageBitmap = Bitmap;
g.ImageData = ImageDaten;
g.Image = Bild;
g.HTMLImageElement = Bild;
g.__neueLeinwand = () => new Leinwand();
g.createImageBitmap = async (quelle, ...rest) => {
  let opt = rest.length === 1 || rest.length === 5 ? rest[rest.length - 1] : undefined;
  let bm: Bitmap;
  if (quelle instanceof Leinwand) { const k = new Leinwand(quelle.width, quelle.height); k.getContext('2d').drawImage(quelle, 0, 0); bm = new Bitmap(k.flaeche, k.width, k.height); }
  else if (quelle instanceof Bitmap) bm = quelle;
  else if (quelle instanceof Bild) { await quelle.decode(); bm = quelle._bitmap; }
  else if (quelle instanceof ImageDaten) { const k = new Leinwand(quelle.width, quelle.height); k.getContext('2d').putImageData(quelle, 0, 0); bm = new Bitmap(k.flaeche, k.width, k.height); }
  else bm = ausPixbuf(await pixbufAusBytes(await bytesVon(quelle)));
  if (rest.length >= 4) {
    const [sx, sy, sw, sh] = rest;
    const k = new Leinwand(sw, sh); k.getContext('2d').drawImage(bm, sx, sy, sw, sh, 0, 0, sw, sh); bm = new Bitmap(k.flaeche, sw, sh);
  }
  if (opt?.resizeWidth || opt?.resizeHeight) {
    const w = opt.resizeWidth ?? Math.round(bm.width * (opt.resizeHeight / bm.height)), h = opt.resizeHeight ?? Math.round(bm.height * (opt.resizeWidth / bm.width));
    const k = new Leinwand(w, h); const c = k.getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(bm, 0, 0, w, h); bm = new Bitmap(k.flaeche, w, h);
  }
  return bm;
};
// Schriften der App: sind über fontconfig da (siehe pfade.ts), FontFace braucht es nicht.
g.FontFace = class { family: string; constructor(f) { this.family = f; } async load() { return this; } };
if (g.document) g.document.fonts = { ready: Promise.resolve(), load: async () => [], check: () => true, add() {}, addEventListener() {}, removeEventListener() {} };

/** Für GTK: ein gemaltes Bild als Textur. */
export function textur(x: any): Gdk.Texture | null {
  const f = flaecheVon(x);
  return f ? texturVon(f) : null;
}

// ---------- Kleiner Baum für Preact ----------
// Die Symbole der Spezialkarten (features/stickers/icons.ts) rendert die App mit Preact in ein <div> und liest dessen
// innerHTML als SVG. Das Platzhalter-DOM aus shim.ts kann das nicht.
// Hier ein Baum, der genau das kann: Knoten einfügen und entfernen, Attribute, Text, als Text ausgeben.
const HTML_NS = 'http://www.w3.org/1999/xhtml';
const ohneTags = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inAttr = (t: string) => t.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

class Knoten {
  parentNode: Knoten | null = null;
  childNodes: Knoten[] = [];
  get ownerDocument() { return baumDokument; }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] ?? null; }
  get nextSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) + 1] ?? null : null; }
  get previousSibling() { const p = this.parentNode; return p ? p.childNodes[p.childNodes.indexOf(this) - 1] ?? null : null; }
  insertBefore(n: Knoten, vor: Knoten | null) {
    n.parentNode?.removeChild(n);
    const i = vor ? this.childNodes.indexOf(vor) : -1;
    if (i < 0) this.childNodes.push(n); else this.childNodes.splice(i, 0, n);
    n.parentNode = this;
    return n;
  }
  appendChild(n: Knoten) { return this.insertBefore(n, null); }
  append(...l: any[]) { for (const n of l) this.appendChild(typeof n === 'string' ? new TextKnoten(n) : n); }
  removeChild(n: Knoten) { const i = this.childNodes.indexOf(n); if (i >= 0) this.childNodes.splice(i, 1); n.parentNode = null; return n; }
  remove() { this.parentNode?.removeChild(this); }
  contains(n: Knoten | null): boolean { for (; n; n = n.parentNode) if (n === this) return true; return false; }
  get textContent(): string { return this.childNodes.map((c) => c.textContent).join(''); }
  set textContent(t: string) { for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (t) this.appendChild(new TextKnoten(String(t))); }
  html(): string { return ''; }
}

class TextKnoten extends Knoten {
  nodeType = 3; nodeName = '#text'; data: string;
  constructor(t: string) { super(); this.data = t; }
  get textContent() { return this.data; }
  set textContent(t: string) { this.data = String(t); }
  get nodeValue() { return this.data; }
  html() { return ohneTags(this.data); }
}

class Element extends Knoten {
  nodeType = 1; namespaceURI: string; localName: string; attribute = new Map<string, string>();
  dataset = {}; style: any = { cssText: '', setProperty() {}, removeProperty() {}, getPropertyValue: () => '' };
  classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
  constructor(ns: string | null, name: string) { super(); this.namespaceURI = ns ?? HTML_NS; this.localName = name; }
  get tagName() { return this.namespaceURI === HTML_NS ? this.localName.toUpperCase() : this.localName; }
  get nodeName() { return this.tagName; }
  get children() { return this.childNodes.filter((c) => c instanceof Element); }
  setAttribute(k: string, v: any) { this.attribute.set(String(k), String(v)); }
  getAttribute(k: string) { return this.attribute.get(k) ?? null; }
  hasAttribute(k: string) { return this.attribute.has(k); }
  removeAttribute(k: string) { this.attribute.delete(k); }
  addEventListener() {} removeEventListener() {}
  querySelector() { return null; } querySelectorAll() { return []; }
  getBoundingClientRect() { return { width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, x: 0, y: 0 }; }
  html() {
    const a = [...this.attribute].map(([k, v]) => ` ${k}="${inAttr(v)}"`).join('');
    return `<${this.localName}${a}>${this.innerHTML}</${this.localName}>`;
  }
  get innerHTML() { return this.childNodes.map((c) => c.html()).join(''); }
  set innerHTML(t: string) { if (t) throw new Error('innerHTML setzen geht hier nicht'); this.textContent = ''; }
  get outerHTML() { return this.html(); }
}

const baumDokument = {
  nodeType: 9,
  createElementNS: (ns: string | null, name: string) => new Element(ns, name),
  createElement: (name: string) => new Element(HTML_NS, String(name).toLowerCase()),
  createTextNode: (t: string) => new TextKnoten(String(t)),
};

// Ein <div> aus document.createElement ist ab jetzt so ein Knoten; alles andere (z. B. <canvas>) bleibt, wie es war.
if (g.document) {
  const vorher = g.document.createElement;
  g.document.createElement = function (name = 'div', ...rest) {
    return String(name).toLowerCase() === 'div' ? baumDokument.createElement('div') : vorher.call(this, name, ...rest);
  };
  g.document.createTextNode ??= baumDokument.createTextNode;
}
