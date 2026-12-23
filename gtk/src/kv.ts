// Ersatz für platform/web/idb.ts: GJS hat kein IndexedDB. Jeder Eintrag ist eine Datei im Datenordner
// (Logo, eigene Bilder, Wortkarten, gemerkte Boxen, Cover-Zwischenspeicher). Blobs und Bytes bleiben Blobs und Bytes.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';

const ORDNER = GLib.build_filenamev([GLib.get_user_data_dir(), 'tonuino-studio-gtk', 'kv']);
const pfad = (key: string) => GLib.build_filenamev([ORDNER, encodeURIComponent(key).replace(/^\./, '%2E')]);
const b64 = (u8: Uint8Array) => GLib.base64_encode(u8);
const ausB64 = (s: string) => GLib.base64_decode(s);

async function packen(v: any): Promise<any> {
  if (v instanceof Blob) return { __blob: b64(new Uint8Array(await v.arrayBuffer())), type: v.type, ...((v as File).name ? { name: (v as File).name } : {}) };
  if (v instanceof Uint8Array) return { __u8: b64(v) };
  if (v instanceof ArrayBuffer) return { __ab: b64(new Uint8Array(v)) };
  if (ArrayBuffer.isView(v)) return { __u8: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) };
  if (v instanceof Map) return { __map: await packen([...v.entries()]) };
  if (v instanceof Date) return { __date: v.getTime() };
  if (Array.isArray(v)) return Promise.all(v.map(packen));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) if (x !== undefined) o[k] = await packen(x); return o; }
  return v;
}
function auspacken(v: any): any {
  if (Array.isArray(v)) return v.map(auspacken);
  if (v && typeof v === 'object') {
    if ('__blob' in v) { const bytes = ausB64(v.__blob); return v.name && typeof File !== 'undefined' ? new File([bytes as BlobPart], v.name, { type: v.type }) : new Blob([bytes as BlobPart], { type: v.type }); }
    if ('__u8' in v) return ausB64(v.__u8);
    if ('__ab' in v) { const u = ausB64(v.__ab); return u.buffer.slice(u.byteOffset, u.byteOffset + u.byteLength); }
    if ('__map' in v) return new Map(auspacken(v.__map));
    if ('__date' in v) return new Date(v.__date);
    const o = {}; for (const [k, x] of Object.entries(v)) o[k] = auspacken(x); return o;
  }
  return v;
}
function lesen(key: string) {
  const [ok, b] = GLib.file_get_contents(pfad(key));
  return ok ? auspacken(JSON.parse(new TextDecoder().decode(b))) : undefined;
}

export const kv = {
  async get(key: string) {
    try { return lesen(key); } catch { return undefined; }
  },
  async set(key: string, value: unknown) {
    const text = JSON.stringify(await packen(value));
    GLib.mkdir_with_parents(ORDNER, 0o700);
    // Erst in eine Nebendatei, dann umbenennen: ein Absturz lässt nie eine halbe Datei zurück.
    const p = pfad(key), tmp = p + '.neu';
    GLib.file_set_contents(tmp, new TextEncoder().encode(text));
    Gio.File.new_for_path(tmp).move(Gio.File.new_for_path(p), Gio.FileCopyFlags.OVERWRITE, null, null);
  },
  async setMany(entries: readonly (readonly [string, unknown])[]) {
    for (const [k, v] of entries) await kv.set(k, v);
  },
  async delete(key: string) {
    try { Gio.File.new_for_path(pfad(key)).delete(null); } catch { /* war nicht da */ }
  },
  async keys(prefix = '') {
    try {
      const e = Gio.File.new_for_path(ORDNER).enumerate_children('standard::name', Gio.FileQueryInfoFlags.NONE, null);
      const out = [];
      let i;
      while ((i = e.next_file(null))) { const n = i.get_name(); if (n.endsWith('.neu')) continue; const k = decodeURIComponent(n); if (k.startsWith(prefix)) out.push(k); }
      return out;
    } catch { return []; }
  },
};
