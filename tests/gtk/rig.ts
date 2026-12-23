/* eslint-disable @typescript-eslint/no-explicit-any */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { vi } from 'vitest';
import { memDir } from '../../src/platform/memory';
import type { Dir, Platform, Volume, VolumeInfo } from '../../src/platform/types';

/** The working copy of the Linux app (gjs/src/arbeitskopie.ts, the real code) on cards and folders in memory. */
const SOURCE = fileURLToPath(new URL('../../../gjs/src/arbeitskopie.ts', import.meta.url));
/** The Linux app's sources lie next to this checkout. */
export const linuxApp = existsSync(SOURCE);

/** Long enough for everything started to end, also what waits a moment after a write (RUHE_MS). */
export const settle = async () => { for (let i = 0; i < 4; i++) { await new Promise((r) => setTimeout(r, 90)); for (let j = 0; j < 30; j++) await new Promise((r) => setTimeout(r, 0)); } };
let clock = 1_700_000_000_000;
/** Every look at the clock is 3 s later: file times and updatedAt always differ, as in real use. */
export function fakeClock() { vi.spyOn(Date, 'now').mockImplementation(() => (clock += 3000)); }

export interface Rig {
  st: typeof import('../../src/app/state');
  ak: any;
  meld: string[];
  copyDirs: Map<string, Dir>;
  made: any[];
  store: Map<string, string>;
  cardVol(root: Dir, id?: string, info?: Partial<VolumeInfo>): Volume;
  copyVol(): Promise<Volume>;
  /** Presses a button of the last dialog. */
  press(label: string): Promise<void>;
}

/** Starts the app; `before`: started again, with what it kept and the copies it made. */
export async function rig(before?: Rig): Promise<Rig> {
  vi.resetModules();
  const store = new Map<string, string>(before?.store);
  const meld: string[] = [];
  const g = globalThis as any;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } };
  g.printerr = (s: string) => meld.push(`printerr: ${s}`);
  const copyDirs = new Map<string, Dir>(before?.copyDirs);
  let next = '';
  g.__ipc = { ordnerOhneDialog: (p: string) => { next = p; } };
  const stub = await import('./gi-stub');
  stub.made.length = 0;
  stub.dirs.clear();
  for (const p of copyDirs.keys()) stub.dirs.add(p);
  const st = await import('../../src/app/state');
  const pick = async (): Promise<Volume> => {
    let d = copyDirs.get(next);
    if (!d) { d = memDir({}, next.split('/').pop()); (d as any).path = next; copyDirs.set(next, d); }
    return { id: next, label: 'Kopie', root: d, info: { writable: true }, canEject: false };
  };
  st.platform.value = { kind: 'web', os: 'linux', volumes: { info: async (v: Volume) => v.info, pick } } as unknown as Platform;
  const ak = await import(/* @vite-ignore */ SOURCE);
  ak.arbeitskopieStarten({ meldung: (t: string) => meld.push(t), dialogOffen: () => false, win: {} });
  ak.arbeitskopieSetzen(true);
  return {
    st, ak, meld, copyDirs, made: stub.made, store,
    cardVol: (root, id = '/media/sd', info = {}) => ({ id, label: 'SD', root, info: { writable: true, fsType: 'vfat', ...info }, canEject: true }),
    copyVol: async () => { [next] = [...copyDirs.keys()]; return pick(); },
    press: async (label) => { const b = stub.made.filter((w) => w._kind === 'Button' && w.label === label).pop(); await b._h.clicked(); await settle(); },
  };
}
