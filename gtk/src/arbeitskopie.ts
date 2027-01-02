// Die Arbeitskopie.
// Die ganze Karte liegt in ~/Musik/Dudelino/<Box>. Ohne Karte ist die Kopie offen, alles geht wie mit Karte.
// Mit Karte vergleicht Dudelino Ordner für Ordner (core/tonuino/workcopy.ts): was nur auf der Karte neu ist, holt
// die Kopie von selbst; was nur auf dem PC neu ist, kommt erst mit „Auf die SD-Karte“ hinüber; was auf beiden geändert ist oder Titel verlöre, wird je Ordner gefragt. Namen und Cover gehören zum Ordner.
// Verglichen, entschieden und geschrieben wird im Kern; hier stehen Ablauf, Speicher und Fenster.
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { signal } from '@preact/signals';
import { card, cardAmong, needCard, openVolume, plat, volumes, workOnCard } from '../../src/app/state';
import { keyOf } from '../../src/app/cardkey';
import { formatBytes } from '../../src/app/format';
import { writeGuard } from '../../src/app/writeguard';
import { CATALOG_FILE, COVERS_FILE } from '../../src/core/tonuino/sd';
import { copyEntries } from '../../src/core/tonuino/rebuild';
import { sdWords } from '../../src/core/tonuino/sdwords';
import { aufgabe } from './hintergrund';
import { dialogHaengt, dialogZu, zurKarte as gehoertZurKarte } from './kartenwechsel';
import type { Fenster } from './main';
import { carryOver, chooseCopy, compareWorkcopy, deletedUnits, firstBase, NoSpace, openInCopy, readSide, unitSigs, wholeCard, type Comparison, type WorkcopyRecord } from '../../src/core/tonuino/workcopy';

const KEY = 'dudelo-arbeitskopie';
const RUHE_MS = 250;

/** Dazu, was der Kern sich je Kopie merkt: den letzten gemeinsamen Stand, Angefangenes und Gewähltes. */
interface Eintrag extends WorkcopyRecord {
  pfad: string;
  name: string;
  stand: number;
}
interface Daten {
  an: boolean;
  kopien: Record<string, Eintrag>;
  zuletzt?: string;
}

function lade(): Daten {
  try { const d = JSON.parse(localStorage.getItem(KEY) ?? '{}'); return { an: !!d.an, kopien: d.kopien ?? {}, zuletzt: d.zuletzt }; } catch { return { an: false, kopien: {} }; }
}
function speichere(d: Daten) {
  try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { /* gilt dann nur bis zum Beenden */ }
}

export function arbeitskopieAn(): boolean { return lade().an; }
export function hauptordner(): string {
  const musik = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_MUSIC) || GLib.build_filenamev([GLib.get_home_dir(), 'Musik']);
  // Seit der Umbenennung heißt der Ordner Dudelino; eine schon vorhandene Arbeitskopie unter „Dudelo“ bleibt, wo sie ist.
  const alt = GLib.build_filenamev([musik, 'Dudelo']);
  const neu = GLib.build_filenamev([musik, 'Dudelino']);
  return GLib.file_test(alt, GLib.FileTest.IS_DIR) && !GLib.file_test(neu, GLib.FileTest.IS_DIR) ? alt : neu;
}
export function hauptordnerKurz(): string {
  const h = GLib.get_home_dir();
  const p = hauptordner();
  return p.startsWith(h + '/') ? `~/${p.slice(h.length + 1)}` : p;
}

/** Was die Arbeitskopie gerade tut, für den Balken auf „Meine Box“. */
export const kopieZustand = signal<{ text: string; knopf?: string; was?: 'karte' | 'streit' | 'kopie' } | null>(null);
let plan: { cmp: Comparison; id: string } | null = null;
let laeuft = false;
/** Während der eigenen Arbeit hat sich an der Karte etwas getan: danach noch einmal ansehen. */
let nochmal = false;
/** Die Kopie bleibt trotz Karte offen, bis ihr Hilfsordner aufgeräumt ist („Arbeitskopie öffnen“). */
let bleibKopie = false;
let f: Fenster = null;

/** Gerade wird etwas auf die offene Karte oder Kopie geschrieben. Wartende Auswahl und Downloads schreiben noch nicht. */
const schreibt = () => writeGuard.running.peek().some((k) => k !== 'selection' && k !== 'downloads');

const sicher = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'TonUINO';
const pfadGleich = (a?: string, b?: string) => !!a && !!b && a.replace(/\/+$/, '') === b.replace(/\/+$/, '');

export function istKopie(v): boolean {
  const p = v?.root?.path;
  return !!p && Object.values(lade().kopien).some((e) => pfadGleich(e.pfad, p));
}
function eintragVon(v): [string, Eintrag] | null {
  const p = v?.root?.path;
  return Object.entries(lade().kopien).find(([, e]) => pfadGleich(e.pfad, p)) ?? null;
}

/** Den Ordner der Kopie als „Karte“ öffnen: wie ein gewählter Ordner, nur ohne Dialog. */
async function volumeFuer(pfad: string) {
  GLib.mkdir_with_parents(pfad, 0o755);
  globalThis.__ipc.ordnerOhneDialog(pfad);
  const v = await plat().volumes.pick();
  if (!v || !pfadGleich(v.root.path, pfad)) throw new Error('Der Ordner der Arbeitskopie ließ sich nicht öffnen.');
  return v;
}

const anzahl = (n: number, eins: string, viele: string) => (n === 1 ? `1 ${eins}` : `${n} ${viele}`);
const einheit = (u: string) => (({ 'box.name': 'Name der Box', 'box.firmware': 'Firmware der Box', 'box.extraCards': 'Weitere Karten' })[u] ?? `Ordner ${u}`);

/** Gemerktes zu einer Kopie ablegen, ohne den Rest des Eintrags anzufassen. */
function merke(id: string, rec: Partial<Eintrag>) {
  const d = lade();
  d.kopien[id] = { ...d.kopien[id], ...rec, stand: Date.now() };
  d.zuletzt = id;
  speichere(d);
}

function prozent(p) { return p?.total ? Math.floor((p.done / p.total) * 100) : 0; }

/** Erste Kopie der ganzen Karte. */
async function anlegen(s, id: string, vorher?: string) {
  const d = lade();
  let pfad = vorher ?? GLib.build_filenamev([hauptordner(), sicher(s.catalog?.name || 'TonUINO')]);
  if (!vorher && (Object.values(d.kopien).some((e) => pfadGleich(e.pfad, pfad)) || GLib.file_test(pfad, GLib.FileTest.EXISTS))) pfad += ` ${id.slice(0, 6)}`;
  // Schon vor dem Kopieren gemerkt: bricht es ab (Karte gezogen), geht es beim nächsten Mal im selben Ordner weiter.
  d.kopien[id] = { pfad, name: s.catalog?.name ?? '', base: null, stand: Date.now() };
  speichere(d);
  const ziel = await volumeFuer(pfad);
  const liste = await wholeCard(s.volume.root, [CATALOG_FILE, COVERS_FILE]);
  // Was nach einem Abbruch schon da ist, braucht keinen Platz mehr. Ohne genug Platz hört es auf, bevor die Festplatte voll ist.
  const da = new Map((vorher ? await wholeCard(ziel.root, []) : []).map((x) => [`${x.dir.toLowerCase()}/${x.name}`, x.size]));
  const brauchen = liste.reduce((n, x) => n + (da.get(`${x.dir.toLowerCase()}/${x.name}`) === x.size ? 0 : x.size), 0);
  const { freeBytes } = await platz(ziel);
  if (freeBytes !== undefined && brauchen > freeBytes) throw new Error(`Auf dem PC sind nur ${formatBytes(freeBytes)} frei, die SD-Karte braucht ${formatBytes(brauchen)}.`);
  const frei = writeGuard.hold('tracks');
  const hinten = aufgabe('Arbeitskopie wird angelegt');
  try {
    kopieZustand.value = { text: 'Arbeitskopie wird angelegt …' };
    // Wechselt die SD-Karte im selben Laufwerk, liest hier nichts die nächste in diese Kopie.
    await workOnCard(keyOf(s), (root) => copyEntries(root, ziel.root, liste, {
      verify: true,
      onProgress: (p) => { kopieZustand.value = { text: `Arbeitskopie wird angelegt … ${prozent(p)} %` }; hinten.stand(p?.total ? p.done / p.total : null, `${prozent(p)} %`); },
    }));
  } finally { frei(); hinten.fertig(); }
  merke(id, { base: firstBase(await readSide(s.volume.root, 'card'), await readSide(ziel.root, 'copy')) });
  kopieZustand.value = null;
  f?.meldung(`Arbeitskopie angelegt: ${pfad.replace(GLib.get_home_dir(), '~')}`);
}

async function vergleiche(s, id: string) {
  const ziel = await volumeFuer(lade().kopien[id].pfad);
  const cmp = await compareWorkcopy(s.volume.root, ziel.root, lade().kopien[id]);
  if (!cmp.waiting && !cmp.copyGone) merke(id, { ...cmp.rec, name: s.catalog?.name || lade().kopien[id].name });
  return { cmp, ziel };
}

const platz = async (v) => { const i = await plat().volumes.info(v).catch(() => v.info); return { freeBytes: i?.freeBytes, clusterSize: i?.clusterSize }; };
const grund = (x) => (x instanceof NoSpace ? `${x.to === 'card' ? 'Auf der SD-Karte' : 'Auf dem PC'} fehlen ${formatBytes(x.missing)} Platz. Nichts geändert.` : sdWords(x?.message ?? String(x)));

/** Ordner von der Karte in die Kopie. */
async function holen(s, id: string, cmp: Comparison, ziel, units: string[]) {
  const frei = writeGuard.hold('tracks');
  const hinten = aufgabe('Arbeitskopie holt Änderungen von der SD-Karte');
  try {
    const raum = await platz(ziel);
    await workOnCard(keyOf(s), (root) => carryOver(cmp, { card: root, copy: ziel.root }, 'copy', units, {
      ...raum,
      save: (rec) => merke(id, rec),
      onUnit: (u, i, n) => {
        kopieZustand.value = { text: `Arbeitskopie holt ${einheit(u)} von der SD-Karte (${i + 1} von ${n}) …` };
        hinten.stand(i / n, `${einheit(u)} (${i + 1} von ${n})`);
      },
    }));
  } finally { frei(); hinten.fertig(); }
}

/** Karte und Kopie vergleichen; was nur auf der Karte neu ist, gleich in die Kopie. */
async function abgleichen(s, id: string) {
  kopieZustand.value = { text: 'Arbeitskopie wird verglichen …' };
  let { cmp, ziel } = await vergleiche(s, id);
  // Der Ordner der Kopie ist leer: Davon kommt nichts auf die Karte, die Kopie entsteht neu.
  if (cmp.copyGone) return anlegen(s, id, lade().kopien[id].pfad);
  if (cmp.plan.toCopy.length) {
    await holen(s, id, cmp, ziel, cmp.plan.toCopy);
    ({ cmp } = await vergleiche(s, id));
  }
  plan = { cmp, id };
  zeigePlan();
}

function zeigePlan() {
  if (!plan) { kopieZustand.value = null; return; }
  const { cmp } = plan;
  const n = cmp.plan.toCard.length, weg = deletedUnits(cmp, 'card').length;
  if (cmp.waiting === 'card') kopieZustand.value = { text: 'Abgleich wartet: Auf der SD-Karte liegen Dateien einer unterbrochenen Änderung' };
  else if (cmp.waiting) kopieZustand.value = { text: 'Abgleich wartet: In der Arbeitskopie liegen Dateien einer unterbrochenen Änderung', knopf: 'Arbeitskopie öffnen', was: 'kopie' };
  else if (cmp.questions.length) {
    const q = cmp.questions.length;
    const fehlt = (l) => l.every(Boolean);
    const text = fehlt(cmp.questions.map((x) => !x.card && x.copy)) ? `Auf der SD-Karte ${q === 1 ? 'fehlt' : 'fehlen'} ${anzahl(q, 'Ordner', 'Ordner')}`
      : fehlt(cmp.questions.map((x) => x.card && !x.copy)) ? `In der Arbeitskopie ${q === 1 ? 'fehlt' : 'fehlen'} ${anzahl(q, 'Ordner', 'Ordner')}`
      : `${anzahl(q, 'Unterschied', 'Unterschiede')} zwischen SD-Karte und Arbeitskopie`;
    kopieZustand.value = { text, knopf: 'Auswählen …', was: 'streit' };
  } else if (n) kopieZustand.value = { text: `${anzahl(n, 'Änderung', 'Änderungen')} aus der Arbeitskopie${weg ? `, ${weg === 1 ? '1 Ordner wird' : `${weg} Ordner werden`} gelöscht` : ''}`, knopf: 'Auf die SD-Karte', was: 'karte' };
  else kopieZustand.value = null;
}

/** Der Knopf im Balken. */
export function kopieKnopf() {
  const was = kopieZustand.peek()?.was;
  if (was === 'karte') void aufDieKarte();
  else if (was === 'streit') streitDialog();
  else if (was === 'kopie') void kopieAufraeumen();
}

/** Nach der eigenen Arbeit: Hat sich an der Karte inzwischen etwas getan, noch einmal vergleichen. */
function fertigGearbeitet() {
  laeuft = false;
  if (!nochmal) return;
  nochmal = false;
  void beiKarte(card.peek());
}

/** „Auf die SD-Karte“: Ordner samt Namen und Cover vom PC. */
export async function aufDieKarte() {
  const s = card.peek();
  if (!plan || laeuft || schreibt() || !s || s.status !== 'ready' || istKopie(s.volume)) return;
  const { id } = plan;
  if (!lade().kopien[id]) return;
  // Ordner, die es in der Arbeitskopie nicht mehr gibt, verschwinden auf der Karte erst nach einem Ja: hier oder schon beim Auswählen.
  const gefragt = plan;
  const weg = deletedUnits(plan.cmp, 'card').filter((u) => !(gefragt.cmp.rec.wahl && u in gefragt.cmp.rec.wahl));
  if (weg.length) {
    const namen = [...weg.slice(0, 12).map((u) => [u, s.catalog?.folders[u]?.title].filter(Boolean).join(' · ')), ...(weg.length > 12 ? [`und ${weg.length - 12} weitere`] : [])];
    if (!(await f?.frage(weg.length === 1 ? 'Ordner auch auf der SD-Karte löschen?' : `${weg.length} Ordner auch auf der SD-Karte löschen?`, `In der Arbeitskopie gibt es sie nicht mehr:\n\n${namen.join('\n')}`, 'Löschen und übertragen', Adw.ResponseAppearance.DESTRUCTIVE))) return;
    if (plan !== gefragt || laeuft || schreibt() || card.peek()?.volume.id !== s.volume.id) return;
  }
  laeuft = true;
  const frei = writeGuard.hold('tracks');
  const hinten = aufgabe('Arbeitskopie kommt auf die SD-Karte');
  try {
    // Neu vergleichen: Seit der Anzeige kann sich auf beiden Seiten etwas geändert haben.
    const { cmp, ziel } = await vergleiche(s, id);
    const gezeigt = deletedUnits(plan.cmp, 'card').join();
    plan = { cmp, id };
    if (cmp.copyGone) nochmal = true;
    if (cmp.waiting || cmp.copyGone || cmp.questions.length || deletedUnits(cmp, 'card').join() !== gezeigt) {
      // Wartet der Abgleich, sagt es schon der Balken.
      if (!cmp.waiting && !cmp.copyGone) f?.meldung('Seit dem Abgleich hat sich etwas geändert. Noch nichts übertragen.');
      return;
    }
    if (cmp.plan.toCard.length) {
      const raum = await platz(s.volume);
      // Nur auf diese SD-Karte: Steckt inzwischen eine andere im selben Laufwerk, bricht es ab, bevor etwas darauf landet.
      await workOnCard(keyOf(s), (root) => carryOver(cmp, { card: root, copy: ziel.root }, 'card', cmp.plan.toCard, {
        ...raum,
        save: (rec) => merke(id, rec),
        onUnit: (u, i, n) => {
          kopieZustand.value = { text: `${einheit(u)} kommt auf die SD-Karte (${i + 1} von ${n}) …` };
          hinten.stand(i / n, `${einheit(u)} (${i + 1} von ${n})`);
        },
      }));
    }
    plan = null;
    f?.meldung('Die SD-Karte ist auf dem Stand der Arbeitskopie.');
  } catch (x) {
    f?.meldung(`Übertragen hat nicht geklappt: ${grund(x)}`, { fehler: true });
  } finally {
    zeigePlan();
    gesehen = '';
    frei(); hinten.fertig(); fertigGearbeitet();
  }
  if (card.peek()?.volume.id === s.volume.id) await openVolume(s.volume);
}

/** Je Ordner, der auf beiden geändert ist oder auf einer Seite Titel verlöre: welche Fassung bleibt. */
export function streitDialog() {
  const s = card.peek();
  if (!plan?.cmp.questions.length || !s?.catalog) return;
  const { cmp, id } = plan;
  const d = new Adw.Dialog({ title: 'Welche Fassung bleibt?', content_width: 600 });
  gehoertZurKarte(f, d); // gefragt wird nach dieser Karte; geschrieben wird erst, wenn der Dialog zu ist
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage();
  // Zuerst, was auf einer Seite ganz fehlt, dann, was auf beiden da ist.
  const g = new Adw.PreferencesGroup(), gBeide = new Adw.PreferencesGroup();
  const einseitig = (q) => !!q.card !== !!q.copy;
  const wahl = new Map<string, Gtk.DropDown>();
  const ok = new Gtk.Button({ label: 'Übernehmen', css_classes: ['suggested-action'] });
  /** Löscht die Wahl einen Ordner, sagt der Knopf es. 0: vom PC, 1: von der SD-Karte. */
  const zeigeOk = () => {
    const loescht = cmp.questions.some((q) => (wahl.get(q.unit)?.selected === 1 ? !q.card && q.copy : !q.copy && q.card));
    ok.label = loescht ? 'Löschen und übernehmen' : 'Übernehmen';
    ok.css_classes = [loescht ? 'destructive-action' : 'suggested-action'];
  };
  for (const q of cmp.questions) {
    const u = q.unit;
    const ordner = !u.startsWith('box.');
    const was = /^\d/.test(u) ? ['Titel', 'Titel'] : ['Datei', 'Dateien'];
    const zahl = (n: number) => (n ? anzahl(n, was[0], was[1]) : 'fehlt');
    const [tPc, tKarte] = [cmp.copy, cmp.card].map((x) => (u === 'box.name' ? x.catalog?.name : x.catalog?.folders[u]?.title));
    const zwei = tPc && tKarte && tPc !== tKarte;
    const zahlen = ordner && q.card !== q.copy;
    const stand = zwei || zahlen ? [['PC', tPc, q.copy], ['SD-Karte', tKarte, q.card]].map(([wo, t, n]) => `${wo}: ${[zwei ? t : '', zahlen ? zahl(n as number) : ''].filter(Boolean).join(', ')}`).join(zwei ? '\n' : ' · ') : 'Auf beiden geändert';
    const r = new Adw.ActionRow({ title: !zwei && (tPc ?? tKarte) ? `${einheit(u)}: ${tPc ?? tKarte}` : einheit(u), subtitle: stand, use_markup: false });
    const worte = ordner && !q.card && q.copy ? ['Zurück auf die SD-Karte', 'Auch auf dem PC löschen']
      : ordner && !q.copy && q.card ? ['Auch auf der SD-Karte löschen', 'Zurück auf den PC'] : ['Vom PC', 'Von der SD-Karte'];
    // Vorgewählt ist die Seite, bei der nichts verloren geht.
    const dd = new Gtk.DropDown({ model: Gtk.StringList.new(worte), selected: q.card > q.copy ? 1 : 0, valign: Gtk.Align.CENTER });
    dd.connect('notify::selected', zeigeOk);
    r.add_suffix(dd);
    wahl.set(u, dd);
    (einseitig(q) ? g : gBeide).add(r);
  }
  // Nur dafür die Knöpfe: Löschen bleibt eine Wahl je Ordner.
  const beide = cmp.questions.filter((q) => !einseitig(q)).map((q) => wahl.get(q.unit));
  if (beide.length > 3) {
    const alle = new Gtk.Box({ css_classes: ['linked'], valign: Gtk.Align.CENTER });
    for (const [i, label] of [[0, 'Alle vom PC'], [1, 'Alle von der SD-Karte']] as const) {
      const b = new Gtk.Button({ label });
      b.connect('clicked', () => { for (const dd of beide) dd.selected = i; });
      alle.append(b);
    }
    gBeide.header_suffix = alle;
  }
  if (cmp.questions.some(einseitig)) seite.add(g);
  if (beide.length) seite.add(gBeide);
  tv.set_content(seite);
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  ab.connect('clicked', () => d.close());
  ok.connect('clicked', async () => {
    if (laeuft || schreibt()) { f?.meldung('Gerade wird noch geschrieben.'); return; }
    ok.sensitive = false;
    const vonKarte = cmp.questions.filter((q) => wahl.get(q.unit).selected === 1);
    const vomPc = cmp.questions.filter((q) => wahl.get(q.unit).selected === 0).map((q) => q.unit);
    d.close();
    laeuft = true;
    try {
      const key = keyOf(s);
      if (key) needCard(key);
      // Die Wahl gilt für den gezeigten Stand: Was sich seitdem geändert hat, wird noch einmal gefragt.
      merke(id, chooseCopy(cmp, vomPc));
      let { cmp: jetzt, ziel } = await vergleiche(s, id);
      const holt = vonKarte.filter((q) => jetzt.questions.some((x) => x.unit === q.unit && x.card === q.card && x.copy === q.copy)).map((q) => q.unit);
      if (holt.length) {
        await holen(s, id, jetzt, ziel, holt);
        ({ cmp: jetzt } = await vergleiche(s, id));
      }
      plan = { cmp: jetzt, id };
    } catch (x) { f?.meldung(`Das ging nicht: ${grund(x)}`, { fehler: true }); }
    finally { zeigePlan(); fertigGearbeitet(); }
  });
  fuss.append(ab); fuss.append(ok);
  tv.add_bottom_bar(fuss);
  zeigeOk();
  d.set_child(tv);
  d.present(f.win);
}

/** „Arbeitskopie öffnen“: dort räumt „Dateien zurücklegen“ den Hilfsordner auf, danach geht es mit der Karte weiter. */
async function kopieAufraeumen() {
  const e = plan && lade().kopien[plan.id];
  if (!e || laeuft || schreibt()) return;
  bleibKopie = true;
  try { await openVolume(await volumeFuer(e.pfad)); }
  catch (x) { bleibKopie = false; f?.meldung(`Das ging nicht: ${grund(x)}`, { fehler: true }); }
}

/** Ohne Karte: was auf dem PC noch nicht auf der Karte ist. */
async function offenOhneKarte(s) {
  const t = eintragVon(s.volume);
  if (!t) return;
  const [, e] = t;
  const lesbar = s.catalogOnCard && !s.unreadable?.length;
  const n = openInCopy(e, await unitSigs(s.volume.root), lesbar ? s.catalog : null, s.covers);
  kopieZustand.value = { text: n ? `Arbeitskopie auf dem PC · ${anzahl(n, 'Änderung', 'Änderungen')} noch nicht auf der SD-Karte` : 'Arbeitskopie auf dem PC' };
}

/** Woran zu sehen ist, dass sich auf der offenen Karte etwas geändert hat. */
function kennzeichen(s): string {
  const ordner = s.scan?.folders ?? [];
  const summe = ordner.reduce((n, x) => n + x.tracks.reduce((m, t) => m + t.size, 0), 0);
  return [s.volume.id, ordner.length, ordner.reduce((n, x) => n + x.tracks.length, 0), summe, s.scan?.system.mp3?.files.length, s.scan?.tempDirs.length, s.catalog?.updatedAt, s.catalogOnCard].join('|');
}

let gesehen = '';

async function beiKarte(s) {
  if (!lade().an) return;
  // Karte weg oder neu geöffnet: danach wird auf jeden Fall neu verglichen.
  if (!s || s.status === 'scanning') gesehen = '';
  if (laeuft) { nochmal = true; return; }
  if (!s) { plan = null; kopieZustand.value = null; return; }
  if (s.status !== 'ready' || s.volume.access === 'snapshot') return;
  // Halb Geschriebenes wird nicht verglichen: weiter, sobald das Schreiben fertig ist (arbeitskopieStarten).
  if (schreibt()) return;
  const schluessel = kennzeichen(s);
  if (schluessel === gesehen) return;
  gesehen = schluessel;
  if (istKopie(s.volume)) {
    plan = null;
    if (bleibKopie && !s.scan?.tempDirs.length) void zurKarte();
    try { await offenOhneKarte(s); } catch (x) { printerr(`arbeitskopie: ${x?.stack ?? x}`); kopieZustand.value = { text: `Arbeitskopie: ${grund(x)}` }; }
    return;
  }
  // Nur Karten, die Dudelino kennt (Katalog mit Kennung), und die beschreibbar sind.
  if (!s.catalogOnCard || !s.catalog?.id || s.info?.writable === false || s.info?.readOnly) { plan = null; kopieZustand.value = null; return; }
  laeuft = true;
  try {
    const e = lade().kopien[s.catalog.id];
    if (e?.base && GLib.file_test(e.pfad, GLib.FileTest.IS_DIR)) await abgleichen(s, s.catalog.id);
    else await anlegen(s, s.catalog.id, e?.pfad);
  } catch (x) {
    printerr(`arbeitskopie: ${x?.stack ?? x}`);
    plan = null;
    gesehen = '';
    kopieZustand.value = { text: `Arbeitskopie: ${grund(x)}` };
  } finally { fertigGearbeitet(); }
}

/** Die Kopie ist offen und eine Karte steckt: die Karte öffnen, aber nie mitten in einem Schreibvorgang. */
async function zurKarte() {
  const s = card.peek();
  if (!lade().an || laeuft || schreibt() || dialogHaengt() || !s || !istKopie(s.volume)) return;
  if (bleibKopie && (s.status !== 'ready' || s.scan?.tempDirs.length)) return;
  const echt = await cardAmong(volumes.peek().filter((v) => v.canEject && !istKopie(v)), true);
  // Beim Nachsehen kann ein Schreibvorgang begonnen haben.
  if (!echt || laeuft || schreibt() || dialogHaengt() || card.peek()?.volume.id !== s.volume.id) return;
  bleibKopie = false;
  await openVolume(echt);
}

/** Keine Karte offen, oder ihr Ordner ist weg (herausgezogen, umbenannt) und „Meine Box“ zeigt nur noch das. */
function karteWeg(): boolean {
  const s = card.peek();
  return !s || (s.status === 'error' && !!s.volume.root.path && !istKopie(s.volume) && !GLib.file_test(s.volume.root.path, GLib.FileTest.EXISTS));
}

/** Die zuletzt benutzte Kopie öffnen, wenn keine Karte da ist und kein Dialog offen. */
async function kopieOeffnen() {
  const d = lade();
  if (!d.an || !karteWeg() || laeuft || schreibt() || dialogHaengt() || f?.dialogOffen()) return;
  const e = [d.kopien[d.zuletzt ?? ''], ...Object.values(d.kopien)].find((x) => x?.base);
  if (!e || !GLib.file_test(e.pfad, GLib.FileTest.IS_DIR)) return;
  try {
    const v = await volumeFuer(e.pfad);
    // Inzwischen kann eine Karte gekommen sein.
    if (karteWeg() && !dialogHaengt() && !f?.dialogOffen()) await openVolume(v);
  } catch (x) { printerr(`arbeitskopie öffnen: ${x}`); }
}

export function arbeitskopieSetzen(an: boolean) {
  const d = lade();
  d.an = an;
  speichere(d);
  gesehen = '';
  if (an) { const s = card.peek(); if (s) void beiKarte(s); else void kopieOeffnen(); }
  else { plan = null; kopieZustand.value = null; }
}

export function arbeitskopieStarten(fenster: Fenster) {
  f = fenster;
  card.subscribe((s) => { void beiKarte(s); });
  // Ohne Karte: die Kopie. Kommt eine Karte dazu, während die Kopie offen ist: die Karte.
  volumes.subscribe(() => { void zurKarte(); });
  // Nach dem Schreiben nachholen, was so lange wartete. Kurz danach, weil ein Auftrag oft gleich weiterschreibt (Cover nach den Dateien).
  writeGuard.running.subscribe(() => {
    if (!schreibt()) setTimeout(() => { if (schreibt()) return; void beiKarte(card.peek()); void zurKarte(); }, RUHE_MS);
  });
  // Solange ein Dialog zur offenen Karte oder Kopie gehört, bleibt sie offen, sonst gingen seine Eingaben verloren. Danach nachholen.
  dialogZu.subscribe(() => setTimeout(() => { void zurKarte(); void kopieOeffnen(); }, RUHE_MS));
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => {
    if (karteWeg()) void kopieOeffnen();
    return GLib.SOURCE_CONTINUE;
  });
}
