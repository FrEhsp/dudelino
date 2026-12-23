import type { ByteSource, Dir, DirEntry, Volume, VolumeInfo, VolumeWatcher, WriteOptions } from '../types';
import { explainFsError } from './fsa';

/**
 * The SD card through the small server of starten.sh
 * (scripts/bs/webpaket/karte.py), for browsers that cannot write to folders
 * themselves (Firefox, Safari). starten.sh opens the app with "?karte=<key>";
 * the server lets only requests with its key reach the card. The app then
 * works on the card directly, as in Chrome, and finds it by itself.
 */

const KEY = 'tonuino-karte';
const POLL_MS = 2000;
const CHUNK = 4 * 1024 * 1024;

/** The key that last worked. Kept for this address, so a new tab, a bookmark and a later start of starten.sh have it. */
function keptKey(): string | undefined {
  try {
    return localStorage.getItem(KEY) ?? undefined;
  } catch {
    return undefined;
  }
}

/** The key from the address (taken out of the address bar), or the kept one, or undefined. */
export function helperKey(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const u = new URL(window.location.href);
    const k = u.searchParams.get('karte');
    if (k !== null) {
      u.searchParams.delete('karte');
      history.replaceState(history.state, '', u.pathname + u.search + u.hash);
      if (/^[A-Za-z0-9_-]{16,}$/.test(k)) return k;
    }
  } catch {
    // An address that cannot be read has no key.
  }
  return keptKey();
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

/** The server did not let this page in: a wrong or no key. */
class NoAccessError extends Error {}
/** Nobody answers: starten.sh does not run any more. */
class NoServerError extends Error {}
export const NO_ACCESS = 'Kein Zugriff auf die SD-Karte. Dudelino über starten.sh öffnen.';
export const NO_SERVER = 'Das Startprogramm antwortet nicht. Läuft starten.sh noch?';

class Helper {
  private kept = false;

  constructor(
    private key: string,
    /** Where the server is; '' is the page's own (tests pass http://127.0.0.1:PORT). */
    readonly base = '',
  ) {}

  async call(method: string, what: string, query: Record<string, string>, opts: { body?: BodyInit; range?: [number, number]; signal?: AbortSignal; label: string }): Promise<Response> {
    const key = this.key;
    const headers: Record<string, string> = { 'X-Karte-Schluessel': key };
    if (opts.range) headers.Range = `bytes=${opts.range[0]}-${opts.range[1]}`;
    let r: Response;
    try {
      r = await fetch(`${this.base}/__karte/${what}?${new URLSearchParams(query)}`, { method, headers, body: opts.body, signal: opts.signal, cache: 'no-store' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') throw e;
      throw new NoServerError(`${opts.label}: ${NO_SERVER}`);
    }
    if (r.ok || r.status === 416) {
      if (!this.kept) {
        this.kept = true;
        try {
          localStorage.setItem(KEY, key);
        } catch {
          // Storage is off: the key lasts as long as this page.
        }
      }
      return r;
    }
    const code = ((await r.json().catch(() => ({}))) as { fehler?: string }).fehler ?? String(r.status);
    if (code === 'rechte') throw new Error(`${opts.label}: Keine Schreibrechte auf der SD-Karte.`);
    if (code === 'nicht-leer') throw new Error(`${opts.label}: Der Ordner ist nicht leer.`);
    if (code === 'existiert') throw new Error(`${opts.label}: Das gibt es schon.`);
    if (code === 'abgebrochen') throw new Error(`${opts.label}: Das Schreiben brach ab.`);
    if (code === 'belegt') throw new Error(`${opts.label}: Ein anderer Tab schreibt gerade daran.`);
    if (code === 'schluessel') {
      // An old address (history, bookmark) or an old tab: another tab may know the key by now.
      const other = keptKey();
      if (other && other !== key) {
        this.key = other;
        return this.call(method, what, query, opts);
      }
      throw new NoAccessError(`${opts.label}: ${NO_ACCESS}`);
    }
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
    const blob = data instanceof Blob ? data : new Blob([data as BlobPart]);
    const label = `${name} schreiben`;
    // The server keeps the old file until the new one is there in full, and removes what never gets done.
    const lauf = crypto.randomUUID();
    try {
      let pos = 0;
      do {
        opts.signal?.throwIfAborted();
        const end = Math.min(blob.size, pos + CHUNK);
        await this.h.call('PUT', 'datei', this.q(name, { lauf, dazu: pos ? '1' : '0', fertig: end >= blob.size ? '1' : '0' }), { body: blob.slice(pos, end), signal: opts.signal, label });
        pos = end;
        opts.onProgress?.(pos);
      } while (pos < blob.size);
    } catch (e) {
      await this.h.call('POST', 'verwerfen', this.q(name, { lauf }), { label }).catch(() => undefined);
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
  trouble?: 'server' | 'key';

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
    let list: Karte[] = [];
    let trouble: this['trouble'] = undefined;
    try {
      list = await this.h.json<Karte[]>('karten', {}, 'SD-Karten suchen');
    } catch (e) {
      trouble = e instanceof NoServerError ? 'server' : e instanceof NoAccessError ? 'key' : undefined;
    }
    const same = trouble === this.trouble && list.length === this.volumes.length && list.every((k, i) => this.volumes[i].id === `karte:${k.id}` && this.volumes[i].info.writable === k.schreibbar);
    if (same) {
      list.forEach((k, i) => (this.volumes[i].info = infoOf(k)));
      return;
    }
    this.trouble = trouble;
    this.volumes = list.map((k) => this.toVolume(k));
    for (const cb of this.subs) cb(this.volumes);
  }

  async pick(): Promise<Volume | null> {
    await this.refresh();
    if (this.trouble) throw new Error(this.trouble === 'key' ? NO_ACCESS : NO_SERVER);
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

/** A page of starten.sh in a browser that has no key: the Paket works, and the start page says how the card opens directly. */
export class NoKeyVolumes implements VolumeWatcher {
  trouble?: 'key';

  subscribe(cb: (volumes: Volume[]) => void): () => void {
    let on = true;
    cb([]);
    void new Helper('').json('karten', {}, '').catch((e) => {
      if (!on || !(e instanceof NoAccessError)) return;
      this.trouble = 'key';
      cb([]);
    });
    return () => void (on = false);
  }

  pick = async () => null;
  refresh = async () => undefined;
  eject = async () => undefined;
  info = async (volume: Volume) => volume.info;
}
