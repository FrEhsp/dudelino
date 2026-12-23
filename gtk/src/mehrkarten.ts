// „Mehr Karten“ auf der Seite „Viele Karten auf einmal“ (wie CardsPage.tsx in 0.7.4):
// Weitere Karten für einen Ordner, Zahlen und Bytes, Liste einfügen.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import { zurKarte } from './kartenwechsel';
import { boxScan, catalog, firmwareIsKnown, profile } from '../../src/app/state';
import { buildShelf } from '../../src/core/tonuino/catalog';
import { folderName } from '../../src/core/tonuino/sd';
import { cardBytesText, parseCardHex, RAW_FIELDS, RAW_LABELS, rawCardProblems, storedCard } from '../../src/core/tonuino/cardedit';
import { parsePastedCards, pastedLabel } from '../../src/core/tonuino/cardlist';
import { describeCard, describeReadCard } from '../../src/core/tonuino/modes';
import { addExtraCard, addExtraCards, cardItems, extraLabel, extras, isFolderExtra, isSelected, newCards, partialDuplicateNote, sameCard, setSelected, trackCounts } from '../../src/features/cards/items';
import { format20 } from '../../src/features/cards/format20';

const fehlerText = (e: any) => (e?.message ?? String(e));
const karten = (n: number) => (n === 1 ? '1 Karte' : `${n} Karten`);

function rahmen(f: Fenster, titel: string, breite = 480, hoehe = 620) {
  const d = new Adw.Dialog({ title: titel, content_width: breite, content_height: hoehe });
  const key = zurKarte(f, d); // die Liste gehört zur Box
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage();
  tv.set_content(seite);
  const unten = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 8, margin_bottom: 12, margin_start: 16, margin_end: 16 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  ab.connect('clicked', () => d.close());
  const ok = new Gtk.Button({ label: 'In die Liste', css_classes: ['suggested-action'] });
  unten.append(ab); unten.append(ok);
  tv.add_bottom_bar(unten);
  d.set_child(tv);
  return { d, seite, ok, key, zeigen: () => d.present(f.win) };
}
const textZeile = (t: string, unter = '', kl?: string) => { const z = new Adw.ActionRow({ title: t, subtitle: unter, use_markup: false, title_lines: 0, subtitle_lines: 0 }); if (kl) z.add_css_class(kl); return z; };

// Eine Karte in die Liste, ausgewählt. Steht sie schon drin, wird sie nur ausgewählt.
// `hinweis`: was beim Nachmachen einer gelesenen Karte zu wissen ist (copyNote).
export async function inDieListe(f: Fenster, card, hinweis?, key?) {
  const data = storedCard(card);
  const da = cardItems.value.find((i) => sameCard(i.data, data));
  if (da) { if (!isSelected(da)) setSelected(da, true); f.meldung(`„${da.title}“ steht schon in der Liste`); return; }
  await addExtraCard(data, extraLabel(data, profile.value), key);
  f.meldung(hinweis ? `In der Liste. ${hinweis}` : 'In der Liste');
}

/** Weitere Karten für einen Ordner: eine Karte pro Titel, von … bis … */
export function weitereKartenDialog(f: Fenster) {
  const scan = boxScan.value;
  const ordner = scan ? buildShelf(scan, catalog.value).filter((s) => s.folder && s.trackCount > 0) : [];
  const { d, seite, ok, key, zeigen } = rahmen(f, 'Weitere Karten für einen Ordner');
  const g = new Adw.PreferencesGroup({ description: 'Eine Karte pro Titel.' });
  seite.add(g);
  if (!ordner.length) { g.add(textZeile('Keine Ordner mit Titeln auf der SD-Karte.')); ok.sensitive = false; zeigen(); return; }
  const wahlRow = (title, namen) => { const r = new Adw.ComboRow({ title, model: Gtk.StringList.new(namen) }); g.add(r); return r; };
  const oRow = wahlRow('Ordner', ordner.map((s) => `${folderName(s.number)} · ${s.title}`));
  const vonRow = wahlRow('Von Titel', ['1']), bisRow = wahlRow('Bis Titel', ['1']);
  const hinweis = new Adw.PreferencesGroup();
  seite.add(hinweis);
  let hz = null, nummern = [];
  const titelVon = (s, n) => {
    const ct = s.entry?.tracks?.find((x) => parseInt(x.file, 10) === n)?.title;
    return ct ?? s.folder?.tracks.find((x) => x.number === n)?.title;
  };
  const name = (s, n) => { const t = titelVon(s, n); return t && t !== `Titel ${n}` ? `${n} · ${t}` : `Titel ${n}`; };
  let ruhig = false;
  const ordnerNeu = () => {
    const s = ordner[oRow.selected];
    nummern = [...new Set((s.folder?.tracks ?? []).map((t) => t.number))].sort((a, b) => a - b);
    ruhig = true;
    vonRow.model = Gtk.StringList.new(nummern.map((n) => name(s, n)));
    bisRow.model = Gtk.StringList.new(nummern.map((n) => name(s, n)));
    vonRow.selected = 0; bisRow.selected = Math.max(0, nummern.length - 1);
    ruhig = false;
    pruefen();
  };
  const neue = () => {
    const s = ordner[oRow.selected];
    const a = nummern[vonRow.selected], b = nummern[bisRow.selected];
    const cards = nummern.filter((n) => n >= Math.min(a, b) && n <= Math.max(a, b)).map((n) => ({ data: { folder: s.number, mode: 4, special: n, special2: 0 } }));
    return { s, cards, fresh: newCards(extras.value, cards).map((c) => c.data) };
  };
  const pruefen = () => {
    if (ruhig) return;
    const { cards, fresh } = neue();
    if (hz) hinweis.remove(hz);
    const schon = cards.length - fresh.length;
    hz = schon ? textZeile(!fresh.length ? (cards.length > 1 ? 'Schon alle in der Liste.' : 'Schon in der Liste.') : partialDuplicateNote(schon), '', 'warning') : null;
    if (hz) hinweis.add(hz);
    ok.label = fresh.length > 1 ? `${fresh.length} Karten in die Liste` : 'In die Liste';
    ok.sensitive = fresh.length > 0;
  };
  oRow.connect('notify::selected', ordnerNeu);
  vonRow.connect('notify::selected', pruefen); bisRow.connect('notify::selected', pruefen);
  ok.connect('clicked', async () => {
    const { s, fresh } = neue();
    ok.sensitive = false;
    try {
      await addExtraCards(fresh.map((data) => ({ data, label: extraLabel(data, profile.value, (n) => titelVon(s, n)) })), key);
      f.meldung(`${karten(fresh.length)} in der Liste`);
      d.close();
    } catch (e) { f.meldung('Die Karten ließen sich nicht hinzufügen: ' + fehlerText(e)); ok.sensitive = true; }
  });
  ordnerNeu();
  zeigen();
}

/** Zahlen und Bytes: eine Karte aus den fünf Zahlen oder den Bytes, wie in TonUINO NFC Tools. */
/** `start`: eine gelesene Karte zum Ändern („Ändern …“ unter „Karte einrichten“, NFC-Leser). */
export function bytesDialog(f: Fenster, start?) {
  const { d, seite, ok, key, zeigen } = rahmen(f, start ? 'Karte ändern' : 'Karte von Hand eingeben', 480, 680);
  let card = start ? { version: start.version, folder: start.folder, mode: start.mode, special: start.special, special2: start.special2 } : { version: format20.peek() ? 1 : 2, folder: 1, mode: 5, special: 0, special2: 0 };
  const g = new Adw.PreferencesGroup({ description: 'Wie in TonUINO NFC Tools.' });
  seite.add(g);
  let ruhig = false;
  const felder = {};
  for (const k of RAW_FIELDS) {
    const r = Adw.SpinRow.new_with_range(0, 255, 1);
    r.title = RAW_LABELS[k];
    r.value = card[k];
    r.connect('notify::value', () => { if (ruhig) return; card = { ...card, [k]: Math.round(r.value) }; neu(true); });
    g.add(r); felder[k] = r;
  }
  const gb = new Adw.PreferencesGroup({ title: 'Bytes der Karte' });
  seite.add(gb);
  const hex = new Adw.EntryRow({ title: 'Kennung, Version, Ordner, Modus, Extra 1, Extra 2' });
  hex.add_css_class('monospace');
  const kopieren = new Gtk.Button({ icon_name: 'edit-copy-symbolic', tooltip_text: 'Kopieren', valign: Gtk.Align.CENTER, css_classes: ['flat'] });
  kopieren.connect('clicked', () => { Gdk.Display.get_default().get_clipboard().set(cardBytesText(card).replaceAll(' ', '')); f.meldung('Die Bytes sind in der Zwischenablage'); });
  hex.add_suffix(kopieren);
  gb.add(hex);
  hex.connect('changed', () => {
    if (ruhig) return;
    const p = parseCardHex(hex.text);
    if (p.ok === true) { hex.remove_css_class('error'); card = p.card; neu(false); } else { hex.add_css_class('error'); sagt.title = p.message; sagt.add_css_class('warning'); ok.sensitive = false; }
  });
  const ga = new Adw.PreferencesGroup({ title: 'So liest die Box die Karte' });
  seite.add(ga);
  const sagt = textZeile('');
  ga.add(sagt);
  let probleme = [];
  const neu = (bytesAuch: boolean) => {
    ruhig = true;
    for (const k of RAW_FIELDS) if (Math.round(felder[k].value) !== card[k]) felder[k].value = card[k];
    if (bytesAuch) { hex.text = cardBytesText(card); hex.remove_css_class('error'); }
    ruhig = false;
    // Eine gelesene Karte kann von einer Box mit anderer Firmware sein.
    const t = start ? describeReadCard(card, profile.value, firmwareIsKnown.value) : describeCard(card, profile.value);
    sagt.title = card.version === 1 ? `${t} Im Kartenformat für TonUINO 2.0.` : t;
    sagt.remove_css_class('warning');
    for (const p of probleme) ga.remove(p);
    probleme = rawCardProblems(card, profile.value).map((p) => textZeile(p, '', 'warning'));
    for (const p of probleme) ga.add(p);
    ok.sensitive = card.version === 1 || card.version === 2;
  };
  ok.connect('clicked', async () => { ok.sensitive = false; try { await inDieListe(f, card, undefined, key); d.close(); } catch (e) { f.meldung('Die Karte ließ sich nicht hinzufügen: ' + fehlerText(e)); ok.sensitive = true; } });
  neu(true);
  zeigen();
}

/** Liste einfügen: Karten als Textzeilen „HEX;Titel“, wie NFC Tools, Cards Manager, TTS-Editor und Exceltool sie schreiben. */
export function listeEinfuegenDialog(f: Fenster) {
  const { d, seite, ok, key, zeigen } = rahmen(f, 'Liste einfügen', 640, 680);
  const g = new Adw.PreferencesGroup({ title: 'Eine Karte pro Zeile', description: 'Bytes;Titel, wie aus TonUINO NFC Tools oder dem Exceltool.' });
  seite.add(g);
  const buf = new Gtk.TextBuffer();
  const tv = new Gtk.TextView({ buffer: buf, monospace: true, wrap_mode: Gtk.WrapMode.CHAR, top_margin: 8, bottom_margin: 8, left_margin: 10, right_margin: 10, accepts_tab: false });
  const rahmenTv = new Gtk.ScrolledWindow({ child: tv, min_content_height: 140, hscrollbar_policy: Gtk.PolicyType.NEVER, css_classes: ['card'] });
  g.add(rahmenTv);
  const einfuegen = new Gtk.Button({ label: 'Aus der Zwischenablage', halign: Gtk.Align.START, margin_top: 8, css_classes: ['flat'] });
  einfuegen.connect('clicked', () => Gdk.Display.get_default().get_clipboard().read_text_async(null, (cb, res) => { try { const t = cb.read_text_finish(res); if (t) buf.text = t; } catch { /* leer */ } }));
  g.add(einfuegen);
  const ge = new Adw.PreferencesGroup();
  seite.add(ge);
  let zeilen = [], gute = [];
  const pruefen = () => {
    const scan = boxScan.value;
    const counts = scan ? trackCounts(scan) : undefined;
    const rows = parsePastedCards(buf.text, profile.value, (n) => catalog.value?.folders?.[folderName(n)]?.title, counts && ((n) => counts.get(n)));
    gute = rows.filter((r) => r.card);
    const schlecht = rows.length - gute.length;
    for (const z of zeilen) ge.remove(z);
    zeilen = [];
    ge.title = rows.length ? (gute.length ? `${gute.length === 1 ? '1 Karte erkannt' : `${gute.length} Karten erkannt`}` : 'Noch keine Karte erkannt') + (schlecht ? `, ${schlecht === 1 ? '1 Zeile passt' : `${schlecht} Zeilen passen`} nicht` : '') : '';
    for (const r of rows.slice(0, 200)) {
      const unter = [r.card ? r.says : r.problem, ...r.warnings].filter(Boolean).join('\n');
      const z = textZeile(r.title || (r.card ? 'Ohne Titel' : `Zeile ${r.line}`), unter, r.card && !r.warnings.length ? undefined : r.card ? 'warning' : 'error');
      z.add_prefix(new Gtk.Label({ label: String(r.line), css_classes: ['dim-label', 'numeric'], width_chars: 3 }));
      ge.add(z); zeilen.push(z);
    }
    ok.label = gute.length > 1 ? `${gute.length} Karten in die Liste` : 'In die Liste';
    ok.sensitive = gute.length > 0;
  };
  buf.connect('changed', pruefen);
  // Das Feld wächst mit bis gut 15 Zeilen (die Seite gibt ihm nur die Mindesthöhe). Im Leerlauf: vorher kennt es die neue Zeile noch nicht.
  buf.connect('changed', () => GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => { rahmenTv.min_content_height = Math.min(320, Math.max(140, tv.measure(Gtk.Orientation.VERTICAL, tv.get_width())[1])); return GLib.SOURCE_REMOVE; }));
  ok.connect('clicked', async () => {
    ok.sensitive = false;
    try {
      const items = cardItems.value;
      const cards = gute.map((r) => ({ data: storedCard(r.card), title: r.title }));
      const da = new Set(cards.map((c) => items.find((i) => sameCard(i.data, c.data))).filter(Boolean));
      for (const it of da) if (!isSelected(it)) setSelected(it, true);
      const frisch = newCards(items.map((i) => i.data), cards);
      const name = (dd, t) => (isFolderExtra(dd) && t ? pastedLabel(t, dd.folder, catalog.value?.folders[folderName(dd.folder)]?.title) : '') || extraLabel(dd, profile.value);
      if (frisch.length) await addExtraCards(frisch.map(({ data, title }) => ({ data, label: name(data, title) })), key);
      f.meldung(frisch.length ? `${karten(frisch.length)} in der Liste` : 'Schon in der Liste');
      d.close();
    } catch (e) { f.meldung('Die Karten ließen sich nicht hinzufügen: ' + fehlerText(e)); ok.sensitive = true; }
  });
  pruefen();
  zeigen();
  tv.grab_focus();
}
