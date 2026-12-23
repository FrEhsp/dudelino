/** Downloads cut short (Prüfung M4): the file says 3:00 and stops after 1:00. The review says so, and offers to leave it out. */
import { beforeEach, describe, expect, it } from 'vitest';
import { card, platform } from '../../src/app/state';
import { bufferSource, checkMp3, createBrowserAudioBackend, encodeWav16, mp3DurationSec, scanMp3 } from '../../src/core/audio';
import { cutOffOf } from '../../src/core/audio/cutoff';
import { newCatalog } from '../../src/core/tonuino/catalog';
import { scanSd } from '../../src/core/tonuino/sd';
import { addSources, doubles, dropTracks, resetImport, session } from '../../src/features/add/session';
import { memDir, memSource } from '../../src/platform/memory';
import type { Platform } from '../../src/platform/types';
import { buildFlac, fakeWebCodecs, ramp } from '../audio/containers';
import { workers } from '../audio/fakeWorkers';
import { monoMp3, SR, withInfoFrame } from '../audio/fixtures';

const SLOW = { timeout: 60_000 };
const audio = createBrowserAudioBackend({ createWorker: workers({ webCodecs: fakeWebCodecs() }).create });

/** An MP3 with an Info frame for all of it, cut after `part` of its bytes. */
async function cutMp3(part: number) {
  const mp3 = monoMp3();
  const frames = (await scanMp3(bufferSource(mp3))).frameCount;
  const whole = withInfoFrame(mp3, frames);
  return { whole, cut: whole.subarray(0, Math.floor(whole.length * part)) };
}

describe('files that break off', SLOW, () => {
  it('tells the time an MP3 really plays', async () => {
    const { whole, cut } = await cutMp3(0.4);
    const full = (await checkMp3(bufferSource(whole))).check;
    expect(full.announcedSec).toBeUndefined();
    const { check } = await checkMp3(bufferSource(cut));
    expect(check.rebuild).toBeUndefined();
    expect(check.announcedSec).toBeCloseTo(full.durationSec!, 1);
    expect(check.durationSec! / full.durationSec!).toBeCloseTo(0.4, 1);
    expect(await mp3DurationSec(bufferSource(cut), full.durationSec)).toBeCloseTo(check.durationSec!, 1);
  });

  it('compares FLAC, WAV and MP4 with what their headers say', async () => {
    const pcm = ramp(SR * 10, 1);
    const flac = buildFlac(pcm);
    const wav = encodeWav16(pcm, SR);
    for (const [file, name] of [[flac, 'flac'], [wav, 'wav']] as const) {
      expect(await cutOffOf(bufferSource(file), 10), name).toBeUndefined();
      const cut = await cutOffOf(bufferSource(file.subarray(0, file.length / 2)), 10);
      expect(cut!.ofSec, name).toBeCloseTo(10, 1);
      expect(Math.abs(cut!.sec - 5), name).toBeLessThan(0.3);
    }
    const mp4 = new Uint8Array(1008);
    mp4.set([0, 0, 0, 8, ...[...'ftyp'].map((c) => c.charCodeAt(0)), 0, 0, 3, 232, ...[...'mdat'].map((c) => c.charCodeAt(0))]);
    expect(await cutOffOf(bufferSource(mp4), 100)).toBeUndefined();
    expect(await cutOffOf(bufferSource(mp4.subarray(0, 508)), 100)).toEqual({ sec: 50, ofSec: 100 });
    expect(await cutOffOf(bufferSource(new Uint8Array(5)), 100)).toBeUndefined();
  });

  describe('in the review', () => {
    beforeEach(async () => {
      const root = memDir({});
      platform.value = { kind: 'web', os: 'linux', audio, volumes: { info: async () => ({}) } } as unknown as Platform;
      card.value = { volume: { id: 'sd', label: 'SD', root, info: {}, canEject: false }, status: 'ready', scan: await scanSd(root), catalog: newCatalog(), catalogOnCard: true, covers: new Map(), coverUrls: new Map(), info: {} };
      resetImport();
    });

    it('names the title and offers to leave it out', async () => {
      const { whole, cut } = await cutMp3(0.4);
      const flac = buildFlac(ramp(SR * 10, 1));
      await addSources([memSource('Ganz.mp3', whole, 'Lieder/Ganz.mp3'), memSource('Halb.mp3', cut, 'Lieder/Halb.mp3')]);
      const [a] = session.value.albums;
      expect(a.tracks).toHaveLength(2);
      const said = doubles(session.value, undefined).filter((p) => /bricht|brechen/.test(p.text));
      expect(said).toHaveLength(1);
      expect(said[0].text).toMatch(/^„Halb“ bricht nach 0:\d\d ab, angegeben sind 0:\d\d\. Vermutlich ein abgebrochener Download\.$/);
      dropTracks(a.id, said[0].leave!);
      expect(session.value.albums[0].tracks.map((t) => t.title)).toEqual(['Ganz']);
      await addSources([memSource('Flac.flac', flac.subarray(0, flac.length / 2), 'Lieder/Flac.flac'), memSource('Halb 2.mp3', cut, 'Lieder/Halb 2.mp3')]);
      const both = doubles(session.value, undefined).find((p) => /brechen/.test(p.text));
      expect(both?.text).toBe('2 Titel brechen vor dem Ende ab. Vermutlich abgebrochene Downloads.');
      expect(both?.detail).toMatch(/„Flac“ nach 0:05, angegeben sind 0:10/);
    });
  });
});

