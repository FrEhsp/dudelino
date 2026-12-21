// Shared parts of the cover click tests: made-up answers of iTunes, Deezer, MusicBrainz, Cover Art Archive and ARASAAC
// (no network), pictures drawn here as PNG, the made-up card in the page, and a look at what really is on it.
import { chromium } from 'playwright';
import { deflateSync, crc32 } from 'node:zlib';
import JSZip from 'jszip';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

/** A plain PNG of one colour; its size tells later which picture was saved. */
export function png(w, h, [r, g, b] = [200, 60, 60]) {
  const zeile = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) { zeile[1 + x * 3] = r; zeile[2 + x * 3] = g; zeile[3 + x * 3] = b; }
  const roh = Buffer.concat(Array.from({ length: h }, () => zeile));
  const chunk = (typ, daten) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(daten.length);
    const t = Buffer.from(typ, 'ascii');
    const c = Buffer.alloc(4); c.writeUInt32BE(crc32(Buffer.concat([t, daten])) >>> 0);
    return Buffer.concat([len, t, daten, c]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(roh)), chunk('IEND', Buffer.alloc(0))]);
}

/** The pictures by name: width x height. */
export const BILDER = { a: [600, 600, [200, 60, 60]], b: [500, 500, [60, 60, 200]], c: [520, 520, [60, 160, 60]], hoch: [400, 600, [120, 90, 40]] };
const bildVon = (name) => { const [w, h, f] = BILDER[name] ?? BILDER.a; return png(w, h, f); };
const CORS = { 'access-control-allow-origin': '*' };
const jsonp = (u, body) => {
  const cb = u.searchParams.get('callback');
  return { headers: { ...CORS, 'content-type': cb ? 'application/javascript' : 'application/json' }, body: cb ? `${cb}(${JSON.stringify(body)})` : JSON.stringify(body) };
};

/**
 * The search term steers the answer: „viele“ gives 24 hits, „langsam“ makes the large picture of the first hit take
 * 4 s, „nichts“ finds nothing, „ohne interpret“ gives a first hit without artist. Hits: A (600 px), „… - Single“ (B,
 * 500 px), „… (Deluxe)“ without artist (C, 520 px).
 */
export async function dienste(ctx) {
  const art = (b) => `https://is1-ssl.mzstatic.com/image/thumb/Music/${b}/100x100bb.png`;
  await ctx.route('https://itunes.apple.com/**', (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/lookup')) return route.fulfill(jsonp(u, { resultCount: 2, results: [{ wrapperType: 'collection', collectionId: Number(u.searchParams.get('id')) }, { wrapperType: 'track', trackTimeMillis: 180000 }] }));
    const term = (u.searchParams.get('term') ?? '').trim();
    const t = term.toLowerCase();
    let results = [];
    if (t.includes('viele')) results = Array.from({ length: 24 }, (_, i) => ({ wrapperType: 'collection', collectionId: 5000 + i, artistName: `Interpret ${i + 1}`, collectionName: `${term} Folge ${i + 1}`, artworkUrl100: art(['a', 'b', 'c'][i % 3]), releaseDate: '2020-01-01T00:00:00Z' }));
    else if (!t.includes('nichts')) results = [
      { wrapperType: 'collection', collectionId: 1001, artistName: t.includes('ohne interpret') ? '' : 'Testinterpret A', collectionName: term, artworkUrl100: art(t.includes('langsam') ? 'langsam-a' : 'a'), releaseDate: '2019-05-01T00:00:00Z' },
      { wrapperType: 'collection', collectionId: 1002, artistName: 'Testinterpret B', collectionName: `${term} - Single`, artworkUrl100: art('b'), releaseDate: '2021-01-01T00:00:00Z' },
      { wrapperType: 'collection', collectionId: 1003, artistName: '', collectionName: `${term} (Deluxe)`, artworkUrl100: art('c'), releaseDate: '2022-01-01T00:00:00Z' },
    ];
    return route.fulfill(jsonp(u, { resultCount: results.length, results }));
  });
  await ctx.route(/https:\/\/is\d-ssl\.mzstatic\.com\/.*/, async (route) => {
    const m = /\/Music\/([^/]+)\/(\d+)x/.exec(new URL(route.request().url()).pathname);
    let name = m?.[1] ?? 'a';
    if (name.startsWith('langsam-')) { name = name.slice(8); if (Number(m?.[2]) > 300) await new Promise((r) => setTimeout(r, 4000)); }
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: bildVon(name) }).catch(() => undefined);
  });
  await ctx.route('https://api.deezer.com/**', (route) => {
    const u = new URL(route.request().url());
    const cb = u.searchParams.get('callback') ?? 'callback';
    return route.fulfill({ headers: { 'content-type': 'application/javascript' }, body: `${cb}(${JSON.stringify({ data: [], total: 0 })})` });
  });
  await ctx.route(/https:\/\/(cdn|e-cdns)-images\.dzcdn\.net\/.*/, (route) => route.fulfill({ status: 404, headers: CORS, body: '' }));
  await ctx.route('https://musicbrainz.org/**', (route) => {
    const q = new URL(route.request().url()).searchParams.get('query') ?? '';
    const releases = /format:cassette/.test(q) ? [{ id: 'aaaaaaaa-0000-0000-0000-000000000001', score: 100, title: (/release:"([^"]+)"/.exec(q)?.[1]) || 'Kassette', date: '1985', 'artist-credit': [{ name: 'Kassettenkind' }], 'release-group': { id: 'gggggggg-0000-0000-0000-000000000001' }, media: [{ format: 'Cassette' }] }] : [];
    return route.fulfill({ headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify({ releases }) });
  });
  await ctx.route(/https:\/\/coverartarchive\.org\/.*/, (route) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: bildVon('hoch') }));
  await ctx.route(/https:\/\/api\.arasaac\.org\/.*/, (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.includes('/search/')) return route.fulfill({ headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify([{ _id: 2001, keywords: [{ keyword: 'Katze' }] }, { _id: 2002, keywords: [{ keyword: 'Hund' }] }]) });
    return route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: png(500, 500, [250, 200, 0]) });
  });
  await ctx.route(/https:\/\/static\.arasaac\.org\/.*/, (route) => route.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'image/png' }, body: png(300, 300, [250, 200, 0]) }));
}

/** Own files for „Bild auswählen …“: window.__eigen = [{ name, b64, type }] before the click. */
const PICK = `(() => {
  const alt = window.showOpenFilePicker;
  window.showOpenFilePicker = async function (o) {
    const e = window.__eigen;
    if (!e) return alt.call(this, o);
    return e.map((d) => ({ kind: 'file', name: d.name, getFile: async () => new File([Uint8Array.from(atob(d.b64), (c) => c.charCodeAt(0))], d.name, { type: d.type ?? '' }) }));
  };
})();`;
export const setzeDatei = (p, name, bytes, type = 'image/png') => p.evaluate(([n, b, t]) => { window.__eigen = [{ name: n, b64: b, type: t }]; }, [name, Buffer.from(bytes).toString('base64'), type]);

/** Opens the app with the made-up card. `vorher`: script run on the stored card before the app starts. `sofort`: no wait once it is read. */
export async function start({ w = 1366, h = 768, vorher = null, sofort = false } = {}) {
  const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
  const c = await ensureCard();
  const server = await serve(dist, { card: c.card, imp: c.imp });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  await ctx.addInitScript(PICK);
  await dienste(ctx);
  const p = await ctx.newPage();
  const fehler = [];
  p.on('pageerror', (e) => fehler.push(`Seitenfehler: ${e.message}`));
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  if (vorher) await p.evaluate(vorher);
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  if (!sofort) await p.waitForTimeout(800);
  return { p, ctx, fehler, zu: async () => { await browser.close(); await server.close?.(); } };
}

/** Catalog and cover zip as they are in the files of the made-up card. */
export async function aufKarte(p) {
  const roh = await p.evaluate(async () => {
    const root = await window.showDirectoryPicker({});
    const lies = async (name) => { try { const f = await (await root.getFileHandle(name)).getFile(); const b = new Uint8Array(await f.arrayBuffer()); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); } catch { return null; } };
    return { kat: await lies('tonuino-studio.json'), zip: await lies('tonuino-studio-covers.zip') };
  });
  const kat = roh.kat ? JSON.parse(Buffer.from(roh.kat, 'base64').toString('utf8')) : null;
  const cover = {};
  if (roh.zip) {
    const z = await JSZip.loadAsync(Buffer.from(roh.zip, 'base64'));
    for (const [n, f] of Object.entries(z.files)) cover[n] = groesse(await f.async('nodebuffer'));
  }
  return { kat, cover };
}

/** Width x height of a JPEG or PNG. */
export function groesse(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return `${b.readUInt16BE(i + 7)}x${b.readUInt16BE(i + 5)}`;
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

export const fachEintrag = (kat, nr) => kat?.folders?.[String(nr).padStart(2, '0')];
export const dialogOben = (p) => p.locator('.modal [role=dialog]').last();
export const dialogeZu = async (p) => { for (let i = 0; i < 4 && (await p.locator('.modal.d-block').count()); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(250); } };
