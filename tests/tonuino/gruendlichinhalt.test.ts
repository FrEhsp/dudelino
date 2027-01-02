/**
 * „Gründlich prüfen“ with real files as people put them on the card: cut off
 * while copying, the end never written, several MP3s glued together, the
 * format changes halfway, broken announcements (Forum 7458, 5931, 5262).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { byFolder, thoroughCheck, thoroughTargets, thoroughVerdict } from '../../src/core/tonuino/thorough';
import { bufferSource, scanMp3 } from '../../src/core/audio';
import { joinMp3 } from '../../src/core/audio/mp3join';
import { scanSd } from '../../src/core/tonuino/sd';
import { memDir } from '../../src/platform/memory';
import { lsfMp3, mono96Mp3, monoMp3, withInfoFrame } from '../audio/fixtures';
import { blobBytes, concat } from '../audio/helpers';

const frames = async (b: Uint8Array) => (await scanMp3(bufferSource(b))).frameCount;
async function pruefe(files: Record<string, Uint8Array>, system: Record<string, Uint8Array> = {}) {
  const root = memDir({ mp3: system, '01': files });
  const scan = await scanSd(root);
  return { scan, r: await thoroughCheck(root, scan) };
}

describe('Gründlich prüfen: was in den Dateien steht', () => {
  it('whole files are fine, also the app\'s own joined ones and the demo files', async () => {
    const mono = monoMp3();
    const own = await joinMp3(await Promise.all([mono, mono96Mp3()].map(async (b) => ({ source: bufferSource(b), index: await scanMp3(bufferSource(b)) }))));
    const lib = (n: string) => new Uint8Array(readFileSync(new URL(`../fixtures/library/${n}`, import.meta.url)));
    const { r } = await pruefe({
      '001.mp3': mono,
      '002.mp3': withInfoFrame(mono, await frames(mono)),
      '003.mp3': await blobBytes(own.blob),
      '004.mp3': lib('short.mp3'),
      '005.mp3': lib('tagged.mp3'),
      '006.mp3': lib('vbr-no-xing.mp3'),
      '007.mp3': concat([mono, new Uint8Array(4096)]),
    });
    expect(r.checked).toBe(7);
    expect([r.damaged, r.joined, r.unreadable]).toEqual([[], [], []]);
    expect(thoroughVerdict(r)).toBe('fine');
  });

  it('a file shorter than it says and one whose end was never written are broken', async () => {
    const mono = monoMp3();
    const whole = withInfoFrame(mono, await frames(mono));
    const empty = concat([mono, mono, mono]);
    empty.fill(0, mono.length);
    const { r } = await pruefe({ '001.mp3': mono, '002.mp3': whole.slice(0, Math.floor(whole.length / 2)), '003.mp3': empty });
    expect(r.damaged.map((f) => f.file)).toEqual(['002.mp3', '003.mp3']);
    expect(thoroughVerdict(r)).toBe('damaged');
  });

  it('files glued together or changing their format halfway are named, not called fine', async () => {
    const mono = monoMp3();
    const whole = withInfoFrame(mono, await frames(mono));
    const { r } = await pruefe({ '001.mp3': mono, '002.mp3': concat([whole, whole]), '003.mp3': concat([mono, lsfMp3()]) });
    expect(r.damaged).toEqual([]);
    expect(r.joined.map((f) => f.file)).toEqual(['002.mp3', '003.mp3']);
    expect(thoroughVerdict(r)).toBe('damaged');
  });

  it('reads the announcements too', async () => {
    const mono = monoMp3();
    const { scan, r } = await pruefe({ '001.mp3': mono }, { '0001.mp3': mono, '0002.mp3': new Uint8Array(3000).fill(7) });
    expect(thoroughTargets(scan).map((t) => `${t.folderName}/${t.file}`)).toEqual(['mp3/0001.mp3', 'mp3/0002.mp3', '01/001.mp3']);
    expect(byFolder(r.damaged)).toEqual([{ folder: 0, folderName: 'mp3', files: ['0002.mp3'] }]);
    expect(r.doubles).toEqual([]);
  });
});
