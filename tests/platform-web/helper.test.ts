// The SD card through the server of starten.sh (scripts/bs/webpaket/karte.py), as Firefox uses it.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync, existsSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { helperKey, HelperVolumes, NoKeyVolumes } from '../../src/platform/web/helper';
import type { Dir } from '../../src/platform/types';

const KEY = 'pruefschluessel-1234567890';
const PORT = 8790 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
let server: ChildProcess;
let card: string;
let root: Dir;

/** karte.py as starten.sh runs it. `python`: lines before it starts, e.g. a full card. Resolves with the address it names. */
function start(env: Record<string, string>, python = '', script = 'web/scripts/bs/webpaket/karte.py'): Promise<{ p: ChildProcess; out: () => string; url: string }> {
  const p = spawn('python3', ['-c', `import os, sys, errno\nsys.path.insert(0, os.path.dirname(sys.argv[1]))\nsys.dont_write_bytecode = True\nimport karte\n${python}\nsys.exit(karte.main())`, join(process.cwd(), script)], { env: { ...process.env, TONUINO_KEIN_BROWSER: '1', ...env } });
  let out = '';
  return new Promise((ok, nein) => {
    const look = (d: unknown) => {
      out += String(d);
      const url = /http:\S+karte=\S+/.exec(out)?.[0];
      if (url) ok({ p, out: () => out, url });
    };
    p.stdout!.on('data', look);
    p.stderr!.on('data', (d) => (out += String(d)));
    p.on('exit', () => nein(new Error(`karte.py: ${out}`)));
    setTimeout(() => nein(new Error('karte.py antwortet nicht')), 8000);
  });
}
const ended = (p: ChildProcess, signal: NodeJS.Signals = 'SIGHUP') => new Promise<void>((ok) => { p.on('exit', () => ok()); p.kill(signal); });
const ask = (base: string, what: string, q: Record<string, string> = {}, init: RequestInit = {}, key = KEY) =>
  fetch(`${base}/__karte/${what}?${new URLSearchParams(q)}`, { ...init, headers: { 'X-Karte-Schluessel': key, ...(init.headers as Record<string, string>) } });
const until = async (f: () => boolean) => { for (let i = 0; i < 60 && !f(); i++) await new Promise((r) => setTimeout(r, 50)); };
/** A file sent only in part, then the connection closes: the tab or the browser is gone. */
const cutOff = (path: string, length: number, sent: string) => new Promise<void>((ok) => {
  const c = connect(PORT, '127.0.0.1', () => {
    c.write(`PUT ${path} HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nX-Karte-Schluessel: ${KEY}\r\nContent-Length: ${length}\r\n\r\n${sent}`, () => c.end(ok));
  });
});

beforeAll(async () => {
  card = join(mkdtempSync(join(tmpdir(), 'helfer-')), 'KARTE');
  mkdirSync(join(card, '01'), { recursive: true });
  writeFileSync(join(card, '01', '001.mp3'), Buffer.from('0123456789'));
  // While the file VOLL lies next to the card, the card is full.
  ({ p: server } = await start({ PORT: String(PORT), TONUINO_SCHLUESSEL: KEY, TONUINO_KARTEN: card }, `
echt = os.fsync
def fsync(fd):
    if os.path.exists(os.path.join(os.environ['TONUINO_KARTEN'], '..', 'VOLL')):
        raise OSError(errno.ENOSPC, 'voll')
    echt(fd)
os.fsync = fsync`));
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
    const q = new URLSearchParams({ karte: card, pfad: '../../web' });
    expect((await fetch(`${BASE}/__karte/karten`)).status).toBe(403);
    expect((await fetch(`${BASE}/__karte/karten`, { headers: { 'X-Karte-Schluessel': 'falsch' } })).status).toBe(403);
    expect((await fetch(`${BASE}/__karte/liste?${q}`, { headers: { 'X-Karte-Schluessel': KEY } })).status).toBe(400);
    const fremd = new URLSearchParams({ karte: '/etc', pfad: '' });
    expect((await fetch(`${BASE}/__karte/liste?${fremd}`, { headers: { 'X-Karte-Schluessel': KEY } })).status).toBe(404);
    expect((await fetch(`${BASE}/__karte/karten`, { headers: { 'X-Karte-Schluessel': KEY, Origin: 'https://example.org' } })).status).toBe(403);
  });
});

describe('writing that breaks off', () => {
  const file = () => join(card, 'tonuino-studio.json');
  const q = (x: Record<string, string>) => ({ karte: card, pfad: 'tonuino-studio.json', ...x });

  it('leaves the old file as it was, and nothing half written', async () => {
    writeFileSync(file(), 'die alten Namen');
    await cutOff(`/__karte/datei?${new URLSearchParams(q({ lauf: 'a', fertig: '1' }))}`, 5000, 'halb');
    await new Promise((r) => setTimeout(r, 300));
    expect(readFileSync(file(), 'utf8')).toBe('die alten Namen');
    expect(readdirSync(card)).toEqual(['tonuino-studio.json']);
  });

  it('removes a new file that did not arrive in full', async () => {
    mkdirSync(join(card, '03'));
    await cutOff(`/__karte/datei?${new URLSearchParams({ karte: card, pfad: '03/001.mp3', lauf: 'b', fertig: '1' })}`, 5000, 'halb');
    await until(() => !readdirSync(join(card, '03')).length);
    expect(readdirSync(join(card, '03'))).toEqual([]);
  });

  it('swaps the file only with the last piece, and drops the pieces when the app gives up', async () => {
    expect((await ask(BASE, 'datei', q({ lauf: 'c' }), { method: 'PUT', body: 'erstes ' })).status).toBe(200);
    expect(readFileSync(file(), 'utf8')).toBe('die alten Namen');
    // Another tab does not write in between, and a piece of some other writing does not land in it.
    expect((await ask(BASE, 'datei', q({ lauf: 'd', fertig: '1' }), { method: 'PUT', body: 'x' })).status).toBe(409);
    expect((await ask(BASE, 'datei', q({ lauf: 'd', dazu: '1', fertig: '1' }), { method: 'PUT', body: 'x' })).status).toBe(409);
    expect((await ask(BASE, 'datei', q({ lauf: 'c', dazu: '1', fertig: '1' }), { method: 'PUT', body: 'zweites' })).status).toBe(200);
    expect(readFileSync(file(), 'utf8')).toBe('erstes zweites');
    await ask(BASE, 'datei', q({ lauf: 'e' }), { method: 'PUT', body: 'neu' });
    await ask(BASE, 'verwerfen', q({ lauf: 'e' }), { method: 'POST' });
    expect(readFileSync(file(), 'utf8')).toBe('erstes zweites');
    expect(readdirSync(card).sort()).toEqual(['03', 'tonuino-studio.json']);
    expect((await ask(BASE, 'datei', q({ lauf: 'e', dazu: '1', fertig: '1' }), { method: 'PUT', body: 'x' })).status).toBe(409);
  });

  it('says that the card is full, also when a big file is still on its way', async () => {
    const full = join(card, '..', 'VOLL');
    writeFileSync(full, '');
    try {
      await expect(root.write('tonuino-studio.json', new Uint8Array(9 * 1024 * 1024))).rejects.toThrow(/voll/i);
      await expect((await root.dir('03')).write('001.mp3', new Uint8Array(3 * 1024 * 1024))).rejects.toThrow(/voll/i);
    } finally { rmSync(full); }
    expect(readFileSync(file(), 'utf8')).toBe('erstes zweites');
    expect(readdirSync(join(card, '03'))).toEqual([]);
    expect(readdirSync(card).sort()).toEqual(['03', 'tonuino-studio.json']);
  });

  it('stops when the app stops, and never follows a link out of the card', async () => {
    const c = new AbortController();
    await expect((await root.dir('03')).write('002.mp3', new Uint8Array(12 * 1024 * 1024), { signal: c.signal, onProgress: () => c.abort() })).rejects.toThrow();
    await until(() => !readdirSync(join(card, '03')).length);
    expect(readdirSync(join(card, '03'))).toEqual([]);
    const outside = join(card, '..', 'draussen.txt');
    writeFileSync(outside, 'bleibt');
    symlinkSync(outside, `${file()}.tonuino-tmp`);
    await root.write('tonuino-studio.json', new TextEncoder().encode('neue Namen'));
    expect(readFileSync(outside, 'utf8')).toBe('bleibt');
    expect(readFileSync(file(), 'utf8')).toBe('neue Namen');
    symlinkSync(outside, join(card, 'weg'));
    expect((await ask(BASE, 'datei', { karte: card, pfad: 'weg', lauf: 'f', fertig: '1' }, { method: 'PUT', body: 'x' })).status).toBe(400);
    rmSync(join(card, 'weg'));
  });

  it('answers odd requests instead of hanging up', async () => {
    const r = async (range: string) => { const a = await ask(BASE, 'datei', q({}), { headers: { Range: range } }); return [a.status, await a.text(), a.headers.get('content-range')]; };
    expect(await r('bytes=0-3')).toEqual([206, 'neue', 'bytes 0-3/10']);
    expect(await r('bytes=-5')).toEqual([206, 'Namen', 'bytes 5-9/10']);
    expect(await r('bytes=5-')).toEqual([206, 'Namen', 'bytes 5-9/10']);
    expect(await r('bytes=99-')).toEqual([416, '', 'bytes */10']);
    expect(await r('bytes=abc-')).toEqual([200, 'neue Namen', null]);
    const line = await new Promise<string>((ok) => { const c = connect(PORT, '127.0.0.1', () => c.write(`PUT /__karte/datei?${new URLSearchParams(q({}))} HTTP/1.1\r\nHost: 127.0.0.1:${PORT}\r\nX-Karte-Schluessel: ${KEY}\r\nContent-Length: abc\r\n\r\n`)); c.once('data', (d) => { ok(String(d).split('\r\n')[0]); c.destroy(); }); });
    expect(line).toContain('411');
    expect(readFileSync(file(), 'utf8')).toBe('neue Namen');
  });

  it('never renames or removes the card itself', async () => {
    expect((await ask(BASE, 'eintrag', { karte: card, pfad: '', rekursiv: '1' }, { method: 'DELETE' })).status).toBe(400);
    expect((await ask(BASE, 'umbenennen', { karte: card, von: '', nach: 'x' }, { method: 'POST' })).status).toBe(400);
    expect((await ask(BASE, 'umbenennen', { karte: card, von: 'tonuino-studio.json', nach: '../raus.json' }, { method: 'POST' })).status).toBe(400);
  });
});

/** The browser's address and storage, as far as helper.ts uses them. */
function page(href: string, kept: Record<string, string> = {}) {
  const store = new Map(Object.entries(kept));
  const location = { href };
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
  vi.stubGlobal('window', { location });
  vi.stubGlobal('history', { state: null, replaceState: (_s: unknown, _t: string, u: string) => (location.href = new URL(u, href).href) });
  return { store, location };
}
afterEach(() => vi.unstubAllGlobals());

describe('the key and the state of the server', () => {
  it('leaves the address and is kept once it worked', async () => {
    const { store, location } = page(`${BASE}/index.html?karte=${KEY}#box`);
    const k = helperKey()!;
    expect(k).toBe(KEY);
    expect(location.href).toBe(`${BASE}/index.html#box`);
    expect(store.size).toBe(0);
    await new HelperVolumes(k, BASE).settled();
    expect(store.get('tonuino-karte')).toBe(KEY);
    expect(helperKey()).toBe(KEY);
  });

  it('an old key in the address gives way to the kept one', async () => {
    const { store } = page(`${BASE}/index.html?karte=alter-schluessel-1234`, { 'tonuino-karte': KEY });
    const v = new HelperVolumes(helperKey()!, BASE);
    await v.settled();
    expect(v.trouble).toBeUndefined();
    expect((await v.pick())?.label).toBe('KARTE');
    expect(store.get('tonuino-karte')).toBe(KEY);
  });

  it('tells no card, no access and no server apart', async () => {
    page(`${BASE}/`);
    const no = new HelperVolumes('falscher-schluessel-1', BASE);
    await no.settled();
    expect(no.trouble).toBe('key');
    await expect(no.pick()).rejects.toThrow(/über starten.sh öffnen/);
    const off = new HelperVolumes(KEY, 'http://127.0.0.1:9');
    await off.settled();
    expect(off.trouble).toBe('server');
    await expect(off.pick()).rejects.toThrow(/Läuft starten.sh noch/);
  });

  it('a page without a key says so only when starten.sh serves it', async () => {
    const real = fetch;
    const told = async (base: string) => {
      vi.stubGlobal('fetch', (u: string, i: RequestInit) => real(new URL(u, base), i));
      const v = new NoKeyVolumes();
      v.subscribe(() => undefined);
      await new Promise((r) => setTimeout(r, 300));
      return v.trouble;
    };
    expect(await told(BASE)).toBe('key');
    expect(await told('http://127.0.0.1:9')).toBeUndefined();
  });
});

describe('starting twice', () => {
  it('keeps the key in a file only for this user and opens the running server again', async () => {
    const home = mkdtempSync(join(tmpdir(), 'helfer-heim-'));
    const env = { PORT: String(PORT + 200), TONUINO_SCHLUESSEL: '', TONUINO_KARTEN: card, XDG_CONFIG_HOME: home };
    const kept = join(home, 'dudelino', 'schluessel');
    const one = await start(env);
    const key = one.url.split('karte=')[1];
    if (process.platform !== 'linux') { await ended(one.p); return; }
    expect(readFileSync(kept, 'utf8').trim()).toBe(key);
    expect(statSync(kept).mode & 0o777).toBe(0o600);
    expect(statSync(join(home, 'dudelino')).mode & 0o777).toBe(0o700);
    const two = await start(env);
    expect(two.url).toBe(one.url);
    expect(two.out()).toContain('läuft schon');
    // Another folder with Dudelino: neither a second server nor the old app without a word.
    const other = mkdtempSync(join(tmpdir(), 'helfer-app-'));
    copyFileSync('web/scripts/bs/webpaket/karte.py', join(other, 'karte.py'));
    const said = await new Promise<string>((ok) => { const p = spawn('python3', [join(other, 'karte.py')], { env: { ...process.env, TONUINO_KEIN_BROWSER: '1', ...env } }); let o = ''; p.stdout.on('data', (d) => (o += d)); p.on('close', (c) => ok(`${c} ${o}`)); });
    expect(said).toMatch(/^1 Ein anderes Dudelino läuft noch/);
    // Pieces that wait for the rest go when it ends.
    const base = `http://127.0.0.1:${PORT + 200}`;
    expect((await ask(base, 'datei', { karte: card, pfad: '03/009.mp3', lauf: 'z' }, { method: 'PUT', body: 'halb' }, key)).status).toBe(200);
    await ended(one.p);
    expect(existsSync(join(card, '03', '009.mp3'))).toBe(false);
    // The next start takes the same key; a file others could read does not count.
    const three = await start(env);
    expect(three.url).toBe(one.url);
    await ended(three.p);
    chmodSync(kept, 0o644);
    const four = await start(env);
    expect(four.url).not.toBe(one.url);
    expect(statSync(kept).mode & 0o777).toBe(0o600);
    await ended(four.p);
  }, 30000);

  it.runIf(process.platform === 'linux' && process.getuid?.() === 0)('lets no other user of the computer in, even with the key', () => {
    const code = `import os, sys, urllib.request, urllib.error
if sys.argv[2] == 'fremd': os.setuid(65534)
try: print(urllib.request.build_opener(urllib.request.ProxyHandler({})).open(urllib.request.Request(sys.argv[1], headers={'X-Karte-Schluessel': '${KEY}'})).status)
except urllib.error.HTTPError as e: print(e.code)`;
    const as = (who: string) => execFileSync('python3', ['-c', code, `${BASE}/__karte/karten`, who]).toString().trim();
    expect(as('selbst')).toBe('200');
    expect(as('fremd')).toBe('403');
  });

  it('reads the drives of a Mac', () => {
    const py = "import sys, json\nsys.dont_write_bytecode = True\nsys.path.insert(0, 'web/scripts/bs/webpaket')\nimport karte\nprint(json.dumps([karte.mac_laufwerk(z) for z in sys.argv[1:]]))";
    const out = execFileSync('python3', ['-c', py,
      '/dev/disk4s1 on /Volumes/MEINE KARTE (msdos, local, nodev, nosuid, noowners, noatime)',
      '/dev/disk5s1 on /Volumes/ALT (exfat, local, nodev, nosuid, read-only, noowners)',
      '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse)',
      '//a@b/c on /Volumes/Netz (smbfs, nodev, nosuid)']).toString();
    expect(JSON.parse(out)).toEqual([['/Volumes/MEINE KARTE', 'msdos', false], ['/Volumes/ALT', 'exfat', true], null, null]);
  });
});
