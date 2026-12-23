// MP3-Kodieren in eigenen Prozessen (Frank 14.11.: „Dauert sehr lang“). GJS hat keine Web Worker,
// darum läuft der Kodierer als `gjs -m encoder-arbeiter.js`, je Spur einer, auf mehreren Kernen.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { HIER } from './pfade';
import { leseNachrichten, packe } from './rahmen';
import type { WorkerLike } from '../../src/core/audio/browserBackend';

let nichtWarten = (fd: number) => { (GLib as any).unix_set_fd_nonblocking(fd, true); };
// Ab GLib 2.80 liegt die Funktion in GLibUnix.
void import('gi://GLibUnix' as any).then((m) => { nichtWarten = (fd) => { m.default.set_fd_nonblocking(fd, true); }; }).catch(() => undefined);

const ARBEITER = () => GLib.build_filenamev([HIER, 'encoder-arbeiter.js']);

/** Ein Helfer-Prozess, oder null, wenn es ihn nicht gibt (dann kodiert Dudelino selbst). */
export function encoderProzess(): WorkerLike | null {
  const gjs = GLib.find_program_in_path('gjs');
  if (!gjs || !GLib.file_test(ARBEITER(), GLib.FileTest.EXISTS)) return null;
  let p: Gio.Subprocess;
  try { p = Gio.Subprocess.new([gjs, '-m', ARBEITER()], Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE); }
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
        o += n; if (GLib.getenv("ENC_DEBUG")) printerr(`enc schrieb ${n}`);
      }
    }).catch((e) => { if (!zu) for (const h of hoerer.error) h({ type: 'error', error: e }); });
  };
  leseNachrichten(GLib, ein, (m) => { if (GLib.getenv("ENC_DEBUG")) printerr(`enc las ${m?.type}`); for (const h of hoerer.message) h({ data: m }); }, (fehler) => {
    if (!zu) for (const h of hoerer.error) h({ type: 'error', error: fehler ?? new Error('Umwandeln beendet') });
  });
  return {
    postMessage: (msg) => { if (!zu) schreibe(packe(msg)); },
    addEventListener: (typ: 'message' | 'error', h: (e: any) => void) => { hoerer[typ].push(h); },
    terminate: () => { if (zu) return; zu = true; try { aus.close(null); } catch { /* schon zu */ } try { p.force_exit(); } catch { /* schon weg */ } },
  } as WorkerLike;
}
