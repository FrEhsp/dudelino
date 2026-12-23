/** New folders are picked for the stickers on their own (Frank 20.12.2026). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { firstSeen, pickNewFolders, printedChoice, type FolderMark } from '../../src/core/stickers/newfolders';

const db = new Map<string, unknown>();

vi.mock('../../src/platform/web/idb', () => ({
  kv: {
    get: async (key: string) => structuredClone(db.get(key)),
    set: async (key: string, value: unknown) => void db.set(key, structuredClone(value)),
    delete: async (key: string) => void db.delete(key),
    keys: async (prefix = '') => [...db.keys()].filter((k) => k.startsWith(prefix)),
  },
}));

const mark = (folder: number, title = `Titel ${folder}`, addedAt = 1000 + folder): FolderMark => ({ folder, title, addedAt });
const keys = (...n: number[]) => n.map((x) => `f${x}`);

describe('pickNewFolders', () => {
  const old = [mark(1), mark(2), mark(3)];

  it('finds nothing new on a card already seen', () => {
    expect(pickNewFolders(firstSeen(old), old, keys(1))).toMatchObject({ add: [], only: false });
  });

  it('picks only the new folders once the choice is printed', () => {
    const s = printedChoice(firstSeen(old), keys(1, 2, 3));
    const r = pickNewFolders(s, [...old, mark(4), mark(5)], keys(3, 2, 1));
    expect(r).toMatchObject({ add: [4, 5], only: true });
    // A second import joins the first: those are not printed yet.
    expect(pickNewFolders(r.state, [...old, mark(4), mark(5), mark(6)], keys(4, 5))).toMatchObject({ add: [6], only: false });
  });

  it('lets them join a choice changed by hand since, and one never printed', () => {
    const s = printedChoice(firstSeen(old), keys(1, 2, 3));
    expect(pickNewFolders(s, [...old, mark(4)], keys(1, 2))).toMatchObject({ add: [4], only: false });
    expect(pickNewFolders(s, [...old, mark(4)], [...keys(1, 2, 3), 'l:bild'])).toMatchObject({ add: [4], only: false });
    expect(pickNewFolders(firstSeen(old), [...old, mark(4)], keys(1, 2, 3))).toMatchObject({ add: [4], only: false });
  });

  it('keeps the printed choice while nothing new comes', () => {
    const s = printedChoice(firstSeen(old), keys(1));
    expect(pickNewFolders(s, old, keys(1)).state.done).toEqual(keys(1));
  });

  it('takes a renamed, a moved and a brought back folder for the old one', () => {
    const s = firstSeen(old);
    expect(pickNewFolders(s, [mark(1, 'Neuer Name', 1001), mark(2), mark(3)], []).add).toEqual([]);
    // 3 moved to 7; 1 and 2 swapped.
    expect(pickNewFolders(s, [mark(1, 'Titel 2', 1002), mark(2, 'Titel 1', 1001), mark(7, 'Titel 3', 1003)], []).add).toEqual([]);
    const without = pickNewFolders(s, [mark(1), mark(2)], []);
    expect(pickNewFolders(without.state, old, []).add).toEqual([]);
  });

  it('sees another folder under an old number as new, but not one whose entry comes later', () => {
    expect(pickNewFolders(firstSeen(old), [mark(1), mark(2), mark(3, 'Ganz anders', 9000)], []).add).toEqual([3]);
    const r = pickNewFolders(firstSeen(old), [...old, mark(4, 'Ordner 04', 0)], []);
    expect(r.add).toEqual([4]);
    expect(pickNewFolders(r.state, [...old, mark(4, 'Weihnachten', 9000)], keys(4)).add).toEqual([]);
  });
});

/** A fresh start of the app: new modules, the same store. The box shows as a remembered one, without its card. */
async function start(folders: FolderMark[]) {
  vi.resetModules();
  const state = await import('../../src/app/state');
  const content = await import('../../src/features/stickers/content');
  const placement = await import('../../src/features/stickers/placement');
  const printed = await import('../../src/features/stickers/printedStore');
  const loose = await import('../../src/features/stickers/looseStore');
  const sheet = await import('../../src/features/stickers/sheetStore');
  const fresh = await import('../../src/features/stickers/newFolders');
  const show = (list: FolderMark[], id = 'box') => {
    const two = (n: number) => String(n).padStart(2, '0');
    state.card.value = {
      volume: { id: 'v' }, status: 'ready', covers: new Map(), coverUrls: new Map(),
      scan: { kind: 'tonuino', system: {}, folders: list.map((f) => ({ name: two(f.folder), number: f.folder, tracks: [{ name: '001.mp3', number: 1, size: 1 }], strangers: [] })), strangers: [] },
      catalog: { id, name: 'Box', folders: Object.fromEntries(list.map((f) => [two(f.folder), { title: f.title, tracks: [], addedAt: f.addedAt, updatedAt: f.addedAt }])), extraCards: [] },
    } as never;
  };
  const wait = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)); };
  await loose.restoreLooseStickers();
  show(folders);
  await wait();
  return {
    show, wait, state, content, placement,
    on: () => placement.sheetItems.value.map((i) => i.key),
    print: () => printed.markPrinted('box', content.stickerItems.value),
    end: async () => { await wait(); await sheet.sheetSaved(); await fresh.newFoldersSaved(); },
  };
}

describe('the choice on the sticker page', () => {
  beforeEach(() => db.clear());
  const old = [mark(1), mark(2), mark(3)];

  it('has all folders at first, and new ones join in the running session while nothing is printed', async () => {
    const a = await start(old);
    expect(a.on()).toEqual(keys(1, 2, 3));
    a.show([...old, mark(4)]);
    expect(a.on()).toEqual(keys(1, 2, 3, 4));
  });

  it('has only the new folders after printing, in the same session and after a restart', async () => {
    const a = await start(old);
    a.print();
    expect(a.on()).toEqual(keys(1, 2, 3));
    a.show([...old, mark(4), mark(5)]);
    expect(a.on()).toEqual(keys(4, 5));
    a.print();
    await a.end();
    const b = await start([...old, mark(4), mark(5), mark(6)]);
    expect(b.on()).toEqual(keys(6));
  });

  it('keeps what was picked by hand since the print, and the choice of the last visit when nothing is new', async () => {
    const a = await start(old);
    a.print();
    a.state.selection.value = new Set([2]);
    await a.end();
    const b = await start(old);
    expect(b.on()).toEqual(keys(2));
    b.show([...old, mark(4)]);
    expect(b.on()).toEqual(keys(2, 4));
  });

  it('keeps the state of each card apart', async () => {
    const a = await start(old);
    a.print();
    a.show([mark(8), mark(9)], 'andere');
    await a.wait();
    expect(a.on()).toEqual(keys(8, 9));
    a.show([...old, mark(4)]);
    await a.wait();
    expect(a.on()).toEqual(keys(4));
  });

  it('remembers how often a sticker is printed, until it is taken off the sheet', async () => {
    const a = await start(old);
    a.placement.setCopies('f2', 3);
    expect(a.on()).toEqual(['f1', 'f2', 'f2#2', 'f2#3', 'f3']);
    await a.end();
    const b = await start(old);
    expect(b.on()).toEqual(['f1', 'f2', 'f2#2', 'f2#3', 'f3']);
    b.content.removeFromSheet(b.placement.sheetItems.value[2]);
    expect(b.on()).toEqual(keys(1, 3));
    b.state.selection.value = new Set([1, 2, 3]);
    expect(b.on()).toEqual(keys(1, 2, 3));
  });
});
