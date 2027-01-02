import type { ByteSource } from '../../platform/types';

const BLOCK = 64 * 1024;
const MAX_BLOCKS = 8;

const wrapped = new WeakSet<ByteSource>();

/**
 * The same file for several readers that look at it one after the other (sniffing the format, reading the tags,
 * measuring the playing time): they all ask for a few bytes at its start and end, about ten times per file, and on
 * an SD card or through the desktop app every ask is a round trip. Short reads are answered from blocks of 64 KB
 * read once; long ones go straight to the file. Only for the moment of looking: it keeps what it read, so take a
 * new one after the file may have changed.
 */
export function fewReads(source: ByteSource): ByteSource {
  if (wrapped.has(source)) return source;
  const blocks = new Map<number, Promise<Uint8Array>>();
  const block = (i: number): Promise<Uint8Array> => {
    let p = blocks.get(i);
    if (!p) {
      p = source.read(i * BLOCK, Math.min(BLOCK, source.size - i * BLOCK));
      blocks.set(i, p);
      // A failed read is asked for again, like without this.
      p.catch(() => blocks.delete(i));
      if (blocks.size > MAX_BLOCKS) blocks.delete(blocks.keys().next().value!);
    }
    return p;
  };
  const read = async (start: number, length: number): Promise<Uint8Array> => {
    const end = Math.min(source.size, start + length);
    if (start < 0 || end <= start || end - start > BLOCK) return source.read(start, length);
    const first = Math.floor(start / BLOCK);
    const last = Math.floor((end - 1) / BLOCK);
    const a = await block(first);
    const at = start - first * BLOCK;
    if (first === last) return a.slice(at, at + end - start);
    // Over an edge: two blocks. A first one shorter than it should be is a file cut off meanwhile: nothing after it.
    if (a.length < BLOCK) return a.slice(at);
    const b = await block(last);
    const out = new Uint8Array(end - start);
    out.set(a.subarray(at));
    const rest = b.subarray(0, end - last * BLOCK);
    out.set(rest, BLOCK - at);
    return out.subarray(0, BLOCK - at + rest.length);
  };
  // Everything else (path, blob, crc32) stays the file's own.
  const few = new Proxy(source, {
    get: (t, key) => {
      if (key === 'read') return read;
      const v: unknown = Reflect.get(t, key, t);
      return typeof v === 'function' ? v.bind(t) : v;
    },
  });
  wrapped.add(few);
  return few;
}
