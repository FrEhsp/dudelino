// Zeichnet einen Lötplan (.svgz) in eigener Größe, in einem eigenen Prozess, damit die App beim Zoomen nicht stockt.
// Aufruf: gjs -m lp-zeichnen.js EIN.svgz BREITE [roh|png|rahmen] [RAHMEN]
//  roh (Standard): auf stdout 12 Byte Kopf (Breite, Höhe, Zeilenlänge als uint32 LE), dann die RGBA-Pixel.
//    Mit RAHMEN „x0,y0,x1,y1,z“ (Anteile 0–1, aus „rahmen“): nur dieser Ausschnitt, BREITE gilt für ihn; z = 0: ohne Fritzing-Zeichen.
//  png: auf stdout ein PNG des ganzen Plans auf weißem Grund (für das PDF), ohne Ausschnitt.
//  rahmen: auf stdout „x0,y0,x1,y1,z“: der Ausschnitt um die Schaltung (was nicht weiß ist) mit kleinem Rand. Das
//    Fritzing-Zeichen zählt nicht mit; es bleibt nur, wenn es ganz im Ausschnitt liegt (z = 1), sonst stünde ein Rest am Rand.
// Fehler: Text auf stderr, Rückgabe 1.
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import System from 'system';
// Neuere GLib: GioUnix (sonst warnt Gio.UnixOutputStream bei jedem Aufruf); ältere: noch in Gio.
let Ausgabe;
try { Ausgabe = (await import('gi://GioUnix')).default.OutputStream; } catch { Ausgabe = Gio.UnixOutputStream; }
const [roh, breite, art = 'roh', rahmenText] = ARGV;
// „DATEI.svgz#k“: nur Schritt k zeigen (Ebenen mit data-schritt, frühere Drähte blass), Lötplan-Thread 13.11.
// „…?ohne=ID,ID“: diese Teile (partID) weglassen, z. B. die direkten Lautsprecher-Drähte, wenn ein Extra den Lautsprecher übernimmt (Audit R3, Lötplan 1).
const [vorne, ohneText] = roh.split('?ohne=');
// „DATEI.svgz#k:key“: im Schritt k nur der Text-Schritt „key“ des Grundplans (data-grund, Reihenfolge in data-grund-folge):
// spätere Text-Schritte ausgeblendet, Drähte früherer blass (Audit 0.4.95, Lötplan 26.11.).
const [ein, schrittVoll] = vorne.split('#');
const [schrittText, grundKey] = (schrittVoll ?? '').split(':');
const ohne = new Set((ohneText ?? '').split(',').filter(Boolean));
/** Der SVG-Text mit Schritt und weggelassenen Teilen. */
function svgText() {
  const k = schrittText ? Number(schrittText) : Infinity;
  const strom = new Gio.ConverterInputStream({ base_stream: Gio.File.new_for_path(ein).read(null), converter: new Gio.ZlibDecompressor({ format: Gio.ZlibCompressorFormat.GZIP }) });
  const teile = [];
  for (;;) { const b = strom.read_bytes(1 << 20, null); if (!b.get_size()) break; teile.push(b.toArray()); }
  let svg = new TextDecoder().decode(teile.length === 1 ? teile[0] : Uint8Array.from(teile.flatMap((t) => [...t])));
  const blass = (svg.match(/data-blass="([\d.]+)"/) ?? [])[1] ?? '0.22';
  const folge = ((svg.match(/data-grund-folge="([^"]*)"/) ?? [])[1] ?? '').split(' ').filter(Boolean);
  const g = grundKey ? folge.indexOf(grundKey) : -1;
  if (ohne.size) svg = svg.replace(/<g(\s[^>]*?partID="(\d+)"[^>]*?)>/g, (ganz, attr, id) => (ohne.has(id) ? `<g${attr} display="none">` : ganz));
  if (schrittText) svg = svg.replace(/<(\w+)(\s[^>]*?data-schritt="(\d+)"[^>]*?)(\/?)>/g, (ganz, tag, attr, n, zu) => {
    const s = Number(n);
    const gi = g >= 0 ? folge.indexOf((attr.match(/data-grund="(\w+)"/) ?? [])[1]) : -1;
    if (s > k || (s === k && gi > g)) return `<${tag}${attr} display="none"${zu}>`;
    if ((s < k || (s === k && gi >= 0 && gi < g)) && tag === 'g' && /data-art="draht"/.test(attr)) return `<${tag}${attr} opacity="${blass}"${zu}>`;
    return ganz;
  });
  return svg;
}
const ausText = (svg, w) => GdkPixbuf.Pixbuf.new_from_stream_at_scale(Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(new TextEncoder().encode(svg))), w, -1, true, null);
const ohneZeichen = (svg) => svg.replace(/<g(\s+id="watermark"[^>]*?)>/, '<g$1 display="none">');
/** Nur der Ausschnitt: viewBox, Breite und Höhe des Wurzel-Elements darauf setzen. */
function ausschnitt(svg, [x0, y0, x1, y1]) {
  return svg.replace(/<svg\s[^>]*>/, (kopf) => {
    const vb = (kopf.match(/viewBox="([^"]*)"/) ?? [])[1]?.trim().split(/[\s,]+/).map(Number);
    if (!vb || vb.length !== 4 || vb.some((z) => !Number.isFinite(z))) return kopf;
    const [a, b, c, d] = vb;
    const mass = (name, f) => (s) => s.replace(new RegExp(`(\\s${name}=")([\\d.]+)([a-z%]*)"`), (_m, v, z, e) => `${v}${Number(z) * f}${e}"`);
    let k = kopf.replace(/viewBox="[^"]*"/, `viewBox="${a + x0 * c} ${b + y0 * d} ${(x1 - x0) * c} ${(y1 - y0) * d}"`);
    k = mass('width', x1 - x0)(k); k = mass('height', y1 - y0)(k);
    return k;
  });
}
/** Umriss dessen, was nicht weiß ist (auf weißem Grund gesehen), als Anteile; null bei leerem Bild. */
function umriss(pb) {
  const w = pb.get_width(), h = pb.get_height(), n = pb.get_n_channels(), rs = pb.get_rowstride(), p = pb.get_pixels(), alpha = pb.get_has_alpha();
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const o = y * rs;
    for (let x = 0; x < w; x++) {
      const i = o + x * n, a = alpha ? p[i + 3] / 255 : 1;
      // Auf Weiß gemischt: hellster Wert unter 235 gilt als Inhalt.
      if (Math.min(p[i], p[i + 1], p[i + 2]) * a + 255 * (1 - a) < 235) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
  }
  return x1 < 0 ? null : [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h, w, h];
}
function rahmen() {
  const svg = svgText();
  const PROBE = 600;
  const innen = umriss(ausText(ohneZeichen(svg), PROBE));
  if (!innen) return '0,0,1,1,1';
  const [x0, y0, x1, y1, w, h] = innen;
  // Kleiner Rand: 3 % der längeren Seite des Inhalts, in beide Richtungen gleich viele Pixel.
  const rand = 0.03 * Math.max((x1 - x0) * w, (y1 - y0) * h);
  const r = [Math.max(0, x0 - rand / w), Math.max(0, y0 - rand / h), Math.min(1, x1 + rand / w), Math.min(1, y1 + rand / h)];
  const alles = umriss(ausText(svg, PROBE)) ?? innen;
  // Ragt das Zeichen nur knapp hinaus (Plan reicht fast bis zum Rand), wird der Ausschnitt so weit, dass es ganz drin ist.
  const mit = [Math.min(r[0], alles[0]), Math.min(r[1], alles[1]), Math.max(r[2], alles[2]), Math.max(r[3], alles[3])];
  const flaeche = (q) => (q[2] - q[0]) * (q[3] - q[1]);
  const zeichenDrin = flaeche(mit) <= flaeche(r) * 1.06;
  return [...(zeichenDrin ? mit : r).map((z) => z.toFixed(5)), zeichenDrin ? 1 : 0].join(',');
}
function laden() {
  if (art === 'png' || (!rahmenText && !schrittText && !ohne.size)) {
    if (!schrittText && !ohne.size) return GdkPixbuf.Pixbuf.new_from_file_at_scale(ein, Number(breite), -1, true);
    return ausText(svgText(), Number(breite));
  }
  let svg = svgText();
  if (rahmenText) {
    const z = rahmenText.split(',').map(Number);
    if (z.length === 5 && z.every(Number.isFinite) && z[2] > z[0] && z[3] > z[1]) {
      if (!z[4]) svg = ohneZeichen(svg);
      svg = ausschnitt(svg, z.slice(0, 4));
    }
  }
  return ausText(svg, Number(breite));
}
try {
  if (art === 'rahmen') { print(rahmen()); System.exit(0); }
  let pb = laden();
  const aus = new Ausgabe({ fd: 1, close_fd: false });
  if (art === 'png') {
    if (pb.get_has_alpha()) pb = pb.composite_color_simple(pb.get_width(), pb.get_height(), GdkPixbuf.InterpType.BILINEAR, 255, 64, 0xffffff, 0xffffff);
    aus.write_all(pb.save_to_bufferv('png', [], [])[1], null);
  } else {
    if (!pb.get_has_alpha()) pb = pb.add_alpha(false, 0, 0, 0);
    const kopf = new Uint32Array([pb.get_width(), pb.get_height(), pb.get_rowstride()]);
    aus.write_all(new Uint8Array(kopf.buffer), null);
    aus.write_all(pb.get_pixels(), null);
  }
  System.exit(0);
} catch (e) {
  printerr(`lp-zeichnen: ${ein}: ${e?.message ?? e}`);
  System.exit(1);
}
