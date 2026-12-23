// „Auf eine andere SD-Karte kopieren“ wie CopyToCardDialog.tsx in 0.7.4: Ordner dieser Karte unter derselben
// Nummer auf die Karte einer zweiten Box (oder in einen Ordner auf dem Computer). Diese Karte wird nur gelesen.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { folderLabel, formatBytes, plural } from '../../src/app/format';
import { card, isBuiltInDrive, plat, platform, volumes, workOnCard } from '../../src/app/state';
import { zurKarte } from './kartenwechsel';
import { writeGuard } from '../../src/app/writeguard';
import { loadCatalog, serializeCatalog } from '../../src/core/tonuino/catalog';
import { cloneCatalog, cloneCovers, cloneSpace, copiedFolders, executeClone, FIRMWARE_NAMES, planClone, prepareExportFolder, soundsFit, takenText } from '../../src/core/tonuino/clone';
import { loadCovers } from '../../src/core/tonuino/covers';
import { isFatFilesystem } from '../../src/core/tonuino/health';
import { folderFiles, readBackupManifest, systemFiles, totalBytes } from '../../src/core/tonuino/rebuild';
import { CATALOG_FILE, COVERS_FILE, scanSd } from '../../src/core/tonuino/sd';
import { copyErrorText, fsName } from '../../src/features/box/rebuildTexts';
import { anleitungZeile } from './ziffer';
import { enterDrueckt } from './weg';

const TITEL = 'Auf eine andere SD-Karte kopieren';
const isAbort = (e) => e?.name === 'AbortError';
const errorText = (e) => (e?.message ?? String(e));

export function aufAndereKarte(f: Fenster) {
  const s = card.peek();
  if (!s || s.status !== 'ready' || !s.scan || s.volume.access === 'snapshot') { f.meldung('Keine SD-Karte geöffnet.'); return; }
  const scan = s.scan;
  const source = { root: s.volume.root, catalog: s.catalog ?? null, covers: s.covers, id: s.volume.id };
  const folders = [...scan.folders].sort((a, b) => a.number - b.number);
  const hasSounds = !!(scan.system.mp3 || scan.system.advert);
  const sourceFw = source.catalog?.profile;
  const st = { view: 'choose', chosen: new Set(folders.map((x) => x.number)), sounds: true, otherFw: 'unknown', target: null, decisions: new Map(), name: s.catalog?.name ?? 'Meine TonUINO-Box', error: null, progress: null, done: null };
  let ctrl = null;

  const dlg = new Adw.Dialog({ title: TITEL, content_width: 640, content_height: 560, can_close: false });
  dlg.connect('close-attempt', () => { if (st.view !== 'running') dlg.force_close(); });
  // Ohne die SD-Karte, von der kopiert wird, geht nichts; mitten im Kopieren und nach einem Fehler bleibt stehen, was war.
  const key = zurKarte(f, dlg, () => st.view === 'running' || st.view === 'done' || !!st.error);
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar());
  const sw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true });
  const clamp = new Adw.Clamp({ maximum_size: 620 });
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 14, margin_top: 18, margin_bottom: 18, margin_start: 18, margin_end: 18 });
  clamp.set_child(box); sw.set_child(clamp); tv.set_content(sw);
  const fuss = new Gtk.Box({ spacing: 12, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  tv.add_bottom_bar(fuss);
  dlg.set_child(tv);

  const leeren = (b) => { for (let k = b.get_first_child(); k; k = b.get_first_child()) b.remove(k); };
  const text = (t, kl = []) => new Gtk.Label({ label: t, wrap: true, xalign: 0, css_classes: kl, use_markup: false });
  const hinweis = (t, art) => {
    const b = new Gtk.Box({ spacing: 10, css_classes: ['card'] });
    b.append(new Gtk.Image({ icon_name: art === 'ok' ? 'emblem-ok-symbolic' : art === 'error' ? 'dialog-error-symbolic' : art === 'warning' ? 'dialog-warning-symbolic' : 'dialog-information-symbolic', css_classes: [art === 'ok' ? 'success' : art === 'error' ? 'error' : art === 'warning' ? 'warning' : 'accent'], valign: Gtk.Align.START, margin_start: 12, margin_top: 12 }));
    const l = text(t); l.hexpand = true; l.margin_top = l.margin_bottom = 10; l.margin_end = 12;
    b.append(l); return b;
  };
  const knopf = ([label, tun, kl = []]) => { const b = new Gtk.Button({ label, css_classes: kl }); b.connect('clicked', tun); return b; };
  const knoepfe = (links, rechts) => {
    leeren(fuss);
    const out = [];
    for (const k of links) { const b = knopf(k); fuss.append(b); out.push(b); }
    fuss.append(new Gtk.Box({ hexpand: true }));
    for (const k of rechts) { const b = knopf(k); fuss.append(b); out.push(b); }
    return out;
  };
  let weiter = null; // Hauptknopf der Seite „Name der anderen Box“
  const fehler = () => { if (st.error) box.append(hinweis(st.error.join('\n'), 'error')); };
  let lauf = null; // nur Balken und Text ändern, nicht die Knöpfe (Audit 2, 1.8)
  const set = (patch) => { lauf = null; Object.assign(st, patch); zeige(); };
  const tick = (progress) => {
    st.progress = progress;
    if (!lauf) { zeige(); return; }
    lauf.kopf.label = `Kopiert … ${plural(progress.files, 'Datei', 'Dateien')} von ${progress.totalFiles}`;
    lauf.bar.fraction = progress.total ? progress.done / progress.total : 0;
    lauf.akt.label = progress.current ?? '';
  };

  const knownFw = () => st.target?.catalog?.profile ?? st.otherFw;
  const soundsGo = () => st.sounds && soundsFit(sourceFw, knownFw());
  const chosenBytes = () => folders.filter((x) => st.chosen.has(x.number)).reduce((n, x) => n + totalBytes(folderFiles(x)), 0)
    + (st.sounds ? [scan.system.mp3, scan.system.advert].reduce((n, d) => n + (d ? totalBytes(systemFiles(d)) : 0), 0) : 0);
  const plan = () => (st.target ? planClone({ source: scan, sourceCatalog: source.catalog, folders: [...st.chosen], sounds: soundsGo(), target: st.target.scan, targetCatalog: st.target.catalog, decisions: st.decisions }) : null);
  const profil = () => (knownFw() === 'unknown' ? undefined : knownFw());

  async function lesen(picked, label, o: any = {}) {
    const kind = o.kind ?? 'card';
    set({ error: null, view: 'reading' });
    try {
      const p = plat();
      if ((await p.isWithin(picked, source.root)) || (await p.isWithin(source.root, picked))) { set({ view: 'target', error: ['Das ist diese SD-Karte selbst.'] }); return; }
      if (await readBackupManifest(picked)) { set({ view: 'target', error: ['Das ist eine Sicherung. Anderen Ordner wählen.'] }); return; }
      const dir = kind === 'folder' ? (await prepareExportFolder(picked)).dir : picked;
      const wo = kind === 'folder' ? (dir.path ?? (dir === picked ? label : `${label}/${dir.name}`)) : label;
      const info = o.volume ? await p.volumes.info(o.volume).catch(() => o.volume.info) : await p.folderInfo?.(dir).catch(() => undefined);
      const [tScan, tCatalog, tCovers] = await Promise.all([scanSd(dir), loadCatalog(dir).catch(() => null), loadCovers(dir).catch(() => new Map())]);
      st.target = { dir, label: wo, kind, picked: kind === 'folder' ? picked : undefined, volume: o.volume, info, scan: tScan, catalog: tCatalog, covers: tCovers };
      st.decisions = new Map();
      if (tCatalog?.name) st.name = tCatalog.name;
      set({ view: 'plan' });
    } catch (e) {
      set({ view: 'target', error: kind === 'folder'
        ? ['Der Ordner ließ sich nicht verwenden.', errorText(e), 'Anderen Ordner wählen.']
        : ['Die andere SD-Karte ließ sich nicht lesen.', errorText(e), 'Neu einstecken und noch einmal versuchen.'] });
    }
  }

  async function andereWaehlen(kind) {
    try {
      const dir = await plat().pickBackupFolder({ purpose: kind === 'card' ? 'copy' : 'export' });
      if (dir) await lesen(dir, dir.path ?? dir.name, { kind });
    } catch (e) { set({ error: [errorText(e)] }); }
  }

  async function los() {
    const t = st.target, pl = plan();
    if (!t || !pl) return;
    ctrl = new AbortController();
    set({ error: null, view: 'running', progress: null });
    try {
      const catalog = cloneCatalog(t.catalog, source.catalog, pl, { name: st.name, profile: profil() });
      const covers = cloneCovers(t.covers, source.covers, source.catalog, pl);
      await writeGuard.during('tracks', () => workOnCard(key, (root) => executeClone(root, t.dir, pl, { catalog, covers, signal: ctrl.signal, onProgress: tick })));
      set({ view: 'done', done: pl });
    } catch (e) {
      const lines = isAbort(e)
        ? ['Angehalten. Nur ein Teil ist angekommen. Noch einmal kopieren, bei belegten Nummern „Ersetzen“.']
        : copyErrorText(e, t.kind);
      // Steckt inzwischen eine andere SD-Karte, kommt der Plan für diese.
      const volume = volumes.peek().find((v) => v.id === t.volume?.id) ?? t.volume;
      await lesen(t.picked ?? volume?.root ?? t.dir, t.picked ? (t.picked.path ?? t.picked.name) : t.label, { volume, kind: t.kind });
      set({ error: lines });
    } finally { ctrl = null; }
  }

  function zeige() {
    lauf = null;
    leeren(box);
    const v = st.view;
    if (v === 'choose') {
      box.append(text('Gleiche Ordner unter gleicher Nummer: Dann gehen die Karten auch an der anderen Box.'));
      const g = new Adw.PreferencesGroup({ title: 'Welche Ordner?' });
      const alle = new Gtk.Button({ css_classes: ['flat'], valign: Gtk.Align.CENTER });
      g.set_header_suffix(alle);
      const haken = [];
      const summe = text('', ['caption', 'dim-label']);
      let weiter;
      const neu = () => {
        alle.label = st.chosen.size === folders.length ? 'Keinen' : 'Alle';
        summe.label = `Zusammen ${formatBytes(chosenBytes())}. Auf dieser SD-Karte ändert sich nichts.`;
        if (weiter) weiter.sensitive = !!st.chosen.size || (st.sounds && hasSounds);
      };
      for (const x of folders) {
        const c = new Gtk.CheckButton({ active: st.chosen.has(x.number), valign: Gtk.Align.CENTER });
        const r = new Adw.ActionRow({ title: `${folderLabel(x.number)}  ${source.catalog?.folders[x.name]?.title || `Ordner ${x.name}`}`, use_markup: false, activatable_widget: c });
        r.add_prefix(c);
        r.add_suffix(new Gtk.Label({ label: formatBytes(totalBytes(folderFiles(x))), css_classes: ['dim-label', 'caption'] }));
        c.connect('toggled', () => { if (c.active) st.chosen.add(x.number); else st.chosen.delete(x.number); neu(); });
        haken.push([x.number, c]);
        g.add(r);
      }
      alle.connect('clicked', () => { const an = st.chosen.size !== folders.length; for (const [n, c] of haken) c.active = an; });
      box.append(g);
      if (hasSounds) {
        const sg = new Adw.PreferencesGroup();
        const sr = new Adw.SwitchRow({ title: 'Ansagen mitkopieren (Ordner mp3 und advert)', subtitle: `Nur bei gleicher Firmware${sourceFw ? ` (${FIRMWARE_NAMES[sourceFw]})` : ''}.`, active: st.sounds });
        sr.connect('notify::active', () => { st.sounds = sr.active; neu(); });
        sg.add(sr); box.append(sg);
      }
      box.append(summe);
      [, weiter] = knoepfe([], [['Abbrechen', () => dlg.force_close()], ['Weiter', () => set({ view: 'target', error: null }), ['suggested-action']]]);
      neu();
      return;
    }
    if (v === 'target' || v === 'reading') {
      box.append(text('SD-Karte der anderen Box einstecken oder einen Ordner auf dem Computer wählen.'));
      if (v === 'reading') {
        const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text('Andere SD-Karte wird gelesen …', ['dim-label'])); box.append(r);
      } else {
        const others = volumes.peek().filter((x) => x.id !== source.id && x.access !== 'snapshot' && !isBuiltInDrive(x));
        const direct = platform.peek()?.capabilities.sdAutoDetect;
        if (others.length) {
          const g = new Adw.PreferencesGroup();
          for (const o of others) {
            const r = new Adw.ActionRow({ title: o.label, use_markup: false });
            r.add_prefix(new Gtk.Image({ icon_name: 'media-removable-symbolic' }));
            const b = new Gtk.Button({ label: 'Diese SD-Karte', valign: Gtk.Align.CENTER });
            b.connect('clicked', () => lesen(o.root, o.label, { volume: o }));
            r.add_suffix(b); g.add(r);
          }
          box.append(g);
        } else if (direct) {
          const r = new Gtk.Box({ spacing: 8 }); r.append(new Gtk.Spinner({ spinning: true })); r.append(text('Wartet auf die andere SD-Karte …', ['dim-label', 'caption'])); box.append(r);
        }
        const reihe = new Gtk.Box({ spacing: 12 });
        const ersteWahl = !others.length && !direct;
        reihe.append(knopf([direct ? 'SD-Karte selbst wählen' : 'Andere SD-Karte wählen', () => andereWaehlen('card'), ersteWahl ? ['suggested-action'] : []]));
        reihe.append(knopf(['Ordner auf dem Computer', () => andereWaehlen('folder')]));
        box.append(reihe);
      }
      fehler();
      knoepfe([], [['Zurück', () => set({ view: 'choose', error: null })]]);
      return;
    }
    if (v === 'plan') {
      const t = st.target, pl = plan();
      if (!t || !pl) return;
      const replacing = [...pl.system.filter((x) => x.action === 'replace').map((x) => `die Ansagen (${x.targetName ?? x.name})`), ...pl.folders.filter((x) => x.action === 'replace').map((x) => `${x.name} („${x.targetTitle}“)`)];
      const notFat = t.kind === 'card' && t.info?.fsType && !isFatFilesystem(t.info.fsType);
      const coverBytes = copiedFolders(pl).reduce((n, x) => { const e = source.catalog?.folders[x.name]?.cover; return n + (e ? (source.covers.get(e)?.byteLength ?? 0) : 0); }, 0);
      const catalogBytes = new TextEncoder().encode(serializeCatalog(cloneCatalog(t.catalog, source.catalog, pl, { name: st.name, profile: profil() }))).length;
      const space = cloneSpace(pl, t.scan, { cluster: t.info?.clusterSize ?? (t.kind === 'card' ? undefined : 4096), coverBytes, catalogBytes });
      const tooSmall = t.info?.freeBytes !== undefined && t.info.freeBytes < space.net;
      const otherProfile = !!t.catalog && !!sourceFw && t.catalog.profile !== sourceFw;
      const soundsLeft = st.sounds && hasSounds && !soundsGo();

      box.append(text(`${t.kind === 'folder' ? 'Ordner auf dem Computer' : 'Ziel'}: ${t.label}${t.info?.freeBytes !== undefined ? ` · ${formatBytes(t.info.freeBytes)} frei` : ''}`, ['heading']));
      if (notFat) box.append(hinweis(`Die andere SD-Karte hat das Format ${fsName(t.info?.fsType)}. Die Box liest nur FAT32. Zuerst mit FAT32 formatieren.`, 'warning'));
      const belegt = [...pl.system.filter((x) => x.taken).map((x) => ({ key: x.name, text: `Auf der anderen SD-Karte gibt es schon Ansagen (${x.targetName ?? x.name}).`, action: x.action })),
        ...pl.folders.filter((x) => x.taken).map((x) => ({ key: x.number, text: takenText(x), action: x.action }))];
      if (belegt.length) {
        const g = new Adw.PreferencesGroup({ title: 'Schon belegt' });
        for (const b of belegt) {
          const r = new Adw.ActionRow({ title: b.text, use_markup: false, title_lines: 0 });
          const wahl = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
          const ueber = new Gtk.ToggleButton({ label: 'Überspringen', active: b.action !== 'replace' });
          const ers = new Gtk.ToggleButton({ label: 'Ersetzen', active: b.action === 'replace', group: ueber });
          ers.connect('toggled', () => { const a = ers.active ? 'replace' : 'skip'; if ((b.action === 'replace') !== ers.active) { st.decisions = new Map(st.decisions).set(b.key, a); zeige(); } });
          wahl.append(ueber); wahl.append(ers); r.add_suffix(wahl); g.add(r);
        }
        box.append(g);
      }
      const mitAnsagen = pl.system.some((x) => x.action !== 'skip');
      box.append(text(pl.files
        ? `${plural(copiedFolders(pl).length, 'Ordner', 'Ordner')}${mitAnsagen ? ' und die Ansagen' : ''} (${formatBytes(pl.bytes)}), mit Titeln, Covern und Karten-Einstellungen.`
        : 'So kommt nichts auf die andere SD-Karte. Bei belegten Nummern „Ersetzen“ wählen.'));
      if (!t.catalog) {
        const g = new Adw.PreferencesGroup();
        const n = new Adw.EntryRow({ title: 'Name der anderen Box', text: st.name });
        n.connect('changed', () => { st.name = n.text; });
        enterDrueckt(n, () => weiter);
        g.add(n);
        const fws = ['tng', 'classic21', 'unknown'];
        const fw = new Adw.ComboRow({ title: 'Welche Firmware hat die andere Box?', model: Gtk.StringList.new([FIRMWARE_NAMES.tng, FIRMWARE_NAMES.classic21, 'Unbekannt']), selected: fws.indexOf(st.otherFw) });
        // Nicht im eigenen notify::selected neu bauen (sonst friert die ComboRow ein): erst danach.
        fw.connect('notify::selected', () => { const neu = fws[fw.selected]; if (neu !== st.otherFw) { st.otherFw = neu; setTimeout(zeige, 0); } });
        g.add(fw);
        box.append(g);
      }
      if (otherProfile) box.append(hinweis(`Die andere Box läuft mit ${FIRMWARE_NAMES[t.catalog.profile]}, diese mit ${FIRMWARE_NAMES[sourceFw]}. Dort die Karten der kopierten Ordner prüfen.`, 'info'));
      if (soundsLeft) box.append(hinweis(`${knownFw() === 'unknown' ? 'Ansagen werden nicht kopiert, sie müssen zur Firmware passen. ' : `Ansagen werden nicht kopiert, sie passen nicht zu ${FIRMWARE_NAMES[knownFw()]}. `}Aufspielen: Werkstatt › „Systemansagen“.`, 'info'));
      if (tooSmall) box.append(hinweis(`Auf der anderen SD-Karte ist zu wenig Platz. Nötig: ${formatBytes(space.net)}, frei: ${formatBytes(t.info.freeBytes)}. Weniger Ordner wählen.`, 'error'));
      fehler();
      const [, go] = knoepfe([], [['Zurück', () => set({ view: 'target', error: null })], [replacing.length ? 'Weiter' : 'Kopieren', () => (replacing.length ? ersetzenFragen(replacing, pl) : los()), ['suggested-action']]]);
      go.sensitive = !!pl.files && !tooSmall;
      weiter = go;
      return;
    }
    if (v === 'running') {
      const p = st.progress;
      const kopf = text(`Kopiert … ${p ? `${plural(p.files, 'Datei', 'Dateien')} von ${p.totalFiles}` : ''}`, ['heading']);
      box.append(kopf);
      const bar = new Gtk.ProgressBar({ fraction: p?.total ? p.done / p.total : 0 });
      if (!p) bar.pulse();
      box.append(bar);
      const akt = text(p?.current ?? '', ['caption', 'dim-label']);
      box.append(akt);
      box.append(hinweis('SD-Karten stecken lassen.', 'warning'));
      knoepfe([], [['Anhalten', () => ctrl?.abort()]]);
      lauf = { kopf, bar, akt };
      return;
    }
    if (v === 'done') {
      const pl = st.done, t = st.target;
      const copied = copiedFolders(pl);
      const skipped = pl.folders.filter((x) => x.action === 'skip');
      const withSounds = pl.system.some((x) => x.action !== 'skip');
      if (t?.kind === 'folder') {
        box.append(hinweis(`Fertig. ${withSounds ? `${plural(copied.length, 'Ordner', 'Ordner')} und die Ansagen liegen` : plural(copied.length, 'Ordner liegt', 'Ordner liegen')} jetzt in „${t.label}“.`, 'ok'));
        if (skipped.length) box.append(text(`Übersprungen: ${skipped.map((x) => x.name).join(', ')}.`, ['caption']));
        box.append(text('So kommt alles auf die SD-Karte der anderen Box:', ['heading']));
        const schritte = [
          'SD-Karte der anderen Box einstecken (FAT32, am besten leer).',
          `Den Inhalt von „${t.label}“ auf die SD-Karte kopieren, in dieser Reihenfolge:\n${withSounds ? '• zuerst die Ordner mp3 und advert,\n• dann' : '• zuerst'} alle Ordner 01, 02 und so weiter zusammen,\n• zum Schluss die Dateien ${CATALOG_FILE} und ${COVERS_FILE}, wenn es sie gibt.`,
          'Danach die SD-Karte in Dudelino öffnen und prüfen.',
        ];
        { const lb = new Gtk.ListBox({ selection_mode: Gtk.SelectionMode.NONE, css_classes: ['boxed-list'] }); schritte.forEach((x, i) => lb.append(anleitungZeile(i + 1, x))); box.append(lb); }
        box.append(text('Ist auf der anderen SD-Karte schon etwas, besser direkt auf die SD-Karte kopieren.', ['caption', 'dim-label']));
        fehler();
        knoepfe([], [['Fertig', () => dlg.force_close(), ['suggested-action']]]);
        return;
      }
      box.append(hinweis(`Fertig. ${plural(copied.length, 'Ordner ist', 'Ordner sind')} auf der anderen SD-Karte${withSounds ? ', dazu die Ansagen' : ''}.`, 'ok'));
      if (skipped.length) box.append(text(`Übersprungen: ${skipped.map((x) => x.name).join(', ')}.`, ['caption']));
      if (copied.length) box.append(text('Die Karten dieser Ordner laufen jetzt auch in der anderen Box. Wo ein Hörbuch steht, merkt sich jede Box selbst.'));
      fehler();
      const vol = t?.volume;
      const links = vol?.canEject && platform.peek()?.capabilities.eject ? [['Andere SD-Karte auswerfen', async () => {
        try { await plat().volumes.eject(vol); f.meldung('SD-Karte ausgeworfen.'); dlg.force_close(); }
        catch (e) { set({ error: ['Die SD-Karte ließ sich nicht auswerfen.', errorText(e)] }); }
      }]] : [];
      knoepfe(links, [['Fertig', () => dlg.force_close(), ['suggested-action']]]);
    }
  }

  function ersetzenFragen(replacing, pl) {
    const d = new Adw.AlertDialog({ heading: 'Ordner auf der anderen SD-Karte ersetzen?', body: `Diese Ordner auf der anderen SD-Karte werden ersetzt:\n\n${replacing.map((r) => `• ${r}`).join('\n')}${pl.folders.some((x) => x.action === 'replace') ? '\n\nDie Karten, die dort zu diesen Ordnern gehören, spielen danach das Neue.' : ''}` });
    d.add_response('zurueck', 'Zurück');
    d.add_response('los', 'Ersetzen und kopieren');
    d.set_response_appearance('los', Adw.ResponseAppearance.DESTRUCTIVE);
    d.set_close_response('zurueck');
    d.connect('response', (_d, r) => { if (r === 'los') los(); });
    d.present(f.win);
  }

  // Neue Karten zeigen, während der Dialog auf die andere Karte wartet.
  let volKey = '';
  const weg = volumes.subscribe((l) => { const k = l.map((x) => x.id).join('|'); if (k !== volKey) { volKey = k; if (st.view === 'target') zeige(); } });
  dlg.connect('closed', () => weg());
  zeige();
  dlg.present(f.win);
  return dlg;
}
