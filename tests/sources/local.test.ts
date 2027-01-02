/**
 * The list built on the user's computer (the desktop app): the
 * daily job's code over the catalogue that comes with the app, through the
 * backend's fetch. Here the backend is a fake that answers from the saved
 * fixtures and refuses every host the Rust allowlist does not name.
 */
import { PROVIDERS } from '../../src/core/sources/providers';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildLocalList, loadLocalKept, loadLocalList, LOCAL_REFRESH_MS, readLocalCache, type LocalListOptions, type LocalStore } from '../../src/core/sources/local';
import type { SourceCatalog } from '../../src/core/sources/types';
import { NOW, fxText, realCatalog } from './sample';

/** ALLOWED_HOSTS of src-tauri/src/sources_net.rs: [host, hosts below it count too]. */
function rustAllowlist(): [string, boolean][] {
  const src = readFileSync(new URL('../../src-tauri/src/sources_net.rs', import.meta.url), 'utf8');
  const block = /pub const ALLOWED_HOSTS: &\[\(&str, bool\)\] = &\[([\s\S]*?)\n\];/.exec(src)?.[1] ?? '';
  return [...block.matchAll(/\("([a-z0-9.-]+)", (true|false)\)/g)].map((m) => [m[1], m[2] === 'true']);
}

const ALLOWED = rustAllowlist();
const allowed = (host: string) => ALLOWED.some(([h, below]) => host === h || (below && host.endsWith('.' + h)));

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const entryOf = (c: SourceCatalog, id: string) => c.entries.find((e) => e.id === id)!;
const feedOf = (c: SourceCatalog, id: string) => {
  const e = entryOf(c, id);
  return e.type === 'podcast' ? e.feedUrl : '';
};

/**
 * Copies of the Kakadu podcast under other ids, their feeds on the same host (the only feed
 * host the allowlist still names since the ARD shows are read from ARD Sounds): one for each
 * answer the tests need besides the clean one.
 */
const TEST_FEEDS: Record<string, string> = {
  'test-fremder-host': 'https://www.kakadu.de/test-fremder-host.xml',
  'test-gemischt': 'https://www.kakadu.de/test-gemischt.xml',
  'test-wartung': 'https://www.kakadu.de/test-wartung.xml',
};
const FEED_IDS = [...realCatalog().entries.filter((e) => e.type === 'podcast' && e.status === 'active').map((e) => e.id), ...Object.keys(TEST_FEEDS)];

/** The hosts the released entries need: the feed of a podcast, the series pages of a link entry (as in the Rust test the_catalogue_needs…). */
function neededHosts(c: SourceCatalog): string[] {
  const hosts = new Set<string>();
  for (const e of c.entries) {
    if (e.status !== 'active' || c.blocked.includes(e.id)) continue;
    if (e.type === 'podcast') {
      hosts.add(new URL(e.feedUrl).hostname);
      if (e.delivery === 'direct') for (const h of e.mediaHosts) hosts.add(h);
    } else if (e.type === 'link') for (const u of [...(e.series?.urls ?? []), ...(e.listenFeed ? [e.listenFeed] : [])]) hosts.add(new URL(u).hostname);
    else throw new Error(`${e.id}: ${e.type} braucht Hosts, die sources_net.rs nicht kennt`);
  }
  return [...hosts].sort();
}

/**
 * The catalogue without its link entries (OHRKA, the ARD links): they need no network and
 * would be in every list; these tests are about what the sources answer.
 */
function networkCatalog(): SourceCatalog {
  const c = clone(realCatalog());
  for (const e of c.entries) if (e.type === 'link' && e.status === 'active') Object.assign(e, { status: 'review', featured: undefined });
  const kakadu = entryOf(c, 'kakadu-kinderhoerspiel');
  for (const [id, feedUrl] of Object.entries(TEST_FEEDS)) {
    // The copy with the foreign host names another media host than the files in its feed.
    c.entries.push({ ...clone(kakadu), id, feedUrl, ...(id === 'test-fremder-host' ? { mediaHosts: ['media.example.de'] } : {}) } as SourceCatalog['entries'][number]);
  }
  return c;
}

const KAKADU = fxText('feeds/kakadu-kinderhoerspiel-118.xml');

type Answer = Response | Error;

/**
 * The backend as the list builder sees it: answers by URL, redirects are
 * not followed, hosts outside the Rust allowlist are refused like
 * sources_fetch refuses them ("not-allowed").
 */
function fakeBackend(answers: (url: string, headers: Headers) => Answer | undefined) {
  const urls: string[] = [];
  const refused: string[] = [];
  let clock = NOW.getTime();
  const fetch = async (url: string, init: RequestInit) => {
    const host = new URL(url).hostname;
    if (!allowed(host)) {
      refused.push(url);
      throw Object.assign(new Error(`${host} is not a source of the list`), { code: 'not-allowed' });
    }
    urls.push(url);
    const a = answers(url, new Headers(init.headers)) ?? new Response('nicht da', { status: 404 });
    if (a instanceof Error) throw a;
    return a;
  };
  return {
    urls,
    refused,
    fetch,
    now: () => clock,
    tick: (ms: number) => (clock += ms),
    sleep: async (ms: number) => void (clock += ms),
  };
}

function memoryStore(text: string | null = null): LocalStore & { text: string | null; writes: number } {
  const s = {
    text,
    writes: 0,
    read: async () => s.text,
    write: async (t: string) => {
      s.text = t;
      s.writes++;
    },
  };
  return s;
}

const xml = (t: string) => new Response(t, { status: 200, headers: { 'content-type': 'application/rss+xml' } });

/** The answers of a day on which most sources answer from the fixtures. */
function fixtureDay(catalog: SourceCatalog) {
  return (url: string): Answer | undefined => {
    // Kakadu: three clean episodes on the entry's own media host.
    if (url === feedOf(catalog, 'kakadu-kinderhoerspiel')) return xml(KAKADU);
    // Files on a host the entry does not name.
    if (url === feedOf(catalog, 'test-fremder-host')) return xml(KAKADU);
    // A trailer, an episode from 16 and one marked explicit.
    if (url === feedOf(catalog, 'test-gemischt')) {
      return xml(
        KAKADU.replace('<title>Kinderhörspiel - Das Mammut in der Grube</title>', '<title>Trailer: Das Mammut in der Grube</title>')
          .replace('Ein Wombat reist um die halbe Welt', 'Ab 16 Jahren. Ein Wombat reist um die halbe Welt')
          .replace('<itunes:duration>22:24</itunes:duration>', '<itunes:duration>22:24</itunes:duration><itunes:explicit>true</itunes:explicit>'),
      );
    }
    // The server is down today.
    if (url === feedOf(catalog, 'test-wartung')) return new Response('Wartung', { status: 500 });
    return undefined;
  };
}

function options(catalog: SourceCatalog, backend: ReturnType<typeof fakeBackend>, store = memoryStore(), extra: Partial<LocalListOptions> = {}): LocalListOptions {
  return {
    catalog,
    released: JSON.parse(readFileSync(new URL('../../sources/released.json', import.meta.url), 'utf8')) as unknown,
    fetch: backend.fetch,
    store,
    now: backend.now,
    sleep: backend.sleep,
    isOnline: () => true,
    ...extra,
  };
}

describe('the list built on this computer', () => {
  it('reads the Rust allowlist', () => {
    // Every host a released entry needs, none left over, none twice, and no host with everything below it.
    const own = PROVIDERS.filter((p) => p.appLoads).flatMap((p) => p.fileHosts.filter((h) => !p.webHosts?.includes(h)));
    // Every page may load the BR's files, but the feed's addresses reach them over a server without CORS: the app follows itself.
    const behind = ['cdn-storage.br.de'];
    expect(ALLOWED.map(([h]) => h).sort()).toEqual([...new Set([...neededHosts(realCatalog()), ...own, ...behind])].sort());
    expect(ALLOWED.filter(([, below]) => below)).toEqual([]);
  });

  it('is never refused a host: every released entry of the real catalogue, links included', async () => {
    const catalog = realCatalog();
    const backend = fakeBackend(() => new Response('nicht da', { status: 404 }));
    await buildLocalList(options(catalog, backend));
    expect(backend.refused).toEqual([]);
    const released = catalog.entries.filter((e) => e.status === 'active');
    const wanted = released.flatMap((e) => (e.type === 'podcast' ? [e.feedUrl] : e.type === 'link' ? (e.series?.urls ?? []) : []));
    expect(wanted.length).toBeGreaterThan(0);
    for (const u of wanted) expect(backend.urls, u).toContain(u);
  });

  it('asks only the allowed hosts, for every released entry', async () => {
    const catalog = networkCatalog();
    const backend = fakeBackend(() => new Response('nicht da', { status: 404 }));
    const built = await buildLocalList(options(catalog, backend));
    expect(backend.refused).toEqual([]);
    for (const id of FEED_IDS) expect(backend.urls, id).toContain(feedOf(catalog, id));
    // Nothing for entries that are not active.
    const idle = catalog.entries.flatMap((e) => (e.status === 'active' ? [] : e.type === 'podcast' ? [e.feedUrl] : e.type === 'link' ? [e.pageUrl, ...(e.series?.urls ?? [])] : [e.pageUrl]));
    expect(idle.length).toBeGreaterThan(0);
    expect(backend.urls.filter((u) => idle.includes(u) || u.includes('gitlab.com'))).toEqual([]);
    expect(built.report.failures.map((f) => f.entry).sort()).toEqual([...FEED_IDS].sort());
    expect(built.index.entries).toEqual([]);
    expect(built.gateErrors).toContain('Liste ohne Einträge.');
    expect(built.answered).toBe(true);
  });

  it('builds the list with the daily job’s checks: hosts, trailers, ages, explicit', async () => {
    const catalog = networkCatalog();
    const backend = fakeBackend(fixtureDay(catalog));
    const built = await buildLocalList(options(catalog, backend));
    expect(backend.refused).toEqual([]);
    expect(built.gateErrors).toEqual([]);
    expect(built.index.entries.map((e) => e.id)).toEqual(['kakadu-kinderhoerspiel']);

    // A released podcast: its titles with the files of its feed, saved on the publisher's page.
    const kakadu = built.index.entries.find((e) => e.id === 'kakadu-kinderhoerspiel')!;
    expect(kakadu.items).toHaveLength(3);
    expect(kakadu.delivery).toBe('browser');
    expect(kakadu.editPolicy).toBe('unchanged');
    expect(kakadu.reviewedAt).toBe('2026-10-13');
    expect(kakadu.items.every((it) => it.files[0].url.startsWith('https://podcast-mp3.dradio.de/'))).toBe(true);

    // Files of a host the entry does not name are never listed.
    expect(built.report.rejected.filter((r) => r.entry === 'test-fremder-host').map((r) => r.reason)).toEqual(Array(3).fill('Host nicht erlaubt: podcast-mp3.dradio.de'));
    // Released does not mean unchecked: the trailer, the title from 16 and the explicit one stay out.
    expect(built.report.rejected.filter((r) => r.entry === 'test-gemischt').map((r) => r.reason)).toEqual([
      expect.stringMatching(/Trailer/),
      'Altersangabe ab 16',
      'Der Anbieter markiert die Folge als „explicit“',
    ]);
    expect(built.report.failures.map((f) => f.entry)).toContain('test-wartung');
  });

  it('keeps the list for a day, then builds it again; a failed build keeps the last one', async () => {
    const catalog = networkCatalog();
    let online = true;
    const day = fixtureDay(catalog);
    const backend = fakeBackend((url) => (online ? day(url) : new TypeError('Failed to fetch')));
    const store = memoryStore();
    const o = options(catalog, backend, store, { isOnline: () => online });

    expect(await loadLocalKept(o)).toBeUndefined();
    const first = await loadLocalList(o);
    expect(first).toMatchObject({ status: 'ready', from: 'network', stale: false, offline: false });
    expect(store.writes).toBe(1);
    const asked = backend.urls.length;
    expect(readLocalCache(store.text)?.index.entries).toHaveLength(1);

    // The same day: no request.
    backend.tick(LOCAL_REFRESH_MS - 60_000);
    expect(await loadLocalList(o)).toMatchObject({ status: 'ready', from: 'network' });
    expect(backend.urls.length).toBe(asked);
    expect(await loadLocalKept(o)).toMatchObject({ status: 'ready', from: 'network' });

    // A day later, offline: the last list as an older copy.
    backend.tick(120_000);
    online = false;
    const offline = await loadLocalList(o);
    expect(offline).toMatchObject({ status: 'ready', from: 'cache', offline: true });
    expect(offline.status === 'ready' && offline.index.entries.map((e) => e.id)).toEqual(['kakadu-kinderhoerspiel']);
    expect(store.writes).toBe(1);
    expect(await loadLocalKept(o)).toMatchObject({ status: 'ready', from: 'cache' });

    // Back online: a new build, kept again.
    online = true;
    expect(await loadLocalList(o)).toMatchObject({ status: 'ready', from: 'network' });
    expect(store.writes).toBe(2);
    expect(backend.urls.length).toBeGreaterThan(asked);
  });

  it('shows the list that came with the app when it is newer than the kept one', async () => {
    const snap = JSON.parse(readFileSync(new URL('../../sources/snapshot/index-v1.json', import.meta.url), 'utf8')) as { generatedAt: string };
    const at = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
    const shipped = { ...snap, generatedAt: at(2) };
    const old = { ...snap, generatedAt: at(78), entries: (snap as unknown as { entries: unknown[] }).entries.slice(0, 3) };
    const keptText = JSON.stringify({ format: 1, builtAt: old.generatedAt, index: old, state: { hosts: { 'archive.org': 'direct' } } });
    const backend = fakeBackend(() => new TypeError('Failed to fetch'));
    const store = memoryStore(keptText);
    const o = options(networkCatalog(), backend, store, { snapshot: async () => shipped, isOnline: () => false });
    const kept = await loadLocalKept(o);
    expect(kept?.status === 'ready' && kept.index.generatedAt).toBe(shipped.generatedAt);
    const r = await loadLocalList(o);
    expect(r.status === 'ready' && r.index.generatedAt).toBe(shipped.generatedAt);
    // The other way round the kept list stays.
    const o2 = options(networkCatalog(), backend, memoryStore(keptText), { snapshot: async () => ({ ...snap, generatedAt: at(90) }), isOnline: () => false });
    const k2 = await loadLocalKept(o2);
    expect(k2?.status === 'ready' && k2.index.generatedAt).toBe(old.generatedAt);
  });

  it('takes what this version blocks out of a kept list, also a newer one', async () => {
    type Snap = { generatedAt: string; blocked: string[]; entries: { id: string }[] };
    const snap = JSON.parse(readFileSync(new URL('../../sources/snapshot/index-v1.json', import.meta.url), 'utf8')) as Snap;
    expect(snap.blocked).toContain('liederprojekt-kinderlieder');
    const at = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();
    const songs = snap.blocked.map((id) => ({ ...snap.entries[0]!, id }));
    const old = { ...snap, generatedAt: at(0), blocked: [], entries: [...songs, ...snap.entries] };
    const keptText = JSON.stringify({ format: 1, builtAt: old.generatedAt, index: old, state: { hosts: {} } });
    const o = options(networkCatalog(), fakeBackend(() => new TypeError('Failed to fetch')), memoryStore(keptText), { snapshot: async () => ({ ...snap, generatedAt: at(2) }), isOnline: () => false });
    for (const r of [await loadLocalKept(o), await loadLocalList(o)]) {
      const ids = r?.status === 'ready' ? r.index.entries.map((e) => e.id) : [];
      expect(ids).toEqual(snap.entries.map((e) => e.id));
    }
  });

  it('does not wait forever for a build whose requests never end', async () => {
    const catalog = networkCatalog();
    const day = fixtureDay(catalog);
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const backend = fakeBackend((url) => day(url));
    const hanging = async (url: string, init: RequestInit) => { await gate; return backend.fetch(url, init); };
    const store = memoryStore();
    const first = await loadLocalList(options(catalog, backend, store));
    expect(first).toMatchObject({ status: 'ready', from: 'network' });
    backend.tick(LOCAL_REFRESH_MS + 60_000);
    const logs: string[] = [];
    const o = options(catalog, backend, store, { fetch: hanging, buildTimeoutMs: 50, log: (m) => logs.push(m) });
    const r = await loadLocalList(o);
    expect(r).toMatchObject({ status: 'ready', from: 'cache' });
    expect(logs.join(' ')).toContain('zu lange');
    // The build that finishes later is still kept.
    const writes = store.writes;
    release();
    await new Promise((res) => setTimeout(res, 200));
    expect(store.writes).toBeGreaterThan(writes);
  });

  it('says offline when nothing answered and there is no list yet', async () => {
    const backend = fakeBackend(() => new TypeError('Failed to fetch'));
    const r = await loadLocalList(options(networkCatalog(), backend));
    expect(r).toEqual({ status: 'error', reason: 'unavailable', offline: true, answered: false });
  });

  it('says the sources did not answer when the connection works', async () => {
    const backend = fakeBackend(() => new Response('Wartung', { status: 503, headers: { 'retry-after': '1' } }));
    const r = await loadLocalList(options(networkCatalog(), backend));
    expect(r).toEqual({ status: 'error', reason: 'unavailable', offline: false, answered: true });
  });

  it('builds once when two callers ask at the same time', async () => {
    const catalog = networkCatalog();
    const backend = fakeBackend(fixtureDay(catalog));
    const store = memoryStore();
    const [a, b] = await Promise.all([loadLocalList(options(catalog, backend, store)), loadLocalList(options(catalog, backend, store))]);
    expect(a).toBe(b);
    expect(store.writes).toBe(1);
  });

  it('never keeps a list that fails the publishing gates, and ignores a damaged copy', async () => {
    expect(readLocalCache('{')).toBeUndefined();
    expect(readLocalCache(JSON.stringify({ format: 2, builtAt: NOW.toISOString(), index: {}, state: {} }))).toBeUndefined();
    const catalog = networkCatalog();
    const day = fixtureDay(catalog);
    let emptyFeed = false;
    const backend = fakeBackend((url) => (emptyFeed && url === feedOf(catalog, 'kakadu-kinderhoerspiel') ? xml('<rss version="2.0"><channel><title>NDR</title></channel></rss>') : day(url)));
    const store = memoryStore();
    const o = options(catalog, backend, store);
    await loadLocalList(o);
    const kept = readLocalCache(store.text);
    // The next day the Kakadu feed is empty: 3 titles become none (publishGates).
    backend.tick(LOCAL_REFRESH_MS + 1);
    emptyFeed = true;
    const r = await loadLocalList(o);
    expect(r).toMatchObject({ status: 'ready', from: 'cache', offline: false });
    expect(r.status === 'ready' && r.index.entries.map((e) => e.id)).toEqual(['kakadu-kinderhoerspiel']);
    const { triedAt, ...after } = readLocalCache(store.text)!;
    expect(after).toEqual(kept);
    expect(Date.parse(triedAt!)).toBeGreaterThan(Date.parse(kept!.builtAt));

    // Opened again that day: no second build of some 300 requests; someone asking for it gets one.
    const asked = backend.urls.length;
    expect(await loadLocalList(o)).toMatchObject({ status: 'ready', from: 'cache', offline: false });
    expect(backend.urls.length).toBe(asked);
    await loadLocalList({ ...o, force: true });
    expect(backend.urls.length).toBeGreaterThan(asked);
    // The next day, and the feed is whole again.
    backend.tick(LOCAL_REFRESH_MS + 1);
    emptyFeed = false;
    expect(await loadLocalList(o)).toMatchObject({ status: 'ready', from: 'network' });
    expect(readLocalCache(store.text)!.triedAt).toBeUndefined();
  });

  it('does not count sources whose review is long overdue as lost titles', async () => {
    const two = networkCatalog();
    const kakadu = entryOf(two, 'kakadu-kinderhoerspiel');
    const twin = { ...clone(kakadu), id: 'zweite-quelle', feedUrl: 'https://www.kakadu.de/zweite.xml' } as typeof kakadu;
    two.entries = [kakadu, twin];
    const backend = fakeBackend((url) => (url === feedOf(two, 'kakadu-kinderhoerspiel') || url === 'https://www.kakadu.de/zweite.xml' ? xml(KAKADU) : undefined));
    const file = JSON.parse(readFileSync(new URL('../../sources/released.json', import.meta.url), 'utf8')) as { released: { key: string }[] };
    const own = file.released.filter((r) => r.key.startsWith('kakadu-kinderhoerspiel/'));
    const released = { ...file, released: [...own, ...own.map((r) => ({ ...r, key: r.key.replace('kakadu-kinderhoerspiel/', 'zweite-quelle/') }))] };
    const o = options(two, backend, memoryStore(), { released });
    const first = await buildLocalList(o);
    expect(first.index.entries).toHaveLength(2);
    twin.review = { ...twin.review!, next: '2026-06-01' };
    const next = await buildLocalList(o, { format: 1, builtAt: NOW.toISOString(), index: first.index, state: first.state });
    expect(next.index.entries.map((e) => e.id)).toEqual(['kakadu-kinderhoerspiel']);
    expect(next.gateErrors).toEqual([]);
  });

  it('says the sources did not answer when a damaged catalogue stops the build', async () => {
    const catalog = clone(realCatalog()) as unknown as { entries: Record<string, unknown>[] };
    catalog.entries[0].pageUrl = 'http://unsicher.example/';
    const backend = fakeBackend(() => undefined);
    await expect(buildLocalList(options(catalog as unknown as SourceCatalog, backend))).rejects.toThrow(/Katalog fehlerhaft/);
    expect(backend.urls).toEqual([]);
    expect(await loadLocalList(options(catalog as unknown as SourceCatalog, backend))).toEqual({ status: 'error', reason: 'unavailable', offline: false, answered: false });
  });
});
