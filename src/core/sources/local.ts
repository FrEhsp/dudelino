/**
 * The list of "Entdecken" built on the user's computer by the desktop app
 * (`__DESKTOP_BUILD__ && __LOCAL_SOURCES__`): no server of ours is needed.
 * It runs the daily job's own code (collectAndBuild, publishGates) over the
 * catalogue that comes with the app, through a Net whose requests go to the
 * backend (sources_fetch: https, a fixed list of hosts). New episodes come
 * from the feeds and the official series pages (pages.ts, rules.ts); what a
 * source says is gone stays out for good (BuilderState.gone). The web app
 * cannot ask those servers (CORS) and never contains this file.
 *
 * - Only entries with status "active" and only what released.json released;
 *   every title passes the same quality, age and host checks as in the daily job.
 * - At most one build a day: a list younger than LOCAL_REFRESH_MS is the
 *   current one. A failed build keeps the last list (shown as an older copy).
 *   One the checks turned down is not tried again that day (`triedAt`; some
 *   300 requests), unless someone asks for it (`force`).
 * - The first build stands on the list that came with the app (`snapshot`):
 *   a source that does not answer that day keeps its titles from there.
 * - The terms check of validateCatalog is left out here: the stored hashes
 *   say a person read the terms, which the daily job and "sources:check"
 *   keep track of; the app cannot read them for anyone.
 */
import { publishGates, type BuildReport } from './build';
import { collectAndBuild, emptyState, readState, type BuilderState } from './collect';
import { DESKTOP_ORIGINS } from './cors';
import { withoutBlocked } from './filter';
import type { LoadResult } from './load';
import { Net } from './net';
import type { SourceIndex } from './types';
import { parseIndex, validateCatalog, validateReleased, validateIndex } from './validate';

/** A built list is the current one for a day. */
export const LOCAL_REFRESH_MS = 24 * 60 * 60 * 1000;
/** Longest pause before trying a busy source again in the app's own build. */
export const LOCAL_MAX_RETRY_SEC = 10;
/** Longest wait for a build before the page shows the last list (the build goes on). */
export const LOCAL_BUILD_MS = 10 * 60 * 1000;
/** The backend sets its own User-Agent (sources_net.rs); this one names the same caller for the record. */
export const LOCAL_USER_AGENT = 'TonUINO-Studio-Quellen/1.0 (Desktop-App)';

/** What the app keeps in its data folder between starts. */
export interface LocalCache {
  format: 1;
  /** When the list was built (ISO). */
  builtAt: string;
  index: SourceIndex;
  /** Results of the file checks, to notice hosts that change their answer. */
  state: BuilderState;
  /** When a newer build was turned down by the checks (ISO): not built again before a day is over. */
  triedAt?: string;
}

export interface LocalStore {
  read(): Promise<string | null>;
  write(text: string): Promise<void>;
}

export interface LocalListOptions {
  /** sources/catalog.json and sources/released.json as they came with the app. */
  catalog: unknown;
  released: unknown;
  /** The backend's fetch (no CORS, only the allowed hosts); redirects come back as answers. */
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  store: LocalStore;
  now: () => number;
  /** navigator.onLine */
  isOnline?: () => boolean;
  /** Pauses between requests to the same host (tests pass a fake). */
  sleep?: (ms: number) => Promise<void>;
  /** Build although the last build was turned down today (someone asked for it). */
  force?: boolean;
  /** The list that came with the app: what the first build stands on. */
  snapshot?: () => Promise<unknown>;
  /** Longest wait for a build (LOCAL_BUILD_MS; tests pass less). */
  buildTimeoutMs?: number;
  log?: (m: string) => void;
}

/** A kept list with entries, or nothing. */
export function readLocalCache(text: string | null | undefined): LocalCache | undefined {
  if (!text) return undefined;
  try {
    const raw = JSON.parse(text) as Partial<LocalCache> | null;
    if (!raw || raw.format !== 1 || typeof raw.builtAt !== 'string' || !Number.isFinite(Date.parse(raw.builtAt))) return undefined;
    const parsed = parseIndex(raw.index);
    if (!parsed || parsed === 'needs-update' || !parsed.index.entries.length) return undefined;
    const triedAt = typeof raw.triedAt === 'string' && Number.isFinite(Date.parse(raw.triedAt)) ? raw.triedAt : undefined;
    return { format: 1, builtAt: raw.builtAt, index: parsed.index, state: readState(raw.state), ...(triedAt ? { triedAt } : {}) };
  } catch {
    return undefined;
  }
}

export interface LocalBuild {
  index: SourceIndex;
  /** Holds, rejections and failures, as in the daily job's report. */
  report: BuildReport;
  /** Why the list may not replace the last one (publishGates); empty when it may. */
  gateErrors: string[];
  /** At least one source answered: the connection works. */
  answered: boolean;
  state: BuilderState;
}

/** One run of the daily job's code on this computer. Throws only for a damaged catalogue. */
export async function buildLocalList(o: LocalListOptions, previous?: LocalCache): Promise<LocalBuild> {
  const now = new Date(o.now());
  const checked = validateCatalog(o.catalog, now);
  if (!checked.catalog) throw new Error(`Katalog fehlerhaft: ${checked.errors.join('; ')}`);
  const catalog = checked.catalog;
  const released = validateReleased(o.released, catalog);
  if (released.errors.length) throw new Error(`Freigaben fehlerhaft: ${released.errors.join('; ')}`);
  let answered = false;
  const fetchFn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await o.fetch(String(input), init ?? {});
    answered = true;
    return res;
  }) as typeof fetch;
  // Busy answers (429/503) get short pauses: with the daily job's 60 s per try, a list could take an hour.
  const net = new Net({ fetch: fetchFn, userAgent: LOCAL_USER_AGENT, sleep: o.sleep, now: o.now, log: o.log, maxRetrySec: LOCAL_MAX_RETRY_SEC });
  // A copy: the kept state changes only together with a list that passed the gates.
  const state = previous ? (JSON.parse(JSON.stringify(previous.state)) as BuilderState) : emptyState();
  const { index, report } = await collectAndBuild(catalog, {
    net,
    include: ['active'],
    state,
    released: released.released,
    previous: previous?.index,
    now,
    // Only this app loads the files of this list: the desktop WebView's origins.
    origins: DESKTOP_ORIGINS,
    log: o.log,
  });
  const serialized = JSON.stringify(index);
  const gateErrors = publishGates(index, { catalog, previous: previous?.index, serialized, parsed: validateIndex(JSON.parse(serialized)) });
  o.log?.(`${report.counts.entries} Quellen, ${report.counts.items} Titel, ${report.holds.length} warten auf Prüfung, ${report.failures.length} nicht erreichbar, ${net.requests} Anfragen.`);
  return { index, report, gateErrors, answered, state };
}

function isStale(index: SourceIndex, now: number): boolean {
  const t = Date.parse(index.staleAfter);
  return Number.isFinite(t) && now > t;
}

/** The kept list as it is, without building (the start page, the moment before a build ends); else the one that came with the app. */
export async function loadLocalKept(o: Pick<LocalListOptions, 'store' | 'now' | 'snapshot'>): Promise<Extract<LoadResult, { status: 'ready' }> | undefined> {
  const kept = await newerOf(readLocalCache(await o.store.read().catch(() => null)), o);
  if (!kept) return undefined;
  const fresh = o.now() - Date.parse(kept.builtAt) < LOCAL_REFRESH_MS;
  return { status: 'ready', index: kept.index, from: fresh ? 'network' : 'cache', stale: isStale(kept.index, o.now()), offline: false };
}

let running: Promise<LoadResult> | undefined;

/**
 * The list for "Entdecken": the one built today, else a new build, else the
 * last one (as an older copy). One build at a time; a second caller waits
 * for the first. A build, once started, runs to its end (every request has
 * its time limit): a caller that no longer waits just ignores the result.
 * 'network' means the current list, as for the published one.
 */
export function loadLocalList(o: LocalListOptions): Promise<LoadResult> {
  running ??= loadOnce(o).finally(() => {
    running = undefined;
  });
  return running;
}

/** The list that came with the app as a starting point, or nothing. */
async function fromSnapshot(o: Pick<LocalListOptions, 'snapshot'>): Promise<LocalCache | undefined> {
  try {
    const parsed = parseIndex(await o.snapshot?.());
    if (!parsed || parsed === 'needs-update' || !parsed.index.entries.length) return undefined;
    return { format: 1, builtAt: parsed.index.generatedAt, index: parsed.index, state: emptyState() };
  } catch {
    return undefined;
  }
}

/**
 * The kept list, unless the list that came with the app is newer: an old
 * kept list must
 * not hide a newer version's list. The kept file checks stay. What this
 * version blocks leaves a kept list as well, which an earlier one may have built.
 */
async function newerOf(kept: LocalCache | undefined, o: Pick<LocalListOptions, 'snapshot'>): Promise<LocalCache | undefined> {
  const snap = await fromSnapshot(o);
  if (!snap) return kept;
  if (!kept) return snap;
  const at = (c: LocalCache) => Date.parse(c.index.generatedAt);
  return at(snap) > at(kept) ? { ...snap, state: kept.state } : { ...kept, index: withoutBlocked(kept.index, snap.index.blocked) };
}

async function loadOnce(o: LocalListOptions): Promise<LoadResult> {
  const kept = await newerOf(readLocalCache(await o.store.read().catch(() => null)), o);
  const now = o.now();
  if (kept && now - Date.parse(kept.builtAt) < LOCAL_REFRESH_MS) {
    return { status: 'ready', index: kept.index, from: 'network', stale: isStale(kept.index, now), offline: false };
  }
  const tried = kept?.triedAt ? now - Date.parse(kept.triedAt) : NaN;
  if (kept && !o.force && tried >= 0 && tried < LOCAL_REFRESH_MS) {
    return { status: 'ready', index: kept.index, from: 'cache', stale: isStale(kept.index, now), offline: o.isOnline?.() === false };
  }
  // A build that ran and reached no source at all: the computer is offline.
  let answered = false;
  let reachedNone = false;
  const base = kept;
  // Stores a build that passed the checks; true when it did.
  const keep = async (built: LocalBuild): Promise<boolean> => {
    // Nothing answered: every source would stand in with yesterday's titles, which is no new list.
    if (built.answered && !built.gateErrors.length) {
      const cache: LocalCache = { format: 1, builtAt: new Date(now).toISOString(), index: built.index, state: built.state };
      await o.store.write(JSON.stringify(cache)).catch((e: unknown) => o.log?.(`Liste nicht gespeichert: ${e instanceof Error ? e.message : String(e)}`));
      return true;
    }
    if (built.answered && base) await o.store.write(JSON.stringify({ ...base, triedAt: new Date(now).toISOString() } satisfies LocalCache)).catch((e: unknown) => o.log?.(`Der Versuch ließ sich nicht merken: ${e instanceof Error ? e.message : String(e)}`));
    o.log?.(built.answered ? `Liste nicht übernommen: ${built.gateErrors.join(' ')}` : 'Keine Quelle hat geantwortet.');
    return false;
  };
  o.log?.(`Liste wird gebaut (bisher ${base ? base.index.generatedAt : 'keine'})`);
  const started = Date.now();
  try {
    const building = buildLocalList(o, base);
    // A build that takes far too long (requests that never end) must not keep
    // "Entdecken" at „lädt noch“: the page gets the last list; the build may still finish and is kept then.
    const late = Symbol('late');
    let timer: ReturnType<typeof setTimeout> | undefined;
    const built = await Promise.race([building, new Promise<typeof late>((res) => (timer = setTimeout(() => res(late), o.buildTimeoutMs ?? LOCAL_BUILD_MS)))]);
    clearTimeout(timer);
    if (built === late) {
      o.log?.('Liste braucht zu lange, die letzte bleibt.');
      building.then(keep, (e: unknown) => o.log?.(`Liste nicht gebaut: ${e instanceof Error ? e.message : String(e)}`));
    } else {
      answered = built.answered;
      reachedNone = !built.answered;
      o.log?.(`Gebaut in ${Math.round((Date.now() - started) / 1000)} s: ${built.index.entries.length} Quellen, ${built.answered ? 'Antworten da' : 'keine Antwort'}${built.gateErrors.length ? `, ${built.gateErrors.length} Prüfungen nicht bestanden` : ''}`);
      if (await keep(built)) return { status: 'ready', index: built.index, from: 'network', stale: isStale(built.index, now), offline: false };
    }
  } catch (e) {
    o.log?.(`Liste nicht gebaut: ${e instanceof Error ? e.message : String(e)}`);
  }
  const offline = reachedNone || o.isOnline?.() === false;
  // No list of its own yet: the one that came with the app, as an older copy.
  const shown = kept;
  if (shown) return { status: 'ready', index: shown.index, from: 'cache', stale: isStale(shown.index, now), offline };
  return { status: 'error', reason: 'unavailable', offline, answered };
}
