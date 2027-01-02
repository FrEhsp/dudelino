/** A folder full of m4a or wma: the parent sees songs, the box plays nothing (Forum 1335, 48). */
import { describe, expect, it } from 'vitest';
import { checkHealth } from '../../src/core/tonuino/health';
import { scanSd } from '../../src/core/tonuino/sd';
import { memDir } from '../../src/platform/memory';

const b = new Uint8Array(1000);
const leer = async (files: Record<string, Uint8Array>) =>
  checkHealth(await scanSd(memDir({ '01': { '001.mp3': b }, '02': files })), { profile: 'tng' }).issues.find((i) => i.id === 'empty:02');

describe('Ordner nur mit Musik in einem anderen Format', () => {
  it('says that the format is the reason and how it becomes MP3', async () => {
    const i = await leer({ '001.m4a': b, '002.wma': b });
    expect(i?.title).toContain('nicht abspielt');
    expect(i?.detail).toContain('Titel hinzufügen');
    expect(i?.fix).toBeUndefined();
  });
  it('a folder with only pictures has no audio files', async () => {
    expect((await leer({ 'cover.jpg': b }))?.title).toBe('Ordner 02 enthält keine Audiodateien');
  });
});
