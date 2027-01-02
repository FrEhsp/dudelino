/** The working copy of the Linux app: what the window shows and starts, with the real gjs/src/arbeitskopie.ts. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog, newCatalog, saveCatalog } from '../../src/core/tonuino/catalog';
import { loadCovers, saveCovers } from '../../src/core/tonuino/covers';
import { planReorder } from '../../src/core/tonuino/repair';
import { CATALOG_FILE } from '../../src/core/tonuino/sd';
import type { DraftTrack } from '../../src/core/library/grouping';
import type { AlbumGain, PreparedAlbum, ProcessOptions, TrackJob } from '../../src/features/add/process';
import type { ImportAlbum } from '../../src/features/add/session';
import { memDir } from '../../src/platform/memory';
import type { ByteSource, Dir } from '../../src/platform/types';
import { fault, FaultDir, tree } from '../helpers/faultfs';
import { fakeClock, linuxApp, rig, settle, type Rig } from './rig';

// The audio work is left out, as in tests/add/session-resume.test.ts.
const fake = vi.hoisted(() => ({ at: '', hook: undefined as undefined | (() => void) }));
vi.mock('../../src/features/add/process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/add/process')>()),
  prepareAlbum: async (album: ImportAlbum, opts: ProcessOptions): Promise<PreparedAlbum> => {
    const gain: AlbumGain = opts.gain ?? { steps: -2, convertDb: -3 };
    const jobs: TrackJob[] = album.tracks.map((t) => ({
      track: t, source: t.source, part: 0, parts: 1, title: t.title, estimateBytes: 100, work: 'copy', changes: [], worked: () => 0,
      produce: async () => {
        if (fake.at === t.title) { fake.hook?.(); await settle(); }
        return new Blob([t.title]);
      },
    }));
    return { jobs, gain, skipped: [], rebuilt: [], close: () => undefined };
  },
}));

beforeEach(fakeClock);

async function karte(): Promise<Dir> {
  const root = memDir({ '01': { '001.mp3': 101 }, '03': { '001.mp3': 31 }, '05': { '001.mp3': 51, '002.mp3': 52, '003.mp3': 53 } });
  const c = newCatalog('Box');
  c.id = 'box-1';
  c.folders['01'] = { title: 'Eins', addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3', title: 'T101', size: 101 }] };
  c.folders['03'] = { title: 'Drei', addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3', title: 'T31', size: 31 }] };
  c.folders['05'] = { title: 'Fünf', cover: '05.jpg', addedAt: 1, updatedAt: 1, tracks: [51, 52, 53].map((s, i) => ({ file: `00${i + 1}.mp3`, title: `T${s}`, size: s })) };
  await saveCatalog(root, c);
  await saveCovers(root, new Map([['05.jpg', new Uint8Array([7, 7, 7])]]));
  return root;
}
const titel = async (root: Dir, n = '05') => (await loadCatalog(root))?.folders[n]?.tracks.map((t) => t.title);
const raus = async (r: Rig) => { r.st.closeCard(); await settle(); };
const rein = async (r: Rig, root: Dir) => { await r.st.openVolume(r.cardVol(root)); await settle(); };
/** Card in step with its copy, taken out, the copy open. */
async function ohneKarte() {
  const r = await rig();
  const root = await karte();
  await rein(r, root);
  await raus(r);
  const kv = await r.copyVol();
  await r.st.openVolume(kv);
  await settle();
  return { r, root, kv };
}
const wahl = (r: Rig) => r.made.filter((w) => w._kind === 'DropDown').pop();

describe.runIf(linuxApp)('Arbeitskopie', { timeout: 60_000 }, () => {
  it('legt die Kopie an und hat danach nichts zu tun', async () => {
    const { r, kv } = await ohneKarte();
    expect(await tree(kv.root)).toMatchObject({ '01': { '001.mp3': 101 }, '05': { '001.mp3': 51, '002.mp3': 52, '003.mp3': 53 } });
    expect(r.ak.kopieZustand.value).toEqual({ text: 'Arbeitskopie auf dem PC' });
  });

  it('auf beiden geändert, „Vom PC“: Dateien, Namen und Cover der SD-Karte sind die vom PC', async () => {
    const { r, root, kv } = await ohneKarte();
    await (await kv.root.dir('05')).write('003.mp3', new Uint8Array(63));
    await r.st.rescan();
    await r.st.updateCatalog((c) => { c.folders['05'].tracks.forEach((t, i) => { t.title = `PC${i + 1}`; }); }, { touchFolders: [5] });
    await r.st.setCover(5, new Uint8Array([8, 8, 8, 8]), 'image/jpeg', 'Datei');
    await settle();
    await (await root.dir('05')).write('003.mp3', new Uint8Array(73));
    const kc = (await loadCatalog(root))!;
    kc.folders['05'].tracks[2].title = 'Karte neu';
    kc.folders['05'].updatedAt = Date.now();
    await saveCatalog(root, kc);
    await raus(r);
    await rein(r, root);
    expect(r.ak.kopieZustand.value).toEqual({ text: '1 Unterschied zwischen SD-Karte und Arbeitskopie', knopf: 'Auswählen …', was: 'streit' });
    expect(await titel(kv.root)).toEqual(['PC1', 'PC2', 'PC3']);
    r.ak.streitDialog();
    wahl(r).selected = 0;
    await r.press('Übernehmen');
    expect(r.ak.kopieZustand.value).toMatchObject({ text: '1 Änderung aus der Arbeitskopie', was: 'karte' });
    await r.ak.aufDieKarte();
    await settle();
    expect((await tree(root))['05']).toEqual({ '001.mp3': 51, '002.mp3': 52, '003.mp3': 63 });
    expect(await titel(root)).toEqual(['PC1', 'PC2', 'PC3']);
    expect((await loadCovers(root)).get('05.jpg')?.[0]).toBe(8);
    expect(r.ak.kopieZustand.value).toBeNull();
  });

  it('während der Wahl läuft kein zweiter Abgleich', async () => {
    const { r, root, kv } = await ohneKarte();
    await (await kv.root.dir('05')).write('003.mp3', new Uint8Array(63));
    await (await root.dir('05')).write('003.mp3', new Uint8Array(73));
    await raus(r);
    const f = fault('none', 0);
    r.copyDirs.set(kv.id, Object.assign(new FaultDir(kv.root, f)));
    await rein(r, root);
    r.ak.streitDialog();
    wahl(r).selected = 1;
    // A change on the card right in the middle.
    f.hook = (i) => { if (i === 1) void r.st.updateCatalog((c) => { c.name = 'Neu'; }); };
    await r.press('Übernehmen');
    expect(f.log.filter((l) => l === 'remove 05')).toHaveLength(1);
    expect((await tree(kv.root))['05']).toEqual({ '001.mp3': 51, '002.mp3': 52, '003.mp3': 73 });
    expect((await loadCatalog(kv.root))!.name).toBe('Neu');
  });

  it('ohne Karte geänderte Namen bleiben, wenn der Ordner auf der SD-Karte nur angefasst wird', async () => {
    const { r, root, kv } = await ohneKarte();
    await r.st.updateCatalog((c) => { c.folders['05'].tracks[0].title = 'Neuer Name'; });
    await settle();
    expect(r.ak.kopieZustand.value.text).toBe('Arbeitskopie auf dem PC · 1 Änderung noch nicht auf der SD-Karte');
    await raus(r);
    await rein(r, root);
    expect(r.ak.kopieZustand.value?.was).toBe('karte');
    await r.st.updateCatalog(() => undefined, { touchFolders: [5] });
    await settle();
    expect((await titel(kv.root))![0]).toBe('Neuer Name');
    expect(r.ak.kopieZustand.value?.was).toBe('karte');
  });

  it('eine ältere Karte: Die Kopie behält ihren Ordner, es wird gefragt', async () => {
    const { r, root, kv } = await ohneKarte();
    await raus(r);
    await root.remove('03', { recursive: true });
    await rein(r, root);
    expect(Object.keys(await tree(kv.root))).toContain('03');
    expect(r.ak.kopieZustand.value).toEqual({ text: 'Auf der SD-Karte fehlt 1 Ordner', knopf: 'Auswählen …', was: 'streit' });
    r.ak.streitDialog();
    expect(wahl(r)).toMatchObject({ selected: 0, model: ['Zurück auf die SD-Karte', 'Auch auf dem PC löschen'] });
    await r.press('Übernehmen');
    await r.ak.aufDieKarte();
    await settle();
    expect((await tree(root))['03']).toEqual({ '001.mp3': 31 });
  });

  it('der Ordner der Kopie wurde geleert: Die SD-Karte bleibt, die Kopie entsteht neu', async () => {
    const { r, root, kv } = await ohneKarte();
    const vorher = await tree(root);
    for (const e of await kv.root.list()) await kv.root.remove(e.name, { recursive: true });
    const r2 = await rig(r);
    await rein(r2, root);
    if (r2.ak.kopieZustand.value?.was === 'karte') await r2.ak.aufDieKarte();
    await settle();
    expect(await tree(root)).toEqual(vorher);
    expect((await tree(kv.root))['05']).toEqual(vorher['05']);
    expect(r2.ak.kopieZustand.value).toBeNull();
  });

  it('ein in der Kopie gelöschter Ordner wird erst nach der Wahl gelöscht, und der Balken sagt es', async () => {
    const { r, root, kv } = await ohneKarte();
    await kv.root.remove('03', { recursive: true });
    await raus(r);
    await rein(r, root);
    expect(r.ak.kopieZustand.value).toMatchObject({ text: 'In der Arbeitskopie fehlt 1 Ordner', was: 'streit' });
    r.ak.streitDialog();
    // Vorgewählt ist, was nichts löscht.
    expect(wahl(r).selected).toBe(1);
    wahl(r).selected = 0;
    wahl(r)._h['notify::selected']();
    await r.press('Löschen und übernehmen');
    expect(Object.keys(await tree(root))).toContain('03');
    expect(r.ak.kopieZustand.value.text).toBe('1 Änderung aus der Arbeitskopie, 1 Ordner wird gelöscht');
    await r.ak.aufDieKarte();
    await settle();
    expect(Object.keys(await tree(root))).not.toContain('03');
  });

  it('Neu sortieren in der Kopie unterbrochen: Der Abgleich wartet, die Kopie lässt sich öffnen und aufräumen', async () => {
    const { r, root, kv } = await ohneKarte();
    await r.st.openVolume({ ...kv, root: new FaultDir(kv.root, fault('freeze', 9)) });
    await settle();
    const fo = r.st.card.value!.scan!.folders.find((x) => x.number === 5)!;
    void r.st.runRepair(planReorder(fo, ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true }), { kind: 'order', folders: () => [5] });
    await settle();
    const r2 = await rig(r);
    const vorher = await tree(root);
    await rein(r2, root);
    expect(r2.ak.kopieZustand.value).toMatchObject({ knopf: 'Arbeitskopie öffnen', was: 'kopie' });
    await r2.ak.aufDieKarte();
    await settle();
    expect(await tree(root)).toEqual(vorher);
    expect(r2.meld).toEqual([]);
    // Opened by the button it stays open although the card is in, until the helper folder is gone.
    r2.st.volumes.value = [r2.cardVol(root)];
    r2.ak.kopieKnopf();
    await settle();
    expect(r2.st.card.value!.volume.id).toBe(kv.id);
    const { planFix } = await import('../../src/core/tonuino/repair');
    const fix = r2.st.card.value!.report!.issues.flatMap((i) => (i.fix ? [i.fix] : [])).find((x) => /temp/i.test(x.kind))!;
    await r2.st.runRepair(planFix(r2.st.card.value!.scan!, fix, { pureNumbers: true }), { kind: 'repair' });
    await settle();
    expect(r2.st.card.value!.volume.id).toBe('/media/sd');
    expect(r2.ak.kopieZustand.value?.was).toBe('karte');
    await r2.ak.aufDieKarte();
    await settle();
    expect((await tree(root))['05']).toEqual({ '001.mp3': 53, '002.mp3': 51, '003.mp3': 52 });
    expect(await titel(root)).toEqual(['T53', 'T51', 'T52']);
  });

  it('„Auf die SD-Karte“ bricht ab, die Karte ist gleich wieder da: Der Knopf ist wieder da', async () => {
    for (const n of [0, 4]) {
      const { r, root, kv } = await ohneKarte();
      await (await kv.root.dir('05')).write('004.mp3', new Uint8Array(64));
      await raus(r);
      await r.st.openVolume(r.cardVol(new FaultDir(root, fault('cut', n))));
      await settle();
      await r.ak.aufDieKarte();
      await settle();
      expect(r.meld.at(-1)).toMatch(/^Übertragen hat nicht geklappt/);
      r.st.closeCard();
      await rein(r, root);
      expect(r.ak.kopieZustand.value?.was, `n=${n}`).toBe('karte');
      await r.ak.aufDieKarte();
      await settle();
      expect((await tree(root))['05']).toEqual({ '001.mp3': 51, '002.mp3': 52, '003.mp3': 53, '004.mp3': 64 });
    }
  });

  it('zu wenig Platz auf der SD-Karte: nichts angefasst, die fehlende Menge genannt', async () => {
    const { r, root, kv } = await ohneKarte();
    await (await kv.root.dir('05')).write('004.mp3', new Uint8Array(400_000));
    await raus(r);
    const vorher = await tree(root);
    await r.st.openVolume(r.cardVol(root, '/media/sd', { freeBytes: 100_000 }));
    await settle();
    await r.ak.aufDieKarte();
    await settle();
    expect(r.meld.at(-1)).toMatch(/^Übertragen hat nicht geklappt: Auf der SD-Karte fehlen .*Platz\. Nichts geändert\.$/);
    expect(await tree(root)).toEqual(vorher);
    expect(r.ak.kopieZustand.value?.was).toBe('karte');
  });

  it('zu wenig Platz auf dem PC: Die Kopie wird nicht angefangen, die Menge steht da', async () => {
    const r = await rig();
    (r.st.platform.value!.volumes as any).info = async (v: any) => (r.copyDirs.has(v.id) ? { ...v.info, freeBytes: 200 } : v.info); // eslint-disable-line @typescript-eslint/no-explicit-any
    const root = await karte();
    const vorher = await tree(root);
    await rein(r, root);
    expect(r.copyDirs.size).toBe(1);
    expect(await tree([...r.copyDirs.values()][0])).toEqual({});
    expect(await tree(root)).toEqual(vorher);
    expect(r.meld.join(' ')).toMatch(/Auf dem PC sind nur 200 B.* frei, die SD-Karte braucht /);
  });

  it('Namen der Kopie nicht lesbar: keine Erfolgsmeldung, SD-Karte unverändert', async () => {
    const { r, root, kv } = await ohneKarte();
    await (await kv.root.dir('05')).write('004.mp3', new Uint8Array(64));
    await raus(r);
    await rein(r, root);
    await kv.root.write(CATALOG_FILE, new TextEncoder().encode('{'));
    const vorher = await tree(root);
    await r.ak.aufDieKarte();
    await settle();
    expect(r.meld.join('\n')).toContain('Übertragen hat nicht geklappt: Namen in der Arbeitskopie nicht lesbar.');
    expect(r.meld.join('\n')).not.toContain('auf dem Stand');
    expect(await tree(root)).toEqual(vorher);
  });

  it('die Karte kommt, während in der Kopie sortiert wird: erst danach wird umgeschaltet', async () => {
    for (const k of [0, 6]) {
      const { r, root, kv } = await ohneKarte();
      const f = fault('none', 0);
      await r.st.openVolume({ ...kv, root: new FaultDir(kv.root, f) });
      await settle();
      const mitte: (string | undefined)[] = [];
      f.hook = (i) => {
        if (i === k) r.st.volumes.value = [r.cardVol(root)];
        mitte.push(r.st.card.value?.volume.id);
      };
      const fo = r.st.card.value!.scan!.folders.find((x) => x.number === 5)!;
      const run = await r.st.runRepair(planReorder(fo, ['003.mp3', '001.mp3', '002.mp3'], { pureNumbers: true }), { kind: 'order', folders: () => [5] });
      expect(run.result.error).toBeUndefined();
      f.hook = undefined;
      await settle();
      expect(new Set(mitte)).toEqual(new Set([kv.id]));
      expect(r.st.card.value?.volume.id).toBe('/media/sd');
      expect(await titel(root)).toEqual(['T51', 'T52', 'T53']);
      await r.ak.aufDieKarte();
      await settle();
      for (const d of [root, kv.root]) {
        expect((await tree(d))['05']).toEqual({ '001.mp3': 53, '002.mp3': 51, '003.mp3': 52 });
        expect(await titel(d)).toEqual(['T53', 'T51', 'T52']);
      }
    }
  });

  it('die Karte kommt, während ein Album in die Kopie geschrieben wird: Dateien und Namen auf beiden', async () => {
    const { r, root, kv } = await ohneKarte();
    r.st.platform.value = { ...r.st.platform.value!, audio: {} } as never;
    r.st.settings.value = { ...r.st.settings.value, pureNumbers: true };
    const ses = await import('../../src/features/add/session');
    const mp3 = new Uint8Array(readFileSync(new URL('../fixtures/library/short.mp3', import.meta.url)));
    const draft = (title: string): DraftTrack => ({ source: { name: `${title}.mp3`, size: mp3.length, read: async (s: number, l: number) => mp3.subarray(s, s + l) } as ByteSource, title, info: { codec: 'mp3', durationSec: 60 } });
    ses.resetImport();
    ses.session.value = { phase: 'review', albums: [{ id: 'a1', title: 'Neues Album', kind: 'hoerbuch', tracks: [draft('A'), draft('B'), draft('C')], split: 'pauses', splitMinutes: 5, target: 2, append: false } as ImportAlbum], rejected: [] };
    fake.at = 'B';
    fake.hook = () => { r.st.volumes.value = [r.cardVol(root)]; };
    await ses.runImport();
    fake.hook = undefined;
    await settle();
    expect(await titel(kv.root, '02')).toEqual(['A', 'B', 'C']);
    expect(r.st.card.value?.volume.id).toBe('/media/sd');
    await r.ak.aufDieKarte();
    await settle();
    expect(await titel(root, '02')).toEqual(['A', 'B', 'C']);
    expect(Object.keys((await tree(root))['02'] as object)).toHaveLength(3);
  });

  it('ein USB-Stick mit anderen Dateien wird bei offener Kopie nicht als SD-Karte geöffnet (dienst D8)', async () => {
    const { r, root, kv } = await ohneKarte();
    const stick = r.cardVol(memDir({ Fotos: { 'a.jpg': 5 }, '2025': {} }), '/media/stick');
    const platte = r.cardVol(memDir({ '01': { 'a.jpg': 5 } }), '/media/platte', { fsType: 'ext4' });
    r.st.volumes.value = [stick];
    await settle();
    expect(r.st.card.value?.volume.id).toBe(kv.id);
    r.st.volumes.value = [stick, platte];
    await settle();
    expect(r.st.card.value?.volume.id).toBe(kv.id);
    r.st.volumes.value = [stick, platte, r.cardVol(root)];
    await settle();
    expect(r.st.card.value?.volume.id).toBe('/media/sd');
  });

  it('ein offener Dialog behält seine Karte: gewechselt wird erst, wenn er zu ist', async () => {
    const { r, root, kv } = await ohneKarte();
    const kw = await import(/* @vite-ignore */ fileURLToPath(new URL('../../../gjs/src/kartenwechsel.ts', import.meta.url)));
    const f = { meldung: (t: string) => r.meld.push(t) };
    const dialog = () => {
      const h: Record<string, () => void> = {};
      return { can_close: true, get_root: () => ({}), connect: (s: string, fn: () => void) => { h[s] = fn; }, force_close: () => h.closed(), close: () => h.closed() };
    };
    // Kopie offen, ein Dialog (Name ändern) offen, dann kommt die SD-Karte.
    const d = dialog();
    const key = kw.zurKarte(f, d);
    r.st.volumes.value = [r.cardVol(root)];
    await settle();
    expect(r.st.card.value?.volume.id).toBe(kv.id);
    await r.st.updateCatalog((c) => { c.folders['05'].title = 'Im Dialog'; }, { key });
    d.close();
    await settle();
    expect(r.st.card.value?.volume.id).toBe('/media/sd');
    expect(r.ak.kopieZustand.value).toMatchObject({ text: '1 Änderung aus der Arbeitskopie', was: 'karte' });
    // Andersherum: Ein Dialog mit eigener Arbeit bleibt beim Ziehen offen, die Kopie kommt erst nach ihm.
    const gruende: (string | null)[] = [];
    const d2 = dialog();
    kw.zurKarte(f, d2, (g: string | null) => { gruende.push(g); return true; });
    r.st.volumes.value = [];
    await raus(r);
    r.ak.arbeitskopieSetzen(true);
    await settle();
    expect(r.st.card.value).toBeNull();
    expect(gruende.at(-1)).toBe('Die SD-Karte wurde herausgezogen.');
    d2.close();
    r.ak.arbeitskopieSetzen(true);
    await settle();
    expect(r.st.card.value?.volume.id).toBe(kv.id);
    expect(r.meld.join(' ')).not.toContain('andere SD-Karte');
  });
});
