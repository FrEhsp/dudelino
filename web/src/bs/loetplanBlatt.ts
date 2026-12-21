// Lötplan pictures from vector files, and the sheets for print, PDF and "Bild speichern" (src/bs/loetplan.tsx).
//
// - Layer files (bs-loetplan/gesamt/schichten/<name>.svgz, built by the Lötplan thread): one SVG per plan with every
//   step as a layer. Each part group and each leg carries data-schritt="N" (1 = base plan, then one extra per step) and
//   data-art="teil" or "draht"; the <svg> carries data-schritte and data-blass. Step k: everything with data-schritt > k
//   hidden, the wire groups of earlier steps faded to data-blass. That is the same picture as the old -schrittk.png.
// - Print, PDF and picture are drawn from the vector file at about 300 dpi (Audit L5); the PNG is the fallback when the
//   browser cannot unpack .svgz (no DecompressionStream) or the file does not load.
import { useEffect, useState } from 'preact/hooks';
import { ohneTeile } from './ui';

/** The text of an .svgz (or plain .svg): unpacked here, since servers send it without "Content-Encoding: gzip". */
export async function vektorText(url: string): Promise<string> {
  if (typeof DecompressionStream === 'undefined') throw new Error('Der Browser kann das Vektorbild nicht entpacken.');
  const r = await fetch(url);
  if (!r.ok) throw new Error(r.status === 404 ? 'Bild nicht gefunden' : `Bild nicht geladen (${r.status})`);
  const roh = new Uint8Array(await r.arrayBuffer());
  if (roh[0] === 0x1f && roh[1] === 0x8b) return new Response(new Blob([roh as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
  return new TextDecoder().decode(roh);
}

/** The direct speaker wires of each plan picture (bs-loetplan/lautsprecher.json, built from the .fzz; see vite.bs.config.ts). */
let lsListe: Promise<Record<string, string[]>> | null = null;
export function useLautsprecherDraehte(basis: string, bildPfad: string | undefined): string[] | undefined {
  const [liste, setListe] = useState<Record<string, string[]> | null>(null);
  useEffect(() => {
    if (!bildPfad || liste) return;
    lsListe ??= fetch(`${basis}lautsprecher.json`).then((r) => (r.ok ? r.json() : {})).catch(() => { lsListe = null; return {}; });
    let an = true;
    void lsListe.then((l) => { if (an) setListe(l); });
    return () => { an = false; };
  }, [bildPfad]);
  return bildPfad && liste ? liste[bildPfad] : undefined;
}

// The last few layer files, parsed: stepping through a plan needs no new download and no new parse.
const SCHICHTEN_MAX = 4;
const schichtenCache = new Map<string, Promise<Document>>();
export function ladeSchichten(url: string): Promise<Document> {
  let p = schichtenCache.get(url);
  if (!p) {
    p = vektorText(url).then((t) => {
      const doc = new DOMParser().parseFromString(t, 'image/svg+xml');
      if (doc.getElementsByTagName('parsererror').length || doc.documentElement.nodeName !== 'svg') throw new Error('Plan-Datei ist beschädigt.');
      return doc;
    });
    p.catch(() => schichtenCache.delete(url));
    schichtenCache.set(url, p);
    while (schichtenCache.size > SCHICHTEN_MAX) schichtenCache.delete(schichtenCache.keys().next().value!);
  }
  return p;
}

/** How many steps the layer file has (data-schritte). */
export const schrittZahl = (doc: Document) => Number(doc.documentElement.getAttribute('data-schritte')) || 1;

/**
 * The SVG text of step k (1 = base plan), or of the whole plan (k null: every layer, nothing faded); `ohne`: parts left out.
 * `grund`: in step k only the base-plan text step with this key (data-grund, order in data-grund-folge on the <svg>):
 * later text steps hidden, wires of earlier ones faded (GTK 0.4.97, Audit 0.4.95, Lötplan-Thread 26.11.).
 */
export function schrittSvg(doc: Document, k: number | null, ohne?: string[], grund?: string): string {
  const blass = doc.documentElement.getAttribute('data-blass') || '0.22';
  const folge = (doc.documentElement.getAttribute('data-grund-folge') ?? '').split(' ').filter(Boolean);
  const g = k !== null && grund ? folge.indexOf(grund) : -1;
  for (const el of Array.from(doc.querySelectorAll('[data-lp-ohne]'))) { el.removeAttribute('data-lp-ohne'); if (!el.hasAttribute('data-schritt')) el.removeAttribute('display'); }
  for (const el of Array.from(doc.querySelectorAll('[data-schritt]'))) {
    const s = Number(el.getAttribute('data-schritt'));
    // The opacity the file had, kept for the next step.
    if (!el.hasAttribute('data-lp-op')) el.setAttribute('data-lp-op', el.getAttribute('opacity') ?? '');
    const gi = g >= 0 ? folge.indexOf(el.getAttribute('data-grund') ?? '') : -1;
    if (k !== null && (s > k || (s === k && gi > g))) el.setAttribute('display', 'none');
    else el.removeAttribute('display');
    const vorher = el.getAttribute('data-lp-op');
    if (k !== null && (s < k || (s === k && gi >= 0 && gi < g)) && el.getAttribute('data-art') === 'draht' && el.localName === 'g') el.setAttribute('opacity', blass);
    else if (vorher) el.setAttribute('opacity', vorher);
    else el.removeAttribute('opacity');
  }
  if (ohne?.length) {
    const weg = new Set(ohne);
    for (const el of Array.from(doc.querySelectorAll('g[partID]'))) if (weg.has(el.getAttribute('partID')!)) { el.setAttribute('display', 'none'); el.setAttribute('data-lp-ohne', ''); }
  }
  return new XMLSerializer().serializeToString(doc);
}

/**
 * The picture of step k of a layer file as an object URL (k null: the whole plan). `fehler`: it cannot be shown here
 * (old browser, no network, broken file); the page then shows the PNG of the whole plan and says so.
 */
export function useSchichtBild(url: string | undefined, k: number | null, ohne?: string[], grund?: string): { src?: string; fehler?: string } {
  const [bild, setBild] = useState<{ key: string; src?: string; fehler?: string } | null>(null);
  const key = `${url}#${k}${grund ? `:${grund}` : ''}?${ohne?.join(',') ?? ''}`;
  useEffect(() => {
    if (!url) return;
    let an = true;
    let src: string | undefined;
    ladeSchichten(url).then(
      (doc) => {
        if (!an) return;
        src = URL.createObjectURL(new Blob([schrittSvg(doc, k, ohne, grund)], { type: 'image/svg+xml' }));
        setBild({ key, src });
      },
      (e) => { if (an) setBild({ key, fehler: e instanceof Error ? e.message : String(e) }); },
    );
    return () => { an = false; if (src) setTimeout(() => URL.revokeObjectURL(src!), 2000); };
  }, [key]);
  return bild && bild.key === key ? { src: bild.src, fehler: bild.fehler } : {};
}

/* ------------------------------------------------------------------ sheets for print, PDF and picture */

/** Where a picture of a sheet comes from: the vector file first, the PNG when that does not work. */
export interface BildQuelle {
  /** An .svgz (or .svg) of the picture. */
  vektor?: string;
  /** A layer file and the step to show (null: all). */
  schichten?: { url: string; k: number | null; grund?: string };
  png?: string;
  /** Parts (partID) the vector picture leaves out (direct speaker wires when an extra takes the speaker). */
  ohne?: string[];
}
/** A line under the picture: a wire with its colour, or a note (warn: with a warning sign). */
export interface BlattZeile { text: string; farbe?: string | null; warn?: boolean }
export interface Blatt { bild: BildQuelle; titel?: string; zeilen?: BlattZeile[] }

/** A4 at about 300 dpi. */
const PX = 12;
const RAND = 10;

async function svgText(q: BildQuelle): Promise<string | null> {
  try {
    if (q.schichten) return schrittSvg(await ladeSchichten(q.schichten.url), q.schichten.k, q.ohne, q.schichten.grund);
    if (q.vektor) { const t = await vektorText(q.vektor); return q.ohne?.length ? ohneTeile(t, q.ohne) : t; }
  } catch { /* the PNG then */ }
  return null;
}

function bildAus(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  return new Promise((ok, nein) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => nein(new Error('Bild ließ sich nicht malen.'));
    i.src = url;
  }).finally(() => setTimeout(() => URL.revokeObjectURL(url), 0)) as Promise<HTMLImageElement>;
}

/** The picture of a sheet, ready to draw, with its size. `vektor`: drawn from the vector file (sharp at any size). */
async function holeBild(q: BildQuelle): Promise<{ img: HTMLImageElement; w: number; h: number; vektor: boolean }> {
  const svg = await svgText(q);
  if (svg) {
    try {
      const img = await bildAus(new Blob([svg], { type: 'image/svg+xml' }));
      if (img.naturalWidth > 0 && img.naturalHeight > 0) return { img, w: img.naturalWidth, h: img.naturalHeight, vektor: true };
    } catch { /* the PNG then */ }
  }
  if (!q.png) throw new Error('Bild nicht gefunden');
  const r = await fetch(q.png);
  if (!r.ok) throw new Error(r.status === 404 ? 'Bild nicht gefunden' : `Bild nicht geladen (${r.status})`);
  const img = await bildAus(await r.blob());
  return { img, w: img.naturalWidth, h: img.naturalHeight, vektor: false };
}

/** The proportions of the first picture: wide plans go on a landscape sheet (as the GTK app). */
export async function bildMasse(q: BildQuelle): Promise<{ w: number; h: number }> {
  const b = await holeBild(q);
  return { w: b.w, h: b.h };
}

function zeilenUmbruch(g: CanvasRenderingContext2D, text: string, breite: number): string[] {
  const out: string[] = [];
  let z = '';
  for (const wort of text.split(/\s+/)) {
    const t = z ? `${z} ${wort}` : wort;
    if (z && g.measureText(t).width > breite) { out.push(z); z = wort; } else z = t;
  }
  if (z) out.push(z);
  return out;
}

const alsPng = (c: HTMLCanvasElement) => new Promise<Blob>((ok, nein) => c.toBlob((x) => (x ? ok(x) : nein(new Error('Bild ließ sich nicht malen.'))), 'image/png'));

/** One sheet as a picture: white A4 (landscape when `quer`), title at the top, the plan, the lines under it. */
async function blattBild(b: Blatt, quer: boolean): Promise<Blob> {
  const W = quer ? 297 : 210, H = quer ? 210 : 297;
  const c = document.createElement('canvas');
  c.width = Math.round(W * PX); c.height = Math.round(H * PX);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1f1a16'; g.textBaseline = 'top';
  const innen = (W - 2 * RAND) * PX;
  let oben = RAND * PX;
  if (b.titel) {
    g.font = `bold ${4.6 * PX}px sans-serif`;
    g.fillText(b.titel, RAND * PX, oben, innen);
    oben += 7.5 * PX;
  }
  // The lines under the picture, at most a third of the sheet.
  g.font = `${3.5 * PX}px sans-serif`;
  const zh = 5 * PX;
  const zeilen = (b.zeilen ?? []).flatMap((z) => zeilenUmbruch(g, z.text, innen - 6 * PX).map((t, i) => ({ ...z, text: t, erste: i === 0 })));
  const max = Math.floor((H * PX) / 3 / zh);
  const gezeigt = zeilen.length > max ? [...zeilen.slice(0, max - 1), { text: '…', erste: true }] : zeilen;
  const unten = (H - RAND) * PX - gezeigt.length * zh - (gezeigt.length ? 3 * PX : 0);
  const bild = await holeBild(b.bild);
  const fw = innen, fh = unten - oben;
  const s = Math.min(fw / bild.w, fh / bild.h);
  const bw = bild.w * s, bh = bild.h * s;
  g.drawImage(bild.img, RAND * PX + (fw - bw) / 2, oben + (fh - bh) / 2, bw, bh);
  let y = unten + 3 * PX;
  for (const z of gezeigt) {
    const x = RAND * PX;
    if (z.erste && 'farbe' in z && z.farbe) {
      g.beginPath(); g.arc(x + 1.6 * PX, y + 1.9 * PX, 1.4 * PX, 0, 2 * Math.PI);
      g.fillStyle = z.farbe; g.fill(); g.lineWidth = 0.25 * PX; g.strokeStyle = '#8a8174'; g.stroke();
    } else if (z.erste && 'warn' in z && z.warn) {
      g.fillStyle = '#9c6e03'; g.font = `bold ${3.5 * PX}px sans-serif`; g.fillText('!', x + 1.1 * PX, y); g.font = `${3.5 * PX}px sans-serif`;
    }
    g.fillStyle = '#1f1a16';
    g.fillText(z.text, x + 5 * PX, y, innen - 5 * PX);
    y += zh;
  }
  try {
    return await alsPng(c);
  } catch (e) {
    // A browser that does not trust a drawn SVG (tainted canvas): the PNG instead.
    if (bild.vektor && b.bild.png) return blattBild({ ...b, bild: { png: b.bild.png } }, quer);
    throw e;
  }
}

/** All sheets as pictures, the same orientation for all (from the first picture). */
export async function blaetter(liste: Blatt[]): Promise<{ bilder: Blob[]; quer: boolean }> {
  const m = await bildMasse(liste[0].bild);
  const quer = m.h < m.w;
  const bilder: Blob[] = [];
  for (const b of liste) bilder.push(await blattBild(b, quer));
  return { bilder, quer };
}

/** The sheets as one PDF (A4, one sheet a page). */
export async function blaetterPdf(liste: { bilder: Blob[]; quer: boolean }): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const W = liste.quer ? 297 : 210, H = liste.quer ? 210 : 297;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: liste.quer ? 'landscape' : 'portrait' });
  for (const [i, b] of liste.bilder.entries()) {
    if (i) doc.addPage('a4', liste.quer ? 'landscape' : 'portrait');
    doc.addImage(new Uint8Array(await b.arrayBuffer()), 'PNG', 0, 0, W, H, undefined, 'FAST');
  }
  return doc.output('blob');
}

/** The plan alone as a PNG, about 3300 px wide (like the GTK app), from the vector file; else the PNG file itself. */
export async function planPng(q: BildQuelle): Promise<Blob> {
  const b = await holeBild(q);
  if (!b.vektor && q.png) return fetch(q.png).then((r) => r.blob());
  const s = 3300 / b.w;
  const c = document.createElement('canvas');
  c.width = 3300; c.height = Math.round(b.h * s);
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(b.img, 0, 0, c.width, c.height);
  try { return await alsPng(c); } catch (e) { if (q.png) return fetch(q.png).then((r) => r.blob()); throw e; }
}
