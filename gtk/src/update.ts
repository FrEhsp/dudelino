// „Jetzt aktualisieren“ (Frank 24.12.2026: „wieso kann man nicht auf Klick ein Update machen“): lädt das neue Paket von
// GitHub, prüft es und lässt es über pkexec installieren (paket-update/…/update-einspielen, das prüft als root noch
// einmal selbst). Danach startet Dudelino neu. Solange etwas geschrieben wird, wartet das Update.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import { effect } from '@preact/signals';
import { RELEASES_URL, type Release } from '../../src/app/updatecheck';
import { fehlercode, pickPackage, RELEASE_FILES, UpdateError, updateFehler } from '../../src/app/updateself';
import { CLOSE_RISKS, writeGuard } from '../../src/app/writeguard';
import { laufendeTitel } from './hintergrund';
import { linkOeffnen } from './links';
import { VERSION, type Fenster } from './main';

const DATEI = 'Dudelino-Linux.deb';
const HELFER = '/usr/lib/dudelino/update-einspielen';
/** Wo die Dateien liegen müssen; nur ein Test-Bau mit eigener Adresse hat eine andere. */
const DATEIEN = RELEASES_URL.startsWith('https://api.github.com/') ? RELEASE_FILES : RELEASES_URL.replace(/latest$/, '');

/** Nur das installierte Paket kann sich ersetzen, nicht ein Start aus dem Quellcode. */
export const kannSelbst = () => import.meta.url === 'file:///usr/lib/dudelino/tonuino-studio.js' && GLib.file_test(HELFER, GLib.FileTest.IS_EXECUTABLE) && !!GLib.find_program_in_path('pkexec');

const warte = (ms: number) => new Promise<void>((ok) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { ok(); return false; }));
const wegMit = (ordner: string) => { GLib.unlink(`${ordner}/${DATEI}`); GLib.rmdir(ordner); };

/** Lädt und prüft das Paket; liefert seinen Pfad in einem eigenen Ordner. */
async function laden(signal: AbortSignal, stand: (fertig: number, ganz: number) => void): Promise<string> {
  const holen = async (url: string, o = {}) => {
    let r;
    try { r = await (globalThis as any).fetch(url, { signal, ...o }); } catch (e) { throw signal.aborted ? e : new UpdateError('unreachable', String(e)); }
    if (!r.ok) throw new UpdateError('unreachable', `${r.status} ${url}`);
    return r;
  };
  const p = pickPackage(await (await holen(RELEASES_URL, { headers: { Accept: 'application/json' } })).json(), DATEI, VERSION, DATEIEN);
  const ordner = GLib.Dir.make_tmp('dudelino-update-XXXXXX');
  try {
    const leser = (await holen(p.url, { stream: true })).body.getReader();
    const aus = Gio.File.new_for_path(`${ordner}/${DATEI}`).create(Gio.FileCreateFlags.PRIVATE, null);
    const summe = new GLib.Checksum(GLib.ChecksumType.SHA256);
    let n = 0;
    try {
      stand(0, p.size);
      for (;;) {
        const t = await leser.read().catch((e) => { throw signal.aborted ? e : new UpdateError('unreachable', String(e)); });
        if (t.done) break;
        n += t.value.length;
        if (n > p.size) { void leser.cancel(); break; }
        try { aus.write_all(t.value, null); } catch (e) { void leser.cancel(); throw new UpdateError(e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NO_SPACE) ? 'no-space' : 'other', String(e)); }
        summe.update(t.value);
        stand(n, p.size);
      }
    } finally { aus.close(null); }
    if (signal.aborted) throw new UpdateError('cancelled');
    if (n !== p.size || summe.get_string() !== p.sha256) throw new UpdateError('update-altered', `${n} von ${p.size}`);
    return `${ordner}/${DATEI}`;
  } catch (e) { wegMit(ordner); throw e; }
}

const NACH_ENDE: Record<number, string> = { 3: 'update-altered', 4: 'update-none', 5: 'unreachable' };

/** Fragt nach dem Passwort und installiert. false: die Frage wurde abgebrochen. */
function installieren(paket: string): Promise<boolean> {
  const p = Gio.Subprocess.new(['pkexec', HELFER, paket], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE);
  return new Promise((ok, nein) => p.communicate_utf8_async(null, null, (_p, r) => {
    try {
      const [, , meldungen] = p.communicate_utf8_finish(r);
      const ende = p.get_if_exited() ? p.get_exit_status() : -1;
      if (ende === 0) { ok(true); return; }
      if (ende === 126) { ok(false); return; }
      nein(new UpdateError(NACH_ENDE[ende] ?? (ende === 127 ? 'password' : 'other'), `Ende ${ende}: ${meldungen}`));
    } catch (e) { nein(e); }
  }));
}

/** Startet Dudelino neu, sobald dieses hier zu Ende ist (sonst käme nur dieses Fenster nach vorn). */
function neuStarten(f: Fenster) {
  Gio.Subprocess.new(['setsid', 'sh', '-c', 'n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 150 ]; do sleep 0.2; n=$((n+1)); done; exec /usr/bin/dudelino', 'sh', String(new Gio.Credentials().get_unix_pid())], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
  f._trotzdemZu = true;
  f.win.close();
}

/** Lädt, wartet auf laufendes Schreiben, installiert und startet neu; alles in einem kleinen Dialog mit Balken. */
export function aktualisieren(f: Fenster, r: Release) {
  const d = new Adw.AlertDialog({ heading: `Dudelino ${r.version}`, body: 'Wird gesucht …' });
  const balken = new Gtk.ProgressBar({ width_request: 280 });
  d.set_extra_child(balken);
  d.add_response('zu', 'Abbrechen');
  d.set_close_response('zu');
  const ctl = new AbortController();
  let zu = false;
  d.connect('response', () => { zu = true; ctl.abort(); });
  const belegt = () => [...writeGuard.running.peek().map((k) => CLOSE_RISKS[k].split(' Beim Schließen')[0]), ...laufendeTitel().map((t) => `${t} läuft.`)];
  let paket = '';
  const ablauf = async () => {
    paket = await laden(ctl.signal, (n, ganz) => { if (zu) return; d.body = `${Math.round(n / 1e6)} von ${Math.round(ganz / 1e6)} MB geladen`; balken.fraction = n / ganz; });
    for (let b = belegt(); b.length && !zu; b = belegt()) { balken.visible = false; d.body = ['Geladen. Das Update wartet noch:', ...b].join('\n'); await warte(500); }
    if (zu) return;
    // Ab hier nicht mehr abbrechen: die Frage nach dem Passwort hat ihren eigenen Knopf dafür.
    d.set_response_enabled('zu', false); d.can_close = false;
    d.body = 'Wird installiert. Danach startet Dudelino neu.'; balken.visible = true;
    const puls = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => { balken.pulse(); return true; });
    let ok: boolean;
    try { ok = await installieren(paket); } finally { GLib.source_remove(puls); d.can_close = true; }
    if (ok) {
      // Während der Frage nach dem Passwort kann im Hintergrund etwas angefangen haben (Cover): das erst fertig schreiben.
      while (belegt().length) await warte(300);
    }
    d.force_close();
    // Erst wenn der Dialog weg ist: win.close() schlösse sonst nur ihn.
    if (ok) { await warte(300); neuStarten(f); }
  };
  void ablauf().catch((e) => {
    if (zu) return;
    logError(e);
    const g = new Adw.AlertDialog({ heading: `Dudelino ${r.version}`, body: updateFehler(fehlercode(e)) });
    g.add_response('zu', 'Schließen'); g.add_response('seite', 'Download-Seite öffnen'); g.add_response('nochmal', 'Noch einmal versuchen');
    g.set_response_appearance('nochmal', Adw.ResponseAppearance.SUGGESTED);
    g.set_default_response('nochmal'); g.set_close_response('zu');
    g.connect('response', (_g, was) => { if (was === 'seite') linkOeffnen(f, r.url); else if (was === 'nochmal') aktualisieren(f, r); });
    zu = true; d.can_close = true; d.force_close(); g.present(f.win);
  }).finally(() => { if (paket) wegMit(GLib.path_get_dirname(paket)); });
  d.present(f.win);
}
