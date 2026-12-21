// Verbindung zum Dienst (tonuino-dienst, das Rust-Backend von TonUINO Studio ohne Fenster).
// Spricht dieselben Befehle wie die Tauri-App (src/platform/tauri/ipc.ts → TauriIpc).
// Die Dateidialoge zeigt GTK; die gewählten Pfade gibt dienst_pick_* frei.
// @ts-nocheck
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import type { TauriIpc, IpcArgs, IpcOptions } from '../../src/platform/tauri/ipc';

const MARK = '\u001eD ';

function dienstPfad(): string {
  const hier = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
  for (const p of [GLib.getenv('TONUINO_DIENST'), GLib.build_filenamev([hier, 'tonuino-dienst']), '/usr/lib/tonuino-studio-gtk/tonuino-dienst'])
    if (p && GLib.file_test(p, GLib.FileTest.IS_EXECUTABLE)) return p;
  throw new Error('tonuino-dienst fehlt');
}

export interface DienstIpc extends TauriIpc {
  /** Das Fenster, über dem die Dateidialoge erscheinen. */
  fenster: Gtk.Window | null;
  /** Der nächste Ordner-Dialog für eine Karte „wählt“ diesen Ordner, ohne Dialog (die Arbeitskopie, arbeitskopie.ts). */
  ordnerOhneDialog(pfad: string): void;
}

export function starteDienst(): DienstIpc {
  // Der Dienst kann abstürzen oder beendet werden (Frank 11-10: danach meldete jeder Befehl „Etwas ist schiefgelaufen“).
  // Dann startet er neu, bekommt die freigegebenen Ordner und Dateien noch einmal, und der Befehl läuft ein zweites Mal.
  // Was er auf stderr schreibt, steht in ~/.cache/tonuino-studio-gtk/dienst.log.
  const LOGORDNER = GLib.build_filenamev([GLib.get_user_cache_dir(), 'tonuino-studio-gtk']);
  GLib.mkdir_with_parents(LOGORDNER, 0o755);
  const LOG = GLib.build_filenamev([LOGORDNER, 'dienst.log']);
  const ABLAUF = GLib.build_filenamev([LOGORDNER, 'dienst-ablauf.log']);
  let proc, ein, aus, lebt = false, generation = 0;
  const freigaben: [string, any][] = [];
  const logZeile = (t: string) => { try { const f = Gio.File.new_for_path(ABLAUF).append_to(Gio.FileCreateFlags.NONE, null); f.write_all(new TextEncoder().encode(`${new Date().toISOString()} ${t}\n`), null); f.close(null); } catch { /* ohne Log */ } };
  let nr = 0;
  const offen = new Map<number, { ok: (v: any) => void; nein: (e: any) => void; cmd?: string; seit?: number; pfad?: string; gemeldet?: boolean; nachricht?: Uint8Array; wieder?: boolean }>();
  // Befehle, die länger als 20 s offen sind, kommen ins Ablauf-Protokoll (Frank 14.11.: Hänger beim Lesen ohne jede Spur).
  GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 10, () => {
    const jetzt = Date.now();
    for (const [id, o] of offen) if (!o.gemeldet && o.seit && jetzt - o.seit > 20000) { o.gemeldet = true; logZeile(`hängt seit ${Math.round((jetzt - o.seit) / 1000)} s: #${id} ${o.cmd}${o.pfad ? ` ${o.pfad}` : ''} (offen: ${offen.size})`); }
    return GLib.SOURCE_CONTINUE;
  });
  const hoerer = new Map<string, Set<(p: any) => void>>();
  const fallen = new Set<(e: any) => void>();
  let ordnerVorgabe = GLib.getenv('TONUINO_ORDNER');

  const tot = (gen: number, grund: string) => {
    if (gen !== generation || !lebt) return;
    lebt = false;
    logZeile(`Dienst beendet: ${grund}`);
    for (const o of offen.values()) o.nein(new Error('Dienst beendet'));
    offen.clear();
  };
  // GJS 1.80 verwirft Rückrufe, die während einer Speicherbereinigung fällig werden (Frank 14.11.: „Attempting to run
  // a JS callback during garbage collection“, die Antwort auf ein Schreibstück ging verloren, die Übertragung stand).
  // Dann fehlt die gelesene Zeile, und es wird nicht weitergelesen. Der Wächter merkt das, liest weiter und schickt
  // wiederholbare Befehle noch einmal.
  let liestSeit = 0, leseGen = 0, rueckrufe = 0;
  const verlier = Number(GLib.getenv('TONUINO_VERLIER') ?? 0);
  const lies = (gen: number, strom) => { liestSeit = Date.now(); leseGen = gen; return strom.read_line_async(GLib.PRIORITY_DEFAULT, null, (_s, r) => {
    // Test: TONUINO_VERLIER=n verwirft den n-ten Rückruf, wie GJS während der Speicherbereinigung.
    if (verlier && ++rueckrufe === verlier) { printerr(`TEST: Rückruf ${rueckrufe} verworfen`); return; }
    liestSeit = 0;
    let zeile;
    try { [zeile] = strom.read_line_finish_utf8(r); } catch (e) { logError(e); tot(gen, String(e)); return; }
    if (zeile === null) { tot(gen, proc?.get_if_exited?.() ? `Status ${proc.get_exit_status()}` : proc?.get_if_signaled?.() ? `Signal ${proc.get_term_sig()}` : 'Ausgabe zu'); return; }
    if (zeile.startsWith(MARK)) {
      try {
        const m = JSON.parse(zeile.slice(MARK.length));
        if (m.event) for (const h of hoerer.get(m.event) ?? []) h(m.payload);
        else {
          const o = offen.get(m.id); offen.delete(m.id);
          if (o) {
            if ('err' in m) o.nein(m.err);
            else if ('raw' in m) { const b = GLib.base64_decode(m.raw); o.ok(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
            else o.ok(m.ok);
          }
        }
      } catch (e) { logError(e); }
    } else if (zeile.trim()) printerr(`dienst: ${zeile}`);
    lies(gen, strom);
  }); };
  /** Befehle, die doppelt ausgeführt dasselbe ergeben: nach einer verlorenen Antwort noch einmal schicken. */
  const WIEDERHOLBAR = /^(fs_(read|read_range|stat|list|exists|write|write_chunk|mkdir)|volume_info|volumes_list|audio_(info|check|probe))$/;
  const pruefe = () => {
    // Lesen verloren: Es läuft keins mehr, obwohl eins angestoßen war.
    if (lebt && liestSeit && !aus.has_pending() && Date.now() - liestSeit > 2000) {
      logZeile(`Antwort verloren (Speicherbereinigung), lese weiter; offen: ${offen.size}`);
      lies(leseGen, aus);
      for (const [n, x] of offen) if (x.cmd && WIEDERHOLBAR.test(x.cmd) && x.nachricht && !x.wieder) {
        x.wieder = true;
        logZeile(`noch einmal: #${n} ${x.cmd}`);
        try { ein.write_all(x.nachricht, null); } catch { /* der Dienst ist weg: tot() meldet es */ }
      }
    }
  };
  // Je Befehl ein Wächter, dazu einer, der immer läuft (ein verworfener Zeitgeber-Rückruf beendet den Zeitgeber).
  const wache = (id: number) => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 5000, () => { if (!offen.has(id)) return GLib.SOURCE_REMOVE; pruefe(); return GLib.SOURCE_CONTINUE; });
  const dauerWache = () => GLib.timeout_add(GLib.PRIORITY_DEFAULT, 3000, () => { pruefe(); return GLib.SOURCE_CONTINUE; });
  dauerWache(); GLib.timeout_add(GLib.PRIORITY_LOW, 3500, () => { pruefe(); return GLib.SOURCE_CONTINUE; });
  const starte = () => {
    const l = new Gio.SubprocessLauncher({ flags: Gio.SubprocessFlags.STDIN_PIPE | Gio.SubprocessFlags.STDOUT_PIPE });
    // Jeder Lauf schreibt neu; der vorige bleibt als dienst-vorher.log.
    try { Gio.File.new_for_path(LOG).move(Gio.File.new_for_path(LOG.replace(/\.log$/, '-vorher.log')), Gio.FileCopyFlags.OVERWRITE, null, null); } catch { /* erster Lauf */ }
    if (!GLib.getenv('TONUINO_DEBUG')) l.set_stderr_file_path(LOG);
    proc = l.spawnv([dienstPfad()]);
    ein = proc.get_stdin_pipe();
    aus = new Gio.DataInputStream({ base_stream: proc.get_stdout_pipe(), close_base_stream: true });
    lebt = true;
    const gen = ++generation;
    lies(gen, aus);
    (ipc as any)._halten = [proc, ein, aus, lies, l];
  };

  const roh = (cmd: string, args?: IpcArgs, options?: IpcOptions): Promise<any> => new Promise((ok, nein) => {
    if (!lebt) { nein(new Error('Dienst beendet')); return; }
    const id = ++nr;
    offen.set(id, { ok, nein, cmd, seit: Date.now(), pfad: (args as any)?.path ?? (args as any)?.mountPath });
    const m: any = { id, cmd };
    if (args instanceof Uint8Array || args instanceof ArrayBuffer) {
      const u = args instanceof Uint8Array ? args : new Uint8Array(args);
      m.raw = GLib.base64_encode(u);
    } else m.args = args ?? {};
    if (options?.headers) m.headers = options.headers;
    const nachricht = new TextEncoder().encode(JSON.stringify(m) + '\n');
    if (WIEDERHOLBAR.test(cmd)) offen.get(id)!.nachricht = nachricht;
    wache(id);
    try { ein.write_all(nachricht, null); }
    catch (e) { offen.delete(id); tot(generation, `Schreiben: ${e}`); nein(new Error('Dienst beendet')); }
  });
  const neuStarten = async () => {
    logZeile('Dienst wird neu gestartet');
    starte();
    for (const [c, a] of freigaben) await roh(c, a).catch((e) => logZeile(`Freigabe ${c} ging nicht: ${JSON.stringify(e)}`));
  };
  const istTot = (e) => e instanceof Error && e.message === 'Dienst beendet' || e === 'no answer';
  const schicke = async (cmd: string, args?: IpcArgs, options?: IpcOptions): Promise<any> => {
    if (!lebt) await neuStarten();
    try {
      const v = await roh(cmd, args, options);
      if (/^dienst_(pick_files|pick_folder|save|drop)$/.test(cmd)) freigaben.push([cmd, args]);
      return v;
    } catch (e) {
      if (!istTot(e)) throw e;
      // „no answer“: der Befehl ist im Dienst abgestürzt. Danach lieber frisch starten.
      if (lebt) { try { proc.force_exit(); } catch { /* schon weg */ } lebt = false; }
      logZeile(`${cmd}: ${e instanceof Error ? e.message : e}, zweiter Versuch`);
      await neuStarten();
      return roh(cmd, args, options);
    }
  };

  const ipc: DienstIpc = {
    fenster: null,
    ordnerOhneDialog(pfad) { ordnerVorgabe = pfad; },
    async invoke(cmd, args, options) {
      // Dateidialoge: GTK statt der Dialoge des Backends.
      if (cmd === 'dialog_pick_files') {
        const a = args as any;
        // Für Tests: TONUINO_DATEIEN (Pfade, durch Zeilenumbruch getrennt) sind die „gewählten“ Dateien.
        const test = GLib.getenv('TONUINO_DATEIEN');
        const pfade = test ? test.split('\n').filter(Boolean) : await waehleDateien(ipc.fenster, a.title ?? 'Dateien wählen', !!a.multiple, a.extensions ?? []);
        return pfade.length ? schicke('dienst_pick_files', { paths: pfade }) : [];
      }
      if (cmd === 'dialog_pick_folder') {
        const a = args as any;
        // Ein beim Start genannter Ordner gilt als die gewählte SD-Karte (für Bildschirmfotos und Tests).
        const vorgabe = a.purpose === 'card' ? ordnerVorgabe ?? GLib.getenv('TONUINO_ORDNER') : GLib.getenv('TONUINO_IMPORT');
        ordnerVorgabe = null; if (vorgabe) GLib.unsetenv('TONUINO_ORDNER');
        // Für Tests: TONUINO_WAEHLE ist der Ordner, den jeder spätere Ordner-Dialog „wählt“.
        const p = vorgabe ?? GLib.getenv('TONUINO_WAEHLE') ?? await waehleOrdner(ipc.fenster, a.title ?? 'Ordner wählen');
        return p ? schicke('dienst_pick_folder', { path: p, purpose: a.purpose, extensions: a.extensions ?? null }) : null;
      }
      if (cmd === 'dialog_save') {
        const a = args as any;
        // Für Tests: TONUINO_SPEICHERN ist der Ordner, in den ohne Dialog gespeichert wird.
        const testOrdner = GLib.getenv('TONUINO_SPEICHERN');
        const p = testOrdner ? GLib.build_filenamev([testOrdner, a.suggestedName]) : await speichernUnter(ipc.fenster, a.title ?? 'Speichern', a.suggestedName);
        return p ? schicke('dienst_save', { path: p }) : null;
      }
      // Für Tests: TONUINO_FAT=1 meldet jedes Laufwerk als FAT32 (im Container lässt sich keine echte Karte einhängen).
      if (GLib.getenv('TONUINO_FAT')) return schicke(cmd, args, options).then(alsFat);
      return schicke(cmd, args, options);
    },
    async listen(event, handler) {
      if (!hoerer.has(event)) hoerer.set(event, new Set());
      hoerer.get(event).add(handler);
      return () => hoerer.get(event)?.delete(handler);
    },
    async onDragDrop(handler) { fallen.add(handler); return () => fallen.delete(handler); },
    /** Dateien wurden auf ein GTK-Fenster gezogen: wie ein Drop auf die WebView. */
    async lassFallen(pfade: string[]) {
      await schicke('dienst_drop', { paths: pfade });
      for (const h of fallen) h({ type: 'drop', paths: pfade });
    },
    async onCloseRequested() { return () => {}; },
  };
  // Starke Verweise auf Prozess und Lesestrom (in starte), damit der GC sie nicht wegräumt.
  starte();
  (ipc as any).ende = () => { lebt = false; try { ein.close(null); } catch { /* schon zu */ } };
  return ipc;
}

function alsFat(v) {
  if (Array.isArray(v)) v.forEach(alsFat);
  else if (v && typeof v === 'object') { if ('fsType' in v) { v.fsType = 'vfat'; v.clusterSize = 32768; v.removable = true; if (GLib.getenv('TONUINO_NUR_LESEN')) { v.writable = false; v.canFixAccess = true; } } Object.values(v).forEach(alsFat); }
  return v;
}

function filter(endungen: string[]) {
  if (!endungen.length) return null;
  const f = new Gtk.FileFilter({ name: endungen.map((e) => e.toUpperCase()).join(', ') });
  for (const e of endungen) f.add_suffix(e);
  const l = new Gio.ListStore({ item_type: Gtk.FileFilter.$gtype });
  l.append(f);
  return l;
}

function waehleDateien(w, titel: string, mehrere: boolean, endungen: string[]): Promise<string[]> {
  const d = new Gtk.FileDialog({ title: titel, modal: true });
  const f = filter(endungen); if (f) d.set_filters(f);
  return new Promise((ok) => {
    if (mehrere) d.open_multiple(w, null, (_d, r) => {
      try { const l = d.open_multiple_finish(r); const o = []; for (let i = 0; i < l.get_n_items(); i++) o.push(l.get_item(i).get_path()); ok(o); } catch { ok([]); }
    });
    else d.open(w, null, (_d, r) => { try { ok([d.open_finish(r).get_path()]); } catch { ok([]); } });
  });
}

function waehleOrdner(w, titel: string): Promise<string | null> {
  const d = new Gtk.FileDialog({ title: titel, modal: true });
  return new Promise((ok) => d.select_folder(w, null, (_d, r) => { try { ok(d.select_folder_finish(r).get_path()); } catch { ok(null); } }));
}

function speichernUnter(w, titel: string, name: string): Promise<string | null> {
  const d = new Gtk.FileDialog({ title: titel, modal: true, initial_name: name });
  return new Promise((ok) => d.save(w, null, (_d, r) => { try { ok(d.save_finish(r).get_path()); } catch { ok(null); } }));
}
