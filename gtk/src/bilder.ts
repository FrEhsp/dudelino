// Bilder für die Oberfläche lesen: aufrecht (Handyfotos sind oft nur per Vermerk gedreht), mit einer Grenze für die
// Pixelzahl vor dem Auspacken, und große abseits des Hauptfadens, damit das Fenster nicht steht.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gdk from 'gi://Gdk?version=4.0';
import GdkPixbuf from 'gi://GdkPixbuf';
import { pictureSizeFromHead, readJpegOrientation, sniffImageType } from '../../src/core/stickers/image';

/** So viele Pixel werden höchstens ausgepackt (wie normalizeCover im Kern): JPEG liest der Lader gleich kleiner. */
const PUNKTE_MAX = 80_000_000, PUNKTE_MAX_JPEG = 250_000_000;
/** Ab hier liest ein eigener Faden, darunter geht es im Hauptfaden schneller. */
const PUNKTE_GROSS = 4_000_000;

/** WebP liest das System nur mit dem Paket webp-pixbuf-loader. */
const webpDa = GdkPixbuf.Pixbuf.get_formats().some((f) => f.get_name() === 'webp');
/** Endungen für den Dateidialog: nur, was sich hier auch öffnen lässt. */
export const bildEndungen = (liste: string[]) => (webpDa ? [...liste] : liste.filter((e) => e !== 'webp'));

const strom = (b: Uint8Array) => Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(b));

/** Größe laut Dateianfang; wirft bei Bildern, die den Speicher füllen würden. */
function groesse(b: Uint8Array) {
  const g = pictureSizeFromHead(b);
  if (g && g.width * g.height > (sniffImageType(b) === 'image/jpeg' ? PUNKTE_MAX_JPEG : PUNKTE_MAX)) throw new Error(`Das Bild ist mit ${g.width} × ${g.height} Pixeln zu groß.`);
  return g;
}
/** Zielgröße [längste Kante], wenn das Bild kleiner gelesen werden soll. `kurz`: die kurze Seite soll `kante` lang bleiben. */
function kleiner(g, kante: number, kurz = false) {
  if (!g) return 0;
  const lang = Math.max(g.width, g.height), k = kante / (kurz ? Math.min(g.width, g.height) : lang);
  return k < 1 ? Math.max(1, Math.round(lang * k)) : 0;
}

/** Aufrecht, und kleiner, falls der Dateianfang die Größe nicht verriet (TIFF, SVG). */
function fertigMachen(pb0, kante: number, kurz: boolean) {
  const pb = pb0.apply_embedded_orientation() ?? pb0, g = { width: pb.get_width(), height: pb.get_height() }, n = kleiner(g, kante, kurz);
  if (!n) return pb;
  const k = n / Math.max(g.width, g.height);
  return pb.scale_simple(Math.max(1, Math.round(g.width * k)), Math.max(1, Math.round(g.height * k)), GdkPixbuf.InterpType.BILINEAR);
}

/** Ein Bild als Pixbuf, aufrecht, längste Kante höchstens `kante`. */
export function pixbufGleich(b: Uint8Array, kante: number, kurz = false) {
  const n = kleiner(groesse(b), kante, kurz);
  const pb = n ? GdkPixbuf.Pixbuf.new_from_stream_at_scale(strom(b), n, n, true, null) : GdkPixbuf.Pixbuf.new_from_stream(strom(b), null);
  return fertigMachen(pb, kante, kurz);
}

/** Wie pixbufGleich, große Bilder in einem eigenen Faden. */
export async function pixbufLesen(b: Uint8Array, kante: number, kurz = false) {
  const g = groesse(b);
  if (g ? g.width * g.height <= PUNKTE_GROSS : b.length < 200_000) return pixbufGleich(b, kante, kurz);
  const n = kleiner(g, kante, kurz);
  return new Promise<any>((ok, nein) => {
    const fertig = (_s, r) => { try { ok(fertigMachen(GdkPixbuf.Pixbuf.new_from_stream_finish(r), kante, kurz)); } catch (e) { nein(e); } };
    if (n) GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(strom(b), n, n, true, null, fertig);
    else GdkPixbuf.Pixbuf.new_from_stream_async(strom(b), null, fertig);
  });
}

/** Ein Pixbuf als GTK-Textur (die Pixel, ohne Umweg). */
export function texturAusPixbuf(pb): Gdk.Texture {
  return Gdk.MemoryTexture.new(pb.get_width(), pb.get_height(), pb.get_has_alpha() ? Gdk.MemoryFormat.R8G8B8A8 : Gdk.MemoryFormat.R8G8B8, pb.read_pixel_bytes(), pb.get_rowstride());
}

/** Ein Bild als Textur, höchstens `kante` Pixel lang; null, wenn es sich nicht lesen lässt. */
export function kleineTextur(b: Uint8Array | null | undefined, kante: number): Gdk.Texture | null {
  if (!b) return null;
  try { return texturAusPixbuf(pixbufGleich(b, kante)); } catch { return null; }
}

/** Ein Bild als Textur in seiner Größe (gewöhnliche Cover); sehr große und gedrehte liest der Pixbuf-Lader. */
export function textur(b?: Uint8Array | null): Gdk.Texture | null {
  if (!b) return null;
  try {
    const g = groesse(b);
    if (g && g.width * g.height <= PUNKTE_GROSS && readJpegOrientation(b) === 1) return Gdk.Texture.new_from_bytes(new GLib.Bytes(b));
  } catch { return kleineTextur(b, 2000); }
  return kleineTextur(b, 2000);
}
