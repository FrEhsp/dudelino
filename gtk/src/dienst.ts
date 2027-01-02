// Verbindung zum Dienst (tonuino-dienst, das Rust-Backend von Dudelino ohne Fenster).
// Spricht dieselben Befehle wie die Tauri-App (src/platform/tauri/ipc.ts → TauriIpc).
// Die Dateidialoge zeigt GTK; die gewählten Pfade gibt dienst_pick_* frei.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import type { TauriIpc, IpcArgs, IpcOptions } from '../../src/platform/tauri/ipc';

const MARK = '\u001eD ';

function dienstPfad(): string {
  const hier = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
  for (const p of [(__PROBEN__ ? GLib.getenv('TONUINO_DIENST') : null), GLib.build_filenamev([hier, 'tonuino-dienst']), '/usr/lib/tonuino-studio-gtk/tonuino-dienst'])
    if (p && GLib.file_test(p, GLib.FileTest.IS_EXECUTABLE)) return p;
  throw new Error('tonuino-dienst fehlt');
}

export interface DienstIpc extends TauriIpc {
  /** Das Fenster, über dem die Dateidialoge erscheinen. */
  fenster: Gtk.Window | null;
  /** Der nächste Ordner-Dialog für eine Karte „wählt“ diesen Ordner, ohne Dialog (die Arbeitskopie, arbeitskopie.ts). */
  ordnerOhneDialog(pfad: string): void;
  /** Dateien, die aufs Fenster gezogen wurden, an den Dienst geben. */
  lassFallen(pfade: string[]): Promise<void>;
  /** Beim Beenden: dem Dienst sagen, dass Schluss ist. */
  ende?(): void;
}

/** Der Dienst ist weg, bevor er geantwortet hat. `eigen`: er ist abgestürzt (nicht von außen beendet). `offen`: so viele Befehle warteten, `verdacht`: davon so viele, die Musik lesen. */
class DienstTot extends Error { constructor(public eigen: boolean, public offen: number, public verdacht: number) { super('Dienst beendet'); } }
/** Befehle, die fremde Musikdateien öffnen: Stürzt der Dienst selbst ab, war es am ehesten so eine Datei. */
const LIEST_MUSIK = /^(audio_(analyze|pcm_open|pcm_read)|player_(load|load_data|queue))$/;

/** Ab hier gehen Dateistücke, Ton und Pausenlisten nicht als Text durch die Leitung, sondern als Datei im Arbeitsspeicher. */
const AB_DATEI = 32 * 1024;

/**
 * Der Ordner dafür, im Arbeitsspeicher und nur für dieses Konto. Als Text war das Lesen und Schreiben langsamer als
 * jede SD-Karte und hielt das Fenster auf. Der Dienst räumt den Ordner weg, wenn Dudelino zu ist. Ohne ihn: null, dann
 * geht alles durch die Leitung.
 */
function austauschOrdner(): string | null {
  const SHM = '/dev/shm', ich = new Gio.Credentials().get_unix_pid();
  try {
    // Reste, wenn einmal beide auf einen Schlag beendet wurden.
    const en = Gio.File.new_for_path(SHM).enumerate_children('standard::name,unix::uid', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    for (let i; (i = en.next_file(null)); ) {
      const pid = /^dudelino-(\d+)-\w{6}$/.exec(i.get_name())?.[1];
      if (!pid || i.get_attribute_uint32('unix::uid') !== new Gio.Credentials().get_unix_user() || GLib.file_test(`/proc/${pid}`, GLib.FileTest.EXISTS)) continue;
      const alt = Gio.File.new_for_path(`${SHM}/${i.get_name()}`), drin = alt.enumerate_children('standard::name', Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
      for (let d; (d = drin.next_file(null)); ) alt.get_child(d.get_name()).delete(null);
      drin.close(null); alt.delete(null);
    }
    en.close(null);
  } catch { /* dann bleiben sie */ }
  // mkdir gelingt nur, wenn es den Namen noch nicht gibt: Niemand anders kann den Ordner vorher hingelegt haben.
  const pfad = `${SHM}/dudelino-${ich}-${GLib.random_int().toString(36).padStart(6, '0').slice(-6)}`;
  return GLib.mkdir(pfad, 0o700) === 0 ? pfad : null;
}

export function starteDienst(): DienstIpc {
  const austausch = (__PROBEN__ ? GLib.getenv('TONUINO_OHNE_AUSTAUSCH') : null) ? null : austauschOrdner();
  const wegDatei = (pfad?: string) => { if (pfad) GLib.unlink(pfad); };
  /** Die Datei einer Antwort, danach weg. */
  const holeDatei = (pfad: string): ArrayBuffer => {
    const [, b] = GLib.file_get_contents(pfad);
    wegDatei(pfad);
    return (b.byteOffset === 0 && b.byteLength === b.buffer.byteLength ? b.buffer : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)) as ArrayBuffer;
  };
  /** Bytes für den Dienst als Datei; undefined: Es ist kein Platz dafür, dann durch die Leitung. */
  const gibDatei = (id: number, u: Uint8Array): string | undefined => {
    if (!austausch || u.byteLength < AB_DATEI) return undefined;
    const pfad = `${austausch}/e${id}`;
    try {
      const s = Gio.File.new_for_path(pfad).replace(null, false, Gio.FileCreateFlags.PRIVATE | Gio.FileCreateFlags.REPLACE_DESTINATION, null);
      s.write_all(u, null); s.close(null);
      return pfad;
    } catch { wegDatei(pfad); return undefined; }
  };
  // Der Dienst kann abstürzen oder beendet werden.
  // Dann startet er neu, bekommt die freigegebenen Ordner und Dateien noch einmal, und die offenen Befehle laufen noch einmal.
  // Was er auf stderr schreibt, steht in ~/.cache/tonuino-studio-gtk/dienst.log.
  const LOGORDNER = GLib.build_filenamev([GLib.get_user_cache_dir(), 'tonuino-studio-gtk']);
  GLib.mkdir_with_parents(LOGORDNER, 0o755);
  const LOG = GLib.build_filenamev([LOGORDNER, 'dienst.log']);
  const ABLAUF = GLib.build_filenamev([LOGORDNER, 'dienst-ablauf.log']);
  // `generation` zählt die Läufe des Dienstes. Alles in `offen` und `schlange` gehört immer zum jetzigen Lauf: tot() räumt beide.
  let proc, ein, aus, lebt = false, zu = false, generation = 0;
  const logZeile = (t: string) => { try { const f = Gio.File.new_for_path(ABLAUF).append_to(Gio.FileCreateFlags.NONE, null); f.write_all(new TextEncoder().encode(`${new Date().toISOString()} ${t}\n`), null); f.close(null); } catch { /* ohne Log */ } };
  let nr = 0;
  const offen = new Map<number, { ok: (v: any) => void; nein: (e: any) => void; cmd: string; seit: number; pfad?: string; gemeldet?: boolean; nachricht: Uint8Array; datei?: string }>();
  // Befehle, die länger als 20 s offen sind, kommen ins Ablauf-Protokoll.
  GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 10, () => {
    const jetzt = Date.now();
    for (const [id, o] of offen) if (!o.gemeldet && jetzt - o.seit > 20000) { o.gemeldet = true; logZeile(`hängt seit ${Math.round((jetzt - o.seit) / 1000)} s: #${id} ${o.cmd}${o.pfad ? ` ${o.pfad}` : ''} (offen: ${offen.size})`); }
    return GLib.SOURCE_CONTINUE;
  });
  const hoerer = new Map<string, Set<(p: any) => void>>();
  const fallen = new Set<(e: any) => void>();
  let ordnerVorgabe = GLib.getenv('TONUINO_ORDNER');

  const tot = (gen: number, grund?: string) => {
    if (gen !== generation || !lebt) return;
    lebt = false; schlange.length = 0;
    // Das Ende der Ausgabe kommt einen Augenblick vor dem Ergebnis des Prozesses.
    for (let i = 0; i < 40 && proc.get_identifier(); i++) GLib.usleep(5000);
    const fertig = !proc.get_identifier(), signal = fertig && proc.get_if_signaled() ? proc.get_term_sig() : 0, status = fertig && proc.get_if_exited() ? proc.get_exit_status() : 0;
    // Hangup, Unterbrechen, Kill, Ende: von außen (auch vom System, wenn der Speicher knapp ist). Alles andere ist ein Absturz.
    const eigen = signal ? ![1, 2, 9, 15].includes(signal) : status !== 0;
    logZeile(`Dienst beendet: ${grund ? `${grund}, ` : ''}${signal ? `Signal ${signal}` : fertig ? `Status ${status}` : 'Ausgabe zu'}; offen: ${offen.size}`);
    const alle = [...offen.values()], fehler = new DienstTot(eigen, alle.length, alle.filter((o) => LIEST_MUSIK.test(o.cmd)).length);
    offen.clear();
    for (const o of alle) { wegDatei(o.datei); o.nein(fehler); }
  };
  // GJS 1.80 verwirft Rückrufe, die während einer Speicherbereinigung fällig werden.
  // Dann fehlt die gelesene Zeile, und es wird nicht weitergelesen. Der Wächter merkt das, liest weiter und schickt
  // die offenen Befehle noch einmal.
  let liestSeit = 0, leseGen = 0, rueckrufe = 0;
  const verlier = Number((__PROBEN__ ? GLib.getenv('TONUINO_VERLIER') : null) ?? 0);
  const lies = (gen: number, strom) => { liestSeit = Date.now(); leseGen = gen; return strom.read_line_async(GLib.PRIORITY_DEFAULT, null, (_s, r) => {
    // Test: TONUINO_VERLIER=n verwirft den n-ten Rückruf, wie GJS während der Speicherbereinigung.
    if (verlier && ++rueckrufe === verlier) { printerr(`TEST: Rückruf ${rueckrufe} verworfen`); return; }
    if (gen === leseGen) liestSeit = 0;
    let zeile;
    try { [zeile] = strom.read_line_finish_utf8(r); } catch (e) { logError(e); tot(gen, String(e)); return; }
    if (zeile === null) { tot(gen); return; }
    if (zeile.startsWith(MARK)) {
      try {
        const m = JSON.parse(zeile.slice(MARK.length));
        if (m.event) for (const h of hoerer.get(m.event) ?? []) h(m.payload);
        else if (gen === generation) {
          const o = offen.get(m.id); offen.delete(m.id);
          if (o) {
            wegDatei(o.datei);
            if ('err' in m) o.nein(m.err);
            else if ('rawDatei' in m) {
              let v: ArrayBuffer | undefined;
              try { v = holeDatei(m.rawDatei); } catch (e) { logZeile(`Antwort #${m.id} nicht lesbar: ${e}`); o.nein({ code: 'other', detail: String(e) }); }
              if (v) o.ok(v);
            }
            else if ('raw' in m) { const b = GLib.base64_decode(m.raw); o.ok(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)); }
            else o.ok(m.ok);
          }
        }
      } catch (e) { logError(e); }
    } else if (zeile.trim()) printerr(`dienst: ${zeile}`);
    lies(gen, strom);
  }); };

  // Schreiben, ohne je zu warten: Liest der Dienst gerade nicht (er steht oder rechnet), bliebe sonst das ganze Fenster
  // stehen. Was nicht in die Leitung passt, bleibt in der Schlange und geht weiter, sobald wieder Platz ist.
  // 4096 Bytes (PIPE_BUF) nimmt eine Leitung mit Platz immer an, ohne dass das Schreiben wartet; mehr nicht unbedingt.
  const STUECK = 4096;
  const schlange: { bytes: Uint8Array; ab: number }[] = [];
  let takt = 0, pause = 1;
  const schiebe = () => {
    while (lebt && schlange.length) {
      const s = schlange[0];
      let n = 0;
      try { n = ein.write_nonblocking(s.bytes.subarray(s.ab, s.ab + STUECK), null); }
      catch (e) {
        if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.WOULD_BLOCK)) { tot(generation, `Schreiben: ${e}`); return; }
        // Gleich noch einmal nachsehen, bei einem Dienst, der länger nicht liest, seltener.
        // Verwirft GJS diesen Rückruf, holt es der Wächter unten nach.
        if (!takt || !GLib.MainContext.default().find_source_by_id(takt)) takt = GLib.timeout_add(GLib.PRIORITY_DEFAULT, pause, () => { takt = 0; schiebe(); return GLib.SOURCE_REMOVE; });
        pause = Math.min(50, pause * 2);
        return;
      }
      s.ab += n; pause = 1;
      if (s.ab >= s.bytes.length) schlange.shift();
    }
  };
  const pruefe = () => {
    if (!lebt) return;
    if (schlange.length) schiebe();
    // Lesen verloren: Es läuft keins mehr, obwohl eins angestoßen war.
    if (liestSeit && !aus.has_pending() && Date.now() - liestSeit > 2000) {
      logZeile(`Antwort verloren (Speicherbereinigung), lese weiter und frage noch einmal; offen: ${offen.size}`);
      lies(leseGen, aus);
      // Mit derselben Nummer: Der Dienst führt nichts doppelt aus, er wiederholt seine Antwort (dienst.rs).
      for (const o of offen.values()) if (!schlange.some((s) => s.bytes === o.nachricht)) schlange.push({ bytes: o.nachricht, ab: 0 });
      schiebe();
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
    if (austausch) l.setenv('DUDELINO_AUSTAUSCH', austausch, true); else l.unsetenv('DUDELINO_AUSTAUSCH');
    if (!(__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) l.set_stderr_file_path(LOG);
    proc = l.spawnv([dienstPfad()]);
    ein = proc.get_stdin_pipe();
    aus = new Gio.DataInputStream({ base_stream: proc.get_stdout_pipe(), close_base_stream: true });
    lebt = true;
    const gen = ++generation;
    lies(gen, aus);
    (ipc as any)._halten = [proc, ein, aus, lies, l];
  };

  const roh = (cmd: string, args?: IpcArgs, options?: IpcOptions): Promise<any> => new Promise((ok, nein) => {
    if (!lebt) { nein(new DienstTot(false, 0, 0)); return; }
    const id = ++nr;
    const m: any = { id, cmd };
    let datei: string | undefined;
    if (args instanceof Uint8Array || args instanceof ArrayBuffer) {
      const u = args instanceof Uint8Array ? args : new Uint8Array(args);
      datei = gibDatei(id, u);
      if (datei) m.rawDatei = datei; else m.raw = GLib.base64_encode(u);
    } else m.args = args ?? {};
    if (options?.headers) m.headers = options.headers;
    // Alles mit kleinerer Nummer ist beantwortet: Diese Antworten braucht der Dienst nicht mehr aufzuheben.
    m.ab = offen.keys().next().value ?? id;
    const nachricht = new TextEncoder().encode(JSON.stringify(m) + '\n');
    offen.set(id, { ok, nein, cmd, seit: Date.now(), pfad: (args as any)?.path ?? (args as any)?.mountPath, nachricht, datei });
    wache(id);
    schlange.push({ bytes: nachricht, ab: 0 });
    schiebe();
  });

  /* ---- Neustart: einer für alle, und kein Befehl davor ---- */

  // Was der Dienst öffnen darf, weiß er nach einem Neustart nicht mehr: diese Aufrufe laufen dann noch einmal.
  const freigaben = new Map<string, [string, any]>();
  const merke = (cmd: string, args: any, wert: any) => {
    if (/^(dienst_(pick_files|pick_folder|save|drop)|drop_resolve|downloads_recent)$/.test(cmd)) freigaben.set(cmd + JSON.stringify(args), [cmd, args]);
    else if (cmd === 'fs_temp_file') freigaben.set(`temp ${wert}`, ['dienst_temp', { path: wert }]);
    else if (cmd === 'cd_read') freigaben.set(`temp ${wert.path}`, ['dienst_temp', { path: wert.path }]);
    else if (cmd === 'fs_temp_remove' || cmd === 'cd_remove') freigaben.delete(`temp ${args.path}`);
  };
  let startet: Promise<void> | null = null;
  const bereit = (): Promise<void> => {
    if (startet) return startet;
    if (lebt) return Promise.resolve();
    if (zu) return Promise.reject(new Error('Dienst geschlossen'));
    logZeile('Dienst wird neu gestartet');
    return startet = (async () => {
      starte();
      // Erst die SD-Karten: Ihre Ordner gibt der Dienst frei, wenn er die Liste gelesen hat.
      await roh('volumes_list').catch((e) => logZeile(`Liste der SD-Karten ging nicht: ${JSON.stringify(e)}`));
      for (const [c, a] of freigaben.values()) await roh(c, a).catch((e) => logZeile(`Freigabe ${c} ging nicht: ${JSON.stringify(e)}`));
    })().finally(() => { startet = null; });
  };

  // Eine Musikdatei, die gerade Stück für Stück gelesen wird, geht nach einem Neustart an derselben Stelle weiter.
  // Die App behält die Nummer aus dem ersten Lauf.
  const lesungen = new Map<number, { args: any; gen: number; nummer: number; kanaele: number; gelesen: number }>();
  const mitLesung = async (cmd: string, args: any) => {
    const l = lesungen.get(args?.handle);
    if (!l || !/^audio_pcm_(read|close)$/.test(cmd)) return args;
    if (l.gen !== generation && cmd === 'audio_pcm_read') {
      const v = await roh('audio_pcm_open', { ...l.args, skipFrames: l.gelesen });
      l.nummer = v.handle; l.gen = generation;
    }
    return { ...args, handle: l.nummer };
  };
  const nachLesung = (cmd: string, args: any, v: any) => {
    if (cmd === 'audio_pcm_open') lesungen.set(v.handle, { args, gen: generation, nummer: v.handle, kanaele: v.channels, gelesen: 0 });
    else if (cmd === 'audio_pcm_read') { const l = lesungen.get(args.handle); if (l) l.gelesen += v.byteLength / 4 / l.kanaele; }
    else if (cmd === 'audio_pcm_close') lesungen.delete(args.handle);
  };

  // Nach einem Absturz laufen die Befehle, die Musik lesen, einer nach dem anderen: Stürzt er wieder ab, steht fest, welche Datei es war.
  let einzeln: Promise<void> = Promise.resolve();
  const anstellen = async () => { const davor = einzeln; let frei; einzeln = new Promise((r) => { frei = r; }); await davor; return frei; };

  const schicke = async (cmd: string, args?: IpcArgs, options?: IpcOptions): Promise<any> => {
    const musik = LIEST_MUSIK.test(cmd);
    for (let versuch = 1, abgestuerzt = false; ; versuch++) {
      const frei = abgestuerzt && musik ? await anstellen() : null;
      try {
        await bereit();
        const v = await roh(cmd, await mitLesung(cmd, args), options);
        merke(cmd, args, v); nachLesung(cmd, args, v);
        return v;
      } catch (e) {
        if (!(e instanceof DienstTot)) {
          // Vor dem Neustart schon erledigt, nur die Antwort kam nicht mehr.
          if (versuch > 1 && e?.code === 'not-found') {
            if (cmd === 'fs_remove') return null;
            if (cmd === 'fs_rename' && await schicke('fs_exists', { path: (args as any).to })) return null;
          }
          throw e;
        }
        if (zu) throw e;
        if (e.eigen && musik && e.verdacht === 1 && (e.offen === 1 || abgestuerzt)) { logZeile(`${cmd} hat den Dienst beendet, kein neuer Versuch: ${JSON.stringify(args).slice(0, 300)}`); throw { code: 'decode-failed', detail: 'the service crashed over this file' }; }
        if (versuch >= 3) throw { code: 'other', detail: 'the service ended three times during this command' };
        abgestuerzt = e.eigen;
        logZeile(`${cmd}: noch einmal nach dem Neustart`);
      } finally { frei?.(); }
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
        const test = (__PROBEN__ ? GLib.getenv('TONUINO_DATEIEN') : null);
        const pfade = test ? test.split('\n').filter(Boolean) : await waehleDateien(ipc.fenster, a.title ?? 'Dateien wählen', !!a.multiple, a.extensions ?? []);
        return pfade.length ? schicke('dienst_pick_files', { paths: pfade }) : [];
      }
      if (cmd === 'dialog_pick_folder') {
        const a = args as any;
        // Ein beim Start genannter Ordner gilt als die gewählte SD-Karte (für Bildschirmfotos und Tests).
        const vorgabe = a.purpose === 'card' ? ordnerVorgabe ?? GLib.getenv('TONUINO_ORDNER') : (__PROBEN__ ? GLib.getenv('TONUINO_IMPORT') : null);
        ordnerVorgabe = null; if (vorgabe) GLib.unsetenv('TONUINO_ORDNER');
        // Für Tests: TONUINO_WAEHLE ist der Ordner, den jeder spätere Ordner-Dialog „wählt“.
        const p = vorgabe ?? (__PROBEN__ ? GLib.getenv('TONUINO_WAEHLE') : null) ?? await waehleOrdner(ipc.fenster, a.title ?? 'Ordner wählen');
        return p ? schicke('dienst_pick_folder', { path: p, purpose: a.purpose, extensions: a.extensions ?? null }) : null;
      }
      if (cmd === 'dialog_save') {
        const a = args as any;
        // Für Tests: TONUINO_SPEICHERN ist der Ordner, in den ohne Dialog gespeichert wird.
        const testOrdner = (__PROBEN__ ? GLib.getenv('TONUINO_SPEICHERN') : null);
        const p = testOrdner ? GLib.build_filenamev([testOrdner, a.suggestedName]) : await speichernUnter(ipc.fenster, a.title ?? 'Speichern', a.suggestedName);
        zuletztGespeichert = p ?? '';
        return p ? schicke('dienst_save', { path: p }) : null;
      }
      // Für Tests: TONUINO_FAT=1 meldet jedes Laufwerk als FAT32 (im Container lässt sich keine echte Karte einhängen).
      if ((__PROBEN__ ? GLib.getenv('TONUINO_FAT') : null)) return schicke(cmd, args, options).then(alsFat);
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
  // Schließen: Was noch in der Schlange steht, geht erst hinaus (höchstens 5 s); der Dienst schreibt es zu Ende und beendet sich dann selbst.
  ipc.ende = () => {
    if (zu) return;
    zu = true;
    for (const bis = Date.now() + 5000; lebt && schlange.length && Date.now() < bis;) { schiebe(); if (schlange.length) GLib.usleep(2000); }
    lebt = false;
    try { ein.close(null); } catch { /* schon zu */ }
  };
  return ipc;
}

/** Wohin der letzte „Speichern unter“-Dialog gespeichert hat; leer: abgebrochen. */
export let zuletztGespeichert = '';

function alsFat(v) {
  if (Array.isArray(v)) v.forEach(alsFat);
  else if (v && typeof v === 'object') { if ('fsType' in v) { v.fsType = 'vfat'; v.clusterSize = 32768; v.removable = true; if ((__PROBEN__ ? GLib.getenv('TONUINO_NUR_LESEN') : null)) { v.writable = false; v.canFixAccess = true; } } Object.values(v).forEach(alsFat); }
  return v;
}

/** Der Pfad einer gewählten Datei. Ist ihr Name kein UTF-8 (alte Platten), gibt get_path() einen Fehler: dann die Adresse, die der Dienst wieder zum Pfad macht. */
export function pfadVon(f: Gio.File): string | null {
  try { return f.get_path(); } catch { return f.get_uri(); }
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
      try { const l = d.open_multiple_finish(r); const o = []; for (let i = 0; i < l.get_n_items(); i++) o.push(pfadVon(l.get_item(i) as Gio.File)); ok(o); } catch { ok([]); }
    });
    else d.open(w, null, (_d, r) => { try { ok([pfadVon(d.open_finish(r))]); } catch { ok([]); } });
  });
}

function waehleOrdner(w, titel: string): Promise<string | null> {
  const d = new Gtk.FileDialog({ title: titel, modal: true });
  return new Promise((ok) => d.select_folder(w, null, (_d, r) => { try { ok(pfadVon(d.select_folder_finish(r))); } catch { ok(null); } }));
}

function speichernUnter(w, titel: string, name: string): Promise<string | null> {
  const d = new Gtk.FileDialog({ title: titel, modal: true, initial_name: name });
  return new Promise((ok) => d.save(w, null, (_d, r) => { try { ok(d.save_finish(r).get_path()); } catch { ok(null); } }));
}
