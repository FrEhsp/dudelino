// „Wort + Piktogramm“ (wie WordCardDialog.tsx in 0.7.4): ein Wort schreiben, ein ARASAAC-Bild wählen, kommt als Sticker auf den Bogen.
// Dieselbe Suche gibt es als Teil für den Cover-Dialog: „Piktogramm als Cover“ (wie PictogramCoverSearch.tsx in 0.7.4).
// Ins Netz geht erst etwas, wenn „Suchen“ gedrückt ist.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';
import { ARASAAC_LICENSE_URL, PICTOGRAM_CREDIT, PICTOGRAM_NET_ERROR, PictogramError } from '../../src/core/stickers/arasaac';
import { isAbortError } from '../../src/core/stickers/image';
import { plat } from '../../src/app/state';
import { addWordSticker, stickerItems } from '../../src/features/stickers/content';
import { design, updateDesign } from '../../src/features/stickers/design';
import { pictogramCover } from '../../src/features/stickers/pictogramCover';
import { findPictograms } from '../../src/features/stickers/pictograms';

const holen = (url: string, init?: RequestInit) => plat().fetch(url, init);

/** Die ersten Wörter eines Titels, so wie man ein Piktogramm sucht (wie pictogramQuery in 0.7.4). */
export function piktogrammWort(titel: string): string {
  return (titel ?? '')
    .replace(/\b(?:Folge|Teil|Nr\.?)\s*\d+\b/gi, ' ')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3)
    .join(' ');
}

/**
 * Die Suche: Feld, „Suchen“, Treffer. Ein Klick auf einen Treffer ruft gewaehlt(h, wort) auf.
 * Zurück: das Widget, das Suchfeld, abbrechen() fürs Schließen, sagen() für Fehler.
 */
function suchTeil(opt: { wort?: string; tipp: (h, wort: string) => string; gewaehlt: (h, wort: string) => Promise<void>; nachweis: string }) {
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 });
  const zeile = new Gtk.Box({ spacing: 8 });
  const wort = new Gtk.SearchEntry({ placeholder_text: 'zum Beispiel Katze', hexpand: true, text: opt.wort ?? '' });
  const suchen = new Gtk.Button({ label: 'Suchen', css_classes: ['suggested-action'] });
  zeile.append(wort); zeile.append(suchen);
  box.append(zeile);
  const status = new Gtk.Label({ wrap: true, xalign: 0, visible: false });
  box.append(status);
  const raster = new Gtk.FlowBox({ selection_mode: Gtk.SelectionMode.NONE, homogeneous: true, max_children_per_line: 6, min_children_per_line: 3, column_spacing: 8, row_spacing: 8, valign: Gtk.Align.START });
  // Vor der Suche und ohne Treffer: ein Bild mit Symbol statt leerer Fläche (Audit 0.4.5, D3).
  const leer = new Adw.StatusPage({ icon_name: 'edit-find-symbolic', title: 'Wort eingeben', vexpand: true, css_classes: ['compact'] });
  const ergebnis = new Gtk.Stack({ vexpand: true });
  ergebnis.add_named(new Gtk.ScrolledWindow({ child: raster, vexpand: true, hscrollbar_policy: Gtk.PolicyType.NEVER }), 'raster');
  ergebnis.add_named(leer, 'leer');
  ergebnis.visible_child_name = 'leer';
  box.append(ergebnis);
  const unten = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12 });
  box.append(unten);
  const quelle = new Gtk.Label({ wrap: true, xalign: 0, use_markup: true, css_classes: ['dim-label', 'caption'],
    label: `Piktogramme von <a href="https://arasaac.org">ARASAAC</a>. ARASAAC erfährt das Suchwort. ${opt.nachweis} Frei für eigene Karten, nicht zum Verkaufen (<a href="${ARASAAC_LICENSE_URL}">Lizenz</a>).` });
  box.append(quelle);

  let lauf: AbortController | null = null, gesucht = '';
  const sagen = (t: string | null, fehler = false) => { status.visible = !!t; status.label = t ?? ''; status.css_classes = fehler ? ['error'] : ['dim-label']; };
  const leeren = () => { let c; while ((c = raster.get_first_child())) raster.remove(c); };

  async function los() {
    const q = wort.text.trim();
    if (!q) return;
    lauf?.abort();
    const ctl = new AbortController(); lauf = ctl;
    suchen.sensitive = false; sagen('Suche …');
    try {
      const treffer = await findPictograms(q, holen, ctl.signal);
      if (ctl.signal.aborted) return;
      gesucht = q; leeren();
      sagen(null);
      leer.title = `Kein Piktogramm zu „${q}“`;
      leer.description = treffer.length ? '' : 'Einfache Wörter finden mehr, etwa „Hund“ statt „Hundegeschichten“.';
      ergebnis.visible_child_name = treffer.length ? 'raster' : 'leer';
      for (const h of treffer) raster.append(kachel(h));
    } catch (e) {
      if (!isAbortError(e)) sagen(e instanceof PictogramError ? e.message : PICTOGRAM_NET_ERROR, true);
    } finally { if (lauf === ctl) suchen.sensitive = true; }
  }

  function kachel(h) {
    const b = new Gtk.Button({ css_classes: ['flat'], tooltip_text: opt.tipp(h, gesucht) });
    const inn = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 4 });
    const bild = new Gtk.Picture({ width_request: 72, height_request: 72, content_fit: Gtk.ContentFit.CONTAIN });
    const name = new Gtk.Label({ label: h.label, ellipsize: 3, max_width_chars: 12, css_classes: ['caption'] });
    inn.append(bild); inn.append(name); b.set_child(inn);
    // Lädt das Vorschaubild nicht, steht dort ein Symbol (nicht einfach nichts).
    const ohneBild = () => { const i = Gtk.IconTheme.get_for_display(Gdk.Display.get_default()).lookup_icon('image-missing-symbolic', null, 48, 1, Gtk.TextDirection.NONE, 0); bild.paintable = i; bild.add_css_class('dim-label'); };
    holen(h.thumbUrl, { maxBytes: 30_000_000 } as any).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))).then((ab) => { bild.paintable = Gdk.Texture.new_from_bytes(new GLib.Bytes(new Uint8Array(ab))); })
      .catch((e) => { printerr('piktogramm: Vorschaubild: ' + (e?.message ?? e)); ohneBild(); });
    b.connect('clicked', async () => {
      const w = gesucht;
      b.sensitive = false; name.label = 'Lädt …';
      try { await opt.gewaehlt(h, w); }
      catch (e) { if (!isAbortError(e)) sagen(e instanceof PictogramError ? e.message : 'Das Piktogramm ließ sich nicht laden.', true); }
      finally { b.sensitive = true; name.label = h.label; }
    });
    return b;
  }

  suchen.connect('clicked', () => void los());
  wort.connect('activate', () => void los());
  return { box, wort, unten, suchen, sagen, signal: () => lauf?.signal, abbrechen: () => lauf?.abort() };
}

/**
 * „Piktogramm“ als weiterer Weg im Cover-Dialog (wie PictogramCoverSearch.tsx in 0.7.4): das gewählte
 * Piktogramm kommt als Cover zurück (weiß, mit Quellenangabe, pictogramCover.ts) und wird genommen wie jedes Cover.
 * nimm(blob, quelle) wie bei „Eigenes Bild“. Beim Schließen des Dialogs abbrechen() aufrufen.
 */
export function piktogrammCoverSuche(titel: string, nimm: (blob: Blob, quelle: string) => Promise<void> | void) {
  const s = suchTeil({
    wort: piktogrammWort(titel),
    tipp: (h) => h.label,
    nachweis: `Auf dem Cover steht klein „${GLib.markup_escape_text(PICTOGRAM_CREDIT, -1)}“.`,
    gewaehlt: async (h) => { await nimm(await pictogramCover(h.id, holen, s.signal()), 'ARASAAC'); },
  });
  s.box.margin_top = 12;
  return { widget: s.box, abbrechen: s.abbrechen };
}

export function wortkarteDialog(f: Fenster) {
  const d = new Adw.Dialog({ title: 'Wort + Piktogramm', content_width: 620, content_height: 640 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, spacing: 12, margin_start: 18, margin_end: 18, margin_top: 6, margin_bottom: 12 });
  const oben = new Gtk.Label({ wrap: true, xalign: 0, css_classes: ['dim-label'], visible: false });
  box.append(oben);
  const dazu: string[] = [];
  const zu = new Gtk.Button({ label: 'Schließen' });
  const bildkarte = new Gtk.Box({ spacing: 8, visible: false });
  const s = suchTeil({
    tipp: (_h, w) => `„${w}“ mit diesem Bild auf das Blatt`,
    nachweis: `Auf dem Sticker steht klein „${GLib.markup_escape_text(PICTOGRAM_CREDIT, -1)}“.`,
    gewaehlt: async (h, w) => {
      const cover = await pictogramCover(h.id, holen, s.signal());
      const leer = !stickerItems.value.length;
      if (addWordSticker(w, h.id, cover)) {
        dazu.push(w);
        if (leer && design.value.style !== 'bild') updateDesign({ style: 'bild' });
        oben.label = `Auf dem Blatt: ${dazu.map((t) => `„${t}“`).join(', ')}`; oben.visible = true;
        zu.label = 'Fertig'; zu.add_css_class('suggested-action'); s.suchen.remove_css_class('suggested-action');
        bildkarte.visible = design.value.style !== 'bild';
      } else f.meldung(`„${w}“ mit diesem Bild steht schon auf dem Blatt.`);
    },
  });
  box.append(s.box);
  bildkarte.append(new Gtk.Label({ label: 'Stil „Bildkarte“ passt am besten.', wrap: true, xalign: 0, hexpand: true }));
  const stellen = new Gtk.Button({ label: 'Auf Bildkarte stellen' });
  stellen.connect('clicked', () => { updateDesign({ style: 'bild' }); bildkarte.visible = false; });
  bildkarte.append(stellen);
  s.unten.append(bildkarte);
  tv.set_content(box);
  const unten = new Gtk.Box({ halign: Gtk.Align.END, margin_start: 18, margin_end: 18, margin_bottom: 12, margin_top: 6 });
  zu.connect('clicked', () => d.close());
  unten.append(zu);
  tv.add_bottom_bar(unten);

  // Esc schließt auch mit dem Fokus im Suchfeld (Audit 0.4.8, F14): das Feld fängt Esc als „Suche beenden“ ab.
  s.wort.connect('stop-search', () => d.close());
  d.connect('closed', () => s.abbrechen());
  d.set_child(tv);
  d.present(f.win);
  s.wort.grab_focus();
}
