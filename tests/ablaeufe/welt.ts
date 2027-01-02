/**
 * Ganze Abläufe am Stück: eine SD-Karte im Speicher, auf der die App in zufälliger Reihenfolge
 * arbeitet wie in „Meine Box“. Jedes Lied trägt seine Kennung in jedem MP3-Rahmen; nach jedem Schritt wird jede
 * Karte „aufgelegt“: Spielt sie noch ihre Lieder, oder hat die App gesagt, dass sie neu beschrieben werden muss?
 * Die Schritte rufen dieselben Funktionen in derselben Reihenfolge wie fach.ts, fachdialoge.ts, papierkorb.ts,
 * hinzuteile.ts und gesundheit.ts der Linux-App (im Web: fach.tsx, papierkorb.tsx, hinzufuegen.tsx, gesundheit.tsx).
 */
import { buildSmallId3 } from '../../src/core/audio/id3';
import { folderFingerprint, emptyEntry, loadCatalog, serializeCatalog, trackRows, type Catalog } from '../../src/core/tonuino/catalog';
import { checkHealth } from '../../src/core/tonuino/health';
import { modeByCode } from '../../src/core/tonuino/modes';
import { allBack, cardsAfterRenames, cardsAfterUndo, cardsStillSo, planMove, newMoveTarget, undoCardChanges, type CardChange } from '../../src/core/tonuino/movetracks';
import { planPack } from '../../src/core/tonuino/pack';
import { isAutoFixable, planFix, planRenumberFolder, planReorder, planSwapFolders, renumberTargets, repairAll, swapTargets, touchedFolders } from '../../src/core/tonuino/repair';
import { folderName, isOutOfOrder, scanSd, type SdScan } from '../../src/core/tonuino/sd';
import { setAsideUnreadable } from '../../src/core/tonuino/unreadable';
import type { TrashEntry } from '../../src/core/tonuino/trash';
import * as st from '../../src/app/state';
import { keyOf } from '../../src/app/cardkey';
import { writeGuard } from '../../src/app/writeguard';
import { addSources, resetImport, runImport, session, updateAlbum } from '../../src/features/add/session';
import { noteNewFolder } from '../../src/core/tonuino/repair';
import { discoverFolder } from '../../src/features/box/discover';
import { moveOnCard } from '../../src/features/box/moveRun';
import { packOnCard } from '../../src/features/box/packRun';
import { applyShownRows, type ShownRow } from '../../src/features/box/shownRows';
import { readFolderTags } from '../../src/features/box/tagWrite';
import { afterRewrite, planJoin } from '../../src/features/box/trackEdit';
import { deletedHere, deleteFolders, keepTracks, putBackOnCard, startTrash } from '../../src/features/box/trashRun';
import { addExtraCards, applyFolderCard, folderCardData } from '../../src/features/cards/items';
import { rowsWithTags } from '../../src/features/cards/trackTitles';
import { memDir, memSource, type MemDir } from '../../src/platform/memory';
import type { ByteSource, Dir, Platform } from '../../src/platform/types';
import { moveExtraCards } from '../../src/core/tonuino/catalog';
import { FaultDir, fault } from '../helpers/faultfs';

export class Fund extends Error {}

/* ---------- Zufall ---------- */
export function zufall(seed: number) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n: number) => Math.floor(r() * n);
  return {
    r, int,
    chance: (p: number) => r() < p,
    pick: <T>(l: readonly T[]): T => l[int(l.length)],
    some: <T>(l: readonly T[], n: number): T[] => { const c = [...l]; const o: T[] = []; while (o.length < n && c.length) o.push(c.splice(int(c.length), 1)[0]); return o; },
    shuffle: <T>(l: readonly T[]): T[] => { const c = [...l]; for (let i = c.length - 1; i > 0; i--) { const j = int(i + 1); [c[i], c[j]] = [c[j], c[i]]; } return c; },
  };
}
export type Zufall = ReturnType<typeof zufall>;

/* ---------- Lieder ---------- */
const FRAME = 417;
/** Stille MP3-Rahmen (128 kBit, 44,1 kHz), in jedem steht die Kennung des Liedes. */
export function lied(id: string, frames: number, tags?: { title?: string; artist?: string; album?: string; track?: number }): Uint8Array {
  const tag = tags ? buildSmallId3(tags) : new Uint8Array(0);
  const out = new Uint8Array(tag.length + frames * FRAME);
  out.set(tag);
  const text = new TextEncoder().encode(`<${id}>`);
  for (let i = 0; i < frames; i++) {
    const at = tag.length + i * FRAME;
    out.set([0xff, 0xfb, 0x90, 0x64], at);
    out.set(text, at + 60);
  }
  return out;
}
const dec = new TextDecoder('latin1');
/** Die Lieder in einer Datei, in der Reihenfolge, in der sie erklingen. */
export function klang(data: Uint8Array): string {
  const out: string[] = [];
  for (const m of dec.decode(data).matchAll(/<(L\d+)>/g)) if (out.at(-1) !== m[1]) out.push(m[1]);
  return out.join('+') || '?';
}

/* ---------- Welt ---------- */
export interface Phys {
  /** extra:<id> oder own:<fid>. */
  key: string;
  data: { folder: number; mode: number; special: number; special2: number };
  /** Was sie beim Beschreiben spielte. */
  spielt: string[];
  /** Die App hat gesagt, dass sie neu beschrieben werden muss oder nichts mehr spielt. */
  gesagt: boolean;
}
interface MFolder { fid: number; songs: string[]; cover?: string }

const sig = (x: unknown) => JSON.stringify(x);
const norm = (x: unknown): unknown => (Array.isArray(x) ? x.map(norm) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([k]) => k !== 'updatedAt').sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, norm(v)])) : x);
function unterschied(a: unknown, b: unknown, wo = ''): string {
  if (sig(a) === sig(b)) return '';
  if (a && b && typeof a === 'object' && typeof b === 'object') return [...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => unterschied((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${wo}/${k}`)).filter(Boolean).slice(0, 3).join('; ');
  return `${wo}: ${sig(a)} / ${sig(b)}`;
}
const params = (mode: number) => modeByCode(mode)?.params;

/** Wie FaultDir. Reißt es mitten in einer Datei ab, liegt eine halbe da, mit Marke (fsops.rs, Upload); eine alte Datei bleibt heil. */
class Reissleine extends FaultDir {
  constructor(private readonly innen: Dir, private readonly riss: ReturnType<typeof fault>, vorne = '') { super(innen, riss, vorne); this.vorn = vorne; }
  private readonly vorn: string;
  override async dir(name: string, opts?: { create?: boolean }): Promise<Dir> {
    await super.dir(name, opts);
    return new Reissleine(await this.innen.dir(name), this.riss, `${this.vorn}${name}/`);
  }
  override async write(n: string, d: Uint8Array | Blob, o?: never): Promise<void> {
    if (this.riss.mode === 'cut' && this.riss.count === this.riss.n && !(await this.innen.exists(n))) {
      const ganz = d instanceof Uint8Array ? d : new Uint8Array(await d.arrayBuffer());
      const halb = ganz.slice(0, ganz.length >> 1);
      halb.forEach((b, i) => { if (b === 60 || b === 62) halb[i] = 0; });
      await this.innen.write(n, halb);
      await this.innen.write(`${n}.tonuino-open`, new Uint8Array(0));
    }
    return super.write(n, d, o);
  }
}

export class Welt {
  root: MemDir;
  /** Alles, was die App auf die SD-Karte schreibt, geht hier durch: „cut“ zieht die Karte bei der n-ten Änderung heraus. */
  fault = fault('none', 0);
  volRoot: Dir;
  trash: MemDir = memDir({}, 'Papierkorb');
  folders = new Map<number, MFolder>();
  title = new Map<string, string>();
  phys: Phys[] = [];
  /** Was jede Karte der Liste spielen soll. */
  soll = new Map<string, string[]>();
  /** Karten, von denen die App gesagt hat, dass sie so nicht mehr stimmen (Titel liegen nicht mehr hintereinander). */
  kaputt = new Set<string>();
  log: string[] = [];
  n = 0;
  fid = 0;
  /** Lieder, deren Name die App nicht sicher wissen kann (von außen umbenannt). */
  ohneNamen = new Set<string>();
  volId = 'sd';
  constructor(readonly z: Zufall, readonly pure = true) {
    this.root = memDir({}, 'SD');
    this.volRoot = new Reissleine(this.root, this.fault);
  }

  async start(): Promise<void> {
    st.closeCard();
    st.settings.value = { ...st.settings.value, pureNumbers: this.pure, normalizeLoudness: false, findCovers: false, doneSound: false, stripTags: this.z.chance(0.8), joinTracks: true };
    st.platform.value = { kind: 'desktop', os: 'linux', audio: {} as never, volumes: { info: async () => ({}), eject: async () => undefined } } as unknown as Platform;
    startTrash({ dir: async () => this.trash, freeBytes: async () => undefined }, (e) => { throw e; });
    await this.oeffne();
  }

  async oeffne(): Promise<void> {
    st.closeCard();
    await st.openVolume({ id: this.volId, label: 'SD', root: this.volRoot, info: {}, canEject: false } as never);
    if (st.card.value?.status !== 'ready') throw new Fund(`Karte lässt sich nicht öffnen: ${st.card.value?.error}`);
  }

  get scan(): SdScan { return st.card.value!.scan!; }
  get cat(): Catalog { return st.card.value!.catalog!; }
  get key() { return keyOf(st.card.value)!; }
  sd(n: number) { return this.scan.folders.find((f) => f.number === n); }
  nums(min = 1): number[] { return [...this.folders].filter(([, f]) => f.songs.length >= min).map(([n]) => n).sort((a, b) => a - b); }
  note(s: string) { this.log.push(s); }

  neuesLied(album: string, track: number, zusatz = ''): { id: string; src: ByteSource; title: string; data: Uint8Array } {
    const id = `L${++this.n}`;
    // Manchmal gleiche Namen und gleiche Länge, wie „Kapitel 1“ in zwei Hörbüchern.
    const title = this.z.chance(0.15) ? `Kapitel ${track}` : `Lied ${this.n}${zusatz}`;
    const data = lied(id, 2 + Number(id.slice(1)), { title, artist: 'Eva', album, track });
    this.title.set(id, title);
    return { id, title, data, src: memSource(`${String(track).padStart(2, '0')} ${title}.mp3`, data, `${album}/${String(track).padStart(2, '0')} ${title}.mp3`) };
  }

  /** Die Zeilen, wie die Ordner-Seite sie zeigt (zeilenJetzt). */
  async zeilen(n: number): Promise<ShownRow[]> {
    const f = this.sd(n)!;
    const e = this.cat.folders[f.name];
    const tags = await readFolderTags(await this.volRoot.dir(f.name), f.tracks.map((t) => t.name));
    return rowsWithTags(f, e, new Map([...tags].map(([k, v]) => [k.toLowerCase(), v])) as never);
  }

  /* ----- was wirklich auf der Karte liegt ----- */
  async dateien(n: number): Promise<{ name: string; number: number; song: string; size: number }[]> {
    const name = folderName(n);
    if (!(await this.root.exists(name))) return [];
    const d = await this.root.dir(name);
    const out = [];
    for (const e of await d.list()) {
      const m = /^(\d{3})(.*)\.mp3$/i.exec(e.name);
      out.push({ name: e.name, number: m ? Number(m[1]) : -1, song: klang(await d.read(e.name)), size: e.size! });
    }
    return out;
  }
  /** Was die Box bei diesen Kartendaten spielen kann. */
  async box(d: Phys['data']): Promise<string[]> {
    if (!d.folder) return [];
    const f = (await this.dateien(d.folder)).filter((x) => x.number > 0).sort((a, b) => a.number - b.number);
    const p = params(d.mode);
    const at = (n: number) => f.find((x) => x.number === n)?.song;
    if (p === 'track') return [at(d.special)].filter((x): x is string => !!x);
    if (p === 'range') { const o: string[] = []; for (let i = d.special; i <= d.special2; i++) { const s = at(i); if (s) o.push(s); } return o; }
    return f.map((x) => x.song);
  }
  /** Alle Karten der Liste mit ihren Daten. */
  liste(): { key: string; data: Phys['data']; label: string }[] {
    const c = this.cat;
    const out: { key: string; data: Phys['data']; label: string }[] = [];
    for (const [n, f] of this.folders) {
      const d = folderCardData(n, c.folders[folderName(n)]?.card, c.folders[folderName(n)]?.kind);
      out.push({ key: `own:${f.fid}`, data: { folder: n, mode: d.mode, special: d.special ?? 0, special2: d.special2 ?? 0 }, label: `Ordner ${n}` });
    }
    for (const x of c.extraCards) out.push({ key: `extra:${x.id}`, data: { folder: x.folder, mode: x.mode, special: x.special, special2: x.special2 }, label: x.label });
    return out;
  }
  /** „Karten beschreiben“: die Karte in der Hand bekommt, was in der Liste steht. */
  async beschreibe(keys?: ReadonlySet<string>): Promise<void> {
    for (const x of this.liste()) {
      if (keys && !keys.has(x.key)) continue;
      this.phys = this.phys.filter((p) => p.key !== x.key);
      this.kaputt.delete(x.key);
      this.phys.push({ key: x.key, data: { ...x.data }, spielt: await this.box(x.data), gesagt: !this.folders.has(x.data.folder) });
    }
  }
  sage(keys: Iterable<string>) { const s = new Set(keys); for (const p of this.phys) if (s.has(p.key)) p.gesagt = true; }
  ownKey(n: number) { return `own:${this.folders.get(n)?.fid}`; }
  sageChanges(l: readonly CardChange[], fids?: ReadonlyMap<number, number>) { this.sage(l.map((x) => (x.id === undefined ? `own:${fids?.get(x.folder) ?? this.folders.get(x.folder)?.fid}` : `extra:${x.id}`))); return l; }

  /* ----- Prüfen ----- */
  /** `frei`: Karten, deren Inhalt sich ändern durfte (gerade eingestellt). `neu`: gerade dazugekommene Lieder. */
  async pruefe(o: { neu?: ReadonlySet<string>; split?: ReadonlySet<string>; was: string; auch?: ReadonlyMap<string, string[]> }): Promise<void> {
    const fehl: string[] = [];
    const neu = o.neu ?? new Set<string>();
    for (const k of o.split ?? []) {
      // „Liegen nicht mehr hintereinander“ darf die App nur sagen, wenn es stimmt.
      const x = this.liste().find((y) => y.key === k), a = this.soll.get(k);
      if (x && a && a.length > 1 && !/verschieben|zusammenfügen/.test(o.was) && params(x.data.mode) === 'range') {
        const at = (this.folders.get(x.data.folder)?.songs ?? []).flatMap((s, i) => (a.includes(s) ? [i] : []));
        if (at.length && at.at(-1)! - at[0] === at.length - 1) fehl.push(`Karte „${x.label}“ gilt als verstreut, ihre Lieder liegen aber hintereinander (${sig(x.data)})`);
      }
      this.kaputt.add(k);
    }
    // 1. Lieder und Reihenfolge
    const names = (await this.root.list()).filter((e) => e.kind === 'directory').map((e) => e.name);
    for (const n of names) if (!/^\d\d$/.test(n) && n !== 'mp3' && n !== 'advert') fehl.push(`Hilfsordner ${n} bleibt liegen`);
    for (const e of await this.root.list()) if (e.kind === 'file' && !/^tonuino-studio/.test(e.name)) fehl.push(`Datei ${e.name} bleibt im Hauptordner liegen`);
    for (const n of names.filter((x) => /^\d\d$/.test(x)).map(Number)) if (!this.folders.has(n)) fehl.push(`Ordner ${n} sollte es nicht geben`);
    for (const [n, f] of this.folders) {
      const da = await this.dateien(n);
      const lieder = da.map((x) => x.song);
      if (sig(lieder) !== sig(f.songs)) fehl.push(`Ordner ${n}: auf der Karte ${lieder.join(' ')}, erwartet ${f.songs.join(' ')}`);
      if (sig(da.map((x) => x.number)) !== sig(da.map((_, i) => i + 1))) fehl.push(`Ordner ${n}: Nummern ${da.map((x) => x.name).join(' ')}`);
      // 2. Namen
      const sf = this.sd(n);
      const entry = this.cat.folders[folderName(n)];
      if (sf) {
        const rows = trackRows(sf, entry);
        for (const x of da) {
          const r = rows.find((y) => y.file === x.name);
          const t = this.title.get(x.song);
          if (!this.ohneNamen.has(x.song) && t !== undefined && r?.title !== t) fehl.push(`Ordner ${n}/${x.name}: heißt „${r?.title}“ statt „${t}“`);
        }
        if (entry && entry.fingerprint === folderFingerprint(sf) && !da.some((x) => this.ohneNamen.has(x.song)) && entry.tracks.length !== da.length) fehl.push(`Ordner ${n}: ${entry.tracks.length} Einträge in der Liste, ${da.length} Dateien`);
        const t = this.title.get(`F${f.fid}`);
        if (t !== undefined && entry?.title !== t) fehl.push(`Ordner ${n} heißt „${entry?.title}“ statt „${t}“`);
      }
      // 3. Cover
      const bild = entry?.cover ? st.card.value!.covers.get(entry.cover) : undefined;
      const ist = bild ? dec.decode(bild) : undefined;
      if (ist !== f.cover) fehl.push(`Ordner ${n}: Cover ${ist}, erwartet ${f.cover}`);
    }
    // 4. Was die App weiß, ist, was auf der Karte liegt
    const frisch = await scanSd(this.root);
    if (sig([frisch.folders, frisch.tempDirs]) !== sig([this.scan.folders, this.scan.tempDirs])) fehl.push('Der eingelesene Stand der App passt nicht zur SD-Karte');
    const auf = await loadCatalog(this.root);
    if (auf && sig(norm(JSON.parse(serializeCatalog(auf)))) !== sig(norm(JSON.parse(serializeCatalog(this.cat))))) fehl.push(`Die Namensliste auf der SD-Karte ist eine andere als in der App: ${unterschied(norm(JSON.parse(serializeCatalog(auf))), norm(JSON.parse(serializeCatalog(this.cat))))}`);
    for (const f of frisch.folders) if (isOutOfOrder(f.tracks)) fehl.push(`Ordner ${f.number}: liegt in falscher Reihenfolge auf der Karte`);
    const schlimm = checkHealth(frisch, st.healthContext(st.card.value!)).issues.filter((i) => i.severity === 'error');
    for (const i of schlimm) if (!/advert|mp3|system/.test(i.id)) fehl.push(`SD-Karte prüfen meldet: ${i.title}`);
    // 5. Karten der Liste
    const liste = this.liste();
    for (const x of liste) {
      const jetzt = await this.box(x.data);
      const alt = this.soll.get(x.key);
      const p = params(x.data.mode);
      if (alt?.length && (p === 'track' || p === 'range') && !this.kaputt.has(x.key)) {
        const ordner = new Set(this.folders.get(x.data.folder)?.songs ?? []);
        const rest = alt.filter((s) => ordner.has(s));
        const fehlt = rest.filter((s) => !jetzt.includes(s));
        const fremd = jetzt.filter((s) => !alt.includes(s) && !neu.has(s));
        // Nach „Rückgängig“ darf sie auch wieder spielen, was sie vor dem Löschen spielte.
        const wieder = o.auch?.get(x.key);
        const eigeneLeer = x.key.startsWith('own:') && !rest.length;
        if ((fehlt.length || fremd.length) && !eigeneLeer && !(wieder && sig([...wieder].sort()) === sig([...jetzt].sort()))) fehl.push(`Liste: „${x.label}“ (${sig(x.data)}) spielt ${jetzt.join(' ') || 'nichts'}, sollte ${rest.join(' ') || '(alles weg)'}`);
      }
      this.soll.set(x.key, jetzt);
    }
    for (const k of [...this.kaputt]) if (!liste.some((x) => x.key === k)) this.kaputt.delete(k);
    for (const k of [...this.soll.keys()]) if (!liste.some((x) => x.key === k)) this.soll.delete(k);
    // 6. Karten in der Hand
    for (const k of this.phys) {
      if (k.gesagt) continue;
      const jetzt = await this.box(k.data);
      const p = params(k.data.mode);
      const x = liste.find((y) => y.key === k.key);
      if (p === 'track' || p === 'range') {
        const gibts = new Set([...this.folders.values()].flatMap((f) => f.songs));
        const rest = k.spielt.filter((s) => gibts.has(s));
        const falsch = jetzt.filter((s) => !k.spielt.includes(s) && !neu.has(s));
        const fehlt = rest.filter((s) => !jetzt.includes(s));
        if (k.spielt.length && (falsch.length || fehlt.length)) fehl.push(`STILL FALSCH: beschriebene Karte ${k.key} (${sig(k.data)}) spielt ${jetzt.join(' ') || 'nichts'}, gemeint ${k.spielt.join(' ')}, und die App sagt nichts`);
        else k.spielt = jetzt;
      }
      if (x && sig(x.data) !== sig(k.data)) fehl.push(`STILL ANDERS: Karte ${k.key} in der Liste ${sig(x.data)}, in der Hand ${sig(k.data)}, und die App sagt nichts`);
      if (!x) fehl.push(`Karte ${k.key} ist aus der Liste verschwunden, ohne dass die App es sagt`);
    }
    if (fehl.length) throw new Fund(`Nach „${o.was}“:\n- ${fehl.join('\n- ')}`);
  }

  /* ---------- Schritte ---------- */
  tripwire?: () => void;

  async neuesAlbum(): Promise<void> {
    const z = this.z, k = 1 + z.int(6), name = `Album ${++this.fid}`, fid = this.fid;
    const l = Array.from({ length: k }, (_, i) => this.neuesLied(name, i + 1));
    resetImport();
    await addSources(l.map((x) => x.src));
    const albums = session.value.albums;
    if (albums.length !== 1) throw new Fund(`Ein Album wurde zu ${albums.length}`);
    const n = albums[0].target;
    this.note(`neues Album ${name} → Ordner ${n}: ${l.map((x) => x.id).join(' ')}`);
    await runImport();
    this.importOk();
    this.folders.set(n, { fid, songs: l.map((x) => x.id) });
    this.title.set(`F${fid}`, name);
    await this.pruefe({ was: this.log.at(-1)!, neu: new Set(l.map((x) => x.id)) });
  }
  importOk() {
    const r = session.value.result;
    if (!r || r.error || r.cancelled || r.refused.length || r.skipped.length) throw new Fund(`Hinzufügen ging nicht: ${sig(r)}`);
  }

  async dazu(): Promise<void> {
    const z = this.z, n = z.pick(this.nums(0)), f = this.folders.get(n)!;
    const k = 1 + z.int(3), album = this.title.get(`F${f.fid}`) ?? 'x';
    const l = Array.from({ length: k }, (_, i) => this.neuesLied(album, f.songs.length + i + 1));
    const direkt = z.chance(0.5);
    resetImport(direkt ? n : undefined);
    await addSources(l.map((x) => x.src));
    if (!direkt) for (const a of session.value.albums) updateAlbum(a.id, { target: n, append: true });
    const oldMax = f.songs.length, at = z.int(oldMax + 1);
    this.note(`dazu in Ordner ${n} an Stelle ${at + 1}: ${l.map((x) => x.id).join(' ')}`);
    await runImport();
    this.importOk();
    // anDieStelle (hinzuteile.ts)
    if (at < oldMax) {
      const scan = this.scan, fo = this.sd(n)!;
      const sorted = [...fo.tracks].sort((x, y) => x.number - y.number);
      const alt = sorted.filter((t) => t.number <= oldMax).map((t) => t.name), neue = sorted.filter((t) => t.number > oldMax).map((t) => t.name);
      const list = [...alt.slice(0, at), ...neue, ...alt.slice(at)];
      const plan = planReorder(fo, list, { pureNumbers: this.pure, tempDirs: scan.tempDirs });
      if (plan.leftovers.length) throw new Fund(plan.leftovers[0]);
      const run = await st.runRepair(plan, { kind: 'order', key: this.key, folders: () => [n], order: { folder: n, list, added: neue } });
      if (run.result.error) throw new Fund(run.result.error.message);
      this.sageChanges(run.cards);
    }
    f.songs.splice(at, 0, ...l.map((x) => x.id));
    await this.pruefe({ was: this.log.at(-1)!, neu: new Set(l.map((x) => x.id)) });
  }

  /** reiheSpeichern (fach.ts) mit „Rückgängig“ oder ohne. */
  async reihe(art: 'sortieren' | 'löschen' | 'beides'): Promise<void> {
    const z = this.z, n = z.pick(this.nums(art === 'sortieren' ? 2 : 1)), f = this.folders.get(n)!;
    const ff = this.sd(n)!, alle = await this.zeilen(n);
    const weg = art === 'sortieren' ? [] : z.some(alle, 1 + z.int(Math.min(3, alle.length)));
    let bleibt = alle.filter((r) => !weg.includes(r));
    if (art !== 'löschen') bleibt = z.chance(0.5) ? z.shuffle(bleibt) : (() => { const l = [...bleibt]; const [x] = l.splice(z.int(l.length), 1); l.splice(z.int(l.length + 1), 0, x); return l.filter(Boolean); })();
    const liste = bleibt.map((r) => r.file);
    const neueReihe = liste.join('/') !== alle.filter((r) => liste.includes(r.file)).map((r) => r.file).join('/');
    const songOf = new Map(alle.map((r, i) => [r.file, f.songs[i]]));
    const undo = weg.length > 0 && z.chance(0.5);
    const dazwischen = undo && z.chance(0.4);
    this.note(`Ordner ${n} ${art}: weg ${weg.map((r) => songOf.get(r.file)).join(' ') || '-'}; neu ${liste.map((x) => songOf.get(x)).join(' ') || 'leer'}${undo ? (dazwischen ? '; dazwischen etwas anderes, dann Rückgängig' : '; Rückgängig') : ''}`);
    const was = this.log.at(-1)!;
    const vorherKarten = sig(this.liste().sort((a, b) => (a.key < b.key ? -1 : 1))), vorherKaputt = new Set(this.kaputt), vorherSongs = [...f.songs], vorherSoll = new Map(this.soll), vorherPhys = structuredClone(this.phys);
    const plan = planReorder(ff, liste, { pureNumbers: this.pure, tempDirs: this.scan.tempDirs });
    if (plan.leftovers.length) throw new Fund(plan.leftovers[0]);
    const kopie = weg.length ? await keepTracks(n, weg.map((r) => r.file), { key: this.key, rows: weg }) : null;
    const run = await st.runRepair(plan, { kind: 'order', key: this.key, prepare: (c) => applyShownRows(c, n, bleibt, { fill: true }), folders: () => [n], order: { folder: n, list: liste } });
    if (run.result.error) throw new Fund(run.result.error.message);
    const geloescht = await kopie?.removed();
    this.sageChanges(run.cards);
    f.songs = liste.map((x) => songOf.get(x)!);
    await this.pruefe({ was, split: new Set(run.cards.filter((x) => x.how !== 'moved').map((x) => (x.id === undefined ? this.ownKey(n) : `extra:${x.id}`))) });
    if (!undo || !geloescht) return;
    if (!geloescht.length) throw new Fund(`${was}: nichts zum Zurückholen`);
    if (dazwischen) { const nn = f.songs.length; await this.irgendwas(['dazu', 'sortieren', 'karte', 'titel', 'album', 'nummer']); void nn; }
    // „Rückgängig“ (fach.ts)
    const noch = st.card.value?.catalog ? cardsStillSo(this.cat, run.cards) : [];
    const key = this.key;
    const back = [];
    for (const e of geloescht) back.push(await putBackOnCard(e, { key }));
    for (const b of back) if (b.error) throw new Fund(`Rückgängig: ${b.error}`);
    const ganz = noch.length > 0 && allBack([...ff.tracks].sort((a, b) => a.number - b.number), st.card.value?.scan?.folders.find((x) => x.number === n));
    if (ganz) await st.updateCatalog((c) => undoCardChanges(c, noch, true), { key });
    const nachher = cardsAfterUndo(this.cat, run.cards, back.flatMap((b) => b.cards ?? []), ganz);
    this.note(`  Rückgängig von: ${was}`);
    await this.zurueckModell(back.map((b) => b.folder), weg.map((r) => songOf.get(r.file)!));
    if (!dazwischen && !neueReihe) {
      if (sig(this.folders.get(n)!.songs) !== sig(vorherSongs)) throw new Fund(`Nach Rückgängig andere Reihenfolge in Ordner ${n}: ${this.folders.get(n)!.songs.join(' ')} statt ${vorherSongs.join(' ')}\n(${was})`);
      if (sig(this.liste().sort((a, b) => (a.key < b.key ? -1 : 1))) !== vorherKarten) throw new Fund(`Nach Rückgängig andere Karten: ${sig(this.liste())}\nvorher ${vorherKarten}\n(${was})`);
      this.soll = vorherSoll;
      this.phys = vorherPhys;
      this.kaputt = vorherKaputt;
    } else {
      // „Rückgängig“ heißt für die Leute: wie vorher. Was beim Löschen gesagt wurde, gilt nicht mehr; stimmt eine Karte trotzdem nicht, muss es die App sagen.
      // Eine Karte, die in den Sekunden vor „Rückgängig“ beschrieben wurde und deren Zahl wieder die alte ist, kann die App nicht kennen.
      for (const p of this.phys) if (!p.gesagt && run.cards.some((x) => (x.id === undefined ? this.ownKey(n) : `extra:${x.id}`) === p.key) && !vorherPhys.some((x) => x.key === p.key && sig(x.data) === sig(p.data))) p.gesagt = true;
      const gesagtHier = new Set(run.cards.map((x) => (x.id === undefined ? this.ownKey(n) : `extra:${x.id}`)));
      for (const p of this.phys) { if (!gesagtHier.has(p.key)) continue; const a = vorherPhys.find((x) => x.key === p.key); if (a && sig(a.data) === sig(p.data)) { p.gesagt = a.gesagt; p.spielt = a.spielt; } }
      this.sageChanges(nachher);
      for (const x of nachher) if (x.how === 'split') this.kaputt.add(x.id === undefined ? this.ownKey(x.folder) : `extra:${x.id}`);
    }
    await this.pruefe({ was: this.log.at(-1)!, neu: new Set(weg.map((r) => songOf.get(r.file)!)), auch: vorherSoll });
  }
  /** Nach dem Zurückholen: wo die Lieder liegen, sagt die Karte; verloren oder doppelt darf keins sein. */
  async zurueckModell(ordner: readonly number[], lieder: readonly string[]): Promise<void> {
    const erwartet = [...[...this.folders.values()].flatMap((f) => f.songs), ...lieder].sort();
    for (const n of new Set(ordner)) {
      const songs = (await this.dateien(n)).map((x) => x.song);
      const f = this.folders.get(n);
      if (f) {
        // Was schon da war, behält seine Reihenfolge.
        const rest = songs.filter((s) => f.songs.includes(s));
        if (sig(rest) !== sig(f.songs)) throw new Fund(`Zurückholen hat Ordner ${n} umsortiert: ${songs.join(' ')}, vorher ${f.songs.join(' ')}`);
        f.songs = songs;
      } else { this.folders.set(n, { fid: ++this.fid, songs }); this.title.set(`F${this.fid}`, this.cat.folders[folderName(n)]?.title ?? ''); const b = this.cat.folders[folderName(n)]?.cover; if (b) this.folders.get(n)!.cover = dec.decode(st.card.value!.covers.get(b)); }
    }
    const jetzt = [...this.folders.values()].flatMap((f) => f.songs).sort();
    if (sig(jetzt) !== sig(erwartet)) throw new Fund(`Lieder verloren oder doppelt: ${jetzt.join(' ')}, erwartet ${erwartet.join(' ')}`);
  }

  /** „Gelöschtes zurückholen …“ später aus der Liste. */
  async papierkorb(): Promise<void> {
    const e = this.z.pick(deletedHere.peek());
    if (!e) return this.fault.mode === 'cut' ? this.cover() : this.irgendwas();
    await this.hole(e, 'aus der Liste');
  }
  weg = new Map<string, { songs: string[]; f?: MFolder; n: number }>();
  holt?: string;
  async hole(e: TrashEntry, wie: string): Promise<void> {
    this.holt = e.id;
    this.note(`zurückholen ${wie}: ${e.kind} ${e.titles.join(', ') || e.title} (Ordner ${e.folder})`);
    const r = await putBackOnCard(e, { key: this.key });
    if (r.error) throw new Fund(`Zurückholen: ${r.error}`);
    const lieder = e.kind === 'folder' ? this.weg.get(e.id)!.songs : await this.liederVon(e, r.folder);
    const g = this.weg.get(e.id);
    if (e.kind === 'folder' && g && !this.folders.has(r.folder)) {
      const songs = (await this.dateien(r.folder)).map((x) => x.song);
      if (sig(songs) !== sig(g.songs)) throw new Fund(`Ordner ${e.folder} kam anders zurück: ${songs.join(' ')} statt ${g.songs.join(' ')}`);
      this.folders.set(r.folder, { fid: g.f!.fid, songs, cover: g.f!.cover });
      // Die Karten von damals: gleiche Nummer spielt wieder, andere Nummer wurde gesagt („Liegt jetzt in Ordner …“).
      if (r.folder !== g.n) this.sage([`own:${g.f!.fid}`, ...this.cat.extraCards.filter((x) => x.folder === r.folder).map((x) => `extra:${x.id}`)]);
      for (const x of e.cards) { const alt = this.sollWeg.get(`extra:${x.id}`); if (alt) this.soll.set(`extra:${x.id}`, alt); }
    } else await this.zurueckModell([r.folder], lieder);
    if (r.cards) this.sageChanges(r.cards);
    if (!r.same) this.sage(e.cards.map((x) => `extra:${x.id}`));
    for (const x of e.cards) { const alt = this.sollWeg.get(`extra:${x.id}`); if (alt) this.soll.set(`extra:${x.id}`, alt); }
    await this.pruefe({ was: this.log.at(-1)!, neu: new Set(lieder) });
  }
  cat0!: Catalog;
  liste0: ReturnType<Welt['liste']> = [];
  sollWeg = new Map<string, string[]>();
  async liederVon(_e: TrashEntry, n: number): Promise<string[]> {
    const schon = new Set([...this.folders.values()].flatMap((f) => f.songs));
    return (await this.dateien(n)).map((x) => x.song).filter((s) => !schon.has(s));
  }

  async ordnerWeg(): Promise<void> {
    const z = this.z, viele = z.chance(0.2) ? 2 : 1, l = z.some(this.nums(0), viele);
    const undo = z.chance(0.5);
    this.note(`Ordner löschen ${l.join(', ')}${undo ? ', Rückgängig' : ''}`);
    const vorher = { folders: new Map([...this.folders].map(([k, v]) => [k, { ...v, songs: [...v.songs] }])), soll: new Map(this.soll), phys: structuredClone(this.phys), liste: sig(this.liste().sort((a, b) => a.key.localeCompare(b.key))) };
    for (const [k, v] of this.soll) this.sollWeg.set(k, v);
    const keys = this.liste().filter((x) => l.includes(x.data.folder)).map((x) => x.key);
    const r = await deleteFolders(l, { key: this.key, keep: true });
    if (r.error) throw new Fund(`Ordner löschen: ${r.error}`);
    if (r.kept.length !== l.length) throw new Fund(`Nur ${r.kept.length} von ${l.length} Ordnern lassen sich zurückholen`);
    for (const e of r.kept) this.weg.set(e.id, { songs: this.folders.get(e.folder)!.songs, f: this.folders.get(e.folder), n: e.folder });
    for (const n of l) this.folders.delete(n);
    this.sage(keys);
    await this.pruefe({ was: this.log.at(-1)! });
    if (!undo) return;
    for (const e of r.kept) await this.hole(e, 'sofort');
    if (sig([...this.folders].sort((a, b) => a[0] - b[0])) !== sig([...vorher.folders].sort((a, b) => a[0] - b[0]))) throw new Fund('Nach Rückgängig liegen die Ordner anders');
    const jetzt = sig(this.liste().sort((a, b) => a.key.localeCompare(b.key)));
    if (jetzt !== vorher.liste) throw new Fund(`Nach Rückgängig andere Karten: ${jetzt}\nvorher ${vorher.liste}`);
    this.soll = vorher.soll; this.phys = vorher.phys;
    await this.pruefe({ was: `${this.log.at(-1)!} (Karten wie vorher)` });
  }

  async verschiebe(): Promise<void> {
    const z = this.z, von = z.pick(this.nums(1));
    const ziele = this.nums(0).filter((n) => n !== von), frei = newMoveTarget(this.scan, this.cat);
    const nach = ziele.length && z.chance(0.7) ? z.pick(ziele) : frei;
    if (!nach) return;
    const f = this.folders.get(von)!, rows = await this.zeilen(von);
    const files = z.some(rows, 1 + z.int(Math.min(3, rows.length))).map((r) => r.file);
    const songs = rows.flatMap((r, i) => (files.includes(r.file) ? [f.songs[i]] : []));
    this.note(`verschieben ${songs.join(' ')} von Ordner ${von} nach ${nach}${this.folders.has(nach) ? '' : ' (neu)'}`);
    const plan = planMove({ scan: this.scan, catalog: this.cat, from: von, files, to: nach, pureNumbers: this.pure });
    if (plan.problem) throw new Fund(plan.problem);
    const vorher = new Map(this.liste().map((x) => [x.key, x]));
    const name = plan.created ? `Ausgelagert ${++this.fid}` : undefined;
    const aus = await moveOnCard(plan, { rows, title: name ?? this.cat.folders[folderName(nach)]?.title, key: this.key });
    if (aus.error) throw new Fund(`Verschieben: ${aus.error}`);
    f.songs = f.songs.filter((s) => !songs.includes(s));
    if (plan.created) { this.folders.set(nach, { fid: this.fid, songs: [] }); this.title.set(`F${this.fid}`, name!); }
    this.folders.get(nach)!.songs.push(...songs);
    // Gesagt wird nur eine Zahl („… Karten spielen einzelne Titel daraus: neu beschreiben“).
    const anders = new Set<string>();
    for (const x of this.liste()) { const a = vorher.get(x.key); if (a && sig(a.data) !== sig(x.data)) anders.add(x.key); }
    // Auch eine Karte, deren Zahl gleich blieb, kann jetzt andere Lieder spielen.
    for (const p of this.phys) {
      if (p.gesagt) continue;
      const jetzt = await this.box(p.data), pp = params(p.data.mode);
      if ((pp === 'track' || pp === 'range') && p.spielt.length && (jetzt.some((s) => !p.spielt.includes(s)) || p.spielt.some((s) => !jetzt.includes(s)))) anders.add(p.key);
    }
    for (const k of vorher.keys()) if (!this.liste().some((x) => x.key === k)) anders.add(k);
    if (aus.cards < anders.size) throw new Fund(`${this.log.at(-1)!}: ${anders.size} Karten spielen etwas anderes (${[...anders].join(', ')}), die App sagt ${aus.cards}\nListe vorher ${sig([...vorher.values()])}\nnachher ${sig(this.liste())}`);
    if (!aus.cards) { await this.pruefe({ was: this.log.at(-1)!, split: anders, neu: new Set(songs) }); return; }
    this.sage(anders);
    await this.pruefe({ was: this.log.at(-1)!, split: anders, neu: new Set(songs) });
  }

  async nummer(): Promise<void> {
    const z = this.z, n = z.pick(this.nums(0)), frei = renumberTargets(this.scan, this.cat), belegt = swapTargets(this.scan, n);
    const swap = belegt.length > 0 && z.chance(0.5), to = swap ? z.pick(belegt) : z.pick(frei.slice(0, 8));
    if (!to) return;
    this.note(swap ? `Ordner ${n} und ${to} tauschen` : `Ordner ${n} bekommt Nummer ${to}`);
    const plan = swap ? planSwapFolders(this.scan, n, to) : planRenumberFolder(this.scan, n, to, this.cat);
    if (!plan.steps.length) { if (plan.leftovers.length) this.note(`  geht nicht: ${plan.leftovers[0]}`); return; }
    const key = this.key;
    const betroffen = this.liste().filter((x) => x.data.folder === n || (swap && x.data.folder === to)).map((x) => x.key);
    if (swap && this.cat.swap) await st.updateCatalog((c) => { delete c.swap; }, { key });
    const run = await st.runRepair(plan, { kind: 'repair', key, ...(swap ? {} : { prepare: (c, done) => { if (done.length) moveExtraCards(c, n, to); } }), folders: (done) => (done.length ? (swap ? [n, to] : [to]) : []) });
    if (run.result.error) throw new Fund(run.result.error.message);
    if (swap) await st.swapCover(n, to, key); else await st.renumberCover(n, to, key);
    const a = this.folders.get(n)!, b = this.folders.get(to);
    this.folders.set(to, a);
    if (swap) this.folders.set(n, b!); else this.folders.delete(n);
    this.sage(betroffen);
    await this.pruefe({ was: this.log.at(-1)! });
  }

  async packe(): Promise<void> {
    const z = this.z, l = z.some(this.nums(1), 2 + z.int(2));
    if (l.length < 2) return;
    const s = st.card.value!;
    const titel = new Map<string, Map<string, string>>();
    for (const n of l) titel.set(folderName(n), new Map((await this.zeilen(n)).map((r) => [r.file.toLowerCase(), r.title])));
    const plan = planPack({ scan: this.scan, catalog: this.cat, numbers: l, order: l, name: `Reihe ${++this.fid}`, profile: st.profile.value, pureNumbers: this.pure, covers: new Set(s.covers.keys()), trackTitles: titel });
    this.note(`Reihe packen: Ordner ${l.join(', ')}${plan.problems.length ? ` geht nicht: ${plan.problems[0]}` : ''}`);
    if (plan.problems.length) return;
    const g = plan.groups[0];
    if (plan.groups.length !== 1) throw new Fund('mehr als eine Gruppe');
    const vorherExtras = this.cat.extraCards.filter((x) => l.includes(x.folder)).map((x) => `extra:${x.id}`);
    const o = await packOnCard(plan, { key: this.key });
    if (o.error) throw new Fund(`Packen: ${o.error}`);
    const songs = g.order.flatMap((n) => this.folders.get(n)!.songs);
    const own = l.map((n) => this.ownKey(n)), cover = this.folders.get(g.target)!.cover;
    for (const n of l) this.folders.delete(n);
    this.folders.set(g.target, { fid: this.fid, songs, cover });
    this.title.set(`F${this.fid}`, g.title);
    // „Karten einrichten“ für alle Folgen: die alten Ordnerkarten gelten als gesagt.
    this.sage([...own, ...o.cards.map((x) => `extra:${x}`)]);
    const da = new Set(this.cat.extraCards.map((x) => `extra:${x.id}`));
    // Weitere Karten für den ganzen Ordner gehen in den Folgen-Karten auf.
    this.sage(vorherExtras.filter((k) => !da.has(k) && !['track', 'range'].includes(params(this.phys.find((p) => p.key === k)?.data.mode ?? 0) ?? '')));
    await this.pruefe({ was: this.log.at(-1)! });
  }

  async karte(): Promise<void> {
    const z = this.z, n = z.pick(this.nums(1)), anz = this.folders.get(n)!.songs.length, art = z.int(5);
    if (art === 0 && this.cat.extraCards.length) {
      const x = z.pick(this.cat.extraCards);
      this.note(`Karte „${x.label}“ aus der Liste löschen`);
      await st.updateCatalog((c) => { c.extraCards = c.extraCards.filter((y) => y.id !== x.id); }, { key: this.key });
      this.phys = this.phys.filter((p) => p.key !== `extra:${x.id}`);
      return this.pruefe({ was: this.log.at(-1)! });
    }
    const a = 1 + z.int(anz), b = a + z.int(anz - a + 1);
    const d = z.chance(0.5) ? { mode: 4, special: a, special2: 0 } : { mode: z.pick([7, 8, 9]), special: a, special2: b };
    if (art === 1) {
      const wert = z.chance(0.3) ? { mode: z.pick([1, 2, 3, 5]), special: 0, special2: 0 } : d;
      this.note(`Karte von Ordner ${n}: ${sig(wert)}`);
      await st.updateCatalog((c) => { const e = (c.folders[folderName(n)] ??= emptyEntry(n)); applyFolderCard(e, wert); }, { key: this.key });
      this.soll.delete(this.ownKey(n));
      await this.beschreibe(new Set([this.ownKey(n)]));
      return this.pruefe({ was: this.log.at(-1)! });
    }
    const vorher = new Set(this.cat.extraCards.map((x) => x.id));
    this.note(`weitere Karte für Ordner ${n}: ${sig(d)}`);
    await addExtraCards([{ data: { folder: n, ...d }, label: d.mode === 4 ? (z.chance(0.5) ? `Titel ${a}` : this.title.get(this.folders.get(n)!.songs[a - 1]) ?? 'x') : `Titel ${a} bis ${b}` }], this.key);
    const ids = this.cat.extraCards.filter((x) => !vorher.has(x.id)).map((x) => `extra:${x.id}`);
    if (z.chance(0.85)) await this.beschreibe(new Set(ids));
    await this.pruefe({ was: this.log.at(-1)! });
  }

  async titel(): Promise<void> {
    const z = this.z, n = z.pick(this.nums(1)), f = this.folders.get(n)!, name = folderName(n);
    if (z.chance(0.3)) {
      const t = `Umbenannt ${++this.n}`;
      this.note(`Ordner ${n} heißt jetzt „${t}“`);
      await st.updateCatalog((c) => { const e = c.folders[name] ?? (c.folders[name] = emptyEntry(n)); e.title = t; e.updatedAt = Date.now(); }, { touchFolders: [], key: this.key });
      this.title.set(`F${f.fid}`, t);
    } else {
      const rows = await this.zeilen(n), i = z.int(rows.length), t = `Neuer Name ${++this.n}`;
      this.note(`Titel ${f.songs[i]} in Ordner ${n} heißt jetzt „${t}“`);
      await st.updateCatalog((c) => {
        const en = c.folders[name] ?? (c.folders[name] = emptyEntry(n));
        const tr = en.tracks.find((x) => x.file.toLowerCase() === rows[i].file.toLowerCase());
        if (tr) { tr.title = t || undefined; delete tr.titleAuto; } else en.tracks.push({ file: rows[i].file, title: t || undefined });
      }, { touchFolders: [n], key: this.key });
      this.title.set(f.songs[i], t);
      this.ohneNamen.delete(f.songs[i]);
    }
    await this.pruefe({ was: this.log.at(-1)! });
  }

  async cover(): Promise<void> {
    const n = this.z.pick(this.nums(0)), f = this.folders.get(n)!, weg = f.cover && this.z.chance(0.3);
    const bild = weg ? undefined : `BILD${++this.n}`;
    this.note(`Cover von Ordner ${n}: ${bild ?? 'weg'}`);
    await st.setCover(n, bild ? new TextEncoder().encode(bild) : null, 'image/jpeg', undefined, undefined, this.key);
    f.cover = bild;
    await this.pruefe({ was: this.log.at(-1)! });
  }

  async zusammen(): Promise<void> {
    const z = this.z, l = this.nums(2);
    if (!l.length) return;
    const n = z.pick(l), f = this.folders.get(n)!, rows = await this.zeilen(n);
    const wahl = new Set(z.some(rows, 2 + z.int(Math.min(2, rows.length - 1))).map((r) => r.file));
    const songOf = new Map(rows.map((r, i) => [r.file, f.songs[i]]));
    const p = planJoin(rows, wahl);
    if (p.problem) return;
    this.note(`Ordner ${n}: zusammenfügen ${p.files.map((x) => songOf.get(x)).join(' ')}`);
    const before = this.sd(n)!, key = this.key;
    const dir = await this.volRoot.dir(folderName(n));
    // mergeMp3Files: ohne Umwandeln hängt es die Rahmen aneinander.
    const teile = await Promise.all(p.files.map(async (x) => { const d = await dir.read(x); const at = dec.decode(d).indexOf('\xff\xfb\x90\x64'); return d.subarray(at); }));
    const titel = `Zusammen ${++this.n}`, tag = buildSmallId3({ title: titel });
    const data = new Uint8Array(tag.length + teile.reduce((s, x) => s + x.length, 0));
    data.set(tag); let at = tag.length; for (const t of teile) { data.set(t, at); at += t.length; }
    const erst = rows.find((r) => r.file === p.first)! as ShownRow & { size: number };
    await writeGuard.during('tracks', () => st.workOnCard(key, async (root) => {
      await (await root.dir(folderName(n))).write(p.first, data);
      await afterRewrite(dir, n, before, [{ file: p.first, oldSize: erst.size, size: data.length, durationSec: 1, title: titel }], key);
    }));
    const ff = this.sd(n)!, alle = await this.zeilen(n);
    const bleibt = p.order.map((x) => alle.find((r) => r.file === x)!);
    const plan = planReorder(ff, p.order, { pureNumbers: this.pure, tempDirs: this.scan.tempDirs });
    const run = await st.runRepair(plan, { kind: 'order', key, prepare: (c) => applyShownRows(c, n, bleibt, { fill: true }), folders: () => [n], order: { folder: n, list: p.order, merged: p.first } });
    if (run.result.error) throw new Fund(run.result.error.message);
    const neu = p.files.map((x) => songOf.get(x)!).join('+'), teil = new Set(p.files.map((x) => songOf.get(x)!));
    this.title.set(neu, titel);
    f.songs = p.order.map((x) => (x === p.first ? neu : songOf.get(x)!));
    const um = (s: string[]) => [...new Set(s.map((x) => (teil.has(x) ? neu : x)))];
    for (const [k, v] of this.soll) this.soll.set(k, um(v));
    for (const k of this.phys) k.spielt = um(k.spielt);
    this.sageChanges(run.cards);
    await this.pruefe({ was: this.log.at(-1)!, split: new Set(run.cards.filter((x) => x.how === 'split').map((x) => (x.id === undefined ? this.ownKey(n) : `extra:${x.id}`))) });
  }

  async neuEinlesen(): Promise<void> {
    this.note('SD-Karte raus und wieder rein');
    await this.oeffne();
    await this.pruefe({ was: this.log.at(-1)! });
  }
  async alleBeschreiben(): Promise<void> {
    this.note('alle Karten beschreiben');
    await this.beschreibe();
    await this.pruefe({ was: this.log.at(-1)! });
  }

  /** Jemand ändert die Karte am Computer, danach „Alles reparieren“. */
  async draussen(): Promise<void> {
    const z = this.z, n = z.pick(this.nums(1)), f = this.folders.get(n)!, name = folderName(n);
    this.liste0 = this.liste();
    this.cat0 = this.cat;
    st.closeCard();
    const d = await this.root.dir(name), da = await this.dateien(n);
    let art = z.int(7);
    if (art === 5 && this.nums(1).length < 3) art = 1;
    if (art === 0 && da.length < 2) art = 4;
    let was = '';
    const neue: string[] = [];
    if (art === 5) {
      await this.root.remove(name, { recursive: true });
      was = 'ganz gelöscht';
      this.sage(this.liste0.filter((x) => x.data.folder === n).map((x) => x.key));
      this.folders.delete(n);
    } else if (art === 6) {
      const x = z.pick(da), l = this.neuesLied('draußen', 1);
      await d.write(x.name, l.data); was = `${x.song} (${x.name}) durch ${l.id} ersetzt`; neue.push(l.id);
      f.songs = f.songs.map((s) => (s === x.song ? l.id : s));
    } else if (art === 0 && da.length > 1) {
      const x = z.pick(da);
      await d.remove(x.name); was = `${x.song} (${x.name}) gelöscht`;
      f.songs = f.songs.filter((s) => s !== x.song);
    } else if (art === 1) {
      const l = this.neuesLied('draußen', 1); await d.write(`${l.title}.mp3`, l.data); was = `${l.id} ohne Nummer dazu`; neue.push(l.id);
    } else if (art === 2) {
      const l = this.neuesLied('draußen', 1), x = z.pick(da); await d.write(`${String(x.number).padStart(3, '0')} ${l.title}.mp3`, l.data); was = `${l.id} mit doppelter Nummer ${x.number} dazu`; neue.push(l.id);
    } else if (art === 3) {
      const l = this.neuesLied('draußen', 1); await d.write(`${String(da.length + 3).padStart(3, '0')}.mp3`, l.data); was = `${l.id} mit Lücke davor dazu`; neue.push(l.id);
    } else {
      const frei = Array.from({ length: 30 }, (_, i) => i + 1).find((i) => !this.folders.has(i) && !this.cat0.folders[folderName(i)])!;
      const neu = await this.root.dir(folderName(frei), { create: true });
      const songs = Array.from({ length: 1 + z.int(3) }, (_, i) => this.neuesLied('Fremd', i + 1));
      for (const [i, l] of songs.entries()) await neu.write(`${String(i + 1).padStart(3, '0')}.mp3`, l.data);
      was = `Ordner ${frei} von Hand angelegt: ${songs.map((s) => s.id).join(' ')}`;
      this.folders.set(frei, { fid: ++this.fid, songs: songs.map((s) => s.id) });
      for (const s of songs) { neue.push(s.id); this.ohneNamen.add(s.id); }
    }
    for (const s of neue) this.ohneNamen.add(s);
    this.note(`am Computer: Ordner ${n}, ${was}`);
    await this.oeffne();
    // Was die Karten jetzt spielen, hat die App nicht zu verantworten.
    for (const x of this.liste()) this.soll.set(x.key, await this.box(x.data));
    for (const k of this.phys) { const p = params(k.data.mode); if (!k.gesagt && (p === 'track' || p === 'range')) k.spielt = await this.box(k.data); }
    if (art === 4) await completeNewFolder(this.scan, [...this.folders.keys()].at(-1)!, this.key);
    if (art === 4 || art === 5 || art === 6) { await this.pruefe({ was: this.log.at(-1)!, neu: new Set(neue) }); return; }
    const split = await this.repariere();
    // Leere Ordner räumt die Reparatur weg, samt Namen und Cover.
    for (const [k, v] of [...this.folders]) if (!v.songs.length && !(await this.root.exists(folderName(k)))) { this.sage([`own:${v.fid}`]); this.folders.delete(k); }
    const songs = (await this.dateien(n)).map((x) => x.song);
    const alt = songs.filter((s) => !neue.includes(s));
    if (sig(alt) !== sig(f.songs) || neue.some((s) => !songs.includes(s))) throw new Fund(`${this.log.at(-1)!}: nach „Alles reparieren“ ${songs.join(' ')}, vorher ${f.songs.join(' ')} und ${neue.join(' ')}`);
    f.songs = songs;
    await this.pruefe({ was: this.log.at(-1)!, neu: new Set(neue), split });
  }

  /** runAll in gesundheit.ts, oder jede Reparatur einzeln. */
  async repariere(): Promise<Set<string>> {
    const split = new Set<string>();
    const sage = (l: readonly CardChange[]) => { this.sageChanges(l); for (const x of l) if (x.how !== 'moved') split.add(x.id === undefined ? this.ownKey(x.folder) : `extra:${x.id}`); };
    const key = this.key;
    if (this.z.chance(0.5)) {
      this.note('  einzeln reparieren');
      for (let i = 0; i < 20; i++) {
        const s = st.card.value!;
        const issue = s.report!.issues.find((x) => isAutoFixable(x));
        if (!issue) return split;
        const plan = planFix(s.scan!, issue.fix!, { pureNumbers: this.pure, catalog: s.catalog });
        if (!plan.steps.length) throw new Fund(`Reparatur ohne Schritte: ${issue.title}`);
        const nr = issue.folder;
        const rows = nr && this.sd(nr) ? await this.zeilen(nr) : [];
        const run = await st.runRepair(plan, { kind: 'repair', key, prepare: (c, done) => { if (issue.id.startsWith('gap:') && nr && this.z.chance(0.5)) applyShownRows(c, nr, rows, { fill: true }); noteNewFolder(c, plan, done); } });
        if (run.result.error) throw new Fund(`Reparieren: ${run.result.error.message}`);
        if (plan.newTitle && run.done.length && run.scan) await completeNewFolder(run.scan, plan.newTitle.folder, key);
        sage(run.cards);
      }
      throw new Fund(`Reparieren hört nicht auf: ${st.card.value!.report!.issues.filter(isAutoFixable).map((x) => x.title).join(', ')}`);
    }
    this.note('  Alles reparieren');
    const sc = st.card.value!;
    const touched = new Set<number>(), karten: CardChange[] = [], renamed: number[] = [];
    const r = await writeGuard.during('repair', () => st.workOnCard(key, (root) => repairAll(root, (scan) => checkHealth(scan, st.healthContext(st.card.value ?? sc)), {
      planOptions: { pureNumbers: this.pure, catalog: sc.catalog },
      onExecuted: async (_i, plan, done) => {
        let folgt: CardChange[] = [];
        await st.catalogAfterRepair(plan, done, (c) => { noteNewFolder(c, plan, done); folgt = cardsAfterRenames(c, done, done.length === plan.steps.length); }, key);
        karten.push(...folgt);
        for (const n of touchedFolders(done)) touched.add(n);
        if (plan.newTitle && done.length) renamed.push(plan.newTitle.folder);
      },
    })).then(async (x) => { const scan = await st.rescan(key); await st.saveAfterRepair([...touched], scan, key); for (const n of renamed) await completeNewFolder(scan!, n, key); return x; }));
    if (r.error) throw new Fund(`Alles reparieren: ${r.error}`);
    sage(karten);
    return split;
  }

  /** Die Karte wird mitten in einer Aktion herausgezogen (oder das Programm ist weg). Danach: einlesen, reparieren. Nichts darf fehlen. */
  async absturz(): Promise<boolean> {
    const vorher = new Map([...this.folders].map(([n, f]) => [n, [...f.songs]])), soll = new Map(this.soll), liste = this.liste(), titel = new Map(this.title), kaputt = new Set(this.kaputt), logVorher = this.log.length, korb = new Set(deletedHere.peek().map((e) => e.id));
    this.holt = undefined;
    this.fault.mode = 'cut'; this.fault.n = this.fault.count + this.z.int(this.z.chance(0.5) ? 8 : 40);
    let fehler: unknown;
    try { await this.irgendwas(['album', 'dazu', 'sortieren', 'löschen', 'beides', 'ordnerweg', 'papierkorb', 'verschieben', 'nummer', 'packen', 'titel', 'cover', 'zusammen']); } catch (e) { fehler = e; }
    const gerissen = this.fault.count > this.fault.n, schritt = this.log.slice(logVorher).join(' / '), letzte = this.fault.log.slice(-6);
    this.fault.mode = 'none';
    if (!gerissen) { if (fehler) throw fehler; return false; }
    this.note(`  KARTE HERAUSGEZOGEN nach ${letzte.join(', ')}`);
    await this.oeffne();
    // Die Cover-Datei war beim ersten Schreiben nur halb da: das Banner der App bietet an, sie beiseitezulegen.
    if ((await setAsideUnreadable(st.card.value!.volume.root)).length) await this.oeffne();
    const meldet = st.card.value!.report!.issues.map((i) => i.title);
    const gesagt = await this.repariere();
    // Das Zurückholen brach ab: Der Eintrag ist noch da, und ein zweites Mal bringt alles heil zurück.
    const holen = /zurückholen|Rückgängig/.test(schritt), nochDa = deletedHere.peek().filter((e) => holen && (!korb.has(e.id) || e.id === this.holt));
    for (const e of nochDa) { this.note(`  noch einmal zurückholen: ${e.kind} (Ordner ${e.folder})`); const r = await putBackOnCard(e, { key: this.key }); if (r.error) throw new Fund(`Zweites Zurückholen: ${r.error}`); }
    if (nochDa.length) for (const k of await this.repariere()) gesagt.add(k);
    // Bekannt: Zwischen dem Umbenennen eines Ordners und dem Aufschreiben (ein Augenblick) gehen Name und Karten nicht mit.
    if (/bekommt Nummer/.test(schritt)) return true;
    const fehl: string[] = [];
    const dahin = new Map<string, string[]>(), atome: string[] = [];
    for (const e of await this.root.list()) {
      if (e.kind !== 'directory' || e.name === 'mp3' || e.name === 'advert') { if (e.kind === 'file' && !/^tonuino-studio(-cover.*|\.json|-covers.*)?\.?(json|zip|txt|bak)?$/.test(e.name)) fehl.push(`Datei ${e.name} bleibt liegen`); continue; }
      const d = await this.root.dir(e.name), l: string[] = [];
      for (const x of await d.list()) { const k = klang(await d.read(x.name)); l.push(k); if (!k && !st.card.value!.scan!.folders.find((f) => f.name === e.name)?.unfinished?.includes(x.name) && !x.name.endsWith('.tonuino-open')) fehl.push(`${e.name}/${x.name}: halbe Datei, und die App weiß es nicht`); atome.push(...k.split('+').filter(Boolean)); }
      if (!/^\d\d$/.test(e.name)) fehl.push(`Hilfsordner ${e.name} bleibt liegen: ${l.join(' ')}`);
      dahin.set(e.name, l);
    }
    const imKorb = new Set<string>();
    const sammle = async (d: Dir): Promise<void> => { for (const x of await d.list()) { if (x.kind === 'directory') await sammle(await d.dir(x.name)); else for (const a of klang(await d.read(x.name)).split('+')) imKorb.add(a); } };
    await sammle(this.trash);
    const alt = [...vorher.values()].flat().flatMap((x) => x.split('+'));
    for (const a of alt) if (!atome.includes(a) && !(imKorb.has(a) && /löschen|beides|Rückgängig|zurückholen/.test(schritt))) fehl.push(`LIED VERLOREN: ${a}${imKorb.has(a) ? ' (liegt noch im Papierkorb)' : ''}`);
    // Verschieben und Zusammenpacken kopieren erst und löschen dann: doppelt ist erlaubt, verloren nicht.
    const doppelt = [...new Set(atome.filter((a, i) => a !== '?' && atome.indexOf(a) !== i))], kopien = nochDa.length > 0 || /zusammenfügen|verschieben|packen/.test(schritt);
    if (doppelt.length && !kopien) fehl.push(`DOPPELT: ${doppelt.join(' ')}`);
    for (const [name, l] of dahin) {
      if (!/^\d\d$/.test(name)) continue;
      const n = Number(name), sf = this.sd(n), rows = sf ? trackRows(sf, this.cat.folders[name]) : [], da = await this.dateien(n);
      for (const x of da) {
        const t = this.title.get(x.song), t0 = titel.get(x.song), ist = rows.find((y) => y.file === x.name)?.title;
        if (x.song === '?' || (kopien && doppelt.includes(x.song)) || !alt.includes(x.song) || this.ohneNamen.has(x.song) || x.song.includes('+') || (t === undefined && t0 === undefined)) continue;
        if (ist !== t && ist !== t0) fehl.push(`Name weg: ${name}/${x.name} heißt „${ist}“ statt „${t0}“`);
      }
      const v = vorher.get(n);
      if (v && !/Rückgängig|zurückholen|sortieren|beides|dazu|tauschen|packen|zusammen|Nummer/.test(schritt)) { const a = l.filter((s) => v.includes(s)), b = v.filter((s) => l.includes(s)); if (sig(a) !== sig(b)) fehl.push(`Ordner ${n} andere Reihenfolge: ${l.join(' ')}, vorher ${v.join(' ')}`); }
    }
    for (const i of st.card.value!.report!.issues) if (i.severity === 'error' && !/advert|mp3|system/.test(i.id) && !/nur halb kopiert/.test(i.title)) fehl.push(`Nach dem Reparieren bleibt: ${i.title}`);
    for (const x of this.liste()) {
      const a = soll.get(x.key), p = params(x.data.mode), war = liste.find((y) => y.key === x.key);
      if (!a?.length || !war || kaputt.has(x.key) || gesagt.has(x.key) || /zusammenfügen/.test(schritt) || (p !== 'track' && p !== 'range') || x.key.startsWith('own:')) continue;
      const jetzt = await this.box(x.data), rest = a.filter((s) => [...dahin.values()].flat().includes(s));
      const wo = [...dahin].flatMap(([name, l]) => l.flatMap((s, i) => (rest.includes(s) ? [Number(name) * 1000 + i] : [])));
      if (wo.length > 1 && wo.some((w, i) => i && w !== wo[i - 1] + 1)) continue; // wirklich verstreut
      if (jetzt.some((s) => !a.includes(s) && alt.includes(s)) || (!jetzt.length && rest.length && !/verschieben/.test(schritt))) fehl.push(`KARTE: „${x.label}“ ${sig(war.data)} → ${sig(x.data)} spielt ${jetzt.join(' ') || 'nichts'}, sollte ${rest.join(' ') || '(weg)'}`);
    }
    for (const y of liste) if (y.key.startsWith('extra:') && !gesagt.has(y.key) && !/löschen|beides/.test(schritt) && !this.liste().some((x) => x.key === y.key)) fehl.push(`KARTE „${y.label}“ ist aus der Liste verschwunden`);
    if (fehl.length) throw new Fund(`Nach Herausziehen bei „${schritt}“ (gemeldet: ${meldet.join('; ')}):\n- ${fehl.join('\n- ')}\nvorher ${sig([...vorher])}\nnachher ${sig([...dahin])}`);
    return true;
  }

  async irgendwas(nur?: readonly string[]): Promise<void> {
    const z = this.z;
    const alle: [string, number, () => Promise<void>, number][] = [
      ['album', 3, () => this.neuesAlbum(), 0], ['dazu', 3, () => this.dazu(), 1], ['sortieren', 3, () => this.reihe('sortieren'), 1], ['löschen', 4, () => this.reihe('löschen'), 1], ['beides', 2, () => this.reihe('beides'), 1],
      ['ordnerweg', 2, () => this.ordnerWeg(), 2], ['papierkorb', 3, () => this.papierkorb(), 1], ['verschieben', 3, () => this.verschiebe(), 1], ['nummer', 2, () => this.nummer(), 1], ['packen', 1, () => this.packe(), 2],
      ['karte', 6, () => this.karte(), 1], ['titel', 2, () => this.titel(), 1], ['cover', 1, () => this.cover(), 1], ['zusammen', 1, () => this.zusammen(), 1], ['einlesen', 1, () => this.neuEinlesen(), 0], ['beschreiben', 2, () => this.alleBeschreiben(), 1], ['draußen', 2, () => this.draussen(), 1],
    ];
    const da = this.nums(1).length;
    const geht = alle.filter((x) => (!nur || nur.includes(x[0])) && da >= x[3] && !(x[0] === 'sortieren' && !this.nums(2).length) && !(x[0] === 'album' && da > 7));
    let w = z.int(geht.reduce((s, x) => s + x[1], 0));
    for (const x of geht) { if (w < x[1]) return x[2](); w -= x[1]; }
  }
}
/** Wie completeNewFolder in gesundheit.ts: Titel (und Cover) aus den Dateien, unter dem Namen aus dem alten Ordnernamen. */
async function completeNewFolder(scan: SdScan, n: number, key: Welt["key"]): Promise<void> {
  const name = folderName(n), d = await discoverFolder(st.card.value!.volume.root, scan, n);
  if (!d) return;
  await st.updateCatalog((c) => {
    const known = c.folders[name];
    if (known?.tracks.length) return;
    c.folders[name] = known ? { ...d.entry, ...known, tracks: d.entry.tracks, updatedAt: Date.now() } : d.entry;
  }, { touchFolders: [n], key });
}
export type { Dir };
export { FaultDir };
