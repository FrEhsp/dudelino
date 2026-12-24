/**
 * Der Service Worker der Web-Version mit Bootstrap (scripts/bs/sw.js, gefüllt von scripts/bs/pwa.ts), in einer
 * Sandbox mit erfundenem Speicher und Netz wie tests/app/pwa.test.ts für die alte App. Geprüft wird, was Audit 2
 * fand: Teile, die erst bei Bedarf laden, kommen aus der Kopie, auch wenn der Server sie nicht mehr hat (Nr. 4);
 * Schriften und Bilder holt er im Hintergrund, sobald ihr Bereich offen war (Nr. 5, T3), lizenzen.json erst, wenn sie gezeigt wird (22.12.2026, M5);
 * ein zweiter Versuch mit Anhang ist dieselbe Datei (Nr. 24); gezeigte Lötpläne bleiben für ohne Netz (Nr. 36); Listen und Grundpläne des Lötplans holt er vorab
 * und behält sie für immer (Audit echt-1 P2, P5).
 */
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { extras, mitRegeln, workerQuelle } from '../../scripts/bs/pwa';

const TEMPLATE = readFileSync(new URL('../../scripts/bs/sw.js', import.meta.url), 'utf8');
const SCOPE = 'https://studio.example.de/app/';

type Req = { url: string; method?: string; mode?: string };
const key = (r: Req | string) => (typeof r === 'string' ? r : r.url);

class FakeCache {
  readonly map = new Map<string, Response>();
  constructor(private readonly net: (r: Req | string) => Promise<Response>) {}
  async add(r: Req) {
    const res = await this.net(r);
    if (!res.ok) throw new TypeError('bad response');
    this.map.set(key(r), res);
  }
  async put(r: Req | string, res: Response) { this.map.set(key(r), res); }
  async match(r: Req | string) { return this.map.get(key(r))?.clone(); }
  async keys() { return [...this.map.keys()].map((url) => ({ url, method: 'GET' })); }
  async delete(r: Req | string) { return this.map.delete(key(r)); }
}

/** Ein Worker einer Version; `net.online` schaltet das Netz, `net.fehlt` sind Pfade, die der Server nicht (mehr) hat. */
function worker(version: string, o: { shell: string[]; first: string[]; extra: string[]; assets: string[]; loetplan?: string[] }, stores = new Map<string, FakeCache>(), navigator?: unknown) {
  const listeners = new Map<string, (e: unknown) => void>();
  const net = { online: true, asked: [] as string[], fehlt: new Set<string>(), html: new Set<string>(), status: new Map<string, number>() };
  const fetch = async (r: Req | string) => {
    const u = key(r);
    net.asked.push(u);
    if (!net.online) throw new TypeError('offline');
    const path = new URL(u).pathname.replace(new URL(SCOPE).pathname, '');
    if (net.fehlt.has(path)) return new Response('weg', { status: 404 });
    if (net.status.has(path)) return new Response('Fehler vom Server', { status: net.status.get(path) });
    if (net.html.has(path)) return new Response('<html>Anmelden</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    return new Response(`net:${u}`, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
  };
  const open = (name: string) => { let c = stores.get(name); if (!c) stores.set(name, (c = new FakeCache(fetch))); return c; };
  const caches = {
    open: async (name: string) => open(name),
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
    match: async (r: Req | string, opt: { cacheName: string }) => stores.get(opt.cacheName)?.match(r),
  };
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    registration: { scope: SCOPE, navigationPreload: { enable: async () => undefined } },
    location: { origin: new URL(SCOPE).origin },
    clients: { claim: async () => undefined },
    skipWaiting: () => undefined,
    navigator,
  };
  const setTimeout = (fn: () => void) => void Promise.resolve().then(fn);
  class Request { url: string; constructor(u: string) { this.url = u; } }
  runInNewContext(workerQuelle(TEMPLATE, version, o.shell, o.first, o.extra, o.assets, o.loetplan), { self, caches, fetch, URL, Request, Response, Promise, Set, setTimeout });
  const lifecycle = async (type: 'install' | 'activate') => {
    const waits: Promise<unknown>[] = [];
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  const request = async (path: string, init: { mode?: string } = {}) => {
    let answer: Promise<Response> | undefined;
    const waits: Promise<unknown>[] = [];
    listeners.get('fetch')!({
      request: { url: new URL(path, SCOPE).href, method: 'GET', mode: init.mode ?? 'cors' },
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => waits.push(p),
      preloadResponse: Promise.resolve(undefined),
    });
    const res = answer ? await answer : undefined;
    await Promise.all(waits);
    // Was der Worker nebenbei speichert (ohne waitUntil), ist dann auch erledigt.
    await new Promise((r) => globalThis.setTimeout(r, 0));
    return res ? { status: res.status, text: await res.text() } : undefined;
  };
  const message = async (data: unknown) => {
    const waits: Promise<unknown>[] = [];
    listeners.get('message')!({ data, ports: [], waitUntil: (p: Promise<unknown>) => waits.push(p) });
    await Promise.all(waits);
  };
  return { net, stores, lifecycle, request, message };
}

const BAU = {
  shell: ['bootstrap.html', 'favicon.svg', 'assets/bootstrap-a.js', 'assets/bootstrap-a.css', 'assets/hilfe-b.js'],
  first: ['assets/bootstrap-a.js', 'assets/bootstrap-a.css'],
  extra: ['assets/Nunito-c.ttf', 'assets/tonuino-logo-d.png'],
  assets: ['assets/bootstrap-a.js', 'assets/bootstrap-a.css', 'assets/hilfe-b.js', 'assets/Nunito-c.ttf', 'assets/tonuino-logo-d.png', 'assets/karte-e.js'],
};

describe('der Service Worker der Web-Version', () => {
  it('liefert einen Teil, der erst bei Bedarf lädt, aus der Kopie, auch wenn der Server ihn nicht mehr hat (Nr. 4)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    // Auf dem Server liegt eine neue Version: die alte Datei gibt es dort nicht mehr.
    w.net.fehlt.add('assets/hilfe-b.js');
    w.net.asked.length = 0;
    expect(await w.request('assets/hilfe-b.js')).toEqual({ status: 200, text: `net:${SCOPE}assets/hilfe-b.js` });
    expect(w.net.asked).toEqual([]);
    // Server kurz weg (der Browser hält sich für verbunden): ebenso.
    w.net.online = false;
    expect((await w.request('assets/hilfe-b.js'))?.status).toBe(200);
  });

  it('holt einen Teil ohne Kopie vom Server, behält ihn und liefert ihn danach ohne Netz', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    expect((await w.request('assets/karte-e.js'))?.text).toBe(`net:${SCOPE}assets/karte-e.js`);
    w.net.online = false;
    w.net.asked.length = 0;
    expect((await w.request('assets/karte-e.js'))?.text).toBe(`net:${SCOPE}assets/karte-e.js`);
    expect(w.net.asked).toEqual([]);
  });

  it('lässt die Dateien der ersten Seite mit Netz durch (wie ohne Worker) und hat sie ohne Netz', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    expect(await w.request('assets/bootstrap-a.js')).toBeUndefined();
    expect(await w.request('bootstrap.html', { mode: 'navigate' })).toEqual({ status: 200, text: `net:${SCOPE}bootstrap.html` });
    w.net.online = false;
    expect((await w.request('bootstrap.html', { mode: 'navigate' }))?.text).toBe(`net:${SCOPE}bootstrap.html`);
    expect((await w.request('assets/bootstrap-a.js'))?.status).toBe(200);
  });

  it('nimmt für einen zweiten Versuch mit Anhang (?n=…) dieselbe Datei (Nr. 24)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    w.net.online = false;
    expect(await w.request('assets/hilfe-b.js?n=123')).toEqual({ status: 200, text: `net:${SCOPE}assets/hilfe-b.js` });
  });

  it('holt Schriften und Logo im Hintergrund, wenn die Seite es sagt (Nr. 5)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    await w.message({ type: 'extras', teile: ['sticker'] });
    w.net.online = false;
    w.net.asked.length = 0;
    expect((await w.request('assets/Nunito-c.ttf'))?.status).toBe(200);
    expect((await w.request('assets/tonuino-logo-d.png'))?.status).toBe(200);
    expect(w.net.asked).toEqual([]);
    // Ein zweites Mal holt er nichts doppelt.
    w.net.online = true;
    w.net.asked.length = 0;
    await w.message({ type: 'extras', teile: ['sticker'] });
    expect(w.net.asked).toEqual([]);
  });

  it('lädt nach dem ersten Besuch nichts ungefragt nach, nur was die Seite schon hatte (T3)', async () => {
    const w = worker('v1', { ...BAU, loetplan: ['bs-loetplan/quellen.json'] });
    await w.lifecycle('install');
    await w.lifecycle('activate');
    w.net.asked.length = 0;
    await w.message({ type: 'extras', teile: [], geladen: [`${SCOPE}assets/karte-e.js`, `${SCOPE}assets/hilfe-b.js`, 'https://anderswo.example/x.js'] });
    expect(w.net.asked).toEqual([`${SCOPE}assets/karte-e.js`]);
    w.net.online = false;
    expect((await w.request('assets/karte-e.js'))?.status).toBe(200);
  });

  it('holt am Handy und an langsamer Leitung beim Einrichten nur die Startdateien, installiert am Handy dann alles (T3)', async () => {
    const start = ['bootstrap.html', 'favicon.svg', 'assets/bootstrap-a.js', 'assets/bootstrap-a.css'].map((p) => `${SCOPE}${p}`);
    const alles = { type: 'extras', teile: ['app', 'sticker', 'loetplan'] };
    const langsam = worker('v1', BAU, undefined, { connection: { effectiveType: '3g' } });
    await langsam.lifecycle('install');
    await langsam.message(alles);
    expect(langsam.net.asked).toEqual(start);
    const handy = worker('v1', BAU, undefined, { connection: { effectiveType: '4g' }, userAgentData: { mobile: true } });
    await handy.lifecycle('install');
    expect(handy.net.asked).toEqual(start);
    await handy.message(alles);
    handy.net.online = false;
    for (const datei of ['assets/hilfe-b.js', 'assets/Nunito-c.ttf']) expect((await handy.request(datei))?.status, datei).toBe(200);
  });

  it('behält gezeigte Lötpläne für ohne Netz, aber keine Anmeldeseite eines WLANs (Nr. 36)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    expect((await w.request('bs-loetplan/gesamt/gesamtplaene.json'))?.status).toBe(200);
    w.net.online = false;
    expect((await w.request('bs-loetplan/gesamt/gesamtplaene.json'))?.text).toBe(`net:${SCOPE}bs-loetplan/gesamt/gesamtplaene.json`);
    await expect(w.request('bs-loetplan/gesamt/bilder/x.png')).rejects.toThrow();
    // Antwortet ein WLAN mit seiner Anmeldeseite, kommt die Kopie, nicht die Seite.
    w.net.online = true;
    w.net.html.add('bs-loetplan/gesamt/gesamtplaene.json');
    expect((await w.request('bs-loetplan/gesamt/gesamtplaene.json'))?.text).toBe(`net:${SCOPE}bs-loetplan/gesamt/gesamtplaene.json`);
  });

  it('holt Listen und Grundpläne des Lötplans vorab und behält sie, auch nach vielen gezeigten Plänen (P2, P5)', async () => {
    const basis = ['bs-loetplan/extras/zuordnung.json', 'bs-loetplan/quellen.json', 'bs-loetplan/gesamt/gesamtplaene.json', 'bs-loetplan/TonUINO-Classic.png', 'bs-loetplan/TonUINO-Classic.svgz'];
    const w = worker('v1', { ...BAU, loetplan: basis });
    await w.lifecycle('install');
    await w.lifecycle('activate');
    await w.message({ type: 'extras', teile: ['loetplan'] });
    // The full plans were never open: without network the lists and base plans are there.
    w.net.online = false;
    for (const p of basis) expect((await w.request(p))?.text, p).toBe(`net:${SCOPE}${p}`);
    // Many full plans shown later push out older copies, never the lists.
    w.net.online = true;
    for (let i = 0; i < 100; i++) await w.request(`bs-loetplan/gesamt/schichten/plan-${i}.svgz`);
    await w.request('bs-loetplan/quellen.json');
    w.net.online = false;
    for (const p of basis) expect((await w.request(p))?.status, p).toBe(200);
    expect((await w.request('bs-loetplan/gesamt/schichten/plan-99.svgz'))?.status).toBe(200);
    await expect(w.request('bs-loetplan/gesamt/schichten/plan-0.svgz')).rejects.toThrow();
  });

  it('räumt beim Übernehmen die alte Version weg, auch den Speicher von früher, nicht den der alten App', async () => {
    const stores = new Map<string, FakeCache>();
    const net = async (r: Req | string) => new Response(`x:${key(r)}`);
    // Von früher (sw.template.js mit bootstrap.html), und der Speicher der alten App (index.html) daneben.
    const frueher = new FakeCache(net); await frueher.put(`${SCOPE}bootstrap.html`, new Response('alt'));
    const alteApp = new FakeCache(net); await alteApp.put(`${SCOPE}index.html`, new Response('alt'));
    stores.set('tonuino-studio-0123456789abcdef', frueher);
    stores.set('tonuino-studio-fedcba9876543210', alteApp);
    const alt = worker('v1', BAU, stores);
    await alt.lifecycle('install');
    await alt.lifecycle('activate');
    await alt.request('assets/karte-e.js');
    const neu = worker('v2', { ...BAU, shell: ['bootstrap.html', 'assets/bootstrap-z.js'], first: ['assets/bootstrap-z.js'], assets: ['assets/bootstrap-z.js'] }, stores);
    await neu.lifecycle('install');
    await neu.lifecycle('activate');
    expect([...stores.keys()].sort()).toEqual(['tonuino-bs-assets', 'tonuino-bs-v2', 'tonuino-bs-vorige', 'tonuino-studio-fedcba9876543210']);
    expect(await stores.get('tonuino-bs-assets')!.keys()).toEqual([]);
  });

  it('hat für einen Tab mit der vorigen Version noch deren Teile, bis die übernächste kommt (Prüfung 22.12.2026, X6)', async () => {
    const stores = new Map<string, FakeCache>();
    const alt = worker('v1', BAU, stores);
    await alt.lifecycle('install');
    await alt.lifecycle('activate');
    await alt.request('assets/karte-e.js');
    const bau = (n: string) => ({ ...BAU, shell: ['bootstrap.html', `assets/bootstrap-${n}.js`], first: [`assets/bootstrap-${n}.js`], assets: [`assets/bootstrap-${n}.js`] });
    const neu = worker('v2', bau('y'), stores);
    await neu.lifecycle('install');
    await neu.lifecycle('activate');
    // Der Server hat nur noch die neue Version; der alte Tab öffnet Hilfe und Karte.
    for (const datei of ['assets/hilfe-b.js', 'assets/karte-e.js']) neu.net.fehlt.add(datei);
    for (const datei of ['assets/hilfe-b.js', 'assets/karte-e.js']) expect(await neu.request(datei)).toEqual({ status: 200, text: `net:${SCOPE}${datei}` });
    // Derselbe Bau übernimmt noch einmal (Worker neu gestartet): die Teile bleiben.
    await neu.lifecycle('activate');
    expect((await neu.request('assets/hilfe-b.js'))?.status).toBe(200);
    const dann = worker('v3', bau('z'), stores);
    await dann.lifecycle('install');
    await dann.lifecycle('activate');
    expect((await stores.get('tonuino-bs-vorige')!.keys()).map((r) => r.url)).toEqual([`${SCOPE}assets/bootstrap-y.js`]);
  });

  it('nimmt die Kopie der Seite, wenn der Server mit einem Fehler antwortet (P3)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    w.net.status.set('bootstrap.html', 503);
    w.net.status.set('', 502);
    expect(await w.request('bootstrap.html', { mode: 'navigate' })).toEqual({ status: 200, text: `net:${SCOPE}bootstrap.html` });
    expect(await w.request('', { mode: 'navigate' })).toEqual({ status: 200, text: `net:${SCOPE}bootstrap.html` });
    // Was die Seite dann lädt, kommt auch aus der Kopie.
    w.net.asked.length = 0;
    expect((await w.request('assets/bootstrap-a.js'))?.status).toBe(200);
    expect(w.net.asked).toEqual([]);
    // Ein Fehler, den der Nutzer sehen soll (404), geht durch.
    w.net.status.set('bootstrap.html', 404);
    expect((await w.request('bootstrap.html', { mode: 'navigate' }))?.status).toBe(404);
  });

  it('hat favicon.svg und manifest.webmanifest ohne Netz (P4)', async () => {
    const w = worker('v1', { ...BAU, shell: [...BAU.shell, 'manifest.webmanifest'] });
    await w.lifecycle('install');
    await w.lifecycle('activate');
    expect((await w.request('favicon.svg'))?.text).toBe(`net:${SCOPE}favicon.svg`);
    w.net.online = false;
    expect((await w.request('favicon.svg'))?.text).toBe(`net:${SCOPE}favicon.svg`);
    expect((await w.request('manifest.webmanifest'))?.text).toBe(`net:${SCOPE}manifest.webmanifest`);
  });

  it('nimmt Schriften und Bilder unter assets/ als Extras, keine Skripte', () => {
    expect(extras(['assets/a.js', 'assets/b.css', 'assets/c.ttf', 'assets/d.woff2', 'assets/e.png', 'assets/f.svg'])).toEqual(['assets/c.ttf', 'assets/d.woff2', 'assets/e.png', 'assets/f.svg']);
  });

  it('behält lizenzen.json erst, wenn sie gezeigt wurde (M5)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    await w.message({ type: 'extras', teile: ['app', 'sticker', 'loetplan'] });
    expect(w.net.asked).not.toContain(`${SCOPE}lizenzen.json`);
    await w.request('lizenzen.json');
    w.net.online = false;
    expect((await w.request('lizenzen.json'))?.text).toBe(`net:${SCOPE}lizenzen.json`);
  });

  it('kennt die Seite auch als index.html und als Ordner (M12)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    w.net.online = false;
    for (const adresse of ['', 'index.html', 'bootstrap.html']) expect((await w.request(adresse, { mode: 'navigate' }))?.text).toBe(`net:${SCOPE}bootstrap.html`);
  });

  it('fasst karte.py, starten.sh, LIESMICH.txt und .htaccess nicht an (M12)', async () => {
    const w = worker('v1', BAU);
    await w.lifecycle('install');
    await w.lifecycle('activate');
    await w.message({ type: 'extras', teile: ['app', 'sticker', 'loetplan'] });
    for (const datei of ['karte.py', 'starten.sh', 'LIESMICH.txt', '.htaccess']) {
      expect(await w.request(datei)).toBeUndefined();
      expect(await w.request(datei, { mode: 'navigate' })).toBeUndefined();
    }
    expect([...w.stores.values()].flatMap((c) => [...c.map.keys()]).filter((u) => /karte\.py|starten|LIESMICH|htaccess/.test(u))).toEqual([]);
  });

  it('holt mit „Daten sparen“ im Voraus nur die Startdateien und behält, was gebraucht wurde (M5)', async () => {
    const w = worker('v1', BAU, undefined, { connection: { saveData: true } });
    await w.lifecycle('install');
    await w.lifecycle('activate');
    await w.message({ type: 'extras', teile: ['app', 'sticker', 'loetplan'] });
    expect(w.net.asked).toEqual(['bootstrap.html', 'favicon.svg', 'assets/bootstrap-a.js', 'assets/bootstrap-a.css'].map((p) => `${SCOPE}${p}`));
    await w.request('assets/hilfe-b.js');
    w.net.online = false;
    expect((await w.request('assets/hilfe-b.js'))?.status).toBe(200);
  });
});

describe('was die Seite laden darf (Content-Security-Policy)', () => {
  const seite = '<head>\n    <meta charset="UTF-8" />\n    <script>eins()</script>\n  </head><body><script>zwei()</script><script type="module" src="a.js"></script>';
  it('steht vor dem ersten Skript und nennt die kleinen Skripte der Seite', () => {
    const neu = mitRegeln(seite);
    expect(neu.indexOf('Content-Security-Policy')).toBeLessThan(neu.indexOf('<script>'));
    const script = /script-src ([^;]*)/.exec(neu)![1];
    expect(script.match(/'sha256-[^']+'/g)).toHaveLength(2);
    // WebAssembly for the sound fingerprint, but no eval of text.
    expect(script).toContain("'wasm-unsafe-eval'");
    expect(script.replace("'wasm-unsafe-eval'", '')).not.toMatch(/unsafe|https:|\*/);
  });
});
