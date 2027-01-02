// Das Fenster der Web-Version: was die Linux-App in ihrer Klasse „Fenster“ (main.ts) hat, hier als Signale.
// Jede Seite und jeder Dialog geht über diese Funktionen, damit alles gleich aussieht und sich gleich verhält:
//   meldung()  kurze Meldung unten (AdwToast); Fehler bleiben stehen, bis man sie schließt
//   frage()    Ja/Nein-Frage (AdwAlertDialog)
//   dialog()   eigener Dialog, liefert, womit er geschlossen wurde
//   push()/pop()  Unterseite über dem Fenster (AdwNavigationView)
//   brauchtKarte()  in einem Dialog oder einer Unterseite: ohne SD-Karte geht sie zu, mit Meldung
//   nachladen()  ein Teil der App erst bei Bedarf, mit Meldung, wenn das Laden scheitert
//   zeigeWerkzeug()  ein Werkzeug der Werkstatt über seine Adresse (#/werkstatt/<name>), lädt erst bei Bedarf
// Dazu der Verlauf des Browsers: jede Ebene (Reiter außer „Meine Box“, Fach, Unterseite, Dialog) ist ein Schritt mit
// eigener Adresse, „Zurück“ im Browser oder die Zurück-Geste schließt die oberste, „Vor“ öffnet sie wieder, Neu laden
// öffnet die oberste Ebene wieder, soweit sie eine Adresse hat. Ein Doppelklick, der eine Ebene geöffnet hat, trifft
// mit dem zweiten Klick nichts darin.
import { batch, signal, computed, effect } from '@preact/signals';
import { createContext, type ComponentChildren, type VNode } from 'preact';
import { useContext, useLayoutEffect, useRef } from 'preact/hooks';
import { card, cardTrouble, catalog, chooseOtherCard, needsPermission, openCardKey, openVolume, platform, selection, startingUp, volumes } from '../../../src/app/state';
import { isCard, readingAgain, type CardKey } from '../../../src/app/cardkey';
import { parseHash } from '../../../src/app/router';
import { buildShelf } from '../../../src/core/tonuino/catalog';
import { extraSelection } from '../../../src/features/cards/items';
import { asked } from '../../../src/features/stickers/asked';
import { chooseCardFolder } from '../../../src/app/pending';
import * as Alt from '../../../src/ui/components/Toast';
import { fsStateText, STATE_GONE } from '../../../src/platform/web/fsa';

const ohneNetz = () => typeof navigator !== 'undefined' && navigator.onLine === false;
/**
 * Programmtexte des Browsers, die in Meldungen landen, auf Deutsch: Netzfehler von fetch() und vom
 * Nachladen in Chromium, Firefox und Safari.
 */
function deutsch(t: string): string {
  // Errors of the SD card: only its state, without the app's file names and the question.
  t = fsStateText(t);
  if (/dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS/i.test(t)) return 'Ein Teil der App ließ sich nicht laden.';
  if (/^(Failed to fetch|NetworkError when attempting to fetch resource\.?|Load failed|Network request failed|The network connection was lost\.?)$/i.test(t.trim())) {
    return ohneNetz() ? 'Keine Verbindung zum Internet.' : 'Keine Verbindung zum Server.';
  }
  // Englische Sätze aus dem Inneren des Programms sagen nichts: ein fester Satz. Der Dialog
  // „Hat nicht geklappt“ zeigt den Originaltext weiter unter „Einzelheiten“.
  if (/^(Cannot (read|set) propert|Cannot access '|undefined is not|null is not|Maximum call stack|.+ is not (a function|defined|iterable|a constructor)$|.+ is (undefined|null)$)/.test(t.trim())) return 'Fehler im Programm.';
  return t;
}
export const fehlerText = (e: any): string => deutsch(e?.message ?? (typeof e === 'object' ? JSON.stringify(e) : String(e)));
export const nr2 = (n: number) => String(n).padStart(2, '0');
/** Geschütztes Leerzeichen: „1 Std. 24 Min.“ bricht nie mitten in der Angabe um. */
const NB = '\u00a0';
/** Spieldauer wie dauer() der Linux-App: „57 Min.“, „1 Std. 51 Min.“, „2 Std.“. */
export const minuten = (s?: number) => {
  if (!s) return '';
  const m = Math.max(1, Math.round(s / 60));
  return m < 60 ? `${m}${NB}Min.` : `${Math.floor(m / 60)}${NB}Std.${m % 60 ? `${NB}${m % 60}${NB}Min.` : ''}`;
};
/** „1 Std. 24 Min.“ und „2,1 MB“ bleiben in einer Zeile; umbrechen nur am „·“. */
export const fest = (t: string) => t.replace(/ /g, NB);
/** Dauer eines Titels „3:07“; erst auf ganze Sekunden runden, sonst stünde bei 119,6 s „1:60“ da. */
export const zeit = (s?: number) => {
  if (!s) return '';
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

export type Tab = 'box' | 'entdecken' | 'sticker' | 'werkstatt';
export const tab = signal<Tab>('box');
/** Der offene Teil von „Sticker drucken“; jeder Besuch beginnt bei „Sticker“ (sticker.tsx). */
export type StickerTeil = 'sticker' | 'aussehen' | 'papier' | 'blatt';
export const stickerTeil = signal<StickerTeil>('sticker');

/** Breite des Fensters, wie die Breakpoints der Linux-App (640 und 1100). */
const breite = signal(typeof window !== 'undefined' ? window.innerWidth : 1200);
const hoehe = signal(typeof window !== 'undefined' ? window.innerHeight : 800);
if (typeof window !== 'undefined') window.addEventListener('resize', () => batch(() => { breite.value = window.innerWidth; hoehe.value = window.innerHeight; }));
export const schmal = computed(() => breite.value <= 640);
/** Der offene Ordner liegt über dem Regal statt daneben: mit der Maus erst bis 1000 px (ab 1024 bleiben daneben zwei
 *  Kacheln je Reihe), am Finger bis 1100 px, dort braucht die Leiste 640 px für ihre großen Knöpfe (mobil.css).
 *  Windows und Mac setzen ihre eigene Grenze (src/desk/<os>/system.tsx): dort nimmt die Seitenleiste Breite weg. */
export const darueberBis = signal(1000);
export function setzeDarueberBis(px: number) { darueberBis.value = px; }
/** Unterseiten einspaltig statt zweispaltig (Box einstellen, Viele Karten); am Desktop zählt auch hier dessen Leiste mit. */
export const mittel = computed(() => breite.value <= Math.max(1100, darueberBis.value));
const finger = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;
export const ordnerDarueber = computed(() => breite.value <= Math.max(darueberBis.value, finger?.matches ? 1100 : 0));
/** Handy quer und stark vergrößerte Seite: wenig Höhe. Dieselbe Grenze steht in mobil.css. */
export const flach = computed(() => hoehe.value <= 480 && breite.value > hoehe.value);
/** Hochkant und nicht breit (Handy, Tablet), auch stark vergrößert: untereinander statt nebeneinander. */
export const hochkant = computed(() => breite.value <= 820 && (hoehe.value >= breite.value || breite.value <= 480));
/** Kleines Fenster am Computer: „Karte einrichten“ zeigt die Spielart als Auswahlfeld, damit die Schritte gleich zu sehen sind. */
export const klein = computed(() => !schmal.value && (breite.value < 768 || hoehe.value <= 620));
/** Handy quer: der offene Ordner und „Noch zu tun“ liegen über dem ganzen Fenster wie eine Unterseite, auch über der Kopfleiste. */
export const leisteVoll = computed(() => flach.value && mittel.value && tab.value === 'box' && leisteOffen.value);
/** Ob die vier Reiter oben neben Logo und Menü passen: gemessen bei jeder Änderung der Breite, auch zurück (app.tsx). */
export const reiterPassen = signal(true);
/** Reiter unten (AdwViewSwitcherBar) statt oben: am Handy und wo oben kein Platz ist; bei wenig Höhe immer oben. */
export const reiterUnten = computed(() => !flach.value && (schmal.value || !reiterPassen.value));

// ---------- Meldungen ----------
export interface Toast { id: number; text: string; knopf?: { label: string; tun: () => void }; fehler?: boolean; art?: string; /** wo und wann sie kam (meldungenAufraeumen) */ seite?: string; seit?: number }
export const toasts = signal<Toast[]>([]);
let toastId = 0;
/** Woran eine Fehlermeldung zu erkennen ist (wie meldung() der Linux-App). */
// Dazu jede Meldung der Form „… nicht …: Grund“ („PDF nicht erstellt: …“, „Kopieren ging nicht: …“) und „Kein …: Grund“
// (; die Stellen selbst sollten meldeFehler() nehmen, das Muster ist das Netz darunter).
const FEHLER = /^[^:]*\bnicht\b[^:]*:\s|^Kein[e]? [^:]*:\s|nicht geklappt|ließ sich nicht|ließen sich nicht|geht gerade nicht|nicht gefunden|nicht öffnen|passt nicht|fehlen die Schreibrechte|Keine Schreibrechte|ohne Schreibrechte|Kein Zugriff|nicht erreichbar|lässt sich nicht|lassen sich nicht|konnte nicht|nicht mehr da|ist beschädigt|abgestürzt|fehlgeschlagen|nicht möglich|Fehler/i;
/** Höchstens so viele Meldungen auf einmal. */
const HOECHSTENS = 3;
/**
 * Kurze Meldung unten. Fehler (am Text erkannt oder `sekunden` = 0) bleiben stehen, bis man sie schließt;
 * alles andere geht nach `sekunden` (5) von selbst. Derselbe Text zweimal ersetzt den alten, ebenso eine Meldung
 * derselben `art` (z. B. „Cover für 3 Ordner gefunden“ statt dreier Meldungen untereinander). Sind es zu viele,
 * gehen zuerst die ältesten, die keine Fehler sind.
 */
export function meldung(text: string, knopf?: Toast['knopf'], sekunden?: number, art?: string) {
  const id = ++toastId;
  const fehler = sekunden === 0 || FEHLER.test(text);
  const liste = toasts.value.filter((t) => t.text !== text && (!art || t.art !== art));
  while (liste.length >= HOECHSTENS) {
    const i = liste.findIndex((t) => !t.fehler);
    liste.splice(i < 0 ? 0 : i, 1);
  }
  toasts.value = [...liste, { id, text, knopf, fehler, art, seite: woBinIch(), seit: Date.now() }];
  if (!fehler) setTimeout(function geht() { if (toastGehalten(id)) setTimeout(geht, 2000); else toastWeg(id); }, (sekunden ?? 5) * 1000);
}
/** Zeiger oder Fokus auf der Meldung: sie bleibt, bis man sie verlässt. Am Finger bleibt :hover nach dem Tippen hängen, das zählt nicht. */
const toastGehalten = (id: number) => typeof document !== 'undefined'
  && !!document.querySelector(`[data-toast="${id}"]`)?.matches(matchMedia('(hover: hover)').matches ? ':hover, :focus-within' : ':focus-within');
/** Strg+Z in „Meine Box“: das „Rückgängig“ der neuesten Meldung. false: es steht keins da. */
export function meldungZuruecknehmen(): boolean {
  const t = [...toasts.peek()].reverse().find((x) => x.knopf?.label === 'Rückgängig' && x.seite === 'box');
  if (!t) return false;
  toastWeg(t.id);
  t.knopf!.tun();
  return true;
}
/** Fehlermeldung, die stehen bleibt, auch wenn der Text nicht danach klingt. */
export const meldeFehler = (text: string, knopf?: Toast['knopf']) => meldung(text, knopf, 0);
/** Eine Adresse im Browser öffnen; geht das nicht, steht es unten im Fenster. */
export const linkOeffnen = (url: string) => void platform.value?.openExternal(url).catch((e) => meldeFehler(`Der Link ließ sich nicht öffnen: ${fehlerText(e)}`));
export const toastWeg = (id: number) => (toasts.value = toasts.value.filter((t) => t.id !== id));

// Die Logik meldet über toast.* und toastError aus der alten Oberfläche (src/ui/components/Toast.tsx):
// hier wird daraus meldung(), wie bruecke() in der Linux-App. Fehler bleiben stehen.
const satz = (titel: string, text?: string) => (text ? `${titel}${/[.!?:…]$/.test(titel) ? '' : '.'} ${text}` : titel);
const umAktion = (a?: Alt.ToastAction) => (a ? { label: a.label, tun: a.run } : undefined);
Alt.toast.success = (titel, text, a) => meldung(satz(titel, a?.tidy && text ? a.tidy(text) : text), umAktion(a), a ? 9 : 5);
Alt.toast.info = (titel, text, a) => meldung(satz(titel, a?.tidy && text ? a.tidy(text) : text), umAktion(a), a ? 9 : 5);
Alt.toast.error = (titel, text) => meldeFehler(satz(titel, text));
// toastError und toastSaved schreiben an toast.* vorbei in die Liste der alten Oberfläche (toastItems): auch daraus meldung().
{
  let gezeigt = 0;
  effect(() => {
    for (const t of Alt.toastItems.value) {
      if (t.id <= gezeigt) continue;
      gezeigt = t.id;
      const text = satz(t.title, t.text);
      if (t.kind === 'error') meldeFehler(text, umAktion(t.action)); else meldung(text, umAktion(t.action), t.action ? 9 : 5);
    }
  });
}

// ---------- Ebenen: Dialoge, Unterseiten, Fach ----------
/** Was eine Ebene beim Schließen tut (Escape, Zurück im Browser): von Dialog und Page in ui.tsx gemeldet. */
export interface Schliesser { zu: () => void; fest?: boolean }
interface EbeneBasis {
  id: number;
  /** Adresse dieser Ebene (#/werkstatt/loetplan, #/karte/05): steht im Verlauf, Neu laden öffnet sie wieder. */
  adresse?: string;
  /** Geht zu, wenn die SD-Karte nicht mehr da ist (brauchtKarte() oder Option `karte`). */
  karte?: boolean;
  /** Die SD-Karte, die beim Öffnen offen war. */
  vol: string | null;
  /** Ihre Kennung für die Schreibwege (kartenwechsel.ts). */
  key?: CardKey;
  /** Gemeldete Schließer, der zuletzt gemeldete gilt (ein Dialog im Dialog). */
  schliesser: Schliesser[];
  /** Wo der Fokus war, als die Ebene aufging: dorthin zurück, auch wenn ihr Dialog inzwischen ein anderer ist (ui.tsx). */
  davor?: HTMLElement | null;
}
export interface OffenerDialog extends EbeneBasis { art: 'dialog'; inhalt: () => VNode; zu: (wert?: any) => void; /** nur das Versprechen erfüllen (alte Aufrufer) */ fertig: (wert: any) => void }
export interface Unterseite extends EbeneBasis { art: 'seite'; titel: string; inhalt: () => VNode; tag?: string }
export type Ebene = OffenerDialog | Unterseite;
/** Die Ebene, in der eine Komponente steht (app.tsx legt sie um jeden Dialog und jede Unterseite). */
export const EbenenKontext = createContext<Ebene | null>(null);
let ebenenId = 0;
const offeneKarte = () => { const c = card.peek(); return c && c.status !== 'error' ? c.volume.id : null; };

export interface EbenenArt {
  /** Braucht die SD-Karte: geht zu mit „SD-Karte nicht mehr da.“, wenn sie fehlt. */
  karte?: boolean;
  /** Adresse der Ebene (wie routeToHash in src/app/router.ts). Ohne: die der Ebene darunter. */
  adresse?: string;
}

// ---------- Doppelklick ----------
/** Wann zuletzt eine Ebene (Dialog, Unterseite, Fach, Menü) aufging. */
let ebeneAuf = 0;
/** Eine Ebene ist eben aufgegangen: der zweite Klick eines Doppelklicks trifft nichts darin. */
export function ebeneGeoeffnet() { ebeneAuf = Date.now(); }
/**
 * Der zweite Klick eines Doppelklicks, der eben eine Ebene geöffnet hat (Kachel, Zeile der Werkstatt, Menüeintrag),
 * tut nichts: sonst träfe er, was jetzt unter dem Zeiger liegt, z. B. die Kachel daneben, weil das Regal schmaler wird. Wie doppelklickWeg der Dialoge in ui.tsx, nur für das ganze Fenster.
 */
/** Where and when the mouse last clicked (not a key: those come with detail 0 and no place). */
let letzterKlick = { t: 0, x: 0, y: 0 };
/** Where a dialog or page was closed with a click. */
let ebeneWeg = { t: 0, x: 0, y: 0 };
/**
 * A dialog or page went away: if a click did it, a second click on the same spot in the next 400 ms does nothing.
 * Else it would hit what now lies under the pointer, e.g. a shelf tile under "Endgültig löschen".
 */
export function ebeneGeschlossen() {
  if (Date.now() - letzterKlick.t < 150) ebeneWeg = { ...letzterKlick, t: Date.now() };
}
if (typeof window !== 'undefined') {
  window.addEventListener('click', (e) => {
    if (e.detail > 1 && Date.now() - ebeneAuf < 700) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.detail > 0 && Date.now() - ebeneWeg.t < 400 && Math.abs(e.clientX - ebeneWeg.x) <= 12 && Math.abs(e.clientY - ebeneWeg.y) <= 12) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.detail > 0) letzterKlick = { t: Date.now(), x: e.clientX, y: e.clientY };
  }, true);
}

// ---------- Wiedergabe ----------
/** Was die Abspielleiste zu dem zeigt, das läuft (spieler.tsx). */
export interface Stueck {
  titel: string;
  /** Zweite Zeile: Interpret und Album. */
  unter?: string;
  bild?: () => VNode | null;
  /** Wohin ein Klick führt; fehlt es, ist die Angabe kein Knopf. */
  oeffnen?: () => void;
  tipp?: string;
}
/** Ein Titel aus einem Ordner oder aus „Entdecken“: er spielt auf jeder Seite weiter, die Leiste unten steuert ihn. */
export interface Laufend {
  stueck: () => Stueck;
  stand: () => { laeuft: boolean; laedt?: boolean; at: number; dauer?: number } | null;
  umschalten(): void;
  pause(): void;
  springe(sec: number): void;
  zu(): void;
  /** Ob das sein <audio> ist. */
  ist(m: unknown): boolean;
}
export const laufend = signal<Laufend | null>(null);

/** Was sonst noch spielt (Ansagen, Proben in Dialogen): geht beim Wechsel des Reiters und auf einer neuen Unterseite aus. */
const spielt = new Set<HTMLMediaElement>();
if (typeof HTMLMediaElement !== 'undefined') {
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    spielt.add(this);
    // Zwei Töne auf einmal gibt es nicht: was in der Leiste läuft, macht Pause.
    const l = laufend.peek();
    if (l && !l.ist(this)) l.pause();
    return play.call(this);
  };
}
/** Der Spieler für „Anhören“ (fachdialoge.tsx), in der Desktop-App kein <audio>; `freigeben`: auch die Datei loslassen. */
let spieler: ((freigeben: boolean) => void) | null = null;
export function setzeSpieler(f: typeof spieler) { spieler = f; }
/** Hält an, was keinen Knopf in der Abspielleiste hat; `freigeben`: auch den Titel von der SD-Karte. */
export function wiedergabeAnhalten(freigeben = false) {
  spieler?.(freigeben);
  for (const m of spielt) {
    if (laufend.peek()?.ist(m)) continue;
    if (!m.paused) m.pause();
    spielt.delete(m);
  }
}
{
  let vorher = tab.peek();
  effect(() => { const t = tab.value; if (t !== vorher) { vorher = t; wiedergabeAnhalten(); } });
}

// ---------- Adressen der Ebenen ----------
/** Was in mitAdresse() als nächste Ebene aufgeht, bekommt diese Adresse (sie ging über eine Adresse auf). */
let kommendeAdresse: string | null = null;
function mitAdresse<T>(adresse: string, f: () => T): T {
  const alt = kommendeAdresse;
  kommendeAdresse = adresse;
  try { return f(); } finally { kommendeAdresse = alt; }
}
/** Die Adresse der neuen Ebene: angegeben, über mitAdresse(), sonst nach ihrem Kennzeichen oder Titel. */
function adresseFuer(art?: EbenenArt, tag?: string, titel?: string): string | undefined {
  const a = art?.adresse ?? kommendeAdresse ?? (tag ? TAG_ADRESSE[tag] : undefined) ?? (titel ? TITEL_ADRESSE[titel] : undefined);
  kommendeAdresse = null;
  return a;
}
/** Unterseiten, die ihre Adresse nicht selbst nennen: nach ihrem Kennzeichen (push(…, tag)). */
const TAG_ADRESSE: Record<string, string> = {
  einstellungen: '#/einstellungen', hilfe: '#/hilfe', ansagen: '#/werkstatt/ansagen', 'box-logbuch': '#/werkstatt/logbuch',
  boxeinstellen: '#/werkstatt/einstellen', 'box-test': '#/werkstatt/testen', 'box-test-leser': '#/werkstatt/kartenleser',
  'box-test-teile': '#/werkstatt/teile', firmware: '#/werkstatt/firmware', loetplan: '#/werkstatt/loetplan',
  spezialkarten: '#/werkstatt/spezialkarten', karten: '#/werkstatt/viele', tasten: '#/werkstatt/beschriften', sichern: '#/werkstatt/sichern',
};
/** … oder nach ihrem Titel. */
const TITEL_ADRESSE: Record<string, string> = {
  'Tastenzettel': '#/werkstatt/bedienkarte', 'Tasten-Sticker': '#/werkstatt/tastensticker', 'Computer findet die Box am USB-Kabel nicht': '#/werkstatt/usb',
};

/** Meldet in Dialog und Page, was Escape und Zurück tun; `fest`: lässt sich gerade nicht schließen. */
export function useSchliesser(zu: () => void, fest?: boolean) {
  const e = useContext(EbenenKontext);
  const s = useRef<Schliesser>({ zu, fest });
  s.current.zu = zu;
  s.current.fest = fest;
  useLayoutEffect(() => {
    if (!e) return;
    e.schliesser.push(s.current);
    return () => { e.schliesser = e.schliesser.filter((x) => x !== s.current); };
  }, [e]);
}

/**
 * In einem Dialog oder einer Unterseite, die nur mit SD-Karte geht (am Anfang der Komponente aufrufen, es ist ein Hook):
 * Ist die SD-Karte weg (gezogen, ausgeworfen, eine andere geöffnet), geht die Ebene zu und es kommt
 * „SD-Karte nicht mehr da.“. Liefert, ob die SD-Karte jetzt bereit ist; bei false nichts mehr von card.value lesen.
 */
export function brauchtKarte(): boolean {
  const e = useContext(EbenenKontext);
  if (e) { e.karte = true; e.vol ??= offeneKarte(); e.key ??= openCardKey(); }
  const c = card.value;
  return !!c && c.status === 'ready' && (e?.key ? isCard(c, e.key) : !e?.vol || c.volume.id === e.vol);
}

export const dialoge = signal<OffenerDialog[]>([]);
/** Öffnet einen Dialog. `inhalt` bekommt `zu(wert)`; das Versprechen liefert den Wert (undefined bei Abbrechen). */
export function dialog<T = any>(inhalt: (zu: (wert?: T) => void) => VNode, art?: EbenenArt): Promise<T | undefined> {
  return new Promise((fertig) => {
    const id = ++ebenenId;
    const zu = (wert?: T) => {
      if (!dialoge.peek().some((d) => d.id === id)) return;
      ebeneGeschlossen();
      dialoge.value = dialoge.peek().filter((d) => d.id !== id);
      fertig(wert);
    };
    ebeneGeoeffnet();
    dialoge.value = [...dialoge.peek(), { art: 'dialog', id, inhalt: () => inhalt(zu), zu, fertig, karte: art?.karte, vol: offeneKarte(), key: openCardKey(), schliesser: [], adresse: adresseFuer(art) }];
  });
}

export interface FrageArgs {
  titel: string;
  text?: ComponentChildren;
  ja: string;
  /** suggested = lila Knopf, destructive = roter Knopf (dann steht der Fokus auf „Abbrechen“) */
  art?: 'suggested' | 'destructive' | 'default';
  nein?: string;
  /** Felder unter dem Text (wie set_extra_child) */
  extra?: () => ComponentChildren;
}
/** Ja/Nein-Frage wie Adw.AlertDialog. true = ja. */
export function frage(a: FrageArgs, art?: EbenenArt): Promise<boolean> {
  return dialog<boolean>((zu) => <FrageDialog a={a} zu={zu} />, art).then((r) => r === true);
}
/** X, Escape und „Abbrechen“ in einem Dialog mit Eingaben: fragt erst, wenn sonst etwas verloren ginge. */
export async function verwerfenFrage(geaendert: boolean, zu: () => void) {
  if (!geaendert || await frage({ titel: 'Änderungen verwerfen?', text: 'Noch nichts davon ist gespeichert.', ja: 'Verwerfen', nein: 'Weiter bearbeiten', art: 'destructive' })) zu();
}
/** Neu laden oder Seite schließen, solange `geaendert()` etwas Ungespeichertes meldet: der Browser fragt nach. */
export function useNeuladenFrage(geaendert: () => boolean) {
  const f = useRef(geaendert);
  f.current = geaendert;
  useLayoutEffect(() => {
    const vorher = (e: BeforeUnloadEvent) => { if (f.current()) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', vorher);
    return () => window.removeEventListener('beforeunload', vorher);
  }, []);
}
// Die Form der Frage liegt in ui.tsx; hier nur der Verweis, damit fenster.tsx keine Bauteile kennt.
let FrageDialog: (p: { a: FrageArgs; zu: (w?: boolean) => void }) => VNode = () => null as any;
export function setzeFrageDialog(f: typeof FrageDialog) { FrageDialog = f; }

export const seiten = signal<Unterseite[]>([]);
/** Die Seite, die gerade zu sehen ist: ein Reiter oder eine Unterseite. */
const woBinIch = () => { const s = seiten.peek().at(-1); return s ? `s${s.id}` : tab.peek(); };
// Andere Seite: Meldungen der alten schließen (wie meldungenAufraeumen in main.ts der Linux-App). Fehler und „Rückgängig“
// bleiben, um die Cover-Meldung kümmert sich regal.tsx; eine ganz frische gehört zum Wechsel selbst („… gespeichert“, dann zurück) und geht mit.
/** Bleibt ein Fehler beim Wechsel stehen? In Windows nur mit Knopf oder ganz frisch, sonst läge er über einer Seite, mit der er nichts zu tun hat. */
const bleibt = (t: Toast) => !!t.fehler && (__DESK__ !== 'win' || !!t.knopf || Date.now() - (t.seit ?? 0) < 1500);
effect(() => {
  tab.value; seiten.value;
  const hier = woBinIch(), alt = toasts.peek();
  const neu = alt.flatMap((t) => (t.seite === hier || bleibt(t) || t.art === 'cover' || /rückgängig|zurücknehmen/i.test(t.knopf?.label ?? '') ? [t] : Date.now() - (t.seit ?? 0) < 700 ? [{ ...t, seite: hier }] : []));
  if (neu.length !== alt.length || neu.some((t, i) => t !== alt[i])) toasts.value = neu;
});
// Ein Dialog geht auf: gelesene Meldungen ohne Knopf schließen, sonst lägen sie noch Sekunden über seinem Inhalt (Bewertung
// Web 3, Rest 2). Was bleibt, stellt useMeldungenUeberFuss (app.tsx) über seine Knopfzeile.
{
  let vorher = 0;
  effect(() => {
    const n = dialoge.value.length, mehr = n > vorher;
    vorher = n;
    if (!mehr) return;
    const alt = toasts.peek(), neu = alt.filter((t) => bleibt(t) || t.knopf || t.art === 'cover' || Date.now() - (t.seit ?? 0) < 700);
    if (neu.length !== alt.length) toasts.value = neu;
  });
}
/** Legt eine Unterseite über das Fenster (mit Zurück-Knopf). `inhalt` ist eine Komponente ohne Kopfleiste
 *  oder mit eigener Page (ui.tsx). Ist die oberste Seite schon diese (gleicher Titel und gleiches `tag`, z. B.
 *  Strg+Komma auf den Einstellungen), kommt keine zweite dazu. */
export function push(titel: string, inhalt: () => VNode, tag?: string, art?: EbenenArt) {
  const oben = seiten.peek().at(-1);
  // Nur mit Kennzeichen: die Hilfe legt Seiten mit demselben Titel (Thema, dann Abschnitt) bewusst übereinander.
  if (oben && tag && oben.titel === titel && oben.tag === tag) { kommendeAdresse = null; return; }
  ebeneGeoeffnet();
  wiedergabeAnhalten();
  seiten.value = [...seiten.peek(), { art: 'seite', id: ++ebenenId, titel, inhalt, tag, karte: art?.karte, vol: offeneKarte(), key: openCardKey(), schliesser: [], adresse: adresseFuer(art, tag, titel) }];
}
export function pop() { ebeneGeschlossen(); seiten.value = seiten.peek().slice(0, -1); }
export function popZu(tag?: string) {
  if (!tag) { seiten.value = []; return; }
  const i = seiten.peek().findIndex((s) => s.tag === tag);
  seiten.value = i < 0 ? [] : seiten.peek().slice(0, i + 1);
}
/**
 * Alle Unterseiten zu, jede über ihren eigenen Zurück-Knopf: steht dort Ungespeichertes, fragt sie wie sonst auch.
 * false: eine ist geblieben („Weiter bearbeiten“, etwas läuft noch).
 */
export async function seitenZu(): Promise<boolean> {
  const warte = (ms = 0) => new Promise<void>((r) => setTimeout(r, ms));
  // Eine Seite mit Schritten geht mit jedem Mal einen zurück; keine hat mehr als ein paar.
  for (let n = 0; seiten.peek().length && n < 30; n++) {
    const vorher = dialoge.peek().length;
    if (!obersteZu()) return false;
    if (dialoge.peek().length > vorher) {
      const da = seiten.peek().length;
      while (dialoge.peek().length > vorher) await warte(50);
      await warte();
      if (seiten.peek().length >= da) return false;
    }
  }
  return !seiten.peek().length;
}
/** Alle Dialoge zu (z. B. „Hilfe“ aus einem Dialog), jeder liefert undefined. */
export function alleDialogeZu() { for (const d of [...dialoge.peek()].reverse()) d.zu(); }
/** Schließt genau diese Ebene (Fehlergrenze in app.tsx). */
export function ebeneZu(e: Ebene) {
  if (e.art === 'dialog') e.zu();
  else seiten.value = seiten.peek().filter((s) => s.id !== e.id);
}

// ---------- Regal und Fach ----------
export const offenesFach = signal<number | null>(null);
export const seitenleiste = signal<'zutun' | 'fach'>('zutun');
/** Seitenleiste offen (Fach oder „Noch zu tun“). Breit ist „Noch zu tun“ auch ohne sie zu sehen. */
export const leisteOffen = signal(false);
/** Wo der Fokus vor dem Fach war: dorthin geht er beim Schließen zurück. */
let fokusVorFach: HTMLElement | null = null;
/** Dieser Ordner wurde aus „Noch zu tun“ geöffnet: von ihm geht es dorthin zurück. */
export const ausListe = signal<number | null>(null);
export function zeigeFach(nr: number) {
  if (ausListe.peek() !== nr) ausListe.value = null;
  const vorher = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  if (vorher && !vorher.closest?.('.split-sidebar')) fokusVorFach = vorher;
  if (offenesFach.peek() !== nr) ebeneGeoeffnet();
  offenesFach.value = nr;
  seitenleiste.value = 'fach';
  leisteOffen.value = true;
  fokusInsFach();
}
export function fachZu() {
  const imFach = typeof document !== 'undefined' && !!(document.activeElement as HTMLElement | null)?.closest?.('.split-sidebar');
  offenesFach.value = ausListe.value = null;
  seitenleiste.value = 'zutun';
  leisteOffen.value = false;
  if (imFach && fokusVorFach?.isConnected) fokusVorFach.focus();
  fokusVorFach = null;
}
/**
 * Wächter für das Fach (fach.tsx setzt ihn): steht dort noch etwas Ungespeichertes, fragt er erst und ruft danach
 * `weiter`; liefert dann true. Escape und Zurück im Browser gehen über ihn.
 */
let fachWaechter: ((weiter: () => void) => boolean) | null = null;
export function setzeFachWaechter(w: typeof fachWaechter) { fachWaechter = w; }
/** Tasten des offenen Ordners (Entf, Strg+A, Strg+S, Esc bei gewählten Titeln): fach.tsx setzt sie. true: erledigt. */
let fachTasten: ((e: KeyboardEvent) => boolean) | null = null;
export function setzeFachTasten(f: typeof fachTasten) { fachTasten = f; }
/** Nur, wenn der Ordner zu sehen ist und nichts darüber liegt. */
export function fachTaste(e: KeyboardEvent): boolean {
  return tab.peek() === 'box' && offenesFach.peek() !== null && !seiten.peek().length && !dialoge.peek().length && !!fachTasten?.(e);
}
/** Something unsaved in the open folder: ask first, then `weiter` (true); else false and nothing happens. */
export function fachFragtErst(weiter: () => void): boolean { return offenesFach.peek() !== null && !!fachWaechter?.(weiter); }
/**
 * „Neu laden“ (neue Version, ein Teil ließ sich nicht laden): erst das aktive Feld verlassen, damit ein halb getippter
 * Name gespeichert wird, und den Fach-Wächter fragen, dann neu laden. `laden`: was neu lädt (das
 * Banner der neuen Version gibt erst dem Worker Bescheid).
 */
let vorNeuladen: (() => Promise<void>) | null = null;
/** fach.tsx meldet hier, was vor dem Neuladen geschehen muss (Getipptes speichern, bei ungespeicherter Reihenfolge fragen). */
export function setzeVorNeuladen(f: typeof vorNeuladen) { vorNeuladen = f; }
export function neuLaden(laden: () => void = () => location.reload()) {
  if (vorNeuladen) { void vorNeuladen().then(laden, laden); return; }
  const a = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
  if (a && a !== document.body) a.blur();
  // Das Speichern beim Verlassen des Feldes läuft an; kurz danach weiter.
  setTimeout(() => { if (offenesFach.peek() !== null && fachWaechter?.(laden)) return; laden(); }, 250);
}
/** Dem Ordner ist nichts mehr zu tun: zurück zur Liste, wenn er aus ihr kam, sonst zu. */
export function fachFertig(nr: number) { const liste = ausListe.peek() === nr; if (offenesFach.peek() === nr) fachZu(); if (liste) zeigeZuTun(); }
export function zeigeZuTun() { ebeneGeoeffnet(); seitenleiste.value = 'zutun'; leisteOffen.value = true; fokusInsFach(); }
/** Das Fach bekommt den Fokus, damit Tab dort weitergeht und nicht erst durch alle übrigen Kacheln. */
function fokusInsFach() {
  if (typeof requestAnimationFrame === 'undefined') return;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const a = document.querySelector<HTMLElement>('.split-sidebar');
    if (!a || a.contains(document.activeElement)) return;
    if (!a.hasAttribute('tabindex')) a.setAttribute('tabindex', '-1');
    a.focus({ preventScroll: true });
  }));
}

/** „Sticker drucken“ mit genau diesen Ordnern (oder weiteren Karten) auf dem Blatt, offen beim Teil „Sticker“. */
export function stickerFuer(ordner: number | readonly number[], karten: readonly string[] = []) {
  selection.value = new Set(typeof ordner === 'number' ? [ordner] : ordner);
  extraSelection.value = new Set(karten);
  asked.card = catalog.peek()?.id;
  popZu();
  stickerTeil.value = 'sticker';
  tab.value = 'sticker';
  // Own pictures stay off the sheet: only what was asked for, also those of the last visit. Loaded with the sticker page.
  void Promise.all([import('../../../src/features/stickers/looseStore'), import('../../../src/features/stickers/content')]).then(async ([l, c]) => {
    await l.restoreLooseStickers();
    c.setLooseSelected(false);
  }).catch(() => undefined);
}

/** Etwas auf die Karte schreiben; ein Fehler kommt als Meldung. */
export async function schreibe(f: () => Promise<any>): Promise<boolean> {
  try { await f(); return true; } catch (e) { console.error(e); meldeFehler(`Hat nicht geklappt: ${fehlerText(e)}`); return false; }
}

/** Die erfundene Box aus „Beispiel ansehen“ ist offen (beispiel.ts). */
export const beispielOffen = computed(() => !!card.value?.volume.example);
/** Zurück zum Start: neu laden, damit nichts aus dem Beispiel bleibt. */
export function beispielZu() {
  neuLaden(() => {
    beispielGeht = true;
    const laden = () => { history.replaceState(null, '', basis()); location.reload(); };
    if (!imVerlauf) { laden(); return; }
    // Erst zurück zum ersten Schritt: danach verlässt die Zurück-Taste die Seite wie vor dem Beispiel.
    eigeneSchritte++;
    const uhr = setTimeout(laden, 500);
    window.addEventListener('popstate', () => { clearTimeout(uhr); laden(); }, { once: true });
    history.go(-imVerlauf);
  });
}
/** Das Beispiel schließt gerade: der Verlauf bleibt, wie er ist, bis die Seite neu lädt. */
let beispielGeht = false;

/** Die App schließt die SD-Karte selbst (Andere SD-Karte, Foto-Modi): bis dahin keine Meldung „SD-Karte nicht mehr da.“ (regal.tsx). */
export const vonHand = { bis: 0 };
export const schliesseVonHand = () => { vonHand.bis = Date.now() + 1500; };

/** SD-Karte wählen (im Browser: Ordner der Karte; mit starten.sh und offener Karte: die Liste der Laufwerke auf der Startseite). */
export async function oeffnen() {
  const p = platform.value;
  if (!p) return;
  if (fachFragtErst(() => void oeffnen())) return;
  // Aus dem Beispiel: erst wählen, dann neu laden, damit nichts daraus bleibt. Der Browser merkt sich die SD-Karte, die
  // App öffnet sie beim Start. Wo er sich keinen Ordner merken kann, geht es zurück zum Start.
  if (beispielOffen.peek()) {
    if (p.capabilities.sd && !(await p.volumes.pick().catch((e) => { if (e?.name !== 'AbortError') meldeFehler(fehlerText(e)); return null; }))) return;
    beispielZu();
    return;
  }
  // Firefox, Safari: kein Ordnerzugriff, die Karte wird eingelesen (Paket-Weg).
  if (!p.capabilities.sd && p.cardSnapshot) { chooseCardFolder('card'); return; }
  // Handy-Browser: weder Ordnerzugriff noch Einlesen.
  if (!p.capabilities.sd) { meldung(p.handheld ? 'SD-Karte im Handy-Browser nicht möglich. Nur am Computer.' : 'Dieser Browser kann keine SD-Karte lesen. Geht mit Firefox, Chrome, Edge oder Safari.', undefined, 8); return; }
  // Desktop-App: stecken noch andere Karten, erst unter ihnen wählen (dort geht auch ein Ordner).
  if (__DESK__ && p.capabilities.sdAutoDetect && volumes.peek().some((v) => v.id !== card.peek()?.volume.id)) {
    const m = await nachladen(() => import('./desktop'));
    if (!m) return;
    const w = await m.laufwerkWaehlen();
    if (!w) return;
    if (w !== 'ordner') { await openVolume(w); return; }
  }
  if (!__DESK__ && p.capabilities.sdAutoDetect && card.peek()) { schliesseVonHand(); await chooseOtherCard(); return; }
  const v = await p.volumes.pick().catch((e) => { if (e?.name !== 'AbortError') meldeFehler(fehlerText(e)); return null; });
  if (v) await openVolume(v);
}
export const karteBereit = computed(() => card.value?.status === 'ready');

// SD-Karte weg (gezogen, ausgeworfen, eine andere geöffnet): was sie braucht, geht zu, mit einer Meldung.
// Ein Dialog, der gerade nicht zu gehen darf (fest, z. B. eine laufende Übertragung), bleibt und zeigt es selbst.
// Ist sie weg, während etwas offen ist, das nicht zugeht (Einstellungen, Hilfe), steht die Meldung trotzdem da; ohne
// offene Ebene meldet regal.tsx. Ist sie wieder bereit, geht die Meldung.
const WEG = STATE_GONE;
/** „SD-Karte nicht mehr da.“, for a message that says what did not happen because of it. */
export const KARTE_WEG = WEG;
/** Die App wirft gerade aus: das Laufwerk verschwindet, bevor das System „fertig“ sagt. Bis dahin keine Meldung WEG. */
export const auswurf = { laeuft: false };
/** Die SD-Karte steckt noch, der Browser lässt nur nicht mehr an sie heran. */
export const ZUGRIFF_WEG = 'Der Browser erlaubt den Zugriff auf die SD-Karte nicht mehr.';
/** Ohne starten.sh kommt die Seite nicht an die SD-Karte, auch wenn sie steckt (helper.ts). */
const STARTEN_WEG = 'starten.sh läuft nicht mehr.';
export const wegSatz = () => (cardTrouble.peek() === 'server' ? STARTEN_WEG : needsPermission.peek() && platform.peek()?.volumes.requestPermission ? ZUGRIFF_WEG : WEG);
const sagtWeg = (t: { text: string }) => t.text.startsWith(WEG) || t.text === ZUGRIFF_WEG || t.text === STARTEN_WEG;
{
  let warBereit: string | null = null;
  effect(() => {
    const c = card.value;
    const jetzt = c && c.status !== 'error' ? c.volume.id : null;
    // Eine andere Karte im selben Leser hat denselben Platz (vol), aber eine andere Kennung.
    const andere = (e: Ebene) => !!e.key?.volumeId && c?.status === 'ready' && !isCard(c, e.key) && !readingAgain(c, e.key);
    const weg = (e: Ebene) => !!e.karte && !!e.vol && (e.vol !== jetzt || andere(e)) && !e.schliesser.some((s) => s.fest);
    const d = dialoge.peek(), s = seiten.peek();
    let zu = 0;
    const offen = d.length + s.length;
    for (const e of d.filter(weg)) { e.zu(); zu++; }
    if (s.some(weg)) { zu += s.filter(weg).length; seiten.value = s.filter((e) => !weg(e)); }
    if (!c && offenesFach.peek() !== null) { fachZu(); zu++; }
    const verloren = !c && !!warBereit && offen > 0;
    // A message that says so already (e.g. „SD-Karte nicht mehr da. Nicht gespeichert.“) is enough.
    const schonGesagt = () => toasts.peek().some(sagtWeg);
    if (auswurf.laeuft) { /* app.tsx meldet es */ }
    else if (zu) { if (!schonGesagt()) meldung(wegSatz()); }
    // Auswerfen meldet sich gleich danach selbst: nicht doppelt.
    else if (verloren) setTimeout(() => { if (!card.peek() && !schonGesagt() && !toasts.peek().some((t) => /ausgeworfen|Auswerfen/.test(t.text))) meldung(wegSatz()); }, 0);
    if (c?.status === 'ready') {
      if (schonGesagt()) toasts.value = toasts.peek().filter((t) => !sagtWeg(t));
      warBereit = c.volume.id;
    } else if (!c) warBereit = null;
  });
}

// ---------- Nachladen ----------
/** Ein Teil der App lädt gerade (nach 300 ms zeigt app.tsx eine Leiste oben). */
export const laedt = signal(false);
/** Was gerade lädt, nach seinem Ladeaufruf: ein zweiter Klick lädt und öffnet es nicht noch einmal. */
const imFlug = new Map<string, Promise<unknown>>();
/** Ladet gerade etwas, das gleich eine Ebene öffnet: der Abgleich mit dem Verlauf wartet darauf. */
let warten = 0;
let ladeUhr: ReturnType<typeof setTimeout> | undefined;
function ladeZeichen() {
  clearTimeout(ladeUhr);
  if (imFlug.size) ladeUhr = setTimeout(() => (laedt.value = imFlug.size > 0), 300);
  else laedt.value = false;
}

/**
 * Lädt einen Teil noch einmal, wenn es beim ersten Mal nicht ging: Der Browser merkt sich ein gescheitertes Nachladen und
 * fragt dieselbe Adresse nie wieder an. Die Adresse steht in der Fehlermeldung des Browsers.
 */
async function nochEinmal<T>(laden: () => Promise<T>, e: unknown): Promise<T> {
  const url = /(https?:\/\/[^\s'"]+?\.js)\b/.exec(String((e as any)?.message ?? ''))?.[1];
  if (!url) return laden();
  return (await import(/* @vite-ignore */ `${url}?n=${Date.now()}`)) as T;
}

/** Ein Teil ließ sich nicht laden: vielleicht liegt eine neue Version auf dem Server. Dann kommt gleich ihr Hinweis. */
function neueVersionSuchen() {
  try { void navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => undefined); } catch { /* ohne Service Worker */ }
}

/**
 * Lädt einen Teil der App, mit einem zweiten Versuch (für app.tsx und nachladen()). Wirft, wenn beide scheitern.
 */
export async function ladeTeil<T>(laden: () => Promise<T>): Promise<T> {
  try { return await laden(); } catch (e) {
    console.error(e);
    try { return await nochEinmal(laden, e); } catch (e2) { neueVersionSuchen(); throw e2; }
  }
}

/**
 * Lädt einen Teil der App erst, wenn er gebraucht wird (`() => import('./hilfe')`). Scheitert das (kein Netz,
 * inzwischen eine neue Version auf dem Server), kommt eine Meldung mit „Neu laden“ statt einer englischen
 * Fehlermeldung oder nichts. Liefert null, wenn es nicht geklappt hat, und für einen zweiten Aufruf desselben Teils,
 * solange der erste noch lädt (der öffnet dann, was er öffnen soll).
 */
export async function nachladen<T>(laden: () => Promise<T>): Promise<T | null> {
  const key = String(laden);
  if (imFlug.has(key)) return null;
  const p = ladeTeil(laden);
  imFlug.set(key, p);
  warten++;
  ladeZeichen();
  try { return await p; } catch {
    meldeFehler(ohneNetz() ? 'Keine Verbindung zum Internet. Ein Teil der App ließ sich nicht laden.' : 'Ein Teil der App ließ sich nicht laden.', { label: 'Neu laden', tun: () => neuLaden() });
    return null;
  } finally {
    imFlug.delete(key);
    ladeZeichen();
    // Erst nachdem der Aufrufer geöffnet hat (er hängt sein then() an dieses Versprechen).
    setTimeout(() => { warten = Math.max(0, warten - 1); planeAbgleich(); }, 0);
  }
}
/** Hilfe, Karte einrichten, Einstellungen erst bei Bedarf laden: andere Dateien rufen diese statt des Imports. */
export const zeigeHilfe = (thema?: string) => void nachladen(() => import('./hilfe')).then((m) => m && mitAdresse(thema ? `#/hilfe/${thema}` : '#/hilfe', () => m.hilfeSeite(thema)));
export const zeigeKarteEinrichten = (nr?: number) => void nachladen(() => import('./karte')).then((m) => m && mitAdresse(nr ? `#/karte/${nr2(nr)}` : '#/karte', () => m.karteEinrichten(nr)));
export const zeigeEinstellungen = () => void nachladen(() => import('./einstellungen')).then((m) => m?.einstellungen());
/** Ein Link der Hilfe oder eine Adresse (#/sticker, #/hilfe/paket, #/ordner/05, #/werkstatt/loetplan). */
export const folgeLink = (href: string) => void nachladen(() => import('./hilfe')).then((m) => m && mitAdresse(href, () => m.hilfeLink(href)));

/** Ein Werkzeug der Werkstatt: sein Teil der App und was darin es öffnet; `karte`: geht nur mit offener SD-Karte. */
interface Werkzeug { modul: () => Promise<any>; oeffne: (m: any) => unknown; karte?: boolean }
const W = (modul: () => Promise<any>, oeffne: (m: any) => unknown, karte = false): Werkzeug => ({ modul, oeffne, karte });
/**
 * Die Werkzeuge der Werkstatt nach dem Namen in ihrer Adresse (#/werkstatt/<name>, wie hilfeLink() in
 * hilfe.tsx). Jedes lädt erst, wenn es aufgeht: so lädt weder der Reiter Werkstatt noch eine Adresse alle auf einmal.
 */
const WERKZEUGE: Record<string, Werkzeug> = {
  ansagen: W(() => import('./ansagen'), (m) => m.systemAnsagen()),
  einstellen: W(() => import('./boxeinstellen'), (m) => m.boxEinstellen()),
  spezialkarten: W(() => import('./spezialkarten'), (m) => m.spezialkarten()),
  beschriften: W(() => import('./werkstatt'), (m) => m.tastenBeschriften()),
  bedienkarte: W(() => import('./zettel'), (m) => m.tastenzettel()),
  tastensticker: W(() => import('./zettel'), (m) => m.tastenSticker()),
  loetplan: W(() => import('./loetplan'), (m) => m.loetplanSeite()),
  firmware: W(() => import('./firmware'), (m) => m.firmwareAufspielen()),
  testen: W(() => import('./boxpruefen'), (m) => m.boxTesten()),
  kartenleser: W(() => import('./leser'), (m) => m.kartenleser()),
  teile: W(() => import('./teile'), (m) => m.teileTesten()),
  tasten: W(() => import('./teile'), (m) => m.teileTesten()),
  logbuch: W(() => import('./bastler'), (m) => m.logbuch()),
  usb: W(() => import('./usbhilfe'), (m) => m.usbHilfe()),
  pruefen: W(() => import('./gesundheit'), (m) => m.gesundheit(), true),
  sichern: W(() => import('./werkstatt'), (m) => m.sichernUndUmziehen()),
  'karte-sichern': W(() => import('./aufbauen'), (m) => m.karteAufbauen('backup'), true),
  'neu-aufbauen': W(() => import('./aufbauen'), (m) => m.karteAufbauen('rebuild'), true),
  umziehen: W(() => import('./aufbauen'), (m) => m.karteAufbauen('move'), true),
  zurueckspielen: W(() => import('./aufbauen'), (m) => m.karteAufbauen('restore')),
  kopieren: W(() => import('./kopieren'), (m) => m.kopieren(), true),
  paket: W(() => import('./paket'), (m) => m.paketAufKarte()),
  viele: W(() => import('./karte'), (m) => m.vieleKarten()),
  'karte-lesen': W(() => import('./karte'), (m) => m.karteAmLeser()),
  inhaltsliste: W(() => import('./inhaltsliste'), (m) => m.inhaltsliste(), true),
  drucker: W(() => import('./druck'), (m) => m.druckerEinrichten()),
};
/** Gibt es ein Werkzeug mit diesem Namen (#/werkstatt/<name>)? */
export const istWerkzeug = (name?: string): name is string => !!name && Object.hasOwn(WERKZEUGE, name);
/**
 * Öffnet ein Werkzeug der Werkstatt über seinen Namen (Werkstatt, Hilfe, Adresse); seine Unterseite oder sein Dialog
 * bekommt die Adresse #/werkstatt/<name>. `ausAdresse`: über eine Adresse geöffnet (Start, Lesezeichen, Vor im
 * Browser): erst der Reiter Werkstatt, damit Zurück dort landet, und braucht es die SD-Karte,
 * wird gewartet, bis sie gelesen ist.
 */
export function zeigeWerkzeug(name: string, ausAdresse = false) {
  if (!istWerkzeug(name)) return;
  const w = WERKZEUGE[name];
  const auf = () => void nachladen(w.modul).then((m) => m && mitAdresse(`#/werkstatt/${name}`, () => w.oeffne(m)));
  if (!ausAdresse) { auf(); return; }
  popZu();
  tab.value = 'werkstatt';
  if (w.karte) wennKarte(auf); else auf();
}

// ---------- Tastenkürzel, die eine Seite selbst belegt ----------
/** Strg+P: der eigene Druck einer Seite (Sticker drucken) statt des Browsers. Liefert die Abmeldung. */
const druckAktionen: (() => void)[] = [];
export function beiDrucken(f: () => void): () => void {
  druckAktionen.push(f);
  return () => { const i = druckAktionen.lastIndexOf(f); if (i >= 0) druckAktionen.splice(i, 1); };
}
export const druckAktion = () => druckAktionen[druckAktionen.length - 1];

// ---------- Oberste Ebene schließen (Escape, Zurück) ----------
/** Offene Menüs (Menu und KontextMenue in ui.tsx) mit dem, was sie schließt. Auch ein Menü ist ein Schritt im Verlauf:
 *  Zurück schließt erst das Menü, sonst verließe es die App. */
const menues = signal<readonly (() => void)[]>([]);
/** Ein Menü ist aufgegangen. Liefert die Abmeldung. */
export function menueOffen(zu: () => void): () => void {
  menues.value = [...menues.peek(), zu];
  return () => { if (menues.peek().includes(zu)) menues.value = menues.peek().filter((m) => m !== zu); };
}
/** Auswählen am Finger (Kacheln, Titel) ist auch ein Schritt: Zurück hebt erst die Auswahl auf. Es liegt unter Dialogen und Menüs. */
const auswahlen = signal<readonly (() => void)[]>([]);
export function useAuswahlSchritt(an: boolean, zu: () => void) {
  const f = useRef(zu);
  f.current = zu;
  useLayoutEffect(() => {
    if (!an) return;
    const weg = () => f.current();
    auswahlen.value = [...auswahlen.peek(), weg];
    return () => { auswahlen.value = auswahlen.peek().filter((x) => x !== weg); };
  }, [an]);
}
const fachIstEbene = () => tab.value === 'box' && leisteOffen.value;
const auswahlSchritte = () => (tab.value === 'box' ? auswahlen.value.length : 0);
/** Wie viele Schritte über „Meine Box“ das Fenster gerade steht. */
const tiefe = () => (beispielOffen.value ? 1 : 0) + (tab.value !== 'box' ? 1 : 0) + (fachIstEbene() ? 1 : 0) + auswahlSchritte() + seiten.value.length + dialoge.value.length + menues.value.length;

/**
 * Schließt die oberste Ebene: ein offenes Menü, sonst Dialog, sonst Unterseite, sonst Auswahl, sonst Fach; bei `zurueck` auch den Reiter (zurück zu „Meine Box“) und zuletzt das Beispiel.
 * false: es gab nichts zu schließen, oder die oberste Ebene lässt sich gerade nicht schließen.
 */
export function obersteZu(zurueck = false): boolean {
  const m = menues.peek().at(-1);
  if (m) { menues.value = menues.peek().slice(0, -1); m(); return true; }
  const d = dialoge.peek().at(-1);
  if (d) {
    const s = d.schliesser.at(-1);
    if (s?.fest) return false;
    (s?.zu ?? (() => d.zu()))();
    return true;
  }
  const s = seiten.peek().at(-1);
  if (s) {
    const x = s.schliesser.at(-1);
    if (x?.fest) return false;
    (x?.zu ?? pop)();
    return true;
  }
  const a = tab.peek() === 'box' ? auswahlen.peek().at(-1) : undefined;
  if (a) { a(); return true; }
  if (tab.peek() === 'box' && leisteOffen.peek()) {
    if (offenesFach.peek() === null || !fachWaechter?.(fachZu)) fachZu();
    return true;
  }
  if (zurueck && tab.peek() !== 'box') { tab.value = 'box'; return true; }
  if (zurueck && beispielOffen.peek()) { beispielZu(); return true; }
  return false;
}

// ---------- Verlauf des Browsers ----------
const ADRESSE: Record<Tab, string> = { box: '', entdecken: '#/entdecken', sticker: '#/sticker', werkstatt: '#/werkstatt' };
const basis = () => (typeof location === 'undefined' ? '' : location.pathname + location.search);
/**
 * Die Adresse jeder Ebene von unten nach oben (Reiter, Fach, Unterseiten, Dialoge, Menü), so viele wie tiefe(): Eine Ebene
 * ohne eigene Adresse hat die der Ebene darunter.
 */
function adressen(): string[] {
  const out: string[] = [];
  let jetzt = '';
  // Das Beispiel ist der unterste Schritt: am Handy führt die Zurück-Taste aus ihm zum Start, nicht von der Seite.
  if (beispielOffen.value) out.push(jetzt);
  if (tab.value !== 'box') out.push((jetzt = ADRESSE[tab.value]));
  if (fachIstEbene()) {
    const n = offenesFach.value;
    out.push((jetzt = n !== null && seitenleiste.value === 'fach' ? `#/ordner/${nr2(n)}` : jetzt));
  }
  for (let i = auswahlSchritte(); i > 0; i--) out.push(jetzt);
  for (const e of [...seiten.value, ...dialoge.value]) out.push((jetzt = e.adresse ?? jetzt));
  for (const _ of menues.value) out.push(jetzt);
  return out;
}
/** Die Adresse der obersten Ebene (ohne Seite und Suche). */
const obenAdresse = () => adressen().at(-1) ?? '';
/** Wie viele eigene Schritte im Verlauf über dem ersten stehen (history.state.bs). */
let imVerlauf = 0;
/** Ein history.go() von hier läuft: sein popstate ist kein Zurück des Nutzers. */
let eigeneSchritte = 0;
let eigeneUhr: ReturnType<typeof setTimeout> | undefined;
let geplant = false;
const stufe = (s: any) => (typeof s?.bs === 'number' ? s.bs : 0);

function abgleich() {
  geplant = false;
  if (beispielGeht) return;
  // Solange eine Ebene noch lädt oder auf die SD-Karte wartet: erst danach (sonst ginge der Verlauf schon zurück).
  if (eigeneSchritte > 0 || warten > 0) return;
  const liste = adressen();
  const soll = liste.length;
  const url = basis() + (liste.at(-1) ?? '');
  if (soll > imVerlauf) {
    for (let i = imVerlauf + 1; i <= soll; i++) history.pushState({ bs: i }, '', basis() + liste[i - 1]);
    imVerlauf = soll;
  } else if (soll < imVerlauf) {
    eigeneSchritte++;
    // Kommt das popstate nicht (Verlauf anders als gedacht), nicht für immer warten.
    clearTimeout(eigeneUhr);
    eigeneUhr = setTimeout(() => { eigeneSchritte = 0; imVerlauf = stufe(history.state); planeAbgleich(); }, 1000);
    history.go(soll - imVerlauf);
  } else if (location.pathname + location.search + location.hash !== url) {
    history.replaceState({ ...(history.state ?? {}), bs: imVerlauf }, '', url);
  }
}
function planeAbgleich() {
  if (geplant || typeof history === 'undefined') return;
  geplant = true;
  // Nach allem, was im selben Zug passiert (ein Dialog geht zu, der nächste auf): ein Schritt statt zwei.
  setTimeout(abgleich, 0);
}

/**
 * Wie folgeAdresse(): wartet, bis die SD-Karte gelesen ist (höchstens 20 s), solange die App noch nach ihr sucht oder
 * sie liest. Ist danach keine da, passiert nichts (die Adresse brauchte sie). Der Verlauf wartet mit.
 */
function wennKarte(dann: () => void) {
  const t0 = Date.now();
  warten++;
  const fertig = () => setTimeout(() => { warten = Math.max(0, warten - 1); planeAbgleich(); }, 0);
  const warte = () => {
    const c = card.peek();
    if (c?.status === 'ready') { try { dann(); } finally { fertig(); } return; }
    if ((c?.status === 'scanning' || startingUp.peek()) && Date.now() - t0 < 20_000) { setTimeout(warte, 150); return; }
    fertig();
  };
  warte();
}

/** Gibt es dieses Fach auf der offenen SD-Karte? */
const fachDa = (nr: number): boolean => { const c = card.peek(); return !!c?.scan && buildShelf(c.scan, c.catalog ?? null).some((f) => f.number === nr); };

/** Die Adresse eines Ordners, den die offene SD-Karte nicht hat (#/ordner/99 von Hand). */
const ohneFach = (hash: string) => { const r = parseHash(hash); return r.page === 'folder' && card.peek()?.status === 'ready' && !fachDa(r.folder); };

/** Eine Adresse (Start, Lesezeichen, Link, Vor im Browser): Reiter wählen oder die Seite öffnen. */
export function folgeAdresse(hash: string, beimStart = false) {
  const r = parseHash(hash);
  switch (r.page) {
    case 'box': return;
    case 'sources':
      popZu();
      tab.value = 'entdecken';
      // Ein Eintrag (#/entdecken/<id>): seine Seite.
      if (r.entry) { const id = r.entry; void nachladen(() => import('./entdecken')).then((m) => m && mitAdresse(`#/entdecken/${encodeURIComponent(id)}`, () => m.quelleOeffnen(id))); }
      return;
    case 'sticker': popZu(); tab.value = 'sticker'; return;
    case 'workshop':
      if (!r.tool || !istWerkzeug(r.tool)) { popZu(); tab.value = 'werkstatt'; return; }
      zeigeWerkzeug(r.tool, true);
      return;
    // Ein Fach, das es nicht gibt (#/ordner/99), öffnet nichts.
    case 'folder': { const nr = r.folder; wennKarte(() => { if (!fachDa(nr)) return; popZu(); tab.value = 'box'; zeigeFach(nr); }); return; }
    // Beim Start (Neu laden über „Karte einrichten“ im Fach): erst das Fach, dann der Dialog darüber.
    case 'karte': if (r.folder) { const nr = r.folder; wennKarte(() => { if (beimStart && fachDa(nr)) { popZu(); tab.value = 'box'; zeigeFach(nr); } folgeLink(hash); }); return; } break;
    case 'settings': zeigeEinstellungen(); return;
    case 'help': zeigeHilfe(r.topic); return;
    // „Titel hinzufügen“ öffnet entdecken.tsx selbst, wenn die Logik dorthin springt (navigate); beim Start hier,
    // sobald die SD-Karte gelesen ist (sonst käme „Keine SD-Karte geöffnet.“, obwohl sie gerade gelesen wird).
    case 'add': case 'musik': if (!beimStart) return; wennKarte(() => folgeLink(hash)); return;
  }
  folgeLink(hash);
}

let verlaufLaeuft = false;
/** Verlauf einschalten (einmal, von App). Ab jetzt ist jede Ebene ein Schritt im Verlauf des Browsers. */
export function starteVerlauf() {
  if (verlaufLaeuft || typeof window === 'undefined') return;
  verlaufLaeuft = true;
  const start = location.hash;
  imVerlauf = stufe(history.state);
  // Neu geladen (der Schritt ist einer von uns): die Adresse bleibt, die Ebene geht wieder auf.
  // Sonst (Lesezeichen, Link) bekommt der erste Schritt die Adresse von „Meine Box“: Zurück öffnete sonst die alte wieder.
  if (typeof history.state?.bs !== 'number') history.replaceState({ ...(history.state ?? {}), bs: imVerlauf }, '', basis());
  folgeAdresse(start, true);
  effect(() => { adressen(); tab.value; planeAbgleich(); });
  window.addEventListener('popstate', (e) => {
    // Von Hand eingetippt, und den Ordner gibt es nicht: der offene bleibt, hashchange setzt die Adresse zurück.
    if (typeof e.state?.bs !== 'number' && ohneFach(location.hash)) return;
    const neu = stufe(e.state);
    if (eigeneSchritte > 0) { eigeneSchritte--; clearTimeout(eigeneUhr); imVerlauf = neu; planeAbgleich(); return; }
    imVerlauf = neu;
    let n = tiefe() - neu;
    // Vor im Browser: der Adresse des Schritts folgen, wenn sie eine andere ist als die oberste.
    if (n < 0) {
      if (location.hash !== obenAdresse()) folgeAdresse(location.hash, true);
      planeAbgleich();
      return;
    }
    // Zurück (auch mehrere Schritte auf einmal): die obersten Ebenen schließen. Was nicht zu geht, kommt
    // beim Abgleich wieder in den Verlauf.
    while (n-- > 0 && obersteZu(true));
    planeAbgleich();
  });
  window.addEventListener('hashchange', (e) => {
    if (beispielGeht) return;
    // Zwischen eigenen Schritten: das hat popstate schon erledigt.
    if (typeof history.state?.bs === 'number') return;
    // Neuer Schritt von einem Link oder location.hash = … (navigate() der Logik): zählen und der Adresse folgen.
    imVerlauf++;
    history.replaceState({ ...(history.state ?? {}), bs: imVerlauf }, '', location.href);
    folgeAdresse(new URL(e.newURL).hash);
    planeAbgleich();
  });
}

/** Für die Klick-Tests: die Adressen der Ebenen. */
export const ebenenAdressen = () => adressen();
