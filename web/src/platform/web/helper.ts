import type { ByteSource, Dir, DirEntry, Volume, VolumeInfo, VolumeWatcher, WriteOptions } from '../types';
import { explainFsError } from './fsa';

/**
 * The SD card through the small server of starten.sh (scripts/bs/karte.py),
 * for browsers that cannot write to folders themselves (Firefox, Safari).
 * starten.sh rolls a key and opens the app with "?karte=<key>"; the server
 * lets only requests with that key reach the card. The app then works on the
 * card directly, as in Chrome, and finds it by itself.
 */

const KEY = 'tonuino-karte';
const POLL_MS = 2000;
const CHUNK = 4 * 1024 * 1024;

/** The key from the address (then kept for this tab and taken out of the address bar), or undefined. */
export function helperKey(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const u = new URL(window.location.href);
    const k = u.searchParams.get('karte');
    if (k && /^[A-Za-z0-9_-]{16,}$/.test(k)) {
      sessionStorage.setItem(KEY, k);
      u.searchParams.delete('karte');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
      return k;
    }
    return sessionStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

interface Karte {
  id: string;
  name: string;
  fs: string;
  gesamt: number;
  frei: number;
  nurLesen: boolean;
  schreibbar: boolean;
}

const NAMES: Record<string, string> = {
  'nicht-gefunden': 'NotFoundError',
  voll: 'QuotaExceededError',
  gesperrt: 'NoModificationAllowedError',
};

class Helper {
  constructor(
    readonly key: string,
    /** Where the server is; '' is the page's own (tests pass http://127.0.0.1:PORT). */
    readonly base = '',
  ) {}

  async call(method: string, what: string, query: Record<string, string>, opts: { body?: BodyInit; range?: [number, number]; signal?: AbortSignal; label: string }): Promise<Response> {
    const headers: Record<string, string> = { 'X-Karte-Schluessel': this.key };
    if (opts.range) headers.Range = `bytes=${opts.range[0]}-${opts.range[1]}`;
    let r: Response;
    try {
      r = await fetch(`${this.base}/__karte/${what}?${new URLSearchParams(query)}`, { method, headers, body: opts.body, signal: opts.signal, cache: 'no-store' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      throw new Error(`${opts.label}: Das Startprogramm antwortet nicht. Läuft starten.sh noch?`);
    }
    if (r.ok) return r;
    const code = ((await r.json().catch(() => ({}))) as { fehler?: string }).fehler ?? String(r.status);
    if (code === 'rechte') throw new Error(`${opts.label}: Keine Schreibrechte auf der SD-Karte.`);
    if (code === 'nicht-leer') throw new Error(`${opts.label}: Der Ordner ist nicht leer.`);
    if (code === 'existiert') throw new Error(`${opts.label}: Das gibt es schon.`);
    if (code === 'schluessel') throw new Error(`${opts.label}: Kein Zugriff. Die App bitte über starten.sh öffnen.`);
    const name = NAMES[code];
    throw explainFsError(name ? new DOMException(code, name) : new Error(code), opts.label);
  }

  async json<T>(what: string, query: Record<string, string>, label: string): Promise<T> {
    return (await (await this.call('GET', what, query, { label })).json()) as T;
  }
}

const join = (a: string, b: string) => (a ? `${a}/${b}` : b);

export class HelperDir implements Dir {
  constructor(
    private readonly h: Helper,
    readonly karte: string,
    readonly rel: string,
    readonly name: string,
  ) {}

  get path(): string {
    return join(this.karte, this.rel);
  }

  private q(name?: string, extra: Record<string, string> = {}) {
    return { karte: this.karte, pfad: name === undefined ? this.rel : join(this.rel, name), ...extra };
  }

  list(): Promise<DirEntry[]> {
    return this.h.json<DirEntry[]>('liste', this.q(), `Ordner ${this.name || 'SD-Karte'} lesen`);
  }

  async dir(name: string, opts: { create?: boolean } = {}): Promise<Dir> {
    if (opts.create) await this.h.call('POST', 'ordner', this.q(name), { label: `Ordner ${name}` });
    else {
      const e = (await this.list()).find((x) => x.name === name);
      if (!e || e.kind !== 'directory') throw explainFsError(new DOMException(name, 'NotFoundError'), `Ordner ${name}`);
    }
    return new HelperDir(this.h, this.karte, join(this.rel, name), name);
  }

  async exists(name: string): Promise<boolean> {
    const l = name.toLowerCase();
    return (await this.list()).some((x) => x.name.toLowerCase() === l);
  }

  async read(name: string): Promise<Uint8Array> {
    return new Uint8Array(await (await this.h.call('GET', 'datei', this.q(name), { label: name })).arrayBuffer());
  }

  async readRange(name: string, start: number, length: number): Promise<Uint8Array> {
    if (length <= 0) return new Uint8Array(0);
    return new Uint8Array(await (await this.h.call('GET', 'datei', this.q(name), { label: name, range: [start, start + length - 1] })).arrayBuffer());
  }

  async source(name: string): Promise<ByteSource> {
    const e = (await this.list()).find((x) => x.name === name && x.kind === 'file');
    if (!e) throw explainFsError(new DOMException(name, 'NotFoundError'), name);
    const size = e.size ?? 0;
    return { name, size, path: join(this.path, name), read: (start, length) => this.readRange(name, start, Math.max(0, Math.min(length, size - start))) };
  }

  async write(name: string, data: Uint8Array | Blob, opts: WriteOptions = {}): Promise<void> {
    const created = !(await this.exists(name));
    const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
    const label = `${name} schreiben`;
    try {
      let pos = 0;
      do {
        opts.signal?.throwIfAborted();
        const end = Math.min(blob.size, pos + CHUNK);
        await this.h.call('PUT', 'datei', this.q(name, { dazu: pos ? '1' : '0', fertig: end >= blob.size ? '1' : '0' }), { body: blob.slice(pos, end), signal: opts.signal, label });
        pos = end;
        opts.onProgress?.(pos);
      } while (pos < blob.size);
    } catch (e) {
      // A file that was not there before must not stay behind half written.
      if (created) await this.remove(name).catch(() => undefined);
      throw e;
    }
  }

  async remove(name: string, opts: { recursive?: boolean } = {}): Promise<void> {
    await this.h.call('DELETE', 'eintrag', this.q(name, opts.recursive ? { rekursiv: '1' } : {}), { label: `${name} löschen` });
  }

  async rename(from: string, to: string): Promise<void> {
    if (from === to) return;
    await this.h.call('POST', 'umbenennen', { karte: this.karte, von: join(this.rel, from), nach: join(this.rel, to) }, { label: `${from} umbenennen` });
  }

  async move(name: string, target: Dir, newName?: string): Promise<void> {
    if (!(target instanceof HelperDir) || target.karte !== this.karte) throw new Error(`${name} verschieben: Nur auf derselben SD-Karte.`);
    await this.h.call('POST', 'umbenennen', { karte: this.karte, von: join(this.rel, name), nach: join(target.rel, newName ?? name) }, { label: `${name} verschieben` });
  }
}

function infoOf(k: Karte): VolumeInfo {
  return { fsType: k.fs, totalBytes: k.gesamt, freeBytes: k.frei, removable: true, fileTimesFromCard: true, writable: k.schreibbar, readOnly: k.nurLesen };
}

/** The cards the server sees, looked for every two seconds. */
export class HelperVolumes implements VolumeWatcher {
  private readonly h: Helper;
  private volumes: Volume[] = [];
  private subs = new Set<(v: Volume[]) => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private ready: Promise<void>;

  constructor(key: string, base = '') {
    this.h = new Helper(key, base);
    this.ready = this.refresh();
  }

  settled(): Promise<void> {
    return this.ready;
  }

  subscribe(cb: (volumes: Volume[]) => void): () => void {
    this.subs.add(cb);
    cb(this.volumes);
    if (!this.timer) this.timer = setInterval(() => void this.refresh(), POLL_MS);
    return () => {
      this.subs.delete(cb);
      if (!this.subs.size && this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    };
  }

  private toVolume(k: Karte): Volume {
    return { id: `karte:${k.id}`, label: k.name, root: new HelperDir(this.h, k.id, '', k.name), info: infoOf(k), canEject: false };
  }

  async refresh(): Promise<void> {
    let list: Karte[];
    try {
      list = await this.h.json<Karte[]>('karten', {}, 'SD-Karten suchen');
    } catch {
      list = [];
    }
    const same = list.length === this.volumes.length && list.every((k, i) => this.volumes[i].id === `karte:${k.id}` && this.volumes[i].info.writable === k.schreibbar);
    if (same) {
      list.forEach((k, i) => (this.volumes[i].info = infoOf(k)));
      return;
    }
    this.volumes = list.map((k) => this.toVolume(k));
    for (const cb of this.subs) cb(this.volumes);
  }

  async pick(): Promise<Volume | null> {
    await this.refresh();
    if (!this.volumes.length) throw new Error('Keine SD-Karte gefunden. Steckt sie im Kartenleser?');
    return this.volumes[0];
  }

  async eject(): Promise<void> {
    await this.h.call('POST', 'sync', {}, { label: 'SD-Karte' });
    throw new Error('Auswerfen geht hier nicht. Alles ist geschrieben: die SD-Karte im Dateimanager auswerfen.');
  }

  async info(volume: Volume): Promise<VolumeInfo> {
    await this.refresh();
    return this.volumes.find((v) => v.id === volume.id)?.info ?? volume.info;
  }
}
