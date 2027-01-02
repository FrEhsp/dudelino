/**
 * SD cards that lie, for „SD-Karte testen“: a root folder whose files lie sector by sector in a memory smaller than the
 * card says (`real`), one that forgets everything when it is taken out, or one that cannot read some places.
 */
import type { Dir, DirEntry, WriteOptions } from '../../src/platform/types';

const SECTOR = 512;

interface Node { name: string; kind: 'file' | 'directory'; at: number; size: number; children: Node[] }

export interface BadCardOptions {
  /** What it says it holds, in bytes. */
  says: number;
  /** What it holds. */
  real?: number;
  /** Beyond that: the writing begins again from the front, or goes nowhere. */
  beyond?: 'wraps' | 'lost';
  /** Reads that touch these bytes of the card fail. */
  unreadable?: (at: number) => boolean;
  /** Comes back as it was before it was last put in. */
  forgets?: boolean;
}

export class BadCard {
  private disk: Uint8Array;
  private next = 0;
  private top: Node = { name: 'SD', kind: 'directory', at: 0, size: 0, children: [] };
  private saved?: { disk: Uint8Array; next: number; top: Node };
  /** In the reader. */
  present = true;
  /** Names of everything that was ever deleted. */
  readonly removed: string[] = [];

  constructor(readonly opts: BadCardOptions) {
    this.disk = new Uint8Array(opts.real ?? opts.says);
  }

  get free(): number {
    return this.opts.says - this.next;
  }

  /** From now on this is what a forgetful card comes back with. */
  settle(): void {
    if (this.opts.forgets) this.saved = { disk: this.disk.slice(), next: this.next, top: structuredClone(this.top) };
  }

  takeOut(): void {
    this.present = false;
    if (this.saved) ({ disk: this.disk, next: this.next, top: this.top } = { ...this.saved, top: structuredClone(this.saved.top) });
  }

  putIn(): void {
    this.present = true;
  }

  private put(at: number, data: Uint8Array): void {
    for (let o = 0; o < data.length; o += SECTOR) {
      let to = at + o;
      if (to >= this.disk.length) {
        if (this.opts.beyond === 'lost') continue;
        to %= this.disk.length;
      }
      this.disk.set(data.subarray(o, Math.min(data.length, o + SECTOR)), to);
    }
  }

  private get(at: number, length: number): Uint8Array {
    const out = new Uint8Array(length);
    for (let o = 0; o < length; ) {
      const pos = at + o, n = Math.min(length - o, SECTOR - (pos % SECTOR));
      if (this.opts.unreadable?.(pos)) throw new Error('Eingabe-/Ausgabefehler');
      if (pos < this.disk.length || this.opts.beyond !== 'lost') out.set(this.disk.subarray(pos % this.disk.length, (pos % this.disk.length) + n), o);
      o += n;
    }
    return out;
  }

  /** Changes what a file holds behind everybody's back. */
  spoil(dir: string, file: string, at: number): void {
    const f = this.find(this.find(this.top, dir)!, file)!;
    this.disk[(f.at + at) % this.disk.length] ^= 0xff;
  }

  private find(n: Node, name: string): Node | undefined {
    return n.children.find((c) => c.name.toLowerCase() === name.toLowerCase());
  }

  root(): Dir {
    return this.dirOf([]);
  }

  private dirOf(path: string[]): Dir {
    const here = (): Node => {
      if (!this.present) throw new Error('Ordner nicht gefunden. Steckt die SD-Karte noch?');
      return path.reduce((n, p) => {
        const c = this.find(n, p);
        if (!c) throw new Error(`${p} gibt es nicht.`);
        return c;
      }, this.top);
    };
    const file = (name: string) => {
      const f = this.find(here(), name);
      if (!f || f.kind !== 'file') throw new Error(`${name} gibt es nicht.`);
      return f;
    };
    const readRange = async (name: string, start: number, length: number) => {
      const f = file(name);
      return this.get(f.at + start, Math.max(0, Math.min(length, f.size - start)));
    };
    const dir: Dir = {
      name: path.at(-1) ?? 'SD',
      list: async (): Promise<DirEntry[]> => here().children.map((c) => ({ name: c.name, kind: c.kind, ...(c.kind === 'file' ? { size: c.size } : {}) })),
      dir: async (name, o) => {
        const n = here();
        if (!this.find(n, name)) {
          if (!o?.create) throw new Error(`${name} gibt es nicht.`);
          n.children.push({ name, kind: 'directory', at: 0, size: 0, children: [] });
        }
        return this.dirOf([...path, name]);
      },
      exists: async (name) => !!this.find(here(), name),
      read: async (name) => readRange(name, 0, file(name).size),
      readRange,
      source: async (name) => {
        const f = file(name);
        return { name, size: f.size, read: (s, l) => readRange(name, s, l) };
      },
      write: async (name, data, o?: WriteOptions) => {
        o?.signal?.throwIfAborted();
        const b = data instanceof Uint8Array ? data : new Uint8Array(await data.arrayBuffer());
        const n = here(), room = Math.ceil(b.length / SECTOR) * SECTOR;
        if (room > this.free) throw Object.assign(new Error('Auf der SD-Karte ist kein Platz mehr frei.'), { code: 'no-space' });
        let f = this.find(n, name);
        if (!f) n.children.push((f = { name, kind: 'file', at: 0, size: 0, children: [] }));
        f.at = this.next;
        f.size = b.length;
        this.next += room;
        this.put(f.at, b);
        o?.onProgress?.(b.length);
      },
      remove: async (name, o) => {
        const n = here(), c = this.find(n, name);
        if (!c) throw new Error(`${name} gibt es nicht.`);
        if (c.children.length && !o?.recursive) throw new Error(`${name} ist nicht leer.`);
        n.children.splice(n.children.indexOf(c), 1);
        this.removed.push([...path, name].join('/'));
      },
      rename: async () => { throw new Error('unused'); },
      move: async () => { throw new Error('unused'); },
    };
    return dir;
  }
}
