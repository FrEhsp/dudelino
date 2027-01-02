/** Folder 01 missing under TNG (Forum 15020#7, mp3.cpp playAdvertisement) and very many files (Forum 320, 284, 693, 1151, 406, 13045). */
import { describe, expect, it } from 'vitest';
import { checkHealth } from '../../src/core/tonuino/health';
import { scanSd } from '../../src/core/tonuino/sd';
import { memDir, type MemTree } from '../../src/platform/memory';

const b = new Uint8Array(1000);
const ids = async (tree: MemTree, profile: 'tng' | 'classic21' = 'tng') => checkHealth(await scanSd(memDir(tree)), { profile }).issues.map((i) => i.id);

describe('Ordner 01 fehlt', () => {
  it('is named under TNG, which starts 01/001 for announcements', async () => {
    expect(await ids({ '02': { '001.mp3': b } })).toContain('no-folder-01');
  });
  it('not on other firmware, not on an empty card, not when a folder becomes 01', async () => {
    expect(await ids({ '02': { '001.mp3': b } }, 'classic21')).not.toContain('no-folder-01');
    expect(await ids({ mp3: {} })).not.toContain('no-folder-01');
    expect(await ids({ '01': { '001.mp3': b } })).not.toContain('no-folder-01');
    expect(await ids({ '1': { '001.mp3': b }, '02': { '001.mp3': b } })).not.toContain('no-folder-01');
    expect(await ids({ '01_Bibi': { '001.mp3': b }, '02': { '001.mp3': b } })).not.toContain('no-folder-01');
    expect(await ids({ mp3: { '01': { '001.mp3': b } }, '02': { '001.mp3': b } })).not.toContain('no-folder-01');
  });
});

describe('Sehr viele Dateien', () => {
  const card = (folders: number, tracks: number): MemTree =>
    Object.fromEntries(Array.from({ length: folders }, (_, f) => [String(f + 1).padStart(2, '0'), Object.fromEntries(Array.from({ length: tracks }, (_, t) => [`${String(t + 1).padStart(3, '0')}.mp3`, b]))]));
  it('is named from 1500 files on', async () => {
    expect(await ids(card(10, 150))).toContain('many-files');
    expect(await ids(card(10, 149))).not.toContain('many-files');
  });
});
