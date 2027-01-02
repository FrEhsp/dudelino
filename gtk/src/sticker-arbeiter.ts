// Eigener Prozess, der Sticker für PDF und Druck zeichnet und als JPEG packt (wie draw.worker.ts im Browser): mehrere
// davon laufen gleichzeitig auf mehreren Kernen. Liest Aufträge von stdin, schreibt die fertigen Bilder nach stdout.
import './schriften';
import './polyfill';
import { Bitmap, type Leinwand } from './leinwand';
import System from 'system';
import Gio from 'gi://Gio';
import { drawJob } from '../../src/features/stickers/drawing';
import { restoreJob } from '../../src/features/stickers/drawjobs';
import { leseWartend, packe } from './rahmen';

// GioUnix gibt es erst ab GLib 2.80, davor heißen sie Gio.UnixInputStream / Gio.UnixOutputStream.
const GU: any = await import('gi://GioUnix').then((m) => m.default).catch(() => null);
const ein = GU ? new GU.InputStream({ fd: 0, close_fd: false }) : new (Gio as any).UnixInputStream({ fd: 0, close_fd: false });
const aus = GU ? new GU.OutputStream({ fd: 1, close_fd: false }) : new (Gio as any).UnixOutputStream({ fd: 1, close_fd: false });

const bildAus = (p: any) => (p?.daten ? Bitmap.ausPixel(p) : p ?? undefined);

function zeichne(m: any) {
  const o = m.job.options, p = o.picture;
  if (p) { p.image = bildAus(p.image); p.backdrop = bildAus(p.backdrop); }
  for (const g of [m.logo, m.pictogram]) if (g) g.image = bildAus(g.image);
  const c = drawJob(restoreJob(m)) as unknown as Leinwand;
  for (const b of [p?.image, p?.backdrop]) b?.flaeche.finish();
  const { width, height } = c;
  return { blob: c.letztesJpeg(m.quality), width, height };
}

// Was das Laden übrig ließ.
System.gc();
leseWartend(ein, (m) => {
  let packed: ReturnType<typeof zeichne> | null = null;
  try { packed = zeichne(m); } catch (e) { printerr(`sticker-arbeiter: ${e}`); }
  try { aus.write_all(packe({ nr: m.nr, packed }), null); aus.flush(null); } catch { System.exit(1); }
  // Cairo-Flächen sind groß, für GJS aber nur kleine Dinge: Es räumt sie von selbst zu spät weg.
  System.gc();
});
