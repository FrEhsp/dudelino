// Prüft alle connect('…')- und notify::…-Namen aus src/ gegen GTK, libadwaita und Gio, wie sie hier installiert sind.
// Die Typprüfung sieht das nicht: ihre Fassung nimmt jeden Namen. Ein falscher Name fällt sonst erst auf, wenn
// jemand genau diese Stelle öffnet. Aufruf: gjs -m signale.js [datei…]. Mit falschem Namen endet es mit 1.
import Gio from 'gi://Gio';
import GIRepository from 'gi://GIRepository?version=2.0';
import 'gi://GdkPixbuf?version=2.0';
import 'gi://Gdk?version=4.0';
import 'gi://Gtk?version=4.0';
import 'gi://Adw?version=1';
import 'gi://Soup?version=3.0';
import 'gi://WebKit?version=6.0';
import System from 'system';

// Aus der Beschreibung der Bibliotheken gelesen, ohne Anzeige.
const signale = new Set(), eigenschaften = new Set();
const R = GIRepository, rep = R.Repository.get_default();
for (const raum of ['GObject', 'Gio', 'GdkPixbuf', 'Gdk', 'Gtk', 'Adw', 'Soup', 'WebKit']) {
  for (let i = 0; i < rep.get_n_infos(raum); i++) {
    const info = rep.get_info(raum, i), art = info.get_type();
    const a = art === R.InfoType.OBJECT ? 'object' : art === R.InfoType.INTERFACE ? 'interface' : null;
    if (!a) continue;
    for (let k = R[`${a}_info_get_n_signals`](info); k--;) signale.add(R[`${a}_info_get_signal`](info, k).get_name());
    for (let k = R[`${a}_info_get_n_properties`](info); k--;) eigenschaften.add(R[`${a}_info_get_property`](info, k).get_name());
  }
}
if (signale.size < 100 || eigenschaften.size < 300) { printerr(`Die Namen aus GTK ließen sich nicht lesen (${signale.size} Signale, ${eigenschaften.size} Eigenschaften).`); System.exit(2); }

const hier = Gio.File.new_for_uri(import.meta.url).get_parent();
const dateien = ARGV.length ? ARGV.map((p) => Gio.File.new_for_commandline_arg(p)) : [...hier.get_child('src').enumerate_children('standard::name', 0, null)].map((i) => hier.get_child('src').get_child(i.get_name())).filter((f) => f.get_basename().endsWith('.ts'));
let zahl = 0, falsch = 0;
for (const d of dateien.sort((a, b) => a.get_path().localeCompare(b.get_path()))) {
  const text = new TextDecoder().decode(d.load_contents(null)[1]);
  // Eigene Signale (GObject.registerClass mit Signals: { … }).
  const eigene = new Set([...text.matchAll(/Signals:\s*\{([^}]*)/g)].flatMap((m) => [...m[1].matchAll(/['"]?([\w-]+)['"]?\s*:/g)].map((x) => x[1])));
  text.split('\n').forEach((z, i) => {
    for (const m of z.matchAll(/\.(?:connect|connect_after|emit|emit_stop_by_name|stop_emission_by_name)\(\s*['"]([\w:-]+)['"]/g)) {
      zahl++;
      const [name, teil] = m[1].split('::');
      const gut = name === 'notify' ? !teil || eigenschaften.has(teil) : signale.has(name) || eigene.has(name);
      if (!gut) { falsch++; printerr(`${d.get_basename()}:${i + 1}: „${m[1]}“ gibt es nicht.`); }
    }
  });
}
if (!zahl) { printerr('Keine Signalnamen gefunden: Prüfung kaputt?'); System.exit(2); }
print(`Signalnamen: ${zahl} geprüft, ${falsch} falsch.`);
System.exit(falsch ? 1 : 0);
