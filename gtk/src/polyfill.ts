// Web-Grundlagen, die GJS nicht mitbringt. Muss vor allem anderen geladen werden.
// @ts-nocheck
import GLib from 'gi://GLib';
import 'core-js/actual/url';
import 'core-js/actual/url-search-params';
import 'core-js/actual/structured-clone';
import 'core-js/actual/queue-microtask';
const g = globalThis as any;

class Ev { type: string; defaultPrevented = false; detail: any; target: any = null;
  constructor(type: string, init: any = {}) { this.type = type; this.detail = init.detail; }
  preventDefault() { this.defaultPrevented = true; } stopPropagation() {} stopImmediatePropagation() {} }
class ET { _l = new Map<string, Set<any>>();
  addEventListener(t, f, o?) { if (!f) return; if (!this._l.has(t)) this._l.set(t, new Set()); const w = o?.once ? Object.assign((e) => { this.removeEventListener(t, w); (f.handleEvent ? f.handleEvent(e) : f.call(this, e)); }, { _f: f }) : f; this._l.get(t).add(w); }
  removeEventListener(t, f) { const s = this._l.get(t); if (!s) return; for (const x of s) if (x === f || x._f === f) s.delete(x); }
  dispatchEvent(e) { e.target ??= this; for (const f of [...(this._l.get(e.type) ?? [])]) (f.handleEvent ? f.handleEvent(e) : f.call(this, e)); const on = this['on' + e.type]; if (typeof on === 'function') on.call(this, e); return !e.defaultPrevented; } }
g.Event ??= Ev; g.CustomEvent ??= Ev; g.EventTarget ??= ET;
class DOMEx extends Error { constructor(m = '', name = 'Error') { super(m); this.name = name; } get code() { return 0; } }
g.DOMException ??= DOMEx;
class Sig extends ET { aborted = false; reason: any; onabort = null;
  throwIfAborted() { if (this.aborted) throw this.reason; }
  static abort(r?) { const c = new Ctl(); c.abort(r); return c.signal; }
  static timeout(ms) { const c = new Ctl(); setTimeout(() => c.abort(new DOMEx('Zeit abgelaufen', 'TimeoutError')), ms); return c.signal; }
  static any(list) { const c = new Ctl(); for (const s of list) { if (s.aborted) { c.abort(s.reason); break; } s.addEventListener('abort', () => c.abort(s.reason), { once: true }); } return c.signal; } }
class Ctl { signal = new Sig(); abort(r?) { if (this.signal.aborted) return; this.signal.aborted = true; this.signal.reason = r ?? new DOMEx('Abgebrochen', 'AbortError'); this.signal.dispatchEvent(new Ev('abort')); } }
g.AbortController ??= Ctl; g.AbortSignal ??= Sig;
g.performance ??= { now: () => GLib.get_monotonic_time() / 1000, mark() {}, measure() {}, timeOrigin: Date.now() };
g.atob ??= (s: string) => { const b = GLib.base64_decode(s); let o = ''; for (const x of b) o += String.fromCharCode(x); return o; };
g.btoa ??= (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 255; return GLib.base64_encode(b); };
const hex2 = (h: string) => { const o = new Uint8Array(h.length / 2); for (let i = 0; i < o.length; i++) o[i] = parseInt(h.substr(i * 2, 2), 16); return o; };
g.crypto ??= {
  getRandomValues(a) { const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < b.length; i++) b[i] = GLib.random_int_range(0, 256); return a; },
  randomUUID() { return GLib.uuid_string_random(); },
  subtle: { async digest(alg, data) {
    const t = { 'SHA-1': GLib.ChecksumType.SHA1, 'SHA-256': GLib.ChecksumType.SHA256, 'SHA-512': GLib.ChecksumType.SHA512 }[typeof alg === 'string' ? alg : alg.name];
    const c = new GLib.Checksum(t); const u = data instanceof Uint8Array ? data : new Uint8Array(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength);
    c.update(u); return hex2(c.get_string()).buffer; } },
};

async function teileZuBytes(parts: any[]): Promise<Uint8Array> {
  const bs: Uint8Array[] = [];
  for (const p of parts) {
    if (p instanceof Uint8Array) bs.push(p);
    else if (p instanceof ArrayBuffer) bs.push(new Uint8Array(p));
    else if (ArrayBuffer.isView(p)) bs.push(new Uint8Array(p.buffer, p.byteOffset, p.byteLength));
    else if (p instanceof BlobP) bs.push(await p._bytes());
    else bs.push(new TextEncoder().encode(String(p)));
  }
  const n = bs.reduce((a, b) => a + b.length, 0); const o = new Uint8Array(n); let i = 0;
  for (const b of bs) { o.set(b, i); i += b.length; }
  return o;
}
class BlobP {
  // Speicher (Fehler-Audit F3): Die Bytes liegen nur einmal im Speicher. Vorher hielt ein Blob seine Teile und dazu
  // eine zusammengesetzte Kopie fest; bei 1 GB Titeln blieb so das Doppelte belegt, auch nach dem Übertragen.
  _parts: any[]; type: string; _size: number;
  constructor(parts: any[] = [], o: any = {}) { this._parts = parts; this.type = o.type ?? '';
    this._size = parts.reduce((a, p) => a + (p instanceof BlobP ? p.size : p.byteLength ?? new TextEncoder().encode(String(p)).length), 0); }
  get size() { return this._size; }
  async _bytes() {
    const p = this._parts;
    if (p.length === 1 && p[0] instanceof Uint8Array) return p[0];
    const o = await teileZuBytes(p);
    // Die Teile durch das Ganze ersetzen: so bleibt keine zweite Kopie hängen.
    this._parts = [o];
    return o;
  }
  async arrayBuffer() { const b = await this._bytes(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  async bytes() { return (await this._bytes()).slice(); }
  async text() { return new TextDecoder().decode(await this._bytes()); }
  slice(a = 0, e = this.size, type = '') { const self = this; const b = new BlobP([], { type }); const s = a < 0 ? Math.max(0, this.size + a) : Math.min(a, this.size); const en = e < 0 ? Math.max(0, this.size + e) : Math.min(e, this.size);
    b._size = Math.max(0, en - s); b._bytes = async () => (await self._bytes()).subarray(s, en); return b; }
  stream() {
    // In Stücken von 1 MB statt alles auf einmal: wer liest, hält nicht noch eine Kopie.
    const self = this; let at = 0; const STUECK = 1 << 20;
    return { getReader: () => ({ read: async () => { const b = await self._bytes(); if (at >= b.length) return { done: true }; const v = b.subarray(at, at + STUECK); at += v.length; return { done: false, value: v }; }, releaseLock() {}, cancel: async () => {} }) };
  }
}
class FileP extends BlobP { name: string; lastModified: number; constructor(parts, name, o: any = {}) { super(parts, o); this.name = name; this.lastModified = o.lastModified ?? Date.now(); } }
g.Blob ??= BlobP; g.File ??= FileP;

/**
 * ReadableStream, so weit der Kern ihn braucht (Audit R1 Eltern 1): `rangedFetch` setzt einen Download aus Teilen
 * zu einem Strom zusammen. GJS hat keinen; ohne ihn brach jeder Download von OHRKA mit „ließ sich nicht laden“ ab.
 * Gezogen wird nur auf Anfrage (`read` ruft `pull`), so liegt nie mehr als ein Teil im Speicher.
 */
class StromP {
  _src: any; _q: any[] = []; _zu = false; _fehler: any = null; _hatFehler = false; _zieht: Promise<void> | null = null; _wecker: (() => void) | null = null; _start: Promise<void>; locked = false;
  constructor(src: any = {}) {
    this._src = src;
    const ich = this;
    const ctrl = {
      enqueue(v) { if (ich._zu || ich._hatFehler) throw new TypeError('Strom ist zu'); ich._q.push(v); ich._weck(); },
      close() { ich._zu = true; ich._weck(); },
      error(e) { ich._hatFehler = true; ich._fehler = e; ich._q = []; ich._weck(); },
      get desiredSize() { return ich._q.length ? 0 : 1; },
    };
    this._ctrl = ctrl;
    this._start = Promise.resolve().then(() => src.start?.(ctrl)).catch((e) => ctrl.error(e));
  }
  _ctrl: any;
  _weck() { const w = this._wecker; this._wecker = null; w?.(); }
  async _read() {
    await this._start;
    for (;;) {
      if (this._q.length) return { done: false, value: this._q.shift() };
      if (this._hatFehler) throw this._fehler;
      if (this._zu) return { done: true, value: undefined };
      if (this._src.pull) {
        this._zieht ??= Promise.resolve().then(() => this._src.pull(this._ctrl)).catch((e) => this._ctrl.error(e)).finally(() => { this._zieht = null; });
        const vorher = this._q.length;
        await this._zieht;
        // pull hat nichts geliefert und nichts beendet: kurz der Hauptschleife Luft lassen, dann noch einmal ziehen.
        if (this._q.length === vorher && !this._zu && !this._hatFehler) await new Promise<void>((ok) => { this._wecker = ok; setTimeout(ok, 0); });
      } else {
        await new Promise<void>((ok) => { this._wecker = ok; });
      }
    }
  }
  async cancel(grund?) {
    if (this._zu || this._hatFehler) return;
    this._zu = true; this._q = []; this._weck();
    await this._src.cancel?.(grund);
  }
  getReader() {
    if (this.locked) throw new TypeError('Strom wird schon gelesen');
    this.locked = true;
    const ich = this;
    return { read: () => ich._read(), releaseLock() { ich.locked = false; }, cancel: (g) => ich.cancel(g), closed: Promise.resolve() };
  }
  async *[Symbol.asyncIterator]() { const r = this.getReader(); try { for (;;) { const { done, value } = await r.read(); if (done) return; yield value; } } finally { r.releaseLock(); } }
}
g.ReadableStream ??= StromP;

g.__blobBytes = (b) => b._bytes();
// Objekt-Adressen für Blobs (die App zeigt Cover so an; hier holt sie GTK über __blobAus zurück).
const blobs = new Map<string, any>();
let blobNr = 0;
g.URL.createObjectURL = (b) => { const u = `blob:tonuino/${++blobNr}`; blobs.set(u, b); return u; };
g.URL.revokeObjectURL = (u) => { blobs.delete(u); };
g.__blobAus = (u) => blobs.get(u);

// GJS' TextDecoder kann kein { stream: true } (wirft). Das Logbuch der Box braucht es: hier selbst, für UTF-8.
// (Die Klasse selbst ist nicht ersetzbar, darum ihre Methode.)
{
  const proto = g.TextDecoder.prototype;
  const alt = proto.decode;
  let kann = true;
  try { new g.TextDecoder().decode(new Uint8Array([65]), { stream: true }); } catch { kann = false; }
  if (!kann) {
    const rest = new WeakMap();
    proto.decode = function (input, opts) {
      const neu = input ? (input instanceof Uint8Array ? input : ArrayBuffer.isView(input) ? new Uint8Array(input.buffer, input.byteOffset, input.byteLength) : new Uint8Array(input)) : new Uint8Array(0);
      const r = rest.get(this);
      let b = neu;
      if (r?.length) { b = new Uint8Array(r.length + neu.length); b.set(r); b.set(neu, r.length); }
      if (!opts?.stream) { rest.delete(this); return alt.call(this, b); }
      // Am Ende ein angefangenes Zeichen? Das bleibt für das nächste Stück.
      let ende = b.length, i = b.length - 1, n = 0;
      while (i >= 0 && n < 3 && (b[i] & 0xc0) === 0x80) { i--; n++; }
      if (i >= 0) { const c = b[i], braucht = c >= 0xf0 ? 4 : c >= 0xe0 ? 3 : c >= 0xc0 ? 2 : 1; if (braucht > 1 && b.length - i < braucht) ende = i; }
      rest.set(this, b.slice(ende));
      return alt.call(this, b.subarray(0, ende));
    };
  }
}
