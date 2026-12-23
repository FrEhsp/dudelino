import { describe, expect, it } from 'vitest';
import { newCatalog, serializeCatalog, type Catalog } from '../../src/core/tonuino/catalog';
import { checkUnfinished, copyEntries, findBackups, planRestore, readBackupManifest, restoreOrder, type CopyProgress } from '../../src/core/tonuino/rebuild';
import { CATALOG_FILE, scanSd } from '../../src/core/tonuino/sd';
import { checkTarget, prepareBackupPlace, readCardForBackup, runBackup, type BackupPlace } from '../../src/features/box/rebuildFlow';
import { backupErrorText, unreadList, unreadText, verdictText } from '../../src/features/box/rebuildTexts';
import { memDir } from '../../src/platform/memory';
import type { ByteSource, Dir, FolderInfo, Volume } from '../../src/platform/types';

const p = { isWithin: async (a: Dir, b: Dir) => a === b, folderInfo: async (d: Dir): Promise<FolderInfo> => ({ mountPath: `/drive/${d.name}`, freeBytes: 100e9 }) };

function boxList(): Catalog {
  const c = { ...newCatalog('Box'), id: 'karte-1' };
  c.folders['01'] = { title: 'Schlaflieder', addedAt: 1, updatedAt: 1, tracks: [{ file: '001.mp3', title: 'Der Mond' }, { file: '002.mp3', title: 'La Le Lu' }] };
  return c;
}
const newCard = () => memDir({ mp3: { '0001.mp3': 'ansage' }, '01': { '001.mp3': 'AAA', '002.mp3': 'BBB' }, '02': { '001.mp3': 'CCC', '002.mp3': 'DDD' }, [CATALOG_FILE]: serializeCatalog(boxList()) }, 'SD');

/** A worn card: reading these files fails, as often as `times` says (default always). `gone()` pulls the card. */
function worn(card: Dir, bad: Map<string, number>, o: { gone?: () => boolean; reads?: string[] } = {}): Dir {
  const wrap = (d: Dir, prefix: string): Dir =>
    new Proxy(d, {
      get(t, k) {
        const fail = (name: string) => {
          if (o.gone?.()) throw new Error('Datei fehlt');
          o.reads?.push(prefix + name);
          const left = bad.get(prefix + name) ?? 0;
          if (left <= 0) return;
          bad.set(prefix + name, left - 1);
          throw new Error('Eingabe-/Ausgabefehler');
        };
        if (k === 'list') return async () => (o.gone?.() ? [] : t.list());
        if (k === 'dir') return async (n: string) => wrap(await t.dir(n), `${prefix}${n}/`);
        if (k === 'read') return async (n: string) => { fail(n); return t.read(n); };
        if (k === 'source') {
          return async (n: string): Promise<ByteSource> => {
            const s = await t.source(n);
            return { name: n, size: s.size, read: async (a, l) => { fail(n); return s.read(a, l); } };
          };
        }
        const v: unknown = Reflect.get(t, k);
        return typeof v === 'function' ? v.bind(t) : v;
      },
    });
  return wrap(card, '');
}

const place = (parent: Dir, card: Dir) => prepareBackupPlace(p, parent, card, { boxName: 'Box', catalogId: 'karte-1', bytes: 100, now: new Date(2026, 9, 6) });
async function run(card: Dir, to: BackupPlace, onProgress?: (x: CopyProgress) => void) {
  const { entries } = await readCardForBackup(card);
  return runBackup(card, to, entries, { boxName: 'Box', catalogId: 'karte-1', pause: 1, skipUnreadable: true, onProgress });
}
const always = (...paths: string[]) => new Map(paths.map((x) => [x, Infinity]));

describe('backing up a card that wears out', () => {
  it('leaves out what cannot be read, copies all the rest and says what is missing', async () => {
    const parent = memDir({}, 'Dokumente');
    const card = worn(newCard(), always('01/002.mp3', '02/001.mp3'));
    const to = await place(parent, card);
    const seen: CopyProgress[] = [];
    const m = await run(card, to, (x) => seen.push(x));
    expect(m).toMatchObject({ missing: 2, unreadable: ['01/002.mp3', '02/001.mp3'], planned: { files: 6 } });
    expect(m.files.map((f) => f.path)).toEqual(['mp3/0001.mp3', '01/001.mp3', '02/002.mp3', CATALOG_FILE]);
    expect(seen.at(-1)).toMatchObject({ files: 4, totalFiles: 6, unread: 2 });
    // On the drive it is not finished, also for older versions, which would take it for whole.
    expect((await readBackupManifest(to.dir))!.complete).toBe(false);
    // It can be taken as it is, now and when found again later.
    const empty = await scanSd(memDir({}));
    expect(planRestore(m, empty)).toMatchObject({ ok: true, files: 4 });
    const found = (await findBackups(parent))[0].manifest;
    const later = await checkUnfinished(to.dir, found);
    expect(later).toMatchObject({ complete: true, missing: 2, unreadable: m.unreadable });
    const target = memDir({}, 'NEU');
    await copyEntries(to.dir, target, restoreOrder(later.files), { expected: later.files });
    expect(new TextDecoder().decode(await (await target.dir('02')).read('002.mp3'))).toBe('DDD');
    expect(await (await target.dir('02')).exists('001.mp3')).toBe(false);
  });

  it('tries a file once more at the end, after all the others', async () => {
    const reads: string[] = [];
    const card = worn(newCard(), new Map([['01/001.mp3', 1]]), { reads });
    const m = await run(card, await place(memDir({}, 'D'), card));
    expect(m.complete).toBe(true);
    expect(m.missing).toBeUndefined();
    expect(m.files).toHaveLength(6);
    expect(reads.lastIndexOf('01/001.mp3')).toBeGreaterThan(reads.indexOf('02/002.mp3'));
  });

  it('goes on in the same folder next time, with the missing files alone', async () => {
    const parent = memDir({}, 'Dokumente');
    const good = newCard();
    const first = await place(parent, good);
    await run(worn(good, always('01/002.mp3')), first);
    const second = await place(parent, good);
    expect(second).toMatchObject({ name: first.name, resumed: true });
    const m = await run(good, second);
    expect(m.missing).toBeUndefined();
    expect(m.unreadable).toBeUndefined();
    expect((await readBackupManifest(first.dir))!).toMatchObject({ complete: true });
    expect((await readBackupManifest(first.dir))!.files).toHaveLength(6);
  });

  it('never takes half a file left under the name for a copy', async () => {
    const parent = memDir({}, 'Dokumente');
    const card = worn(newCard(), always('01/002.mp3'));
    const to = await place(parent, card);
    await run(card, to);
    await (await to.dir.dir('01')).write('002.mp3', new TextEncoder().encode('B'));
    const m = await checkUnfinished(to.dir, (await readBackupManifest(to.dir))!);
    expect(m.missing).toBe(1);
    expect(m.files.some((f) => f.path === '01/002.mp3')).toBe(false);
    expect(await place(parent, card)).toMatchObject({ resumed: true });
  });

  it('stops when the card is gone, and when nothing at all can be read', async () => {
    let out = false;
    const pulled = worn(newCard(), new Map(), { gone: () => out });
    const to = await place(memDir({}, 'D'), pulled);
    const { entries } = await readCardForBackup(pulled);
    const e = await runBackup(pulled, to, entries, { boxName: 'Box', catalogId: 'karte-1', pause: 1, skipUnreadable: true, onProgress: (x) => { if (x.files === 2) out = true; } }).catch((x: unknown) => x);
    expect((e as Error).message).toBe('Die SD-Karte ist nicht mehr da.');
    expect((await readBackupManifest(to.dir))!.missing).toBeUndefined();

    const dead = worn(newCard(), always('mp3/0001.mp3', '01/001.mp3', '01/002.mp3', '02/001.mp3', '02/002.mp3', CATALOG_FILE));
    await expect(run(dead, await place(memDir({}, 'D'), dead))).rejects.toThrow('ließ sich nicht lesen');
  });

  it('a file that reads differently each time counts as unreadable, not as a bad drive', async () => {
    const inner = newCard();
    let n = 0;
    const card = new Proxy(inner, { get: (t, k) => {
      if (k === 'dir') return async (name: string) => {
        const d = await t.dir(name);
        if (name !== '02') return d;
        return new Proxy(d, { get: (x, q) => (q === 'read' ? async (f: string) => { const b = await x.read(f); if (f === '001.mp3') b[0] = ++n; return b; } : q === 'source' ? async (f: string) => { const s = await x.source(f); return { name: f, size: s.size, read: async (a: number, l: number) => { const b = await s.read(a, l); if (f === '001.mp3') b[0] = ++n; return b; } }; } : (Reflect.get(x, q) as () => unknown)?.bind?.(x)) });
      };
      const v: unknown = Reflect.get(t, k);
      return typeof v === 'function' ? v.bind(t) : v;
    } }) as Dir;
    expect((await run(card, await place(memDir({}, 'D'), card))).unreadable).toEqual(['02/001.mp3']);
  });

  it('a drive that cannot be written still stops it, and the message blames the right side', async () => {
    const card = newCard();
    const to = await place(memDir({}, 'D'), card);
    const full = new Proxy(to.dir, { get: (t, k) => (k === 'dir' ? async (n: string, o?: { create?: boolean }) => { const d = await t.dir(n, o); return new Proxy(d, { get: (x, q) => (q === 'write' ? async () => { throw new Error('No space left on device'); } : (Reflect.get(x, q) as () => unknown)?.bind?.(x)) }); } : (Reflect.get(t, k) as () => unknown)?.bind?.(t)) }) as Dir;
    const e = await run(card, { ...to, dir: full }).catch((x: unknown) => x);
    expect(e).toMatchObject({ stage: 'write' });
    expect(backupErrorText(e).join(' ')).toMatch(/nicht an der SD-Karte\. Das Laufwerk ist voll/);
    // Without the option (web until it names the gaps) the first unreadable file stops it, as a read error.
    const bad = worn(card, always('01/001.mp3'));
    const r = await runBackup(bad, await place(memDir({}, 'E'), card), (await readCardForBackup(card)).entries, { boxName: 'Box', catalogId: 'karte-1', pause: 1 }).catch((x: unknown) => x);
    expect(r).toMatchObject({ stage: 'read', path: '01/001.mp3' });
    expect(backupErrorText(r).join(' ')).toContain('an der SD-Karte oder am Kartenleser');
  });

  it('does not say the box would not play them while the old card is still in', async () => {
    const card = worn(newCard(), always('01/002.mp3'));
    const m = await run(card, await place(memDir({}, 'D'), card));
    const c = await checkTarget({ id: 'x', label: 'SD', root: card, info: {} } as unknown as Volume, m, { fsType: 'vfat' } as never);
    expect(c.judgement).toMatchObject({ verdict: 'not-empty', items: ['01/002.mp3'] });
    const text = verdictText(c.judgement, { start: 'rebuild', oldCard: true, unread: m.unreadable });
    expect(text).toBe('Das ist noch die alte SD-Karte, noch nicht formatiert. 1 Titel ließ sich nicht lesen. Nach dem Formatieren ist das weg.');
  });

  it('names them as the parents know them', () => {
    expect(unreadText(['01/002.mp3', '02/001.mp3', '02/002.mp3'])).toBe('3 Titel ließen sich nicht lesen');
    expect(unreadText(['01/002.mp3', CATALOG_FILE])).toBe('2 Dateien ließen sich nicht lesen');
    expect(unreadList(['01/002.mp3', '02/001.mp3', 'mp3/0001.mp3', CATALOG_FILE], boxList())).toEqual([
      { title: 'La Le Lu', where: 'Ordner 01, Schlaflieder, 002.mp3', folder: 1 },
      { title: '001.mp3', where: 'Ordner 02', folder: 2 },
      { title: 'Ansage 0001.mp3', where: 'Ordner mp3' },
      { title: 'Namen der Ordner und Titel', where: CATALOG_FILE },
    ]);
  });
});
