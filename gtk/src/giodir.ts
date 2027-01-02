// Dir/ByteSource aus src/platform/types.ts, gebaut auf Gio (GJS).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import type { Dir, DirEntry, ByteSource, WriteOptions } from '../../src/platform/types';

Gio._promisify(Gio.File.prototype, 'enumerate_children_async', 'enumerate_children_finish');
Gio._promisify(Gio.FileEnumerator.prototype, 'next_files_async', 'next_files_finish');
Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');
Gio._promisify(Gio.File.prototype, 'delete_async', 'delete_finish');
Gio._promisify(Gio.File.prototype, 'query_info_async', 'query_info_finish');

const ATTR = 'standard::name,standard::type,standard::size,time::modified,access::can-write';

async function bytesOf(data: Uint8Array | Blob): Promise<Uint8Array> {
  return data instanceof Uint8Array ? data : new Uint8Array(await (data as any).arrayBuffer());
}

/** Kein Platz mehr: mit dem Kennwort, an dem der Kern es erkennt (core/tonuino/cardtest.ts, isCardFull). */
const voll = (e: unknown) => ((e as any)?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NO_SPACE) ? Object.assign(new Error('Der Speicher ist voll.', { cause: e }), { code: 'no-space' }) : e);

export class GioDir implements Dir {
  constructor(public file: Gio.File) {}
  get name() { return this.file.get_basename(); }
  get path() { return this.file.get_path(); }
  async list(): Promise<DirEntry[]> {
    // Synchron: GJS blockt sonst ab und zu den Rückruf eines offenen Gio-Aufrufs (im GC), und das await hängt für immer.
    const en = this.file.enumerate_children(ATTR, Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, null);
    const out: DirEntry[] = [];
    for (;;) {
      const i = en.next_file(null);
      if (!i) break;
      {
        const dir = i.get_file_type() === Gio.FileType.DIRECTORY;
        out.push({ name: i.get_name(), kind: dir ? 'directory' : 'file', size: dir ? undefined : i.get_size(),
          modified: i.get_modification_date_time()?.to_unix() * 1000, readOnly: !i.get_attribute_boolean('access::can-write') });
      }
    }
    en.close(null);
    return out;
  }
  async dir(name: string, opts?: { create?: boolean }) {
    const f = this.file.get_child(name);
    if (!f.query_exists(null)) {
      if (!opts?.create) throw Object.assign(new Error(`Ordner fehlt: ${name}`), { name: 'NotFoundError' });
      f.make_directory(null);
    }
    return new GioDir(f);
  }
  async exists(name: string) { return this.file.get_child(name).query_exists(null); }
  async read(name: string) {
    const f = this.file.get_child(name);
    if (!f.query_exists(null)) throw Object.assign(new Error(`Datei fehlt: ${name}`), { name: 'NotFoundError' });
    const [, b] = f.load_contents(null); return b;
  }
  async readRange(name: string, start: number, length: number) { return (await this.source(name)).read(start, length); }
  async source(name: string): Promise<ByteSource> {
    const f = this.file.get_child(name);
    const size = f.query_info('standard::size', 0, null).get_size();
    return { name, size, path: f.get_path(), read: async (start, length) => {
      const s = f.read(null); s.seek(start, GLib.SeekType.SET, null);
      const b = s.read_bytes(Math.min(length, Math.max(0, size - start)), null); s.close(null);
      return new Uint8Array(b.toArray());
    } };
  }
  async write(name: string, data: Uint8Array | Blob, opts?: WriteOptions) {
    const b = await bytesOf(data);
    const f = this.file.get_child(name);
    const neu = !f.query_exists(null);
    let s: Gio.FileOutputStream;
    try { s = f.replace(null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null); } catch (e) { throw voll(e); }
    // Mit GLib.Bytes bliebe jedes Stück bis zum nächsten GC liegen.
    const step = 1 << 20;
    try {
      for (let o = 0; o < b.length; o += step) { if (opts?.signal?.aborted) throw new Error('abgebrochen'); s.write_all(b.subarray(o, o + step), null); opts?.onProgress?.(Math.min(b.length, o + step)); }
      s.flush(null); s.close(null);
    } catch (e) {
      // Abbruch oder Platz voll: Strom mit abgebrochenem Cancellable schließen, dann verwirft GIO die halbe Datei
      // und die alte bleibt. Ohne das schob das Aufräumen von GJS sie später über die gute.
      const weg = new Gio.Cancellable(); weg.cancel();
      try { s.close(weg); } catch { /* erwartet: abgebrochen */ }
      // Eine neue Datei schreibt GIO direkt (ohne Zwischendatei): die halbe wieder weg.
      if (neu) try { f.delete(null); } catch { /* schon weg */ }
      throw voll(e);
    }
  }
  async remove(name: string, opts?: { recursive?: boolean }) {
    const rm = (f: Gio.File) => {
      if (opts?.recursive && f.query_file_type(0, null) === Gio.FileType.DIRECTORY) {
        const en = f.enumerate_children('standard::name', 0, null); let i;
        while ((i = en.next_file(null))) rm(f.get_child(i.get_name()));
      }
      f.delete(null);
    };
    rm(this.file.get_child(name));
  }
  async rename(from: string, to: string) { this.file.get_child(from).set_display_name(to, null); }
  async move(name: string, target: Dir, newName?: string) {
    this.file.get_child(name).move((target as GioDir).file.get_child(newName ?? name), Gio.FileCopyFlags.NONE, null, null);
  }
}
