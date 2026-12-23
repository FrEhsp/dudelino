// Texte sind Text: libadwaita liest Titel, Untertitel und Beschreibungen sonst als Pango-Markup. Ein Name wie
// „Tom & Jerry <3“ fehlte dann ganz auf dem Bildschirm, „<b>“ aus dem Netz wurde fett (Prüfbericht netz, N3).
// Hier einmal für alle Zeilen, Banner, Gruppen und Seiten; Aufrufer schreiben den Text, wie er ist, und maskieren
// NICHT selbst (baue.mjs prüft das). Wer Markup will: bei Zeilen `use_markup: true`, sonst ein eigenes Gtk.Label.
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';

// Zeilen (auch SwitchRow, EntryRow, ComboRow, ExpanderRow …) und Banner haben einen Schalter: aus, außer jemand will ihn an.
for (const klasse of [Adw.PreferencesRow, Adw.Banner]) {
  const init = klasse.prototype._init;
  // Erst der Schalter, dann die Texte: zusammen gesetzt läse GTK sie noch einmal als Markup und schriebe eine Warnung.
  klasse.prototype._init = function (p = {}) {
    const { title, subtitle, ...rest } = p;
    init.call(this, { use_markup: false, ...rest });
    if (title != null) this.title = title;
    if (subtitle != null) (this as Adw.ActionRow).subtitle = subtitle;
  };
}

// Gruppe, Einstellungsseite und StatusPage haben keinen: dort wird der Text beim Setzen maskiert; gemerkt bleibt er, wie er war.
const maskiert = (t) => (t == null ? t : GLib.markup_escape_text(String(t), -1));
const TEXT = Symbol('text');
for (const [klasse, namen] of [[Adw.PreferencesGroup, ['title', 'description']], [Adw.PreferencesPage, ['description']], [Adw.StatusPage, ['description']]] as [any, string[]][]) {
  const init = klasse.prototype._init;
  klasse.prototype._init = function (p = {}) {
    const q = { ...p };
    for (const n of namen) if (q[n] != null) q[n] = maskiert(q[n]);
    init.call(this, q);
    for (const n of namen) if (p[n] != null) (this[TEXT] ??= {})[n] = String(p[n]);
  };
  for (const n of namen) {
    Object.defineProperty(klasse.prototype, n, {
      configurable: true, enumerable: true,
      get() { return this[TEXT]?.[n] ?? this[`get_${n}`](); },
      set(t) { this[`set_${n}`](maskiert(t)); (this[TEXT] ??= {})[n] = t == null ? t : String(t); },
    });
  }
}
