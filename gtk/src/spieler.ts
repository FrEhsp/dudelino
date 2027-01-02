// Die Abspielleiste unten im Fenster: Cover, Titel, Interpret und Album, dazu Spulen und Lautstärke (Gtk.MediaControls).
// Sie liegt unter allen Seiten, auch unter denen der Werkstatt und unter „Entdecken“.
import type Gdk from 'gi://Gdk?version=4.0';
import GObject from 'gi://GObject';
import Gtk from 'gi://Gtk?version=4.0';
import { festesBild } from './main';

/** Was die Leiste zu dem zeigt, das läuft. */
export interface Stueck {
  titel: string;
  /** Zweite Zeile: Interpret und Album. */
  unter?: string;
  bild?: Gdk.Texture | null | Promise<Gdk.Texture | null | undefined>;
  /** Wohin ein Klick führt; fehlt es, ist die Angabe kein Knopf. */
  oeffnen?: () => void;
  tipp?: string;
}

/** Ein Ton aus dem Internet („Reinhören“): spiele() bekommt die Adresse statt eines Pfads. */
export interface Netzstueck extends Stueck {
  /** Meldung, wenn er sich nicht abspielen lässt. */
  fehler: string;
  /** Länge laut Sender in Sekunden: GTK kennt sie bei Tönen aus dem Internet nicht. */
  dauer?: number;
}

/**
 * Ein Ton aus dem Internet mit bekannter Länge, für Gtk.MediaControls. GTK fragt GStreamer nur einmal ganz am Anfang nach
 * der Länge, da ist sie bei einer Adresse noch 0, und ohne Länge blendet die Leiste den Regler aus. Springen kann der Ton trotzdem. Dieser hier reicht alles an ihn
 * weiter und nennt die Länge des Senders.
 */
const MitDauer = GObject.registerClass(class DudelinoMitDauer extends Gtk.MediaStream {
  _innen: Gtk.MediaStream | null = null;
  _folgt = false;
  _ziel: number | null = null;
  setze(innen: Gtk.MediaStream, dauer: number) {
    this._innen = innen;
    const bereit = () => {
      if (!innen.prepared || this.prepared) return;
      this.stream_prepared(true, false, innen.is_seekable(), innen.duration || Math.round(dauer * 1e6));
    };
    const spielt = () => { this._folgt = true; if (innen.playing !== this.playing) { if (innen.playing) this.play(); else this.pause(); } this._folgt = false; };
    innen.connect('notify::prepared', bereit);
    innen.connect('notify::playing', spielt);
    innen.connect('notify::timestamp', () => { if (this.prepared && this._ziel === null) this.update(innen.timestamp); });
    innen.connect('notify::seeking', () => {
      if (innen.is_seeking() || this._ziel === null) return;
      this._ziel = null;
      this.seek_success();
      this.update(innen.timestamp);
    });
    bereit(); spielt();
    return this;
  }
  vfunc_play() { if (!this._folgt) this._innen?.play(); return true; }
  vfunc_pause() { if (!this._folgt) this._innen?.pause(); }
  vfunc_seek(zeit: number) {
    if (!this._innen) { this.seek_failed(); return; }
    this._ziel = zeit;
    this._innen.seek(zeit);
  }
  vfunc_update_audio(stumm: boolean, laut: number) { this._innen?.set_muted(stumm); this._innen?.set_volume(laut); }
});

const BILD = 40;

export class SpielerLeiste {
  readonly widget: Gtk.Revealer;
  /** Alles nebeneinander; schmal untereinander. */
  readonly box: Gtk.Box;
  private bild = festesBild({ css_classes: ['spieler-cover'] }, BILD, BILD);
  private ohneBild = new Gtk.Image({ icon_name: 'folder-music-symbolic', css_classes: ['dim-label'], halign: Gtk.Align.CENTER, valign: Gtk.Align.CENTER, can_target: false });
  private titel = new Gtk.Label({ ellipsize: 3, xalign: 0, css_classes: ['heading'] });
  private unter = new Gtk.Label({ ellipsize: 3, xalign: 0, css_classes: ['caption', 'dim-label'] });
  private knopf: Gtk.Button;
  private steuer = new Gtk.MediaControls({ hexpand: true, valign: Gtk.Align.CENTER });
  private zuBreit: Gtk.Button;
  private zuSchmal: Gtk.Button;
  private jetzt: Stueck | null = null;

  /** `darf`: ob ein Klick gerade woandershin führen darf. */
  constructor(zu: () => void, darf: () => boolean) {
    const cover = new Gtk.Overlay({ child: this.bild, valign: Gtk.Align.CENTER });
    cover.add_overlay(this.ohneBild);
    const text = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL, valign: Gtk.Align.CENTER, hexpand: true });
    text.append(this.titel); text.append(this.unter);
    const innen = new Gtk.Box({ spacing: 10 });
    innen.append(cover); innen.append(text);
    this.knopf = new Gtk.Button({ child: innen, css_classes: ['flat', 'spieler-knopf'], hexpand: true });
    this.knopf.connect('clicked', () => { if (darf()) this.jetzt?.oeffnen?.(); });
    const kreuz = (visible: boolean) => {
      const b = new Gtk.Button({ icon_name: 'window-close-symbolic', tooltip_text: 'Anhören beenden', css_classes: ['flat', 'circular'], valign: Gtk.Align.CENTER, visible });
      b.connect('clicked', zu);
      return b;
    };
    this.zuBreit = kreuz(true); this.zuSchmal = kreuz(false);
    const kopf = new Gtk.Box({ spacing: 6 });
    kopf.append(this.knopf); kopf.append(this.zuSchmal);
    this.box = new Gtk.Box({ spacing: 6, margin_start: 6, margin_end: 6, margin_top: 4, margin_bottom: 4 });
    const rand = new Gtk.Box({ css_classes: ['spieler-leiste'] });
    this.box.hexpand = true; rand.append(this.box);
    this.box.append(kopf); this.box.append(this.steuer); this.box.append(this.zuBreit);
    this.schmal(false);
    this.widget = new Gtk.Revealer({ child: rand, reveal_child: false, transition_type: Gtk.RevealerTransitionType.SLIDE_UP });
  }

  /** Schmal: Cover und Titel über der Spul-Leiste, die dann die ganze Breite hat. */
  schmal(an: boolean) {
    this.box.orientation = an ? Gtk.Orientation.VERTICAL : Gtk.Orientation.HORIZONTAL;
    this.box.spacing = an ? 0 : 6;
    this.zuSchmal.visible = an; this.zuBreit.visible = !an;
    // Breit bekommt die Angabe immer gleich viel Platz, sonst springt die Spul-Leiste bei jedem Titel.
    for (const l of [this.titel, this.unter]) { l.width_chars = an ? -1 : 32; l.max_width_chars = an ? -1 : 32; }
    this.knopf.hexpand = an;
  }

  spielt(m: Gtk.MediaStream | null, dauer?: number) {
    this.steuer.media_stream = m && dauer ? new MitDauer().setze(m, dauer) : m;
    this.widget.reveal_child = !!m;
    if (!m) this.jetzt = null;
  }

  zeige(s: Stueck) {
    this.jetzt = s;
    this.titel.label = s.titel;
    this.unter.label = s.unter ?? '';
    this.unter.visible = !!s.unter;
    this.knopf.can_target = this.knopf.focusable = !!s.oeffnen;
    this.knopf.tooltip_text = s.oeffnen ? s.tipp ?? null : null;
    const setze = (t?: Gdk.Texture | null) => { this.bild.paintable = t ?? null; this.ohneBild.visible = !t; };
    if (s.bild instanceof Promise) { setze(null); void s.bild.then((t) => { if (this.jetzt === s) setze(t); }).catch(() => undefined); }
    else setze(s.bild);
  }
}
