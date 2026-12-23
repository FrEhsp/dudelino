// Nur für Tests ohne echte Box: TONUINO_SERIELL=/dev/pts/N (siehe scratchpad/testbox/box.py) erscheint als
// „Testbox“ und wird hier direkt geöffnet, weil der Dienst nur echte serielle Anschlüsse kennt.
// @ts-nocheck
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export function testboxEinbauen(p) {
  const pfad = GLib.getenv('TONUINO_SERIELL');
  if (!pfad) return;
  const s = p.serial;
  const info = { id: pfad, label: 'Testbox (USB-Serial CH340)', path: pfad, usbVendorId: 0x1a86, usbProductId: 0x7523 };
  const list = s.list.bind(s), open = s.open.bind(s);
  s.list = async () => [info, ...(await list().catch(() => []))];
  s.open = async (port, baudRate) => {
    if (port.id !== pfad) return open(port, baudRate);
    const datei = Gio.File.new_for_path(pfad);
    const ein = datei.read(null), aus = datei.append_to(Gio.FileCreateFlags.NONE, null);
    let zu = false, puffer = new Uint8Array(), warte = null;
    // Ein Leser, der immer liest: Abbrechen hilft bei einem Terminal nicht, der Lesefaden bliebe hängen.
    const lies = () => ein.read_bytes_async(4096, GLib.PRIORITY_DEFAULT, null, (_s, r) => {
      let d; try { d = ein.read_bytes_finish(r).toArray(); } catch { return; }
      if (!d.length) return;
      if (GLib.getenv('TESTBOX_LOG')) print('testbox', d.length);
      const n = new Uint8Array(puffer.length + d.length); n.set(puffer); n.set(d, puffer.length); puffer = n;
      warte?.(); if (!zu) lies();
    });
    lies();
    return {
      port, baudRate,
      async write(d) { aus.write_bytes(new GLib.Bytes(d), null); aus.flush(null); },
      read(ms, max = 4096) {
        if (GLib.getenv('TESTBOX_LOG')) print('read', ms, puffer.length);
        return new Promise((ok) => {
          const gib = () => { const n = Math.min(max, puffer.length); const d = puffer.slice(0, n); puffer = puffer.slice(n); ok(d); };
          if (puffer.length || zu) return gib();
          const t = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { warte = null; gib(); return false; });
          warte = () => { GLib.source_remove(t); warte = null; gib(); };
        });
      },
      async discardInput() {},
      async setSignals(sig) { if (GLib.getenv('TESTBOX_STK')) return; if (sig.dtr === false || sig.rts === false) this.write(new TextEncoder().encode('RESTART\n')); },
      async close() { zu = true; },
    };
  };
}
