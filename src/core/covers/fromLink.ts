/**
 * A picture from a link (Frank 15.11.2026: covers the search does not know, e.g. an artist's own page): a
 * link straight to a picture is taken as it is; a link to a page gives the picture the page names for
 * sharing (og:image / twitter:image), the one shown when the link is posted. Only https, no service named.
 */

import { sniffImageType } from '../stickers/image';
import { MAX_PAGE_BYTES, MAX_PICTURE_BYTES, readLimited, TooLargeError, type Readable } from './limit';

/** `stream`: the caller reads the body itself, piece by piece (GTK app: it would load small answers at once). */
export type LinkFetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string>; stream?: boolean }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
  body?: Readable['body'];
}>;

export class LinkError extends Error {}

/** The full stop, comma or bracket behind a link in a sentence; a bracket opened in the link stays ("…/Bild_(2)"). */
function withoutTail(link: string): string {
  let t = link;
  for (;;) {
    const last = t[t.length - 1];
    const open = last === ')' ? '(' : last === ']' ? '[' : '';
    if (open ? t.split(last).length > t.split(open).length : /[.,;:!?…“”»*]/.test(last)) t = t.slice(0, -1);
    else return t;
  }
}

/** The first link in a text (a pasted line may carry more); "http://" and "www." are asked over https. */
export function linkIn(text: string): string | null {
  const m = /(?:https?:\/\/|\bwww\.)[^\s<>"']+/i.exec(text);
  if (!m) return null;
  try {
    return new URL(withoutTail(m[0]).replace(/^(?:https?:\/\/)?/i, 'https://')).href;
  } catch {
    return null;
  }
}

const NAMED: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
/** The characters behind "&amp;", "&#39;" and "&#x2F;" in an attribute. */
const decode = (s: string) =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|quot|apos|lt|gt));/gi, (all, dec?: string, hex?: string, name?: string) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** The sharing picture a page names: og:image (or og:image:secure_url), else twitter:image, made absolute. */
export function sharedPicture(html: string, page: string): string | null {
  const want = ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'];
  const found = new Map<string, string>();
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attr = (n: string) => new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
    const key = attr('property') ?? attr('name');
    const val = attr('content');
    if (!key || !val) continue;
    const k = (key[2] ?? key[3] ?? key[4] ?? '').toLowerCase();
    const v = decode(val[2] ?? val[3] ?? val[4] ?? '').trim();
    if (want.includes(k) && v && !found.has(k)) found.set(k, v);
  }
  for (const k of want) {
    const v = found.get(k);
    if (!v) continue;
    try {
      const u = new URL(v, page);
      // Nearly every page that still writes http:// answers over https as well; http itself is never asked.
      if (u.protocol === 'http:') u.protocol = 'https:';
      if (u.protocol === 'https:') return u.href;
    } catch {
      /* next */
    }
  }
  return null;
}

/** The picture behind a link: its bytes and type. Throws a LinkError with a sentence for the user. */
export async function pictureFromLink(link: string, fetchFn: LinkFetch, signal?: AbortSignal): Promise<{ data: Uint8Array; mimeType: string; from: string }> {
  const url = linkIn(link);
  if (!url) throw new LinkError('Das ist kein Link (https://…).');
  /** The answer: a picture by its first bytes (some servers send no type for it) or by its type (SVG), else the page's text. */
  const get = async (u: string): Promise<{ data: Uint8Array; mimeType: string } | string> => {
    const r = await fetchFn(u, { signal, stream: true, headers: { Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } });
    if (!r.ok) {
      void r.body?.getReader().cancel?.().catch(() => undefined);
      throw new LinkError(`Die Seite antwortet nicht (Fehler ${r.status}).`);
    }
    const type = (r.headers.get('content-type') ?? '').toLowerCase().split(';')[0].trim();
    const page = type.includes('html');
    let data: Uint8Array;
    try {
      data = await readLimited(r, page ? MAX_PAGE_BYTES : MAX_PICTURE_BYTES, page);
    } catch (e) {
      if (e instanceof TooLargeError) throw new LinkError(`Hinter dem Link liegen mehr als ${Math.round(MAX_PICTURE_BYTES / 1024 / 1024)} MB. Das ist zu groß für ein Cover.`);
      throw e;
    }
    const sniffed = sniffImageType(data);
    if (sniffed || type.startsWith('image/')) return { data, mimeType: sniffed ?? type };
    return new TextDecoder().decode(data.subarray(0, MAX_PAGE_BYTES));
  };
  const first = await get(url);
  if (typeof first !== 'string') return { ...first, from: url };
  const pic = sharedPicture(first, url);
  if (!pic) throw new LinkError('Auf dieser Seite ist kein Bild angegeben.');
  const second = await get(pic);
  if (typeof second === 'string') throw new LinkError('Hinter dem Link ist kein Bild.');
  return { ...second, from: pic };
}
