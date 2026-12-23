import { describe, expect, it } from 'vitest';
import { fixTagText } from '../../src/core/audio/tagtext';
import { parseId3v2 } from '../../src/core/audio/id3';
import { readTrackInfo } from '../../src/core/library/tags';
import { bufferSource, encodeWav16 } from '../../src/core/audio';
import { monoMp3 } from './fixtures';
import { concat } from './helpers';

/** `s` in UTF-8, read as Latin-1 (`cp`: as Windows-1252). */
function broken(s: string, cp = true): string {
  const bytes = new TextEncoder().encode(s);
  return cp ? new TextDecoder('windows-1252').decode(bytes) : String.fromCharCode(...bytes);
}

/** An ID3v2.4 tag with text frames as raw bytes (encoding byte first). */
function id3(frames: [string, number[]][]): Uint8Array {
  const body = frames.flatMap(([id, b]) => [...[...id].map((c) => c.charCodeAt(0)), 0, 0, 0, b.length, 0, 0, ...b]);
  return new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, body.length >> 7, body.length & 127, ...body]);
}

describe('Texte aus Tags (Prüfung M11)', () => {
  it('repairs what one program wrote as UTF-8 and the next read as Latin-1', () => {
    for (const t of ['Über den Wolken', 'Das kleine Gespenst – Teil 1', 'Räuber „Hotzenplotz“', 'Çeşme', 'Größe 5 €', '日本']) {
      expect(fixTagText(broken(t))).toBe(t);
      expect(fixTagText(broken(t, false))).toBe(t);
    }
    expect(fixTagText(broken(broken('Über')))).toBe('Über');
  });

  it('leaves every other text alone', () => {
    for (const t of ['Über', 'São Paulo', 'Ângela', 'Ça va', 'Äpfel', 'x', 'Ã', 'Größe', '10 € für „Müller“', 'Ñandú 🎵', 'NAÏVE', 'Café – été']) expect(fixTagText(t)).toBe(t);
  });

  it('puts several values into one line', () => {
    expect(fixTagText('Eins\0Zwei')).toBe('Eins / Zwei');
    expect(fixTagText('Eins\0')).toBe('Eins');
  });

  it('does so while reading a file, for both readers', async () => {
    const utf8 = [...new TextEncoder().encode('Über')];
    const tag = id3([['TIT2', [3, ...new TextEncoder().encode('Eins\0Zwei')]], ['TALB', [0, ...utf8]]]);
    expect(await readTrackInfo(bufferSource(concat([tag, monoMp3()]), 'a.mp3'))).toMatchObject({ title: 'Eins / Zwei', album: 'Über' });
    expect(parseId3v2(tag)?.tags).toMatchObject({ title: 'Eins / Zwei', album: 'Über' });
  });
});

it('reads a WAV that is called .mp3 (Prüfung M12)', async () => {
  const wav = encodeWav16([new Float32Array(44100 * 2)], 44100);
  expect(await readTrackInfo(bufferSource(wav, 'a.mp3'))).toMatchObject({ codec: 'pcm' });
});
