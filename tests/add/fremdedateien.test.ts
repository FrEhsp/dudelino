/** Titel an einen Ordner anhängen, in den ein anderes Programm inzwischen Dateien gelegt hat. */
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import type { DraftTrack } from '../../src/core/library/grouping';
import { newCatalog, saveCatalog } from '../../src/core/tonuino/catalog';
import type { PreparedAlbum, TrackJob } from '../../src/features/add/process';
import type { ImportAlbum } from '../../src/features/add/session';
import { memDir, type MemDir, type MemTree } from '../../src/platform/memory';
import type { Platform, Volume } from '../../src/platform/types';

const fake = vi.hoisted(() => ({ hook: undefined as undefined | (() => Promise<void>) }));
vi.mock('../../src/features/add/process', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/add/process')>()),
  prepareAlbum: async (album: ImportAlbum): Promise<PreparedAlbum> => ({
    jobs: album.tracks.map((t): TrackJob => ({
      track: t, source: t.source, part: 0, parts: 1, title: t.title, estimateBytes: 100, work: 'copy', changes: [], worked: () => 0,
      produce: async () => { if (t.title === 'Eins') await fake.hook?.(); return new Blob([t.title]); },
    })),
    gain: { steps: 0, convertDb: 0 }, skipped: [], rebuilt: [], close: () => undefined,
  }),
}));

async function append(files: MemTree, outside: (root: MemDir) => Promise<void>, when: 'vorher' | 'mittendrin') {
  vi.resetModules();
  const st = await import('../../src/app/state');
  st.settings.value = { ...st.settings.value, findCovers: false, pureNumbers: true };
  const root = memDir({ '05': files });
  const c = newCatalog('Box');
  c.folders['05'] = { title: 'Fuenf', addedAt: 1, updatedAt: 1 } as never;
  await saveCatalog(root, c);
  const v: Volume = { id: '/media/BOX', label: 'BOX', root, info: { removable: true }, canEject: true };
  st.boot({ kind: 'web', os: 'linux', audio: {}, volumes: { subscribe: (cb: (x: Volume[]) => void) => { cb([]); return () => undefined; }, info: async () => v.info } } as unknown as Platform);
  await st.openVolume(v);
  const ses = await import('../../src/features/add/session');
  const mp3 = new Uint8Array(readFileSync(new URL('../fixtures/library/short.mp3', import.meta.url)));
  const draft = (title: string): DraftTrack => ({ source: { name: `${title}.mp3`, size: mp3.length, read: async (s, l) => mp3.subarray(s, s + l) }, title, info: { codec: 'mp3', durationSec: 60 } });
  fake.hook = when === 'mittendrin' ? () => outside(root) : undefined;
  if (when === 'vorher') await outside(root);
  ses.resetImport();
  ses.session.value = { phase: 'review', albums: [{ id: 'x', title: 'Fuenf', kind: 'musik', tracks: ['Eins', 'Zwei'].map(draft), split: 'pauses', splitMinutes: 5, target: 5, append: true } as ImportAlbum], rejected: [] };
  await ses.runImport();
  const d = await root.dir('05');
  return Object.fromEntries(await Promise.all((await d.list()).filter((e) => e.name.endsWith('.mp3')).map(async (e) => [e.name, new TextDecoder().decode(await d.read(e.name)).slice(0, 6)])));
}
const text = (s: string) => new TextEncoder().encode(s);
const foreign = async (root: MemDir) => { const d = await root.dir('05'); await d.write('003.mp3', text('FREMD3')); await d.write('004.mp3', text('FREMD4')); };
const TWO = (): MemTree => ({ '001.mp3': text('ALT001'), '002.mp3': text('ALT002') });

it('kamen die Dateien vorher, stehen die neuen Titel dahinter', async () => {
  expect(await append(TWO(), foreign, 'vorher')).toMatchObject({ '003.mp3': 'FREMD3', '004.mp3': 'FREMD4', '005.mp3': 'Eins', '006.mp3': 'Zwei' });
});
it('kommen sie mittendrin, wird nichts überschrieben', async () => {
  expect(await append(TWO(), foreign, 'mittendrin')).toMatchObject({ '003.mp3': 'FREMD3', '004.mp3': 'FREMD4' });
});
it('„0001.mp3“ zählt mit: neue Titel kommen dahinter', async () => {
  const files = await append({ '0001.mp3': text('ALT001'), '0002.mp3': text('ALT002') }, async () => undefined, 'vorher');
  expect(files).toMatchObject({ '0001.mp3': 'ALT001', '0002.mp3': 'ALT002', '003.mp3': 'Eins', '004.mp3': 'Zwei' });
});
