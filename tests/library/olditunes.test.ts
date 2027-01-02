/** ID3 tags music-metadata misreads and repairId3 (tags.ts) reads again: old iTunes sizes, unsynchronised UTF-16. */
import { expect, it } from 'vitest';
import { bufferSource } from '../../src/core/audio/source';
import { readTrackInfo } from '../../src/core/library/tags';

const plain = (n: number) => [n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255];
const safe = (n: number) => [(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127];
const text = (s: string) => [...new TextEncoder().encode(s)];
function mp3(version: number, flags: number, body: number[]) {
  const frame = Object.assign(new Array(417).fill(0), [0xff, 0xfb, 0x90, 0x00]);
  return bufferSource(new Uint8Array([...text('ID3'), version, 0, flags, ...safe(body.length + 50), ...body, ...new Array(50).fill(0), ...new Array(30).fill(frame).flat()]), 'a.mp3');
}

it('reads all fields of an ID3v2.4 tag with the plain sizes of old iTunes versions', async () => {
  const frame = (id: string, s: string) => [...text(id), ...plain(text(s).length + 1), 0, 0, 3, ...text(s)];
  const info = await readTrackInfo(mp3(4, 0, [...frame('TIT2', 'Räuber'), ...frame('TPE1', 'Kasperl '.repeat(25)), ...frame('TALB', 'Hotzenplotz'), ...frame('TRCK', '7/12')]));
  expect(info).toMatchObject({ title: 'Räuber', album: 'Hotzenplotz', trackNo: 7, trackOf: 12 });
});

it('reads an unsynchronised ID3v2.3 tag with UTF-16', async () => {
  // ff fe is stored as ff 00 fe.
  const utf16 = (s: string) => [0xff, 0x00, 0xfe, ...[...s].flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])];
  const frame = (id: string, s: string) => [...text(id), ...plain(1 + 2 + s.length * 2), 0, 0, 1, ...utf16(s)];
  const info = await readTrackInfo(mp3(3, 0x80, [...frame('TIT2', 'Räuber'), ...frame('TALB', 'Hotzenplotz')]));
  expect(info).toMatchObject({ title: 'Räuber', album: 'Hotzenplotz' });
});
