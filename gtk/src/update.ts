// Neue Fassungen von Dudelino. Von selbst: Das Paket
// wird im Hintergrund geladen und installiert, wenn das Programm zu ist. Mit „Jetzt aktualisieren“ sofort, danach startet Dudelino neu. Installiert wird über pkexec
// (paket-update/…/update-einspielen, das prüft die Unterschrift als root selbst), nie, solange etwas geschrieben wird.
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import { effect } from '@preact/signals';
import { autoCovers, autoState, autoUpdate, mayAuto, nextAttempt, type Attempt } from '../../src/app/autoupdate';
import { pendingUpdate, RELEASES_URL, updateCheck, type Release } from '../../src/app/updatecheck';
import { fehlercode, pickPackage, RELEASE_FILES, SIGNATURE_FILE, signedSum, SUMS_FILE, UpdateError, updateFehler } from '../../src/app/updateself';
import { CLOSE_RISKS, writeGuard } from '../../src/app/writeguard';
import { laufendeTitel } from './hintergrund';
import { linkOeffnen } from './links';
import { HIER } from './pfade';
import { VERSION, type Fenster } from './main';

const HELFER = '/usr/lib/dudelino/update-einspielen';
const lies = (pfad: string) => { try { return new TextDecoder().decode(GLib.file_get_contents(pfad)[1]); } catch { return ''; } };
/** Das Paket für dieses System; welches es ist, steht neben dem Programm (deb-bauen.sh, pakete-fedora-arch.sh). */
const DATEI = ({ deb: 'Dudelino-Linux.deb', rpm: 'Dudelino-Fedora.rpm', arch: 'Dudelino-Arch.pkg.tar.zst' } as Record<string, string>)[lies(`${HIER}/paketart`).trim()] ?? '';
/** Wo die Dateien liegen müssen; nur ein Test-Bau mit eigener Adresse hat eine andere. */
const DATEIEN = RELEASES_URL.startsWith('https://api.github.com/') ? RELEASE_FILES : RELEASES_URL.replace(/latest$/, '');
/** Hier liegt das geladene Paket, bis es installiert ist, auch über einen Neustart des Rechners. */
const ORDNER = `${GLib.get_user_cache_dir()}/tonuino-studio-gtk/update`;
const VERSUCH = `${ORDNER}/versuch.json`;

/** Nur das installierte Paket kann sich ersetzen, nicht ein Start aus dem Quellcode und nicht auf einem System mit festem /usr (Silverblue). */
export const kannSelbst = () => HIER === '/usr/lib/dudelino' && !!DATEI && GLib.file_test(HELFER, GLib.FileTest.IS_EXECUTABLE) && !!GLib.find_program_in_path('pkexec') && !GLib.file_test('/run/ostree-booted', GLib.FileTest.EXISTS);

const warte = (ms: number) => new Promise<void>((ok) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { ok(); return false; }));

interface Geladen { version: string; paket: string; liste: string; unterschrift: string }

/** Prüfsumme einer Datei, in Stücken, damit das Fenster nicht stockt; '' wenn es sie nicht gibt. */
async function summeVon(pfad: string): Promise<string> {
  let ein: Gio.FileInputStream;
  try { ein = Gio.File.new_for_path(pfad).read(null); } catch { return ''; }
  const summe = new GLib.Checksum(GLib.ChecksumType.SHA256);
  try {
    for (;;) { const b = ein.read_bytes(1 << 20, null).toArray(); if (!b.length) return summe.get_string(); summe.update(b); await warte(0); }
  } finally { ein.close(null); }
}

/** Löscht, was von früheren Fassungen und abgebrochenen Downloads im Ordner liegt. */
function aufraeumen(behalten = '') {
  const d = Gio.File.new_for_path(ORDNER);
  let e: Gio.FileEnumerator;
  try { e = d.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null); } catch { return; }
  for (let i = e.next_file(null); i; i = e.next_file(null)) { const n = i.get_name(); if (/Dudelino-/.test(n) && `${ORDNER}/${n}` !== behalten) GLib.unlink(`${ORDNER}/${n}`); }
  e.close(null);
}

/** Lädt und prüft das Paket. Liegt es schon da, bleibt es bei der Liste mit den Prüfsummen. */
async function laden(signal: AbortSignal, stand: (fertig: number, ganz: number) => void): Promise<Geladen> {
  const holen = async (url: string, o = {}) => {
    let r;
    try { r = await (globalThis as any).fetch(url, { signal, ...o }); } catch (e) { throw signal.aborted ? e : new UpdateError('unreachable', String(e)); }
    if (!r.ok) throw new UpdateError(r.status === 404 ? 'update-unsigned' : 'unreachable', `${r.status} ${url}`);
    return r;
  };
  const p = pickPackage(await (await holen(RELEASES_URL, { headers: { Accept: 'application/json' } })).json(), DATEI, VERSION, DATEIEN);
  const neben = p.url.slice(0, -DATEI.length);
  const liste = await (await holen(neben + SUMS_FILE)).text(), unterschrift = (await (await holen(neben + SIGNATURE_FILE)).text()).trim();
  // Ob die Unterschrift stimmt, prüft update-einspielen.
  if (signedSum(liste, p.version, DATEI) !== p.sha256) throw new UpdateError('update-altered', `${DATEI} steht mit einer anderen Prüfsumme in der Liste`);
  const paket = `${ORDNER}/${p.version}-${DATEI}`, teil = `${paket}.teil`;
  const fertig = { version: p.version, paket, liste, unterschrift };
  GLib.mkdir_with_parents(ORDNER, 0o700);
  aufraeumen(paket);
  if (await summeVon(paket) === p.sha256) return fertig;
  GLib.unlink(paket);
  try {
    const leser = (await holen(p.url, { stream: true })).body.getReader();
    const aus = Gio.File.new_for_path(teil).replace(null, false, Gio.FileCreateFlags.PRIVATE, null);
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
    GLib.rename(teil, paket);
    return fertig;
  } catch (e) { GLib.unlink(teil); throw e; }
}

const NACH_ENDE: Record<number, string> = { 3: 'update-unsigned', 4: 'update-none', 7: 'update-running' };

/** Installiert sofort. false: Die Frage nach dem Passwort wurde abgebrochen (die kommt nur, wenn man nicht am Rechner selbst sitzt). */
function installieren(g: Geladen): Promise<boolean> {
  const start = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_PIPE });
  start.set_stdin_file_path(g.paket);
  const p = start.spawnv(['pkexec', HELFER, g.liste, g.unterschrift]);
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
  bereit = null; // ist schon installiert
  Gio.Subprocess.new(['setsid', 'sh', '-c', 'n=0; while kill -0 "$1" 2>/dev/null && [ $n -lt 150 ]; do sleep 0.2; n=$((n+1)); done; exec /usr/bin/dudelino', 'sh', String(new Gio.Credentials().get_unix_pid())], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
  f._trotzdemZu = true;
  f.win.close();
}

/** Das Paket ersetzt sich selbst, sonst geht die Download-Seite auf. Eine ungespeicherte Reihenfolge im offenen Ordner erst erfragen. */
export function neueVersionHolen(f: Fenster, r: Release) {
  if (!kannSelbst()) { linkOeffnen(f, r.url); return; }
  const los = () => aktualisieren(f, r);
  if (!f.offenesFach || !f.seitenleiste.get_child_by_name('fach')?._verlassen?.(los)) los();
}

/** Lädt, wartet auf laufendes Schreiben, installiert und startet neu; alles in einem kleinen Dialog mit Balken. */
function aktualisieren(f: Fenster, r: Release) {
  const d = new Adw.AlertDialog({ heading: `Dudelino ${r.version}`, body: 'Wird gesucht …' });
  const balken = new Gtk.ProgressBar({ width_request: 280 });
  d.set_extra_child(balken);
  d.add_response('zu', 'Abbrechen');
  d.set_close_response('zu');
  const ctl = new AbortController();
  let zu = false;
  d.connect('response', () => { zu = true; ctl.abort(); });
  const belegt = () => [...writeGuard.running.peek().map((k) => CLOSE_RISKS[k].split(' Beim Schließen')[0]), ...laufendeTitel().map((t) => `${t} läuft.`)];
  const ablauf = async () => {
    // Läuft es gerade von selbst: aufhören und hier weiter, mit Balken. Wird das abgebrochen, gilt wieder der Hinweis.
    if (autoState.peek().kind === 'loading') { vonSelbst?.abort(); autoState.value = { kind: 'failed', version: r.version }; await vonSelbstFertig; }
    const paket = await laden(ctl.signal, (n, ganz) => { if (zu) return; d.body = `${Math.round(n / 1e6)} von ${Math.round(ganz / 1e6)} MB geladen`; balken.fraction = n / ganz; });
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
  });
  d.present(f.win);
}

// ---------- Von selbst ----------

/** Geladen und geprüft, wird beim Schließen installiert. */
let bereit: Geladen | null = null;
let vonSelbst: AbortController | null = null;
let vonSelbstFertig: Promise<void> = Promise.resolve();
/** GitHub war nicht zu erreichen: Bei der nächsten Antwort noch einmal versuchen, bei anderen Fehlern erst nach dem nächsten Start. */
let spaeterNochmal = false;

const versuch = (): Attempt | null => { try { return JSON.parse(lies(VERSUCH)); } catch { return null; } };

/** Lässt das System diese Sitzung ohne Passwort installieren (de.tonuino.dudelino.policy)? Aus der Ferne nicht. */
const ohneFrage = () => new Promise<boolean>((ok) => {
  try {
    const p = Gio.Subprocess.new(['pkcheck', '--action-id', 'de.tonuino.dudelino.update', '--process', String(new Gio.Credentials().get_unix_pid())], Gio.SubprocessFlags.STDOUT_SILENCE | Gio.SubprocessFlags.STDERR_SILENCE);
    p.wait_async(null, (_p, r) => { try { p.wait_finish(r); ok(p.get_if_exited() && p.get_exit_status() === 0); } catch { ok(false); } });
  } catch { ok(false); }
});

async function ladeVonSelbst(f: Fenster, r: Release, ctl: AbortController) {
  try {
    const darf = await ohneFrage() && mayAuto(r, VERSION, { on: autoUpdate.peek(), able: true, attempt: versuch() });
    if (ctl.signal.aborted) return;
    if (!darf) { autoState.value = { kind: 'failed', version: r.version }; return; }
    bereit = await laden(ctl.signal, () => undefined);
    if (ctl.signal.aborted) return;
    autoState.value = { kind: 'ready', version: bereit.version };
    if (localStorage.getItem('tonuino-studio:auto-update-told') === bereit.version) return;
    localStorage.setItem('tonuino-studio:auto-update-told', bereit.version);
    f.meldung(`Dudelino ${bereit.version} ist geladen und wird beim Schließen installiert`, { fehler: false, aktion: { label: 'Jetzt neu starten', run: () => neueVersionHolen(f, r) } });
  } catch (e) {
    if (ctl.signal.aborted) return;
    logError(e);
    spaeterNochmal = fehlercode(e) === 'unreachable';
    autoState.value = { kind: 'failed', version: r.version };
  }
}

/** Beim Start: Was ist aus dem letzten Update geworden, und ab dann neue Fassungen von selbst laden. */
export function selbstAktualisieren(f: Fenster) {
  if (!kannSelbst()) return;
  if (versuch()?.version === VERSION) {
    GLib.unlink(VERSUCH); aufraeumen();
    f.meldung(`Dudelino ${VERSION} ist installiert`, { fehler: false, aktion: { label: 'Was ist neu?', run: () => linkOeffnen(f, `${RELEASE_FILES.replace(/download\/$/, 'tag/')}v${VERSION}`) } });
  }
  effect(() => {
    const r = pendingUpdate({ ...updateCheck.value, dismissed: undefined }, VERSION);
    if (!r || !autoUpdate.value) { vonSelbst?.abort(); bereit = null; autoState.value = { kind: 'off' }; return; }
    const st = autoState.peek();
    if (autoCovers(st, r.version) && !(st.kind === 'failed' && spaeterNochmal)) return;
    // Über ein Handy als Hotspot nichts von selbst laden; dann steht der Hinweis da.
    if (Gio.NetworkMonitor.get_default().get_network_metered()) return;
    vonSelbst?.abort();
    const ctl = (vonSelbst = new AbortController()), vorher = vonSelbstFertig;
    bereit = null; spaeterNochmal = false;
    autoState.value = { kind: 'loading', version: r.version };
    vonSelbstFertig = vorher.then(() => ctl.signal.aborted ? undefined : ladeVonSelbst(f, r, ctl));
  });
}

/**
 * Beim Schließen: installiert, was geladen ist, sobald dieses Programm zu Ende ist. Nicht, wenn trotz laufender Arbeit
 * geschlossen wurde. Ob es geklappt hat, sieht der nächste Start; was dabei gesagt wurde, steht in protokoll.txt.
 * Wird Dudelino gleich wieder geöffnet, wartet /usr/bin/dudelino an der Sperre, bis das Paket ausgetauscht ist.
 */
export function beimSchliessenInstallieren() {
  const g = bereit;
  if (!g || autoState.peek().kind !== 'ready' || writeGuard.running.peek().length || laufendeTitel().length) return;
  try {
    GLib.file_set_contents(VERSUCH, JSON.stringify(nextAttempt(versuch(), g.version)));
    const start = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDERR_MERGE });
    start.set_stdin_file_path(g.paket);
    start.set_stdout_file_path(`${ORDNER}/protokoll.txt`);
    start.spawnv(['setsid', 'sh', '-c', 'exec 8> "$2"; flock -n 8 || exit 1; n=0; while kill -0 "$1" 2>/dev/null; do [ $n -lt 150 ] || exit 1; sleep 0.2; n=$((n+1)); done; shift 2; pkexec --disable-internal-agent "$@"; echo "Ende $?"', 'sh', String(new Gio.Credentials().get_unix_pid()), `${ORDNER}/sperre`, HELFER, g.liste, g.unterschrift]);
  } catch (e) { logError(e); }
}
