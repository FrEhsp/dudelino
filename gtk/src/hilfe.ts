// Die Hilfe wie HelpPage.tsx in 0.7.4: dieselben Texte (features/help/topics.ts, auf die Linux-App angepasst), Suche,
// Themen mit Symbol, Seiten mit „Mehr“, Wörterbuch. Gezeichnete Bilder und Fotos der alten Oberfläche fallen weg
// (nur Baukasten-Teile); die Lötpläne aus bilder/loetplan stehen als Bild in den Lötplan-Seiten.
import type { Fenster } from './main';
import { linkOeffnen } from './links';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import { plat } from '../../src/app/state';
import { bild } from './pfade';
import { hilfeZiel } from './hilfeziele';
import { BUILTIN_TEMPLATES } from '../../src/core/stickers/templates';
import { MODES, modifiersFor } from '../../src/core/tonuino/modes';
import { FORUM_URL } from '../../src/features/help/ExternalLink';
import { forumLink } from '../../src/features/help/forum';
import { GLOSSARY, glossaryEntry } from '../../src/features/help/glossary';
import { CRATE_NOTICES, FONT_NOTICES, PACKAGE_NOTICES } from '../../src/features/help/notices';
import { resultStatus, searchHelp } from '../../src/features/help/search';
import { HELP_TOPICS, isExternal, parseInline, plainText, resolveHelp, sectionParts, termText } from '../../src/features/help/topics';
import { seiteAbbauen } from './bastler';

const OFTEN = ['geschenkt', 'box-bleibt-stumm', 'aussetzer', 'box-geht-aus', 'karte-geht-nicht', 'album-hinzufuegen'];
const QUESTIONS = [
  // Ohne „Sie“ am Anfang: das las sich wie eine Anrede.
  ['Box reagiert nicht auf eine Karte', 'karte-geht-nicht'], ['Box spielt nur den ersten Titel', 'box-spielt-nicht-richtig'], ['Box spielt das Falsche', 'falsche-titel'],
  // Zwei Fälle, zwei Seiten: die ganze Box (Box einstellen) oder einzelne Alben (Gleiche Lautstärke) (Audit 0.5.5 R2).
  ['Box ist zu laut oder zu leise', 'box-einstellen'], ['Einzelne Titel sind zu laut oder zu leise', 'lautstaerke'], ['Karte kaputt oder weg', 'anlernen-klappt-nicht'], ['Box sagt nichts', 'box-bleibt-stumm'],
  ['Box leiert, stockt oder hängt', 'aussetzer'], ['Sticker sitzen schief', 'verrutscht'],
];
const ohneDoppel = (t) => String(t).replace(/^(.+) \(\1\)$/, '$1');
/** „Für Bastler: …“ als Überschrift fällt weg: die Bastler-Sachen stehen in der Werkstatt (Audit 0.4.8). */
const ohneBastler = (t) => { const r = String(t ?? '').replace(/^Für Bastler:\s*/, ''); return r.charAt(0).toUpperCase() + r.slice(1); };
const esc = (t) => GLib.markup_escape_text(String(t ?? ''), -1);

export const hilfeLink = (f, href) => folge(f, href);

/** Ein Link der Hilfe in der App: #/werkstatt/logbuch usw. auf die GTK-Seiten (Zuordnung in hilfeziele.ts). */
function folge(f: Fenster, href, hier?) {
  const z = hilfeZiel(href);
  const tu = (a) => { const w = f.win.lookup_action(a); if (!w) return false; if (w.enabled) f.win.activate_action(a, null); else f.meldung('Braucht eine SD-Karte', { fehler: false }); return true; };
  switch (z.art) {
    case 'extern': linkOeffnen(f, z.url); return;
    case 'wort': wort(f, z.id, hier); return;
    case 'hilfe': hilfeSeite(f, z.id); return;
    case 'aktion': if (tu(z.aktion) || (z.ersatz && tu(z.ersatz))) return; break;
    case 'sticker': f.nav.pop_to_tag('start'); if (tu('sticker')) return; break;
    case 'start': f.nav.pop_to_tag('start'); f.stack.set_visible_child_name('box'); return;
  }
  f.meldung('Diese Seite gibt es in der App nicht.', { fehler: true });
}

/** Text mit **fett**, [Links](…) und [[Wörtern]] als Pango-Markup. */
function markup(text, woerter = true) {
  return parseInline(text).map((p) => {
    if (p.kind === 'text' || p.kind === 'nowrap') return esc(p.text);
    if (p.kind === 'strong') return `<b>${p.inner ? markup(p.inner, woerter) : esc(p.text)}</b>`;
    if (p.kind === 'term') return woerter ? `<a href="glossar:${esc(p.entry.id)}">${esc(p.text)}</a>` : esc(p.text);
    return `<a href="${esc(p.href)}">${esc(p.text)}</a>`;
  }).join('');
}

function text(f: Fenster, t, klassen = [], hier?) {
  const l = new Gtk.Label({ label: markup(t), use_markup: true, wrap: true, xalign: 0, css_classes: klassen, selectable: false });
  l.connect('activate-link', (_l, uri) => { folge(f, uri, hier); return true; });
  return l;
}

function wort(f: Fenster, id, hier) {
  const e = GLOSSARY.find((x) => x.id === id) ?? glossaryEntry(id);
  if (!e) return;
  const d = new Adw.AlertDialog({ heading: ohneDoppel(e.term), body: plainText(termText(e, hier)) });
  d.add_response('woerterbuch', 'Wörterbuch'); d.add_response('ok', 'OK');
  d.set_default_response('ok'); d.set_close_response('ok');
  d.connect('response', (_d, r) => { if (r === 'woerterbuch') hilfeSeite(f, 'woerterbuch'); });
  d.present(f.win);
}

const vbox = (sp = 12, extra = {}) => new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: sp, ...extra });

/** Ein Befehl fürs Terminal mit Kopieren-Knopf. */
function befehl(cmd) {
  const b = new Gtk.Box({ spacing: 8, css_classes: ['card'] });
  b.append(new Gtk.Label({ label: cmd, wrap: true, wrap_mode: 2, xalign: 0, hexpand: true, selectable: true, css_classes: ['monospace'], margin_start: 12, margin_top: 10, margin_bottom: 10 }));
  const k = new Gtk.Button({ icon_name: 'edit-copy-symbolic', tooltip_text: 'Kopieren', css_classes: ['flat'], valign: Gtk.Align.CENTER, margin_end: 6 });
  k.connect('clicked', () => { k.get_clipboard().set(cmd); k.icon_name = 'emblem-ok-symbolic'; GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => { k.icon_name = 'edit-copy-symbolic'; return false; }); });
  b.append(k);
  return b;
}

/** Eine Liste „Name – Zeile“ als Zeilen. */
function defs(eintraege) {
  const l = new Gtk.ListBox({ css_classes: ['boxed-list'], selection_mode: Gtk.SelectionMode.NONE });
  for (const [titel, unter, extra] of eintraege) {
    const r = new Adw.ActionRow({ title: titel, subtitle: unter ?? '', title_lines: 0, subtitle_lines: 0, use_markup: false });
    if (extra) r.add_suffix(new Gtk.Label({ label: extra, css_classes: ['caption', 'dim-label'], valign: Gtk.Align.CENTER }));
    l.append(r);
  }
  return l;
}

/** Ein Block der Hilfe als GTK-Teil. */
function block(f: Fenster, b, hier) {
  switch (b.kind) {
    case 'p': return text(f, b.text, [], hier);
    case 'h3': return new Gtk.Label({ label: plainText(b.text), xalign: 0, wrap: true, css_classes: ['heading'], margin_top: 6 });
    case 'steps': case 'list': case 'checks': {
      const box = vbox(6);
      b.items.forEach((it, i) => {
        const z = new Gtk.Box({ spacing: 10 });
        const marke = b.kind === 'steps' ? new Gtk.Label({ label: `${i + 1}.`, css_classes: ['heading', 'accent'], valign: Gtk.Align.START, width_chars: 2, xalign: 1 })
          : b.kind === 'checks' ? new Gtk.Image({ icon_name: 'object-select-symbolic', valign: Gtk.Align.START, margin_top: 2, css_classes: ['accent'] })
          // Aufzählungspunkt als Zeichen statt eines 6-Pixel-Symbols (Audit 0.4.8, S3).
          : new Gtk.Label({ label: '•', css_classes: ['dim-label'], valign: Gtk.Align.START, width_chars: 2, xalign: 1 });
        z.append(marke);
        const l = text(f, it, [], hier); l.hexpand = true;
        z.append(l);
        box.append(z);
      });
      return box;
    }
    case 'note': {
      const z = new Gtk.Box({ spacing: 10, css_classes: ['card'] });
      z.append(new Gtk.Image({ icon_name: b.tone === 'warning' ? 'dialog-warning-symbolic' : 'dialog-information-symbolic', css_classes: [b.tone === 'warning' ? 'warning' : 'accent'], valign: Gtk.Align.START, margin_start: 12, margin_top: 12 }));
      const l = text(f, b.text, [], hier); l.hexpand = true; l.margin_top = l.margin_bottom = 10; l.margin_end = 12;
      z.append(l);
      return z;
    }
    case 'bild': case 'foto': return null;
    case 'plan': return plan(b);
    case 'command': { const box = vbox(6); box.append(text(f, b.text, [], hier)); box.append(befehl(b.command)); return box; }
    case 'links': {
      const box = vbox(8);
      for (const l of b.links) {
        const k = new Gtk.Button({ css_classes: ['pill'], halign: Gtk.Align.START });
        const inn = new Gtk.Box({ spacing: 6 });
        inn.append(new Gtk.Label({ label: l.label, wrap: true }));
        inn.append(new Gtk.Image({ icon_name: isExternal(l.href) ? 'adw-external-link-symbolic' : 'go-next-symbolic' }));
        k.set_child(inn);
        k.connect('clicked', () => folge(f, l.href, hier));
        box.append(k);
      }
      return box;
    }
    case 'modes': {
      const box = vbox(10);
      const zeile = (m) => [m.name, `${m.tagline} ${m.goodFor ?? ''}`.trim(), m.profiles.includes('classic21') ? '' : m.since ? `ab TNG ${m.since}` : 'nur TNG'];
      box.append(defs(MODES.filter((m) => !m.advanced).map(zeile)));
      box.append(new Gtk.Label({ label: 'Spiele und Spezialmodi', xalign: 0, css_classes: ['heading'], margin_top: 6 }));
      box.append(defs(MODES.filter((m) => m.advanced).map(zeile)));
      return box;
    }
    case 'modifiers': {
      const tng = modifiersFor('tng');
      const classicOnly = modifiersFor('classic21').filter((m) => !tng.some((t) => t.name === m.name));
      return defs([...tng.map((m) => [m.name, m.tagline, m.profiles.includes('classic21') ? '' : m.since ? `ab TNG ${m.since}` : 'nur TNG']), ...classicOnly.map((m) => [m.name, m.tagline, 'nur 2.1'])]);
    }
    case 'papers': return defs(BUILTIN_TEMPLATES.map((t) => [t.name, t.description + (t.verified ? '' : ' Maße noch nicht an einem echten Blatt geprüft: zuerst die Testseite drucken.')]));
    case 'glossary': return defs(GLOSSARY.map((e) => [ohneDoppel(e.term), plainText(e.text) + (e.aka?.length ? ` Auch: ${e.aka.filter((a) => plainText(a) !== e.term).join(', ')}.` : '')]));
    case 'version': return new Gtk.Label({ label: `Dudelino ${globalThis.__VERSION ?? ''} · Linux-App`, xalign: 0, css_classes: ['heading'] });
    case 'notices': {
      const box = vbox(10);
      const code = PACKAGE_NOTICES.filter((p) => p.kind === 'code' && !p.unused);
      box.append(new Gtk.Label({ label: 'Programmteile', xalign: 0, css_classes: ['heading'] }));
      box.append(defs(code.map((p) => [`${p.name} ${p.version}`, `${p.use}\n${p.copyright} · Lizenz: ${p.license}`])));
      box.append(new Gtk.Label({ label: 'Schriften', xalign: 0, css_classes: ['heading'] }));
      box.append(defs(FONT_NOTICES.map((x) => [x.family, `${x.use}\n${x.copyright} · Lizenz: ${x.license}`])));
      box.append(new Gtk.Label({ label: 'Im Hintergrund (Rust)', xalign: 0, css_classes: ['heading'] }));
      box.append(defs(CRATE_NOTICES.map((c) => [`${c.name} ${c.version}`, `${c.use}\n${c.copyright} · Lizenz: ${c.license}`])));
      box.append(defs([['GTK 4, libadwaita, GJS', 'Die Oberfläche dieser Linux-App. Lizenz: LGPL-2.1-or-later'], ['Adwaita-Symbole', 'Die Symbole der App. Lizenz: CC-BY-SA-3.0 / LGPL-3.0']]));
      return box;
    }
    default: return null;
  }
}

/** Ein Lötplan aus bilder/ als Bild mit Unterschrift; fehlt die Datei, bleibt die Stelle leer. */
function plan(b) {
  const pfad = bild(b.file);
  if (!GLib.file_test(pfad, GLib.FileTest.EXISTS)) return null;
  const box = vbox(6, { margin_top: 6 });
  const bildRahmen = new Gtk.Frame({ css_classes: ['view'] });
  bildRahmen.set_child(new Gtk.Picture({ file: Gio.File.new_for_path(pfad), content_fit: Gtk.ContentFit.CONTAIN, can_shrink: true, height_request: 300, margin_top: 8, margin_bottom: 8, margin_start: 8, margin_end: 8, alternative_text: b.caption }));
  box.append(bildRahmen);
  box.append(new Gtk.Label({ label: b.caption, wrap: true, xalign: 0, css_classes: ['caption', 'dim-label'] }));
  return box;
}

/** Symbole der Themen auf der Startseite (Adwaita). */
const THEMA_SYMBOL = { probleme: 'dialog-warning-symbolic', musik: 'media-flash-symbolic', karten: 'auth-smartcard-symbolic', werkstatt: 'applications-engineering-symbolic', app: 'help-about-symbolic' };
const themaTitel = (t) => t.title;

/** Eine Seite der Hilfe aufmachen: Start, Thema oder Seite. */

export function hilfeSeite(f: Fenster, id?) {
  const ziel = resolveHelp(id);
  if (ziel.kind === 'topic' && ziel.section) return seite(f, ziel.topic, ziel.section, ziel.part);
  if (ziel.kind === 'topic') return thema(f, ziel.topic);
  return start(f, ziel.kind === 'missing' ? ziel.id : undefined);
}

function push(f: Fenster, titel, inhalt, tag?) {
  const tv = new Adw.ToolbarView(); tv.add_top_bar(new Adw.HeaderBar()); tv.set_content(inhalt);
  const p = new Adw.NavigationPage({ title: titel, child: tv, ...(tag ? { tag } : {}) });
  seiteAbbauen(p); // Audit 0.4.8, T1/F2
  f.nav.push(p);
  return p;
}

function start(f: Fenster, missing?) {
  const alt = f.nav.find_page('hilfe');
  if (alt && !missing) { f.nav.pop_to_page(alt); return alt; }
  const seite = new Adw.PreferencesPage();
  const kopf = new Adw.PreferencesGroup();
  if (missing) kopf.add(new Gtk.Label({ label: `Hilfeseite „${missing}“ nicht gefunden.`, wrap: true, xalign: 0, css_classes: ['warning'] }));
  const suche = new Gtk.SearchEntry({ placeholder_text: 'Hilfe durchsuchen', margin_top: 6 });
  // Esc leert die Suche, noch einmal Esc geht zurück (wie in den Dialogen mit Suche).
  suche.connect('stop-search', () => { GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (suche.text) suche.text = ''; else f.nav.pop(); return false; }); });
  kopf.add(suche);
  seite.add(kopf);
  const treffer = new Adw.PreferencesGroup({ visible: false });
  seite.add(treffer);
  let trefferZeilen = [];
  const fragen = new Adw.PreferencesGroup({ title: 'Klappt was nicht?' });
  for (const [t, ziel] of QUESTIONS) fragen.add(zeile(f, t, undefined, () => hilfeSeite(f, ziel)));
  fragen.add(zeile(f, 'Etwas anderes (TonUINO-Forum)', undefined, () => linkOeffnen(f, FORUM_URL), true));
  const themen = new Adw.PreferencesGroup({ title: 'Themen' });
  for (const t of HELP_TOPICS) themen.add(zeile(f, themaTitel(t), t.summary, () => thema(f, t), false, THEMA_SYMBOL[t.id]));
  const oft = new Adw.PreferencesGroup({ title: 'Oft gesucht' });
  for (const sid of OFTEN) { const r = resolveHelp(sid); if (r.kind === 'topic' && r.section) oft.add(zeile(f, r.section.title, undefined, () => hilfeSeite(f, sid))); }
  const fuss = new Adw.PreferencesGroup();
  fuss.add(text(f, 'Fremde Wörter wie TNG, DFPlayer oder Admin-Menü erklärt das [Wörterbuch](#/hilfe/woerterbuch). Dudelino ist ein unabhängiges Projekt und nicht das offizielle TonUINO-Projekt. Fragen zur Box selbst beantworten die Leute im [TonUINO-Forum](https://discourse.voss.earth). Mehr unter [Über Dudelino](#/hilfe/ueber).', ['caption', 'dim-label']));
  for (const g of [fragen, themen, oft, fuss]) seite.add(g);
  suche.connect('search-changed', () => {
    const q = suche.text;
    const r = searchHelp(q);
    const sucht = r.terms.length > 0;
    for (const z of trefferZeilen) treffer.remove(z);
    trefferZeilen = [];
    treffer.visible = sucht;
    for (const g of [fragen, themen, oft, fuss]) g.visible = !sucht || !r.hits.length;
    if (!sucht) return;
    // Ohne Treffer sagt es die Zeile darunter; die Überschrift „Nichts gefunden.“ doppelte das.
    treffer.title = r.hits.length ? resultStatus(r) : '';
    if (!r.hits.length) { const l = new Adw.ActionRow({ title: `Nichts gefunden für „${q.trim()}“.`, subtitle: '', subtitle_lines: 0, use_markup: false }); treffer.add(l); trefferZeilen.push(l); return; }
    for (const h of r.hits) {
      const wo = h.part && h.section ? `${h.topic.title} › ${h.section.title}` : h.section ? h.topic.title : 'Thema';
      const z = zeile(f, h.title.map((p) => p.text).join(''), [wo, h.snippet.map((p) => p.text).join('')].filter(Boolean).join('\n'), () => hilfeSeite(f, h.id));
      treffer.add(z); trefferZeilen.push(z);
    }
  });
  suche.connect('activate', () => { const r = searchHelp(suche.text); if (r.hits[0]) hilfeSeite(f, r.hits[0].id); });
  const p = push(f, 'Hilfe', seite, 'hilfe');
  // Beim ersten Zeigen ins Suchfeld; ohne Fokus vorher (F1 gleich nach „Zurück“) setzte GTK keinen.
  const id = p.connect('shown', () => { p.disconnect(id); suche.grab_focus(); });
  return p;
}

function zeile(f: Fenster, titel, unter, tun, extern = false, symbol?) {
  const r = new Adw.ActionRow({ title: titel, subtitle: unter ?? '', activatable: true, title_lines: 0, subtitle_lines: 3, use_markup: false });
  if (symbol) r.add_prefix(new Gtk.Image({ icon_name: symbol, pixel_size: 24, css_classes: ['accent'] }));
  r.add_suffix(new Gtk.Image({ icon_name: extern ? 'adw-external-link-symbolic' : 'go-next-symbolic' }));
  r.connect('activated', tun);
  return r;
}

function thema(f: Fenster, topic) {
  const seite = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup({ title: themaTitel(topic), description: topic.summary });
  for (const s of topic.sections) g.add(zeile(f, s.title, s.summary && ohneBastler(s.summary), () => seiteZeigen(f, topic, s)));
  seite.add(g);
  if (topic.footnote) { const fg = new Adw.PreferencesGroup(); fg.add(text(f, topic.footnote, ['caption', 'dim-label'])); seite.add(fg); }
  return push(f, themaTitel(topic), seite);
}
const seiteZeigen = (f, topic, s) => seite(f, topic, s);

function seite(f: Fenster, topic, section, part?) {
  const { main, parts } = sectionParts(section);
  const sw = new Gtk.ScrolledWindow({ hscrollbar_policy: Gtk.PolicyType.NEVER, vexpand: true });
  const clamp = new Adw.Clamp({ maximum_size: 720 });
  const box = vbox(14, { margin_top: 24, margin_bottom: 32, margin_start: 18, margin_end: 18 });
  clamp.set_child(box); sw.set_child(clamp);
  box.append(new Gtk.Label({ label: section.title, wrap: true, xalign: 0, css_classes: ['title-1'] }));
  if (section.summary) box.append(text(f, ohneBastler(section.summary), ['title-4'], section.id));
  for (const b of main) { const w = block(f, b, section.id); if (w) box.append(w); }
  let offen = null;
  for (const p of parts) {
    // Nur die Überschrift fett: die Klasse „heading“ am Expander selbst machte auch den aufgeklappten Text fett.
    const ex = new Gtk.Expander({ label_widget: new Gtk.Label({ label: ohneBastler(p.title), css_classes: ['heading'], wrap: true, xalign: 0 }), margin_top: 6, expanded: !!p.id && p.id === part?.id });
    const inn = vbox(12, { margin_top: 10, margin_start: 4 });
    for (const b of p.blocks) { const w = block(f, b, section.id); if (w) inn.append(w); }
    ex.set_child(inn);
    box.append(ex);
    if (ex.expanded) offen = ex;
  }
  const forum = section.forum !== undefined ? forumLink(section.forum) : undefined;
  if (forum) box.append(text(f, `Im Forum nachlesen: [„${forum.title}“](${forum.url})`, ['caption'], section.id));
  // Weiter: die anderen Seiten des Themas
  const i = topic.sections.indexOf(section);
  const nav = new Gtk.Box({ spacing: 12, margin_top: 18, homogeneous: true });
  const vor = topic.sections[i - 1], nach = topic.sections[i + 1];
  for (const [s, wort, icon] of [[vor, 'Vorherige Seite', 'go-previous-symbolic'], [nach, 'Nächste Seite', 'go-next-symbolic']]) {
    if (!s) { nav.append(new Gtk.Box()); continue; }
    const k = new Gtk.Button({ css_classes: ['flat'] });
    const inn = vbox(2);
    inn.append(new Gtk.Label({ label: wort, css_classes: ['caption', 'dim-label'], xalign: icon === 'go-next-symbolic' ? 1 : 0 }));
    inn.append(new Gtk.Label({ label: s.title, wrap: true, css_classes: ['heading'], xalign: icon === 'go-next-symbolic' ? 1 : 0 }));
    k.set_child(inn);
    k.connect('clicked', () => { f.nav.pop(); seite(f, topic, s); });
    nav.append(k);
  }
  box.append(nav);
  const p = push(f, topic.title, sw);
  if (offen) GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => { const [ok, , y] = offen.translate_coordinates(box, 0, 0); if (ok) sw.vadjustment.value = y - 12; return false; });
  return p;
}
