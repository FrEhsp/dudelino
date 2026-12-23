import type { ByteSource, Dir, DirEntry, WriteOptions } from '../../src/platform/types';

/**
 * Fault-injecting Dir around a MemDir.
 *  mode 'freeze': after `n` changes every later change never resolves (app killed / power cut).
 *  mode 'cut':    after `n` changes every later change throws (card pulled, app lives on).
 *  mode 'once':   change number `n` (0-based) throws once, everything else works (single I/O error).
 * A change = write, remove, rename, move, mkdir of a missing dir.
 */
export interface Fault { mode: 'freeze' | 'cut' | 'once' | 'none'; n: number; count: number; log: string[]; hook?: (i: number) => void }
export const fault = (mode: Fault['mode'], n: number): Fault => ({ mode, n, count: 0, log: [] });

export class FaultDir implements Dir {
  constructor(readonly inner: Dir, readonly f: Fault, private readonly prefix = '') {}
  get name() { return this.inner.name; }
  get path() { return (this.inner as { path?: string }).path; }
  private change<T>(what: string, op: () => Promise<T>): Promise<T> {
    const i = this.f.count++;
    const f = this.f;
    f.hook?.(i);
    if (f.mode === 'freeze' && i >= f.n) return new Promise<T>(() => undefined);
    if (f.mode === 'cut' && i >= f.n) return Promise.reject(new Error('Das Gerät ist nicht bereit.'));
    if (f.mode === 'once' && i === f.n) return Promise.reject(new Error('Ein-/Ausgabefehler'));
    f.log.push(what);
    return op();
  }
  list(): Promise<DirEntry[]> { return this.inner.list(); }
  async dir(name: string, opts?: { create?: boolean }): Promise<Dir> {
    const make = () => this.inner.dir(name, opts);
    const d = opts?.create && !(await this.inner.exists(name)) ? await this.change(`mkdir ${this.prefix}${name}`, make) : await make();
    return new FaultDir(d, this.f, `${this.prefix}${name}/`);
  }
  exists(n: string) { return this.inner.exists(n); }
  read(n: string) { return this.inner.read(n); }
  readRange(n: string, a: number, b: number) { return this.inner.readRange(n, a, b); }
  source(n: string): Promise<ByteSource> { return this.inner.source(n); }
  write(n: string, d: Uint8Array | Blob, o?: WriteOptions) { return this.change(`write ${this.prefix}${n}`, () => this.inner.write(n, d, o)); }
  remove(n: string, o?: { recursive?: boolean }) { return this.change(`remove ${this.prefix}${n}`, () => this.inner.remove(n, o)); }
  rename(a: string, b: string) { return this.change(`rename ${this.prefix}${a} -> ${b}`, () => this.inner.rename(a, b)); }
  move(n: string, t: Dir, m?: string) { return this.change(`move ${this.prefix}${n} -> ${(t as FaultDir).prefix ?? ''}${m ?? n}`, () => this.inner.move(n, t instanceof FaultDir ? t.inner : t, m)); }
}

/** A Dir that tells upper from lower case, like the disk of a Linux computer (MemDir does not, like the card). */
export function exactCase(inner: Dir): Dir {
  const has = async (n: string) => (await inner.list()).some((e) => e.name === n);
  const need = async (n: string) => {
    if (!(await has(n))) throw Object.assign(new Error(`${n} gibt es nicht.`), { name: 'NotFoundError' });
  };
  return {
    get name() { return inner.name; },
    list: () => inner.list(),
    exists: has,
    dir: async (n, o) => {
      if (!o?.create) await need(n);
      if (!(await has(n)) && (await inner.exists(n))) throw new Error('Test: zwei Schreibweisen');
      return exactCase(await inner.dir(n, o));
    },
    read: async (n) => { await need(n); return inner.read(n); },
    readRange: async (n, a, b) => { await need(n); return inner.readRange(n, a, b); },
    source: async (n) => { await need(n); return inner.source(n); },
    write: (n, d, o) => inner.write(n, d, o),
    remove: async (n, o) => { await need(n); return inner.remove(n, o); },
    rename: (a, b) => inner.rename(a, b),
    move: (n, t, m) => inner.move(n, t, m),
  };
}

/** Names and sizes of everything under `root`. */
export async function tree(root: Dir): Promise<Record<string, unknown>> {
  const o: Record<string, unknown> = {};
  for (const e of await root.list()) o[e.name] = e.kind === 'directory' ? await tree(await root.dir(e.name)) : e.size;
  return o;
}
