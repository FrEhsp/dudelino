/**
 * Reading an answer from the net only up to a size: a page or file of
 * hundreds of megabytes behind a pasted link must not fill the memory
 * (Prüfbericht netz, N8).
 */

/** A web page is read this far; the names of its pictures stand at the top. */
export const MAX_PAGE_BYTES = 2 * 1024 * 1024;
/** No cover is larger than this (a photo of 48 megapixels has about 15 MB). */
export const MAX_PICTURE_BYTES = 30 * 1024 * 1024;

export class TooLargeError extends Error {
  constructor(readonly max: number) {
    super(`larger than ${max} bytes`);
    this.name = 'TooLargeError';
  }
}

/** The parts of a Response read here; without `body` the whole answer is read at once. */
export interface Readable {
  headers?: { get(name: string): string | null };
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel?(): Promise<unknown> } } | null;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/**
 * The bytes of an answer, at most `max`: longer ones reject with a
 * TooLargeError, or with `cut` end there. The rest is never loaded.
 */
export async function readLimited(res: Readable, max: number, cut = false): Promise<Uint8Array> {
  const reader = res.body?.getReader?.();
  if (!cut && Number(res.headers?.get('content-length') ?? 0) > max) {
    await reader?.cancel?.().catch(() => undefined);
    throw new TooLargeError(max);
  }
  if (!reader) {
    const all = new Uint8Array(await res.arrayBuffer());
    if (all.length <= max) return all;
    if (cut) return all.slice(0, max);
    throw new TooLargeError(max);
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    parts.push(value);
    size += value.length;
    if (size > max) {
      await reader.cancel?.().catch(() => undefined);
      if (!cut) throw new TooLargeError(max);
      break;
    }
  }
  const out = new Uint8Array(Math.min(size, max));
  let at = 0;
  for (const p of parts) {
    out.set(at + p.length > out.length ? p.subarray(0, out.length - at) : p, at);
    at += p.length;
  }
  return out;
}
