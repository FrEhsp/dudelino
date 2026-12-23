// fetch() für GJS mit libsoup 3 (die App ruft damit Cover, Entdecken und Firmware ab).
import Soup from 'gi://Soup?version=3.0';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const sitzung = new Soup.Session({ user_agent: 'TonUINO-Studio-GTK', timeout: 60 });

class Kopf {
  _m = new Map<string, string>();
  constructor(init?: any) {
    if (!init) return;
    const paare = init instanceof Kopf ? [...init._m] : Array.isArray(init) ? init : Object.entries(init);
    for (const [k, v] of paare) this._m.set(String(k).toLowerCase(), String(v));
  }
  get(k: string) { return this._m.get(k.toLowerCase()) ?? null; }
  has(k: string) { return this._m.has(k.toLowerCase()); }
  set(k: string, v: string) { this._m.set(k.toLowerCase(), String(v)); }
  append(k: string, v: string) { const a = this.get(k); this.set(k, a ? `${a}, ${v}` : v); }
  delete(k: string) { this._m.delete(k.toLowerCase()); }
  forEach(f) { for (const [k, v] of this._m) f(v, k, this); }
  entries() { return this._m.entries(); }
  keys() { return this._m.keys(); }
  [Symbol.iterator]() { return this._m.entries(); }
}

const STUECK = 256 * 1024;

/**
 * Offene Antwort-Ströme bleiben hier fest, bis sie gelesen und zu sind. Räumte die Speicherbereinigung einen
 * ungelesenen Strom von libsoup ab, liefen dabei Rückrufe mitten in der Bereinigung, die GJS verwirft (Frank 14.11.:
 * Hänger beim Einlesen und Übertragen, „Attempting to run a JS callback during garbage collection“).
 * Wer eine Antwort nie liest, dessen Strom schließt nach 2 Minuten ein Zeitgeber, nicht die Bereinigung.
 */
const offeneStroeme = new Map<any, { seit: number; halten: any[] }>();
GLib.timeout_add_seconds(GLib.PRIORITY_LOW, 30, () => {
  const jetzt = Date.now();
  for (const [st, o] of offeneStroeme) if (jetzt - o.seit > 120000) { offeneStroeme.delete(st); st.close_async(GLib.PRIORITY_LOW, null, (x, r) => { try { x.close_finish(r); } catch { /* schon zu */ } }); }
  return GLib.SOURCE_CONTINUE;
});
/**
 * Mehr als das wird nie ganz in den Speicher gelesen, wenn der Dienst die Größe nicht nennt oder Text kommen soll
 * (Listen und Suchergebnisse haben höchstens einige MB). Downloads laufen als Strom und haben diese Grenze nicht.
 */
const GANZ_MAX = 64 * 1024 * 1024;
/** Bis zu dieser Größe wird eine Antwort gleich ganz gelesen und der Strom geschlossen. */
const GLEICH_LESEN = 2 * 1024 * 1024;

/**
 * Antwort wie Response. Aus dem Netz kommt der Inhalt als Strom (Audit 0.4.5, T20): `body.getReader()` liefert ihn
 * in Stücken, so sehen Downloads ihren Fortschritt und liegen nicht zweimal ganz im Speicher.
 */
class Antwort {
  status: number; statusText: string; headers: Kopf; url: string; _max = Infinity; _b: Uint8Array | null; _strom: any = null; _abbruch: any = null; _quelle: any = null; _leser: any = null; bodyUsed = false; type = 'basic'; redirected = false;
  constructor(body?: any, init: any = {}) {
    this.status = init.status ?? 200; this.statusText = init.statusText ?? ''; this.headers = new Kopf(init.headers); this.url = init.url ?? '';
    if (init.strom) { this._max = init.maxBytes ?? Infinity; this._strom = init.strom; this._abbruch = init.abbruch; this._b = null; return; }
    // Ein Strom als Inhalt (ReadableStream aus dem Kern, z. B. rangedFetch): Stück für Stück weiterreichen.
    if (body && typeof body.getReader === 'function') { this._quelle = body; this._b = null; return; }
    this._b = body == null ? new Uint8Array() : body instanceof Uint8Array ? body : typeof body === 'string' ? new TextEncoder().encode(body) : new Uint8Array(body);
  }
  get ok() { return this.status >= 200 && this.status < 300; }
  /** Ein Stück aus dem Strom; null am Ende. */
  _stueck(): Promise<Uint8Array | null> {
    if (this._quelle) {
      this._leser ??= this._quelle.getReader();
      return this._leser.read().then((r) => (r.done ? ((this._quelle = null), null) : r.value instanceof Uint8Array ? r.value : new Uint8Array(r.value)));
    }
    const st = this._strom;
    if (!st) return Promise.resolve(null);
    const halt = offeneStroeme.get(st); if (halt) halt.seit = Date.now();
    return new Promise((ok, nein) => st.read_bytes_async(STUECK, GLib.PRIORITY_DEFAULT, this._abbruch, (_s, r) => {
      try {
        const b = st.read_bytes_finish(r);
        if (!b || b.get_size() === 0) { this._zu(); ok(null); return; }
        ok(b.toArray());
      } catch (e) { this._zu(); nein(this._abbruch?.is_cancelled() ? new DOMException('Abgebrochen', 'AbortError') : new TypeError(`Netzwerkfehler: ${e.message}`)); }
    }));
  }
  _zu() { const st = this._strom; this._strom = null; if (st) offeneStroeme.delete(st); try { st?.close(null); } catch { /* schon zu */ } }
  get body() {
    if (this._quelle && !this._leser) return this._quelle;
    if (this._b) { const b = this._b; let fertig = false; return { getReader: () => ({ read: async () => (fertig ? { done: true } : ((fertig = true), { done: false, value: b })), releaseLock() {}, cancel: async () => {} }), cancel: async () => {} }; }
    const ich = this;
    const abbrechen = async () => { ich._abbruch?.cancel(); ich._zu(); const q = ich._quelle; ich._quelle = null; await (ich._leser ?? q)?.cancel?.(); };
    return { getReader: () => ({ read: async () => { ich.bodyUsed = true; const v = await ich._stueck(); return v ? { done: false, value: v } : { done: true }; }, releaseLock() {}, cancel: abbrechen }), cancel: abbrechen };
  }
  /** Den ganzen Inhalt; ist er größer als `max`, bricht das Lesen ab. */
  async _alles(max = Infinity): Promise<Uint8Array> {
    if (this._b) return this._b;
    max = Math.min(max, this._max);
    const zuGross = () => { this._abbruch?.cancel(); this._zu(); return new TypeError(`Die Antwort ist größer als ${Math.round(max / 1024 / 1024)} MB.`); };
    if (Number(this.headers.get('content-length') ?? 0) > max) throw zuGross();
    const teile: Uint8Array[] = [];
    let n = 0;
    for (let t = await this._stueck(); t; t = await this._stueck()) { teile.push(t); n += t.length; if (n > max) throw zuGross(); }
    const b = new Uint8Array(n);
    let o = 0;
    for (const t of teile) { b.set(t, o); o += t.length; }
    this._b = b; this.bodyUsed = true;
    return b;
  }
  async arrayBuffer() { const b = await this._alles(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  async bytes() { return this._alles(); }
  async text() { return new TextDecoder().decode(await this._alles(GANZ_MAX)); }
  async json() { return JSON.parse(await this.text()); }
  async blob() { return new Blob([await this._alles() as BlobPart], { type: this.headers.get('content-type') ?? '' }); }
  clone() {
    if (!this._b) throw new TypeError('Antwort wird noch gelesen');
    return new Antwort(this._b, { status: this.status, statusText: this.statusText, headers: this.headers, url: this.url });
  }
}

export async function holen(url: string | URL, init: any = {}): Promise<Antwort> {
  const u = String(url);
  // data:- und blob:-Adressen (Logo, Cover aus dem Speicher) gibt es ohne Netz.
  if (u.startsWith('data:')) {
    const i = u.indexOf(','), kopf = u.slice(5, i), roh = u.slice(i + 1);
    const b = kopf.endsWith(';base64') ? GLib.base64_decode(roh) : new TextEncoder().encode(decodeURIComponent(roh));
    return new Antwort(b, { headers: { 'content-type': kopf.replace(/;base64$/, '') || 'text/plain' }, url: u });
  }
  if (u.startsWith('blob:')) {
    const blob = (globalThis as any).__blobAus?.(u);
    if (!blob) throw new TypeError('Blob fehlt: ' + u);
    return new Antwort(new Uint8Array(await blob.arrayBuffer()), { headers: { 'content-type': blob.type || '' }, url: u });
  }
  // Adressen ohne Schema: Dateien, die neben der App liegen (Firmware-Baukasten). .gz kommt entpackt.
  if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) {
    const pfad = GLib.build_filenamev([GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]), u.replace(/^\.\//, '').split('?')[0]]);
    let roh;
    try { [, roh] = GLib.file_get_contents(pfad); } catch { return new Antwort('', { status: 404, url: u }); }
    if (roh[0] === 0x1f && roh[1] === 0x8b) {
      const conv = new Gio.ZlibDecompressor({ format: Gio.ZlibCompressorFormat.GZIP });
      const strom = new Gio.ConverterInputStream({ base_stream: Gio.MemoryInputStream.new_from_bytes(new GLib.Bytes(roh)), converter: conv });
      const aus = Gio.MemoryOutputStream.new_resizable();
      aus.splice(strom, Gio.OutputStreamSpliceFlags.CLOSE_SOURCE | Gio.OutputStreamSpliceFlags.CLOSE_TARGET, null);
      roh = aus.steal_as_bytes().toArray();
    }
    return new Antwort(roh, { url: u });
  }
  const msg = Soup.Message.new(init.method ?? 'GET', u);
  if (!msg) throw new TypeError(`Ungültige Adresse: ${u}`);
  const k = new Kopf(init.headers);
  for (const [n, v] of k) msg.get_request_headers().replace(n, v);
  if (init.body != null) {
    const b = typeof init.body === 'string' ? new TextEncoder().encode(init.body) : init.body instanceof Uint8Array ? init.body : init.body instanceof ArrayBuffer ? new Uint8Array(init.body) : await (init.body as any).bytes?.() ?? new TextEncoder().encode(String(init.body));
    msg.set_request_body_from_bytes(k.get('content-type'), new GLib.Bytes(b));
  }
  const abbruch = new Gio.Cancellable();
  init.signal?.addEventListener?.('abort', () => abbruch.cancel());
  if (init.signal?.aborted) throw init.signal.reason ?? new DOMException('Abgebrochen', 'AbortError');
  const strom = await new Promise<any>((ok, nein) => sitzung.send_async(msg, GLib.PRIORITY_DEFAULT, abbruch, (_s, r) => {
    try { ok(sitzung.send_finish(r)); } catch (e) { nein(abbruch.is_cancelled() ? (init.signal?.reason ?? new DOMException('Abgebrochen', 'AbortError')) : new TypeError(`Netzwerkfehler: ${e.message}`)); }
  }));
  offeneStroeme.set(strom, { seit: Date.now(), halten: [msg, abbruch, sitzung] });
  const kopf = new Kopf();
  msg.get_response_headers().foreach((n, v) => kopf.append(n, v));
  // status_code statt get_status(): 429 („zu viele Anfragen“) fehlt in der Aufzählung von libsoup, GJS wirft dort einen Fehler.
  const antwort = new Antwort(null, { status: msg.status_code, statusText: msg.get_reason_phrase() ?? '', headers: kopf, url: msg.get_uri().to_string(), strom, abbruch, maxBytes: init.maxBytes });
  // Kleine Antworten (Listen, Suchergebnisse, Cover) gleich ganz lesen: dann bleibt kein Strom offen liegen.
  const laenge = msg.get_response_headers().get_content_length();
  const klein = laenge > 0 ? laenge <= GLEICH_LESEN : !/audio|video|octet-stream|zip/i.test(kopf.get('content-type') ?? '');
  if (klein && !init.stream) { try { await antwort._alles(GANZ_MAX); antwort.bodyUsed = false; } catch (e) { antwort._zu(); throw e; } }
  return antwort;
}

/**
 * Request wie im Browser, so weit der Kern ihn braucht: `plainHttp` (WLAN an die ESP32-Box) baut damit Methode,
 * Kopfzeilen und Inhalt. GJS hat keinen; ohne ihn endete jede Anfrage an die Box mit „Die Adresse ist ungültig“.
 */
class Anfrage {
  url: string; method: string; headers: Kopf; signal: any; _b: Uint8Array | null = null; _blob: any = null;
  constructor(input: any, init: any = {}) {
    this.url = String(input?.url ?? input);
    this.method = String(init.method ?? input?.method ?? 'GET').toUpperCase();
    this.headers = new Kopf(init.headers ?? input?.headers);
    this.signal = init.signal ?? input?.signal ?? null;
    const b = init.body ?? input?._b ?? null;
    if (b != null && (this.method === 'GET' || this.method === 'HEAD')) throw new TypeError('GET und HEAD ohne Inhalt');
    if (b == null) this._b = new Uint8Array();
    else if (typeof b === 'string') { this._b = new TextEncoder().encode(b); if (!this.headers.has('content-type')) this.headers.set('content-type', 'text/plain;charset=UTF-8'); }
    else if (b instanceof Uint8Array) this._b = b;
    else if (b instanceof ArrayBuffer) this._b = new Uint8Array(b);
    else if (ArrayBuffer.isView(b)) this._b = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    else if (typeof URLSearchParams !== 'undefined' && b instanceof URLSearchParams) { this._b = new TextEncoder().encode(b.toString()); if (!this.headers.has('content-type')) this.headers.set('content-type', 'application/x-www-form-urlencoded;charset=UTF-8'); }
    else if (typeof b.arrayBuffer === 'function') { this._blob = b; if (b.type && !this.headers.has('content-type')) this.headers.set('content-type', b.type); }
    else this._b = new TextEncoder().encode(String(b));
  }
  async _alles(): Promise<Uint8Array> { return this._blob ? new Uint8Array(await this._blob.arrayBuffer()) : (this._b as Uint8Array); }
  async arrayBuffer() { const b = await this._alles(); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
  async bytes() { return this._alles(); }
  async text() { return new TextDecoder().decode(await this._alles()); }
}

const g = globalThis as any;
g.fetch ??= holen;
g.Response ??= Antwort;
g.Headers ??= Kopf;
g.Request ??= Anfrage;
