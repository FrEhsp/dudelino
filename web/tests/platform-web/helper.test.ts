// The SD card through the server of starten.sh (scripts/bs/webpaket/karte.py), as Firefox uses it.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HelperVolumes } from '../../src/platform/web/helper';
import type { Dir } from '../../src/platform/types';

const KEY = 'pruefschluessel-1234567890';
const PORT = 8790 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
let server: ChildProcess;
let card: string;
let root: Dir;

beforeAll(async () => {
  card = join(mkdtempSync(join(tmpdir(), 'helfer-')), 'KARTE');
  mkdirSync(join(card, '01'), { recursive: true });
  writeFileSync(join(card, '01', '001.mp3'), Buffer.from('0123456789'));
  server = spawn('python3', ['scripts/bs/webpaket/karte.py'], { env: { ...process.env, PORT: String(PORT), TONUINO_SCHLUESSEL: KEY, TONUINO_KARTEN: card, TONUINO_KEIN_BROWSER: '1' } });
  await new Promise<void>((ok, nein) => {
    server.stdout!.on('data', (d) => String(d).includes('karte=') && ok());
    setTimeout(() => nein(new Error('karte.py antwortet nicht')), 8000);
  });
  const v = new HelperVolumes(KEY, BASE);
  await v.settled();
  let got: import('../../src/platform/types').Volume[] = [];
  const off = v.subscribe((l) => (got = l));
  off();
  expect(got).toHaveLength(1);
  expect(got[0].label).toBe('KARTE');
  expect(got[0].info).toMatchObject({ writable: true, removable: true });
  root = got[0].root;
});

afterAll(() => server?.kill());

describe('the card through starten.sh', () => {
  it('reads folders and files, whole and in ranges', async () => {
    expect((await root.list()).map((e) => [e.name, e.kind])).toEqual([['01', 'directory']]);
    const d = await root.dir('01');
    expect(await d.list()).toMatchObject([{ name: '001.mp3', kind: 'file', size: 10 }]);
    expect(new TextDecoder().decode(await d.read('001.mp3'))).toBe('0123456789');
    expect(new TextDecoder().decode(await d.readRange('001.mp3', 3, 4))).toBe('3456');
    const s = await d.source('001.mp3');
    expect(s.size).toBe(10);
    expect(new TextDecoder().decode(await s.read(8, 10))).toBe('89');
    expect(await d.exists('001.MP3')).toBe(true);
    await expect(root.dir('99')).rejects.toThrow(/nicht gefunden/);
  });

  it('writes, renames, moves and removes on the card itself', async () => {
    const neu = await root.dir('02', { create: true });
    const big = new Uint8Array(9 * 1024 * 1024).map((_, i) => i % 251);
    let last = 0;
    await neu.write('001.mp3', new Blob([big]), { onProgress: (n) => (last = n) });
    expect(last).toBe(big.length);
    expect(readFileSync(join(card, '02', '001.mp3')).equals(Buffer.from(big))).toBe(true);
    await neu.write('001.mp3', new Uint8Array([1, 2, 3]));
    expect(readFileSync(join(card, '02', '001.mp3'))).toEqual(Buffer.from([1, 2, 3]));
    await neu.rename('001.mp3', '002.mp3');
    expect(readdirSync(join(card, '02'))).toEqual(['002.mp3']);
    await neu.move('002.mp3', await root.dir('01'), '005.mp3');
    expect(existsSync(join(card, '01', '005.mp3'))).toBe(true);
    await root.remove('02');
    await expect(root.remove('01')).rejects.toThrow(/nicht leer/);
    await root.remove('01', { recursive: true });
    expect(readdirSync(card)).toEqual([]);
  });

  it('keeps out what has no key, and paths outside the card', async () => {
    const q = new URLSearchParams({ karte: card, pfad: '../..' });
    expect((await fetch(`${BASE}/__karte/karten`)).status).toBe(403);
    expect((await fetch(`${BASE}/__karte/karten`, { headers: { 'X-Karte-Schluessel': 'falsch' } })).status).toBe(403);
    expect((await fetch(`${BASE}/__karte/liste?${q}`, { headers: { 'X-Karte-Schluessel': KEY } })).status).toBe(400);
    const fremd = new URLSearchParams({ karte: '/etc', pfad: '' });
    expect((await fetch(`${BASE}/__karte/liste?${fremd}`, { headers: { 'X-Karte-Schluessel': KEY } })).status).toBe(404);
    expect((await fetch(`${BASE}/__karte/karten`, { headers: { 'X-Karte-Schluessel': KEY, Origin: 'https://example.org' } })).status).toBe(403);
  });
});
