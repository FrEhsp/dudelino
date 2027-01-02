// MP3 kodieren und Sticker zeichnen in eigenen Prozessen. GJS hat keine Web Worker,
// darum laufen sie als `gjs -m encoder-arbeiter.js` und `gjs -m sticker-arbeiter.js`, jeweils mehrere auf mehreren Kernen.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { HIER } from './pfade';
import { leseNachrichten, packe } from './rahmen';
import { Bitmap } from './leinwand';
import type { DrawWorkerLike } from '../../src/features/stickers/drawpool';
import type { WorkerLike } from '../../src/core/audio/browserBackend';

let nichtWarten = (fd: number) => { (GLib as any).unix_set_fd_nonblocking(fd, true); };
// Ab GLib 2.80 liegt die Funktion in GLibUnix.
void import('gi://GLibUnix' as any).then((m) => { nichtWarten = (fd) => { m.default.set_fd_nonblocking(fd, true); }; }).catch(() => undefined);

/** Ein Helfer-Prozess, oder null, wenn es ihn nicht gibt (dann macht Dudelino es selbst). */
function helfer(datei: string): WorkerLike | null {
  const arbeiter = GLib.build_filenamev([HIER, datei]);
  const gjs = GLib.find_program_in_path('gjs');
  if (!gjs || !GLib.file_test(arbeiter, GLib.FileTest.EXISTS)) return null;
  let p: Gio.Subprocess;
  try { p = Gio.Subprocess.new([gjs, '-m', arbeiter], Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE); }
  catch (e) { printerr(`encoder: ${e}`); return null; }
  const aus = p.get_stdin_pipe(), ein = p.get_stdout_pipe();
  const hoerer: { message: ((e: any) => void)[]; error: ((e: any) => void)[] } = { message: [], error: [] };
  let zu = false;
  // Sonst hält ein großer Schreibauftrag das ganze Fenster an, bis der Helfer ihn gelesen hat: write() auf eine Pipe wartet,
  // auch wenn GIO „async“ sagt.
  try { nichtWarten((aus as any).get_fd()); } catch (e) { printerr(`encoder: ${e}`); }
  // Schreiben der Reihe nach und ohne zu blockieren: eine Nachricht nach der anderen.
  let kette: Promise<void> = Promise.resolve();
  const schreibe = (daten: Uint8Array) => {
    kette = kette.then(async () => {
      let o = 0;
      while (o < daten.byteLength && !zu) {
        const n: number = await new Promise((ok, nein) => aus.write_bytes_async(new GLib.Bytes(daten.subarray(o, o + (1 << 20))), GLib.PRIORITY_DEFAULT, null, (_s, r) => { try { ok(aus.write_bytes_finish(r)); } catch (e) { nein(e); } }));
        o += n; if ((__PROBEN__ ? GLib.getenv("ENC_DEBUG") : null)) printerr(`enc schrieb ${n}`);
      }
    }).catch((e) => { if (!zu) for (const h of hoerer.error) h({ type: 'error', error: e }); });
  };
  leseNachrichten(GLib, ein, (m) => { if ((__PROBEN__ ? GLib.getenv("ENC_DEBUG") : null)) printerr(`enc las ${m?.type}`); for (const h of hoerer.message) h({ data: m }); }, (fehler) => {
    if (!zu) for (const h of hoerer.error) h({ type: 'error', error: fehler ?? new Error('Umwandeln beendet') });
  });
  return {
    postMessage: (msg) => { if (!zu) schreibe(packe(msg)); },
    addEventListener: (typ: 'message' | 'error', h: (e: any) => void) => { hoerer[typ].push(h); },
    terminate: () => { if (zu) return; zu = true; try { aus.close(null); } catch { /* schon zu */ } try { p.force_exit(); } catch { /* schon weg */ } },
  } as WorkerLike;
}

export const encoderProzess = () => helfer('encoder-arbeiter.js');

/** Freier Arbeitsspeicher des Rechners in MB; unbekannt: genug. */
const freierSpeicher = () => { try { return Number(/MemAvailable:\s*(\d+)/.exec(new TextDecoder().decode(GLib.file_get_contents('/proc/meminfo')[1]))![1]) / 1024; } catch { return Infinity; } };

/** Ein Bild als Pixel für den Helfer; das Gegenstück ist bildAus in sticker-arbeiter.ts. */
const alsPixel = (b: unknown) => (b instanceof Bitmap ? b.pixel() : b);

/** Zeichnet Sticker für PDF und Druck (features/stickers/drawpool.ts). */
export function stickerProzess(): DrawWorkerLike | null {
  // Jeder Helfer braucht bis zu 100 MB: Auf einem vollen Rechner zeichnet Dudelino selbst.
  if (freierSpeicher() < 700) return null;
  const h = helfer('sticker-arbeiter.js');
  if (!h) return null;
  const w: DrawWorkerLike = {
    onmessage: null, onerror: null,
    postMessage: (msg) => {
      const o = msg.job.options as any;
      const p = o.picture;
      h.postMessage({ ...msg, logo: teil(msg.logo), pictogram: teil(msg.pictogram),
        job: { ...msg.job, options: { ...o, picture: p && { ...p, image: alsPixel(p.image), backdrop: alsPixel(p.backdrop) } } } } as any, []);
    },
    terminate: () => h.terminate(),
  };
  const teil = (s?: { id: number; image?: unknown }) => s && { ...s, image: alsPixel(s.image) };
  h.addEventListener('message', (e: any) => {
    const { nr, packed } = e.data;
    w.onmessage?.({ data: { nr, packed: packed && { ...packed, blob: new Blob([packed.blob], { type: 'image/jpeg' }) } } });
  });
  h.addEventListener('error', () => w.onerror?.({}));
  return w;
}
