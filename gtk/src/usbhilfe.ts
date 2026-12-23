// „Computer findet die Box nicht“ (wie UsbHelpTool.tsx in 0.7.4): was der Computer gerade sieht,
// was die App am System findet, und die üblichen Gründe, die einfachen zuerst.
import type { Fenster } from './main';
import { linkOeffnen } from './links';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { plat } from '../../src/app/state';
import { desktopSerial, portDetail, rankPorts } from '../../src/features/workshop/ports';
import { usbHelp } from '../../src/features/workshop/usbhelp';
import { anleitungZeile, ziffer } from './ziffer';
import { seiteAbbauen } from './bastler';

export const USB_HELP_TITLE = 'Box wird nicht gefunden';
const fehlerText = (e: any) => (e?.message ?? String(e));
const zeile = (titel, unter?, klassen = []) => new Adw.ActionRow({ title: titel, subtitle: unter ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false, css_classes: klassen });

/** Ein Befehl fürs Terminal, mit Kopieren-Knopf. */
function befehl(cmd: string) {
  const r = new Adw.ActionRow({ title: cmd, title_lines: 0, use_markup: false, css_classes: ['monospace'] });
  const b = new Gtk.Button({ icon_name: 'edit-copy-symbolic', valign: Gtk.Align.CENTER, css_classes: ['flat'], tooltip_text: 'Kopieren' });
  b.connect('clicked', () => { b.get_clipboard().set(cmd); b.icon_name = 'emblem-ok-symbolic'; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => { b.icon_name = 'edit-copy-symbolic'; return false; }); });
  r.add_suffix(b);
  return r;
}

export function usbHilfe(f: Fenster) {
  const p = plat();
  const desktop = desktopSerial(p.serial);
  const help = usbHelp({ os: p.os, kind: p.kind, serialSupported: p.capabilities.serial, canSetupAccess: !!desktop && p.os === 'linux', mayAskForAddon: false, phone: false });
  const seite = new Adw.PreferencesPage();

  const einrichten = async (knopf) => {
    knopf.sensitive = false;
    try { await desktop.setupAccess(); f.meldung('USB-Zugriff eingerichtet. Box neu einstecken.'); void pruefe(); }
    catch (e) { f.meldung(`Das Einrichten hat nicht geklappt: ${fehlerText(e)}`); }
    knopf.sensitive = true;
  };

  // Was der Computer gerade sieht
  const live = new Adw.PreferencesGroup({ title: 'Was der Computer gerade sieht' });
  const nochmal = new Gtk.Button({ icon_name: 'view-refresh-symbolic', css_classes: ['flat'], tooltip_text: 'Noch einmal prüfen', valign: Gtk.Align.CENTER });
  live.header_suffix = nochmal;
  seite.add(live);
  let liveZeilen = [];
  const pruefe = async () => {
    let ports = [], hints = null, fehler = null;
    try { ports = await p.serial.list(); } catch { /* bleibt leer */ }
    if (desktop) { try { hints = await desktop.diagnose(); } catch (e) { fehler = fehlerText(e); } }
    for (const z of liveZeilen.splice(0)) live.remove(z);
    const dazu = (w) => { live.add(w); liveZeilen.push(w); };
    const ranked = rankPorts(ports);
    if (!ranked.length) dazu(zeile('Kein USB-Gerät zu sehen.', ''));
    for (const r of ranked) {
      const z = zeile(r.port.label, portDetail(r.port));
      if (r.fits) z.add_suffix(new Gtk.Label({ label: 'wohl die Box', css_classes: ['success', 'caption-heading'] }));
      dazu(z);
    }
    if (fehler) dazu(zeile(`Die Prüfung des Computers ging nicht: ${fehler}`, undefined, ['dim-label']));
    else if (hints && !hints.length) { const z = zeile('Nichts blockiert den USB-Zugriff.'); z.add_prefix(new Gtk.Image({ icon_name: 'emblem-ok-symbolic', css_classes: ['success'] })); dazu(z); }
    else if (hints?.length) {
      for (const h of hints) { const z = zeile(h.detail ? `${h.text} (${h.detail})` : h.text); z.add_prefix(new Gtk.Image({ icon_name: 'dialog-warning-symbolic', css_classes: ['warning'] })); dazu(z); if (h.command) dazu(befehl(h.command)); }
      if (p.os === 'linux') { const b = new Gtk.Button({ label: 'USB-Zugriff einrichten', css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.START, margin_top: 10 }); b.connect('clicked', () => einrichten(b)); dazu(b); }
    }
  };
  nochmal.connect('clicked', () => void pruefe());

  const karte = (section, ziel) => {
    const g = new Adw.PreferencesGroup({ title: section.title, description: section.intro });
    section.steps.forEach((st, i) => {
      if (!st.command) { g.add(anleitungZeile(i + 1, st.text)); return; }
      const ex = new Adw.ExpanderRow({ title: st.text, subtitle: 'Befehl fürs Terminal zeigen', title_lines: 0, use_markup: false });
      ex.add_prefix(ziffer(i + 1));
      ex.add_row(befehl(st.command));
      g.add(ex);
    });
    const a = section.action;
    if (a?.kind === 'link') { const b = new Gtk.Button({ label: a.label, halign: Gtk.Align.START, margin_top: 10 }); b.connect('clicked', () => linkOeffnen(f, a.url)); g.add(b); }
    else if (a?.kind === 'setup-access' && desktop) { const b = new Gtk.Button({ label: a.label, css_classes: ['suggested-action', 'pill'], halign: Gtk.Align.START, margin_top: 10 }); b.connect('clicked', () => einrichten(b)); g.add(b); }
    ziel.add(g);
  };
  for (const s of help.sections.filter((x) => !x.terminal)) karte(s, seite);
  const terminal = help.sections.filter((x) => x.terminal);
  if (terminal.length) {
    const g = new Adw.PreferencesGroup({ title: 'Hilft das alles nicht?', description: 'Mehr für Linux, mit Befehlen im Terminal.' });
    const ex = new Adw.ExpanderRow({ title: 'Mehr zeigen' });
    for (const s of terminal) karte(s, { add: (x) => { x.margin_start = x.margin_end = 6; x.margin_top = x.margin_bottom = 6; ex.add_row(x); } });
    g.add(ex); seite.add(g);
  }

  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(seite);
  const page = new Adw.NavigationPage({ title: USB_HELP_TITLE, child: tv });
  seiteAbbauen(page); // Audit 0.4.8, T1/F2
  f.nav.push(page);
  void pruefe();
  return page;
}
