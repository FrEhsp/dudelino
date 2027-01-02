/**
 * "Neue Version von Dudelino da": a one-line notice in the desktop app
 * and the Android app. The Linux, Windows and Mac app switch it on at their
 * first start, the settings switch it off. Only in builds that name a public list of releases (VITE_RELEASES_URL
 * at build time); without it the switch is not shown and the app asks
 * nobody. The app asks at its start and then once a day. The answer may
 * be a GitHub release ({tag_name, html_url, assets}), a list of them, or
 * {version, url}. The web app learns of new versions from its service
 * worker instead (src/app/pwa.ts).
 */
import { signal } from '@preact/signals';

export interface Release {
  version: string;
  /** The release page (what is new, all files). */
  url: string;
  /** The files of the release, when the answer lists them (GitHub: assets). */
  assets?: ReleaseAsset[];
}

/** One file of a release, with its direct download address. */
export interface ReleaseAsset {
  name: string;
  url: string;
}

interface Stored {
  on: boolean;
  lastCheck?: number;
  latest?: Release;
  /** The version whose notice the user closed. */
  dismissed?: string;
}

const KEY = 'tonuino-studio:update-check';
export const DAY_MS = 24 * 60 * 60 * 1000;

/** The address of the release list, from the build; empty: no check at all. */
export const RELEASES_URL: string = (import.meta.env.VITE_RELEASES_URL ?? '').trim();

/** The switch is offered: the build names a list, and it is the desktop or Android app (the web app hears of new versions from its service worker, pwa.ts). */
export function updateCheckOffered(kind: 'desktop' | 'web' | undefined, url = RELEASES_URL): boolean {
  return kind === 'desktop' && /^https:\/\//.test(url);
}

/** The host the app asks, for the privacy line. */
export function releasesHost(url = RELEASES_URL): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/* ------------------------------------------------------------ versions */

function parts(v: string): { nums: number[]; pre: string } {
  const clean = v.trim().replace(/^v/i, '');
  const [main, pre = ''] = clean.split('-', 2);
  return { nums: main.split('.').map((n) => Number.parseInt(n, 10) || 0), pre };
}

/** Like semver: 0.10.0 after 0.9.2, and a pre-release ("-beta.1") before its release. */
export function compareVersions(a: string, b: string): number {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.nums.length, y.nums.length); i++) {
    const d = (x.nums[i] ?? 0) - (y.nums[i] ?? 0);
    if (d) return Math.sign(d);
  }
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  return x.pre < y.pre ? -1 : 1;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The newest release in an answer; drafts and pre-releases do not count. */
export function parseRelease(json: unknown): Release | undefined {
  const list = Array.isArray(json) ? json : [json];
  let best: Release | undefined;
  for (const r of list) {
    if (!isObj(r) || r.draft === true || r.prerelease === true) continue;
    const version = typeof r.tag_name === 'string' ? r.tag_name : typeof r.version === 'string' ? r.version : undefined;
    const url = typeof r.html_url === 'string' ? r.html_url : typeof r.url === 'string' ? r.url : undefined;
    if (!version || !url || !/^https:\/\//.test(url) || !/\d/.test(version)) continue;
    const assets = parseAssets(r.assets);
    const release: Release = { version: version.replace(/^v/i, ''), url, ...(assets.length ? { assets } : {}) };
    if (!best || compareVersions(release.version, best.version) > 0) best = release;
  }
  return best;
}

/** GitHub's assets ({name, browser_download_url}) or plain {name, url}; https only. */
function parseAssets(v: unknown): ReleaseAsset[] {
  if (!Array.isArray(v)) return [];
  const out: ReleaseAsset[] = [];
  for (const a of v) {
    if (!isObj(a) || typeof a.name !== 'string') continue;
    const url = typeof a.browser_download_url === 'string' ? a.browser_download_url : typeof a.url === 'string' ? a.url : undefined;
    if (url && /^https:\/\//.test(url)) out.push({ name: a.name, url });
  }
  return out;
}

/* ------------------------------------------------------------ state */

function load(): Stored {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as Partial<Stored>) : {};
    return { on: v.on === true, lastCheck: typeof v.lastCheck === 'number' ? v.lastCheck : undefined, latest: v.latest, dismissed: typeof v.dismissed === 'string' ? v.dismissed : undefined };
  } catch {
    return { on: false };
  }
}

function save(s: Stored): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Not remembered: the switch is off again next time, which is the safe side.
  }
}

export const updateCheck = signal<Stored>(load());

/** Someone or the first start has decided about the switch already. */
export function updateCheckKnown(): boolean {
  try {
    return localStorage.getItem(KEY) !== null;
  } catch {
    return true;
  }
}

/** A newer version than this one that the user has not closed, else null. */
export function pendingUpdate(s: Stored, current: string): Release | null {
  const l = s.latest;
  if (!s.on || !l || compareVersions(l.version, current) <= 0 || s.dismissed === l.version) return null;
  return l;
}

export function setUpdateCheck(on: boolean): void {
  const next: Stored = on ? { ...updateCheck.peek(), on } : { on: false };
  updateCheck.value = next;
  save(next);
}

export function dismissUpdate(version: string): void {
  const next = { ...updateCheck.peek(), dismissed: version };
  updateCheck.value = next;
  save(next);
}

export interface UpdateDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  url?: string;
}

/** Asks the list now; undefined when it names no release. Throws when it cannot be reached. */
async function newest(deps: UpdateDeps): Promise<Release | undefined> {
  const res = await deps.fetch(deps.url ?? RELEASES_URL, { headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'omit' });
  if (!res.ok) throw new Error(`${res.status}`);
  return parseRelease(await res.json());
}

/** Keeps the answer, unless the switch went off while asking. */
function keep(latest: Release | undefined, now: number, shown?: { dismissed: undefined }): void {
  const s = updateCheck.peek();
  if (!s.on) return;
  const next: Stored = { ...s, ...shown, lastCheck: now, ...(latest ? { latest } : {}) };
  updateCheck.value = next;
  save(next);
}

/**
 * Asks the list, when switched on: at every start of the app (`start`), else when the last answer is a day old.
 * A failure is quiet and does not count as an answer: the next round asks again.
 */
export async function checkForUpdate(deps: UpdateDeps & { start?: boolean }): Promise<void> {
  const now = (deps.now ?? Date.now)();
  const s = updateCheck.peek();
  if (!s.on || !(deps.url ?? RELEASES_URL)) return;
  if (!deps.start && s.lastCheck !== undefined && now - s.lastCheck < DAY_MS && now >= s.lastCheck) return;
  try {
    keep(await newest(deps), now);
  } catch {
    // Offline or blocked: next round.
  }
}

/**
 * „Jetzt nachsehen“ in the settings: works with the switch off too, and says what came out. A newer version shows
 * its notice again, also after it was closed.
 */
export async function lookForUpdate(current: string, deps: UpdateDeps): Promise<{ kind: 'new'; release: Release } | { kind: 'none' } | { kind: 'failed' }> {
  let latest: Release | undefined;
  try {
    latest = await newest(deps);
  } catch {
    return { kind: 'failed' };
  }
  if (!latest) return { kind: 'failed' };
  keep(latest, (deps.now ?? Date.now)(), { dismissed: undefined });
  return compareVersions(latest.version, current) > 0 ? { kind: 'new', release: latest } : { kind: 'none' };
}
