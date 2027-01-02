/**
 * Automatic updates: the installed app loads a new
 * version by itself and installs it when it is closed, so nothing changes under anyone's hands and never while something
 * is written to the SD card. On from the start, the settings switch it off; then the notice with "Jetzt aktualisieren"
 * comes back, as it does when the automatic way did not work. The systems do the work: gtk/src/update.ts, src/bs/update.tsx.
 */
import { signal } from '@preact/signals';
import { compareVersions, type Release } from './updatecheck';

const KEY = 'tonuino-studio:auto-update';

/** How often a version may be tried by itself: a second time, because the package manager may have been busy. */
export const MAX_TRIES = 2;

/** Remembered on disk by the installing side: which version was started how often. */
export interface Attempt {
  version: string;
  count: number;
}

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export const autoUpdate = signal<boolean>(load());

export function setAutoUpdate(on: boolean): void {
  autoUpdate.value = on;
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    // Not remembered: on again next time.
  }
}

/**
 * How far the automatic way is. `off`: not at work, the notice shows as before. `loading`: quietly. `ready`: loaded and
 * checked, installed on closing. `failed`: not possible this time, so the notice shows.
 */
export type AutoState = { kind: 'off' } | { kind: 'loading'; version: string } | { kind: 'ready'; version: string } | { kind: 'failed'; version: string };
export const autoState = signal<AutoState>({ kind: 'off' });

/** Whether `release` may be loaded and installed without a click. `able`: this copy can replace itself without a question. */
export function mayAuto(release: Release | null | undefined, current: string, opts: { on: boolean; able: boolean; attempt?: Attempt | null }): boolean {
  if (!release || !opts.on || !opts.able || compareVersions(release.version, current) <= 0) return false;
  return !(opts.attempt?.version === release.version && opts.attempt.count >= MAX_TRIES);
}

/** The attempt to write down when `version` is started. */
export const nextAttempt = (before: Attempt | null | undefined, version: string): Attempt => ({ version, count: before?.version === version ? before.count + 1 : 1 });

/** The automatic way has to do with `version` already, or with a newer one that came out in between. */
export const autoCovers = (state: AutoState, version: string): boolean => state.kind !== 'off' && compareVersions(state.version, version) >= 0;

/** The notice "… ist da" with its button: not while the automatic way takes care of this version. */
export function noticeWanted(state: AutoState, version: string): boolean {
  return !((state.kind === 'loading' || state.kind === 'ready') && autoCovers(state, version));
}
