// Die Arbeitskopie (Frank 15.11.: „eine Sicherung auf dem PC, mit der man arbeitet und die man nutzt, solange nicht die
// SD Karte drin ist, dann später die SD Karte einfach aktualisiert, wenn sie wieder dran ist“).
// Die ganze Karte liegt in ~/Musik/Dudelino/<Box>. Ohne Karte ist die Kopie offen, alles geht wie mit Karte.
// Mit Karte vergleicht Dudelino Ordner für Ordner (core/tonuino/workcopy.ts): was nur auf der Karte neu ist, holt
// die Kopie von selbst; was nur auf dem PC neu ist, kommt erst mit „Auf die Karte“ hinüber (Frank: „Erst nach
// Klick“); was auf beiden geändert ist, wird je Ordner gefragt. Namen und Cover werden je Ordner zusammengeführt.
// @ts-nocheck
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { signal } from '@preact/signals';
import { card, openVolume, plat, volumes, rescan } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';
import { loadCatalog, saveCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { loadCovers, saveCovers } from '../../src/core/tonuino/covers';
import { CATALOG_FILE, COVERS_FILE } from '../../src/core/tonuino/sd';
import { copyEntries } from '../../src/core/tonuino/rebuild';
import { aufgabe } from './hintergrund';
import { copyUnit, mergeCatalog, mergeCovers, planSync, unitSigs, wholeCard, type Side, type Sigs, type SyncBase } from '../../src/core/tonuino/workcopy';

const KEY = 'dudelo-arbeitskopie';

interface Eintrag {
  pfad: string;
  name: string;
  /** Wie Karte und Kopie beim letzten Abgleich waren; dazu der Katalog von damals (Änderungen ohne Karte zählen). */
  base: (SyncBase & { kat?: string }) | null;
  stand: number;
  /** Ordner, die gerade auf die Karte (`zurKarte`) oder in die Kopie (`zurKopie`) gingen: bricht das ab, ist die
   *  Seite, auf die geschrieben wurde, halb fertig. Beim nächsten Abgleich gehen sie wieder in dieselbe Richtung. */
  zurKarte?: string[];
  zurKopie?: string[];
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
export const kopieZustand = signal<{ text: string; knopf?: string; was?: 'karte' | 'streit' } | null>(null);
let plan: { toCard: string[]; conflicts: string[]; eintrag: string; katOffen: boolean } | null = null;
let laeuft = false;
let f = null;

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

const mitStand = (base: SyncBase | null, card: Sigs, copy: Sigs): SyncBase => {
  // Was jetzt auf beiden gleich ist, gilt als abgeglichen; der Rest behält den alten Stand (bleibt offen).
  const out: SyncBase = { card: { ...(base?.card ?? {}) }, copy: { ...(base?.copy ?? {}) } };
  for (const n of new Set([...Object.keys(card), ...Object.keys(copy), ...Object.keys(out.card), ...Object.keys(out.copy)])) {
    if ((card[n]?.shape ?? null) !== (copy[n]?.shape ?? null)) continue;
    if (card[n]) out.card[n] = card[n]; else delete out.card[n];
    if (copy[n]) out.copy[n] = copy[n]; else delete out.copy[n];
  }
  return out;
};

// Zum Vergleichen: ohne Zeitstempel (das Einlesen ergänzt fehlende mit der Uhrzeit), Schlüssel sortiert.
const ohneZeit = (v) => (Array.isArray(v) ? v.map(ohneZeit) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => k !== 'updatedAt' && k !== 'addedAt' && v[k] !== undefined).map((k) => [k, ohneZeit(v[k])])) : v);
const katText = (c: Catalog | null) => (c ? JSON.stringify(ohneZeit(c)) : '');
const gleicheCover = (a: Map<string, Uint8Array>, b: Map<string, Uint8Array>) => a.size === b.size && [...a].every(([k, v]) => b.get(k)?.length === v.length);
const anzahl = (n: number, eins: string, viele: string) => (n === 1 ? `1 ${eins}` : `${n} ${viele}`);
const ordnerName = (u: string) => `Ordner ${u}`;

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
  const frei = writeGuard.hold('tracks');
  const hinten = aufgabe('Arbeitskopie wird angelegt');
  try {
    kopieZustand.value = { text: 'Arbeitskopie wird angelegt …' };
    await copyEntries(s.volume.root, ziel.root, liste, {
      verify: true,
      onProgress: (p) => { kopieZustand.value = { text: `Arbeitskopie wird angelegt … ${prozent(p)} %` }; hinten.stand(p?.total ? p.done / p.total : null, `${prozent(p)} %`); },
    });
  } finally { frei(); hinten.fertig(); }
  const [cs, ks] = [await unitSigs(s.volume.root), await unitSigs(ziel.root)];
  const neu = lade();
  neu.kopien[id] = { pfad, name: s.catalog?.name ?? '', base: { ...mitStand(null, cs, ks), kat: katText(await loadCatalog(ziel.root).catch(() => null)) }, stand: Date.now() };
  neu.zuletzt = id;
  speichere(neu);
  kopieZustand.value = null;
  f?.meldung(`Arbeitskopie angelegt: ${pfad.replace(GLib.get_home_dir(), '~')}`);
}

/** Karte und Kopie vergleichen; was nur auf der Karte neu ist, gleich in die Kopie. */
async function abgleichen(s, id: string, e: Eintrag) {
  const ziel = await volumeFuer(e.pfad);
  kopieZustand.value = { text: 'Arbeitskopie wird verglichen …' };
  let cs = await unitSigs(s.volume.root), ks = await unitSigs(ziel.root);
  const p = planSync(e.base, cs, ks);
  // Abgebrochenes Schreiben: dieselbe Richtung noch einmal, nie die halb fertige Seite zurück.
  const ohne = (l: string[], weg: string[]) => l.filter((u) => !weg.includes(u));
  for (const u of e.zurKarte ?? []) { p.toCopy = ohne(p.toCopy, [u]); p.conflicts = ohne(p.conflicts, [u]); if (!p.toCard.includes(u)) p.toCard.push(u); }
  for (const u of e.zurKopie ?? []) { p.toCard = ohne(p.toCard, [u]); p.conflicts = ohne(p.conflicts, [u]); if (!p.toCopy.includes(u)) p.toCopy.push(u); }
  if (p.toCopy.length) {
    const vorm = lade(); vorm.kopien[id] = { ...e, zurKopie: p.toCopy }; speichere(vorm);
    const frei = writeGuard.hold('tracks');
    const hinten = aufgabe('Arbeitskopie holt Änderungen von der Karte');
    try {
      for (const [i, u] of p.toCopy.entries()) {
        kopieZustand.value = { text: `Arbeitskopie holt ${ordnerName(u)} von der Karte (${i + 1} von ${p.toCopy.length}) …` };
        hinten.stand(i / p.toCopy.length, `${ordnerName(u)} (${i + 1} von ${p.toCopy.length})`);
        await copyUnit(s.volume.root, ziel.root, u);
      }
    } finally { frei(); hinten.fertig(); }
    ks = await unitSigs(ziel.root);
  }
  // Namen und Cover: je Ordner von der Seite, deren Ordner bleibt.
  const kk = await loadCatalog(s.volume.root).catch(() => null);
  const kp = await loadCatalog(ziel.root).catch(() => null);
  const sieger = (k: string): Side | null => (p.toCopy.includes(k) ? 'card' : p.toCard.includes(k) ? 'copy' : null);
  const m = mergeCatalog(kk, kp, sieger);
  const ck = await loadCovers(s.volume.root).catch(() => new Map());
  const cp = await loadCovers(ziel.root).catch(() => new Map());
  const mc = m ? mergeCovers(m, kk, ck, cp) : cp;
  if (m && katText(m) !== katText(kp)) await saveCatalog(ziel.root, m);
  if (!gleicheCover(mc, cp)) await saveCovers(ziel.root, mc);
  const katOffen = !!m && (katText(m) !== katText(kk) || !gleicheCover(mc, ck));
  const d = lade();
  d.kopien[id] = { ...e, name: m?.name ?? e.name, base: { ...mitStand(e.base, cs, ks), kat: e.base?.kat }, stand: Date.now(), zurKopie: undefined };
  d.zuletzt = id;
  speichere(d);
  plan = { toCard: p.toCard, conflicts: p.conflicts, eintrag: id, katOffen };
  zeigePlan();
}

function zeigePlan() {
  if (!plan) { kopieZustand.value = null; return; }
  const n = plan.toCard.length + (plan.katOffen ? 1 : 0);
  if (plan.conflicts.length) kopieZustand.value = { text: `${anzahl(plan.conflicts.length, 'Ordner', 'Ordner')} auf Karte und PC geändert`, knopf: 'Auswählen …', was: 'streit' };
  else if (n) kopieZustand.value = { text: `${anzahl(n, 'Änderung', 'Änderungen')} aus der Arbeitskopie`, knopf: 'Auf die Karte', was: 'karte' };
  else kopieZustand.value = null;
}

/** „Auf die Karte“: die Ordner vom PC, dann Namen und Cover. */
export async function aufDieKarte() {
  const s = card.peek();
  if (!plan || laeuft || !s || s.status !== 'ready' || istKopie(s.volume)) return;
  const e = lade().kopien[plan.eintrag];
  if (!e) return;
  laeuft = true;
  const frei = writeGuard.hold('tracks');
  const hinten = aufgabe('Arbeitskopie kommt auf die Karte');
  try {
    const ziel = await volumeFuer(e.pfad);
    const vorm = lade(); vorm.kopien[plan.eintrag] = { ...vorm.kopien[plan.eintrag], zurKarte: plan.toCard }; speichere(vorm);
    for (const [i, u] of plan.toCard.entries()) {
      kopieZustand.value = { text: `${ordnerName(u)} kommt auf die Karte (${i + 1} von ${plan.toCard.length}) …` };
      hinten.stand(i / plan.toCard.length, `${ordnerName(u)} (${i + 1} von ${plan.toCard.length})`);
      await copyUnit(ziel.root, s.volume.root, u);
    }
    // Die Kopie hat Namen und Cover schon zusammengeführt: so auf die Karte.
    const kp = await loadCatalog(ziel.root).catch(() => null);
    if (kp) await saveCatalog(s.volume.root, kp);
    const cp = await loadCovers(ziel.root).catch(() => null);
    if (cp) await saveCovers(s.volume.root, cp);
    const cs = await unitSigs(s.volume.root), ks = await unitSigs(ziel.root);
    const d = lade();
    d.kopien[plan.eintrag] = { ...e, base: { ...mitStand(e.base, cs, ks), kat: katText(kp) }, stand: Date.now(), zurKarte: undefined };
    speichere(d);
    plan = null;
    kopieZustand.value = null;
    f?.meldung('Die Karte ist auf dem Stand der Arbeitskopie.');
  } catch (x) {
    f?.meldung(`Übertragen hat nicht geklappt: ${x?.message ?? x}`, { fehler: true });
    zeigePlan();
  } finally {
    frei(); laeuft = false; hinten.fertig();
  }
  await openVolume(s.volume);
}

/** Je Ordner, der auf beiden geändert ist: welche Fassung bleibt. */
export function streitDialog() {
  const s = card.peek();
  if (!plan?.conflicts.length || !s?.catalog) return;
  const e = lade().kopien[plan.eintrag];
  const d = new Adw.Dialog({ title: 'Welche Fassung bleibt?', content_width: 480 });
  const tv = new Adw.ToolbarView();
  tv.add_top_bar(new Adw.HeaderBar());
  const seite = new Adw.PreferencesPage();
  const g = new Adw.PreferencesGroup();
  const wahl = new Map<string, Gtk.DropDown>();
  for (const u of plan.conflicts) {
    const titel = s.catalog.folders[u]?.title;
    const r = new Adw.ActionRow({ title: ordnerName(u), subtitle: titel ?? '' });
    const dd = new Gtk.DropDown({ model: Gtk.StringList.new(['Vom PC', 'Von der Karte']), valign: Gtk.Align.CENTER });
    r.add_suffix(dd);
    wahl.set(u, dd);
    g.add(r);
  }
  seite.add(g);
  tv.set_content(seite);
  const fuss = new Gtk.Box({ spacing: 12, halign: Gtk.Align.END, margin_top: 12, margin_bottom: 12, margin_start: 12, margin_end: 12 });
  const ab = new Gtk.Button({ label: 'Abbrechen' });
  ab.connect('clicked', () => d.close());
  const ok = new Gtk.Button({ label: 'Übernehmen', css_classes: ['suggested-action'] });
  ok.connect('clicked', async () => {
    ok.sensitive = false;
    const vonKarte = plan.conflicts.filter((u) => wahl.get(u).selected === 1);
    const vomPc = plan.conflicts.filter((u) => wahl.get(u).selected === 0);
    d.close();
    try {
      const ziel = await volumeFuer(e.pfad);
      const frei = writeGuard.hold('tracks');
      const vorm = lade(); vorm.kopien[plan.eintrag] = { ...vorm.kopien[plan.eintrag], zurKopie: vonKarte }; speichere(vorm);
      try { for (const u of vonKarte) await copyUnit(s.volume.root, ziel.root, u); } finally { frei(); }
      // Namen der Ordner von der gewählten Seite.
      const kk = await loadCatalog(s.volume.root).catch(() => null);
      const kp = await loadCatalog(ziel.root).catch(() => null);
      const m = mergeCatalog(kk, kp, (k) => (vonKarte.includes(k) ? 'card' : vomPc.includes(k) || plan.toCard.includes(k) ? 'copy' : null));
      if (m && katText(m) !== katText(kp)) await saveCatalog(ziel.root, m);
      const cs = await unitSigs(s.volume.root), ks = await unitSigs(ziel.root);
      const dd = lade();
      dd.kopien[plan.eintrag] = { ...e, base: { ...mitStand(e.base, cs, ks), kat: e.base?.kat }, stand: Date.now(), zurKopie: undefined };
      speichere(dd);
      plan = { ...plan, toCard: [...plan.toCard, ...vomPc], conflicts: [], katOffen: !!m && katText(m) !== katText(kk) };
      zeigePlan();
    } catch (x) { f?.meldung(`Das ging nicht: ${x?.message ?? x}`, { fehler: true }); }
  });
  fuss.append(ab); fuss.append(ok);
  tv.add_bottom_bar(fuss);
  d.set_child(tv);
  d.present(f.win);
}

/** Ohne Karte: was auf dem PC noch nicht auf der Karte ist. */
async function offenOhneKarte(v) {
  const t = eintragVon(v);
  if (!t) return;
  const [, e] = t;
  const ks = await unitSigs(v.root);
  const n = Object.keys({ ...ks, ...(e.base?.copy ?? {}) }).filter((u) => (ks[u]?.full ?? '') !== (e.base?.copy[u]?.full ?? '')).length;
  const kat = katText(await loadCatalog(v.root).catch(() => null)) !== (e.base?.kat ?? '') ? 1 : 0;
  kopieZustand.value = { text: n + kat ? `Arbeitskopie auf dem PC · ${anzahl(n + kat, 'Änderung', 'Änderungen')} noch nicht auf der Karte` : 'Arbeitskopie auf dem PC' };
}

let gesehen = '';

async function beiKarte(s) {
  if (!lade().an || laeuft) return;
  if (!s) { plan = null; kopieZustand.value = null; return; }
  if (s.status !== 'ready' || s.volume.access === 'snapshot') return;
  const schluessel = `${s.volume.id}|${s.scan?.folders.length}|${s.catalog?.updatedAt}`;
  if (schluessel === gesehen) return;
  gesehen = schluessel;
  if (istKopie(s.volume)) { plan = null; await offenOhneKarte(s.volume); return; }
  // Nur Karten, die Dudelino kennt (Katalog mit Kennung), und die beschreibbar sind.
  if (!s.catalogOnCard || !s.catalog?.id || s.info?.writable === false || s.info?.readOnly) { kopieZustand.value = null; return; }
  laeuft = true;
  try {
    const e = lade().kopien[s.catalog.id];
    if (e?.base && GLib.file_test(e.pfad, GLib.FileTest.IS_DIR)) await abgleichen(s, s.catalog.id, e);
    else await anlegen(s, s.catalog.id, e?.pfad);
  } catch (x) {
    printerr(`arbeitskopie: ${x?.stack ?? x}`);
    kopieZustand.value = { text: `Arbeitskopie: ${x?.message ?? x}` };
  } finally { laeuft = false; }
}

/** Die zuletzt benutzte Kopie öffnen, wenn keine Karte da ist. */
async function kopieOeffnen() {
  const d = lade();
  if (!d.an || card.peek() || laeuft) return;
  const e = [d.kopien[d.zuletzt ?? ''], ...Object.values(d.kopien)].find((x) => x?.base);
  if (!e || !GLib.file_test(e.pfad, GLib.FileTest.IS_DIR)) return;
  try { await openVolume(await volumeFuer(e.pfad)); } catch (x) { printerr(`arbeitskopie öffnen: ${x}`); }
}

export function arbeitskopieSetzen(an: boolean) {
  const d = lade();
  d.an = an;
  speichere(d);
  gesehen = '';
  if (an) { const s = card.peek(); if (s) void beiKarte(s); else void kopieOeffnen(); }
  else { plan = null; kopieZustand.value = null; }
}

export function arbeitskopieStarten(fenster) {
  f = fenster;
  card.subscribe((s) => { void beiKarte(s); });
  // Ohne Karte: die Kopie. Kommt eine Karte dazu, während die Kopie offen ist: die Karte.
  volumes.subscribe((list) => {
    if (!lade().an) return;
    const s = card.peek();
    if (s && istKopie(s.volume)) {
      const echt = list.find((v) => v.canEject && !istKopie(v));
      if (echt) void openVolume(echt);
    }
  });
  GLib.timeout_add(GLib.PRIORITY_DEFAULT, 4000, () => {
    if (!card.peek()) void kopieOeffnen();
    return GLib.SOURCE_CONTINUE;
  });
}
