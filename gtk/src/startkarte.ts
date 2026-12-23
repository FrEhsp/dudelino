// Startkarte (Frank 14.11.2026): Die Logo-Karte zeigt statt des gelben Felds ein echtes Cover, beim Start einmal
// zufällig gewählt. Zuerst die Cover der steckenden SD-Karte, dann gemerkte Boxen, dann zuletzt gesehene Karten-Cover, sonst Entdecken-Cover aus dem Cache,
// das bisherige Logo. Form im NFC-Kartenmaß 86 × 54 (logo-cover-test/einbau/AUFTRAG.md).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import { kv } from '../../src/platform/web/idb';
import { memoryCatalog, parseBoxMemory, type MemoryThumbs } from '../../src/core/tonuino/remember';
import { bild } from './pfade';
import { pixbufGleich } from './bilder';
import { peekKept, teaserIndex } from '../../src/features/sources/state';
import { card } from '../../src/app/state';

export interface Startkarte { bytes: Uint8Array; titel?: string; tipp?: string; ruecken: string; klappe: string; quelle?: string; folge?: string }

/** Von entdecken.ts gesetzt: lädt Cover in den Cache (über die normale Cover-Warteschlange). */
export let vorladen: ((urls: string[]) => void) | null = null;
export function setzeVorladen(f: (urls: string[]) => void) { vorladen = f; }

// eslint-disable-next-line @typescript-eslint/no-unused-vars

const zufall = <T>(a: readonly T[]): T | undefined => a[Math.floor(Math.random() * a.length)];

async function eigene(): Promise<Startkarte | null> {
  const keys = (await kv.keys('box-memory-thumbs:')) as string[];
  const kandidaten: { id: string; ordner: string; data: Uint8Array }[] = [];
  for (const k of keys) {
    const t = (await kv.get<MemoryThumbs>(k)) ?? {};
    for (const [ordner, th] of Object.entries(t)) if (th?.data?.length) kandidaten.push({ id: k.slice('box-memory-thumbs:'.length), ordner, data: th.data });
  }
  const w = zufall(kandidaten);
  if (!w) return null;
  let titel: string | undefined;
  try { const m = parseBoxMemory(await kv.get('box-memory:' + w.id)); titel = (m && memoryCatalog(m)?.folders[w.ordner]?.title) || undefined; } catch { /* ohne Titel */ }
  return mitFarben({ bytes: w.data, titel });
}

/** Cover der gerade steckenden SD-Karte; auf den Karten-Scan beim Start höchstens 3 s warten (Frank 14.11.). */
async function vonKarte(): Promise<Startkarte | null> {
  // Ohne Karte nur kurz warten (Frank 15.11.: erst lange das alte Logo); läuft ein Scan, bis zu 3 s.
  for (let i = 0; i < 30 && (card.value ? card.value.status === 'scanning' : i < 4); i++) await new Promise((r) => setTimeout(r, 100));
  const c = card.value;
  if (!c || c.status !== 'ready' || !c.covers?.size) return null;
  const ordner = Object.entries(c.catalog?.folders ?? {}).filter(([, f]) => f.cover && c.covers.get(f.cover)?.length);
  for (const [, f] of ordner.sort(() => Math.random() - 0.5).slice(0, 5)) {
    const k = mitFarben({ bytes: c.covers.get(f.cover!)!, titel: f.title || undefined });
    if (k) return k;
  }
  return null;
}

// Cover der zuletzt gesehenen Karten für die Startkarte, unabhängig von „Boxen merken“ (Frank 14.11.):
// höchstens 12 kleine JPEGs (600 px, scharf auch auf HiDPI) im Cache, die ältesten fliegen raus.
const merkOrdner = GLib.build_filenamev([GLib.get_user_cache_dir(), 'tonuino-studio-gtk', 'startkarte']);
const merkIndex = GLib.build_filenamev([merkOrdner, 'index.json']);
const MERK_MAX = 12;
type Gemerkt = { datei: string; titel?: string; zeit: number };
function merkListe(): Gemerkt[] {
  try { const l = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(merkIndex)[1])); return Array.isArray(l) ? l : []; } catch { return []; }
}
let zuletztGemerkt = '';
/** Welche Cover als Nächstes verkleinert und gemerkt werden; sie warten, bis das Regal längst steht. */
let merkUhr = 0;
function karteMerken() {
  const c = card.value;
  if (!c || c.status !== 'ready' || !c.covers?.size) return;
  const ordner = Object.values(c.catalog?.folders ?? {}).filter((f) => f.cover && c.covers.get(f.cover)?.length);
  const schluessel = ordner.map((f) => f.cover).join('|');
  if (!ordner.length || schluessel === zuletztGemerkt) return;
  zuletztGemerkt = schluessel;
  // Erst nach dem Start und einzeln: zwölf Cover auf einmal hielten das Regal an (jedes wird ausgepackt, verkleinert, gespeichert).
  const offen = ordner.sort(() => Math.random() - 0.5).slice(0, MERK_MAX), jetzt = Date.now(), neu: Gemerkt[] = [];
  if (merkUhr) GLib.source_remove(merkUhr);
  merkUhr = GLib.timeout_add(GLib.PRIORITY_LOW, 4000, () => {
    merkUhr = GLib.timeout_add(GLib.PRIORITY_LOW, 150, () => {
      try {
        const f = offen.pop();
        if (f) { const bytes = c.covers.get(f.cover!); if (bytes?.length) neu.push({ datei: merkeCover(bytes), titel: f.title || undefined, zeit: jetzt }); return GLib.SOURCE_CONTINUE; }
        const da = new Set(neu.map((x) => x.datei));
        const liste = [...merkListe().filter((x) => !da.has(x.datei)), ...neu].sort((a, b) => b.zeit - a.zeit);
        for (const x of liste.slice(MERK_MAX)) GLib.unlink(GLib.build_filenamev([merkOrdner, x.datei]));
        GLib.file_set_contents(merkIndex, JSON.stringify(liste.slice(0, MERK_MAX)));
      } catch (e) { printerr(`startkarte merken: ${e}`); if (offen.length) return GLib.SOURCE_CONTINUE; }
      merkUhr = 0;
      return GLib.SOURCE_REMOVE;
    });
    return GLib.SOURCE_REMOVE;
  });
}
/** Ein Cover verkleinert in den Cache legen (höchstens 600 px); gibt den Dateinamen zurück. */
function merkeCover(bytes: Uint8Array): string {
  GLib.mkdir_with_parents(merkOrdner, 0o700);
  const datei = GLib.compute_checksum_for_bytes(GLib.ChecksumType.SHA1, new GLib.Bytes(bytes)) + '.jpg';
  const pfad = GLib.build_filenamev([merkOrdner, datei]);
  if (!GLib.file_test(pfad, GLib.FileTest.EXISTS)) {
    const pb = pixbuf(bytes)!;
    const k = 600 / Math.max(pb.get_width(), pb.get_height());
    const klein = k < 1 ? pb.scale_simple(Math.round(pb.get_width() * k), Math.round(pb.get_height() * k), GdkPixbuf.InterpType.HYPER) : pb;
    klein?.savev(pfad, 'jpeg', ['quality'], ['90']);
  }
  return datei;
}
card.subscribe(() => { try { karteMerken(); } catch { /* nächstes Mal */ } });

function ausCache(): Startkarte | null {
  const da = merkListe().filter((x) => GLib.file_test(GLib.build_filenamev([merkOrdner, x.datei]), GLib.FileTest.EXISTS)).sort(() => Math.random() - 0.5);
  for (const x of da.slice(0, 5)) {
    try { const k = mitFarben({ bytes: GLib.file_get_contents(GLib.build_filenamev([merkOrdner, x.datei]))[1], titel: x.titel }); if (k) return k; } catch { /* nächstes */ }
  }
  return null;
}

const coverOrdner = GLib.build_filenamev([GLib.get_user_cache_dir(), 'tonuino-studio-gtk', 'cover']);
/**
 * Entdecken-Cover nur aus einer festen Liste klar erkennbarer Sendungs-Cover (Frank 14.11.: „Alles, was man
 * nicht klar erkennt, das kann raus“), nur für Sendungen, die die Entdecken-Liste gerade hat. Keine Folgen-Cover.
 */
async function entdecken(): Promise<Startkarte | null> {
  let erlaubt: { id: string; titel: string; cover: string }[] = [];
  try { erlaubt = JSON.parse(new TextDecoder().decode(GLib.file_get_contents(bild('startkarte-erlaubt.json'))[1])).erlaubt ?? []; } catch { return null; }
  try { peekKept(); } catch { return null; }
  for (let i = 0; i < 15 && !teaserIndex.peek(); i++) await new Promise((r) => setTimeout(r, 100));
  const index = teaserIndex.peek();
  if (!index) return null;
  const ids = new Set((index.entries ?? []).map((e) => e.id));
  const vorrat = erlaubt.filter((x) => ids.has(x.id) && x.cover);
  const datei = (url: string) => GLib.build_filenamev([coverOrdner, GLib.compute_checksum_for_string(GLib.ChecksumType.SHA1, url, -1)]);
  const da = vorrat.filter((x) => GLib.file_test(datei(x.cover), GLib.FileTest.EXISTS)).sort(() => Math.random() - 0.5);
  // Fehlende im Hintergrund laden, fürs nächste Mal.
  const fehlen = vorrat.filter((x) => !da.includes(x)).map((x) => x.cover);
  if (fehlen.length) vorladen?.(fehlen);
  for (const x of da.slice(0, 5)) {
    try {
      const [, b] = GLib.file_get_contents(datei(x.cover));
      const k = mitFarben({ bytes: b, titel: x.titel });
      if (k) return { ...k, quelle: x.id };
    } catch { /* nächstes */ }
  }
  return null;
}

/** Häufigste kräftige Farbe des Covers (Gelbtöne abgewertet), wie farben.py. */
function mitFarben(k: { bytes: Uint8Array; titel?: string }): Startkarte | null {
  let pb;
  try { pb = pixbuf(k.bytes)?.scale_simple(48, 48, GdkPixbuf.InterpType.BILINEAR); } catch { return null; }
  if (!pb) return null;
  const px = pb.get_pixels(), n = pb.get_n_channels(), rs = pb.get_rowstride();
  const faecher = Array.from({ length: 24 }, () => ({ w: 0, h: 0, s: 0 }));
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    const o = y * rs + x * n;
    const [h, l, s] = hls(px[o] / 255, px[o + 1] / 255, px[o + 2] / 255);
    const w = s ** 1.2 * (l > 0.15 && l < 0.85 ? 1 : 0.2) * (h > 0.11 && h < 0.22 ? 0.25 : 1);
    const f = faecher[Math.floor(h * 24) % 24];
    f.w += w; f.h += h * w; f.s += s * w;
  }
  const best = faecher.reduce((a, b) => (b.w > a.w ? b : a));
  const h = best.w ? best.h / best.w : 0.8, s = Math.max(Math.min(best.w ? best.s / best.w : 0.5, 0.75), 0.35);
  return { ...k, ruecken: hex(rgb(h, 0.38, s)), klappe: hex(rgb(h, 0.92, Math.min(s, 0.55))) };
}

function pixbuf(bytes: Uint8Array, breite?: number, hoehe?: number) {
  if (!breite || !hoehe) return pixbufGleich(bytes, 1200);
  const l = new GdkPixbuf.PixbufLoader();
  l.connect('size-prepared', (ld) => ld.set_size(breite, hoehe));
  l.write_bytes(new GLib.Bytes(bytes)); l.close();
  return l.get_pixbuf();
}
function hls(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, l, 0];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : mx === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, l, s];
}
function rgb(h: number, l: number, s: number): number[] {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const hex = (c: number[]) => '#' + c.map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');

let gewaehlt: Promise<Startkarte | null> | null = null;
/** Einmal pro Start: Kopf und Startseite zeigen dasselbe Cover. */
export function startkarte(): Promise<Startkarte | null> {
  gewaehlt ??= (async () => {
    if (GLib.getenv('TONUINO_STARTKARTE') === 'aus') return null;
    try { const e = await vonKarte(); if (e) return e; } catch (e) { printerr(`startkarte karte: ${e}`); }
    try { const e = await eigene(); if (e) return e; } catch (e) { printerr(`startkarte eigene: ${e}`); }
    try { const e = ausCache(); if (e) return e; } catch (e) { printerr(`startkarte cache: ${e}`); }
    // Kein eigenes Cover: Entdecken-Cover aus dem Cache (Frank 14.11.: keine gemeinfreien Bilder).
    return await entdecken().catch(() => null);
  })();
  return gewaehlt;
}

/** Die Karte als Bild, `breite` Pixel breit (doppelt für scharfe Ränder). */
export function kartenTextur(k: Startkarte, breite: number): Gdk.Texture | null {
  try {
    const mime = k.bytes[0] === 0x89 ? 'image/png' : k.bytes[0] === 0x52 ? 'image/webp' : 'image/jpeg';
    // Das Cover vorher quadratisch zuschneiden: librsvg kann „slice“, aber so bleibt es sicher scharf.
    const pb = pixbuf(k.bytes);
    if (!pb) return null;
    const seite = Math.min(pb.get_width(), pb.get_height());
    // Doppelt so fein wie im fertigen Bild (54 von 86 Einheiten), nicht mehr: das PNG dazwischen kostete für das kleine Logo 40 ms.
    const kante = Math.min(seite, 600, Math.ceil((breite * 54 * 2) / 86));
    const quad = pb.new_subpixbuf(Math.floor((pb.get_width() - seite) / 2), Math.floor((pb.get_height() - seite) / 2), seite, seite)
      .scale_simple(kante, kante, GdkPixbuf.InterpType.HYPER);
    const [ok, png] = quad.save_to_bufferv('png', [], []);
    if (!ok) return null;
    void mime;
    const b64 = GLib.base64_encode(png);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 86 54">
<path d="M3.2 0H13V54H3.2Q0 54 0 50.8V3.2Q0 0 3.2 0Z" fill="${k.ruecken}"/><rect x="1.82" y="4.16" width="9.36" height="6.24" rx="3.12" fill="#fffef9"/><path d="M6.5 47.5V22.68" stroke="#fffef9" stroke-width="2.21" stroke-linecap="round" opacity=".9"/>
<image xlink:href="data:image/png;base64,${b64}" x="14.4" y="0" width="54" height="54" preserveAspectRatio="none"/>
<path d="M69.8 0H82.8Q86 0 86 3.2V50.8Q86 54 82.8 54H69.8Z" fill="${k.klappe}"/><path d="M72.6 9H83.2M72.6 16H79.6" stroke="${k.ruecken}" stroke-width="3.2" stroke-linecap="round"/></svg>`;
    const karte = pixbuf(new TextEncoder().encode(svg), breite, Math.round((breite * 54) / 86));
    return karte ? Gdk.Texture.new_for_pixbuf(karte) : null;
  } catch (e) { printerr(`startkarte: ${e}`); return null; }
}
void Gio;
