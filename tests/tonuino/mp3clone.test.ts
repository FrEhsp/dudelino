import { describe, expect, it } from 'vitest';
import { BootLogParser } from '../../src/core/firmware/bootlog';
import { chipEvidence, cloneAdvice, detectClonePlayer, playerFinding } from '../../src/core/tonuino/mp3clone';

const sd = new Map([
  [1, 12],
  [2, 30],
  [3, 2],
  [4, 8],
]);

describe('copied MP3 players', () => {
  it('finds nothing when the box counts like the SD card, or played nothing', () => {
    expect(detectClonePlayer({ 1: 12, 2: 30 }, sd)).toBeUndefined();
    expect(detectClonePlayer({}, sd)).toBeUndefined();
    // A folder that is not on the open card says nothing.
    expect(detectClonePlayer({ 9: 4 }, sd)).toBeUndefined();
  });

  it('knows the TD5580A by its 2 tracks everywhere', () => {
    const f = detectClonePlayer({ 2: 2, 3: 2, 4: 2 }, sd)!;
    expect(f.pattern).toBe('always-two');
    expect(f.differ.map((c) => c.folder)).toEqual([2, 4]);
    expect(cloneAdvice(f).text).toContain('TD5580A');
    // No chip firmware helps here: a new player does.
    expect(chipEvidence(f)).toEqual({});
    expect(cloneAdvice(f).chip).toBeUndefined();
    expect(cloneAdvice(f).remedy).toContain('ein anderer MP3-Player');
  });

  it('knows the GD3200B by the count of folder 01 everywhere', () => {
    const f = detectClonePlayer({ 1: 12, 2: 12, 4: 12 }, sd)!;
    expect(f.pattern).toBe('folder-one');
    expect(chipEvidence(f)).toEqual({ sameCountEveryFolder: true });
    const a = cloneAdvice(f);
    // The chip and its reason come from suggestChip, not from here.
    expect(a.chip).toMatchObject({ chip: 'gd3200b', sure: false });
    expect(a.text).toContain('GD3200B');
    expect(a.chip?.look).toContain('GD3200D');
    expect(a.remedy).toBeUndefined();
    expect(a.example).toBe('Ordner 02: Die Box zählt 12 Titel, auf der SD-Karte sind 30.');
  });

  it('suggests no chip firmware the box already has', () => {
    const f = detectClonePlayer({ 1: 12, 2: 12, 4: 12 }, sd)!;
    const a = cloneAdvice(f, 'gd3200b');
    expect(a.chip).toBeUndefined();
    expect(a.title).toBe('Die Box zählt anders als die SD-Karte');
  });

  it('says a single difference may be another SD card', () => {
    const f = detectClonePlayer({ 2: 29 }, sd)!;
    expect(f.pattern).toBe('mismatch');
    expect(cloneAdvice(f).title).toBe('Die Box zählt anders als die SD-Karte');
    expect(cloneAdvice(f).text).toContain('Steckt diese SD-Karte gerade in der Box?');
    expect(cloneAdvice(f).chip).toBeUndefined();
    // One folder with 2 is not yet the pattern.
    expect(detectClonePlayer({ 2: 2 }, sd)!.pattern).toBe('mismatch');
  });
});

/** What the log of a box says about its player; 2 s between the lines. */
function read(log: string, step = 2000) {
  let t = 0;
  const p = new BootLogParser({ now: () => (t += step) });
  p.push(`${log}\n`);
  return p.info;
}

describe('the MP3 player in the log alone', () => {
  // Forum 11691, 12651, 10733: GD3200B, the count of "mp3" or "advert".
  it('knows the GD3200B by more tracks than a folder can hold, also from TonUINO 2.1', () => {
    for (const line of ['332 Dateien in Ordner 1', '22:04:23.323 -> 332 Dateien in Ordner 1', '332 tr in folder 1']) {
      const a = cloneAdvice(playerFinding(read(line))!);
      expect(a.chip?.chip).toBe('gd3200b');
      expect(a.example).toBe('Ordner 01: Die Box zählt 332 Titel. In einen Ordner passen nur 255.');
      expect(a.remedy).toBeUndefined();
    }
  });

  it('knows it by another count of the same folder (forum 10885), but not after a restart or a slow start', () => {
    expect(cloneAdvice(playerFinding(read('1 Dateien in Ordner 2\n30 Dateien in Ordner 2'))!).example).toBe('Ordner 02: Die Box zählt erst 1 Titel, dann 30.');
    expect(playerFinding(read('0 tr in folder 2\n30 tr in folder 2\n30 tr in folder 2'))).toBeUndefined();
    expect(playerFinding(read('1 tr in folder 2\nTonUINO Version 3.3\n30 tr in folder 2'))).toBeUndefined();
  });

  it('believes a folder that really has more than 255 tracks', () => {
    expect(playerFinding(read('300 tr in folder 1'), new Map([[1, 300]]))).toBeUndefined();
    expect(playerFinding(read('12 tr in folder 1'), new Map([[1, 12]]))).toBeUndefined();
  });

  const skip = (n: number) => `play 2-${n}\nmissing OnPlayFinished`;
  it('names the three reasons when the box skips track after track (forum 14360, 14881, 13936)', () => {
    const a = cloneAdvice(playerFinding(read([1, 2, 3].map(skip).join('\n')))!);
    expect(a.title).toBe('Die Box überspringt Titel');
    expect(a.chip).toMatchObject({ chip: 'mh2024k24ss', sure: false });
    expect(a.remedy).toContain('BUSY');
    expect(a.remedy).toContain('neu aufbauen');
    expect(cloneAdvice(playerFinding(read([1, 2, 3].map(skip).join('\n')))!, 'mh2024k24ss').chip).toBeUndefined();
  });

  it('does not take tracks that ran, missing files or button presses for skipped ones', () => {
    // Players that never say "finished": the track was over after minutes.
    expect(playerFinding(read([1, 2, 3, 4].map(skip).join('\n'), 120_000))).toBeUndefined();
    expect(playerFinding(read([1, 2].map(skip).join('\n')))).toBeUndefined();
    expect(playerFinding(read([1, 2].map(skip).join('\n') + '\nplay 2-3\nTrack end: 7\n' + skip(4)))).toBeUndefined();
    expect(playerFinding(read([1, 2, 3].map((n) => `play 2-${n}\nDfPl Err: 6\nmissing OnPlayFinished`).join('\n')))).toBeUndefined();
    // Without times nobody knows how long the tracks ran.
    const p = new BootLogParser();
    p.push([1, 2, 3].map(skip).join('\n') + '\n');
    expect(playerFinding(p.info)).toBeUndefined();
  });
});
