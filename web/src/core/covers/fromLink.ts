/**
 * A picture from a link (Frank 15.11.2026: covers the search does not know, e.g. an artist's own page): a
 * link straight to a picture is taken as it is; a link to a page gives the picture the page names for
 * sharing (og:image / twitter:image), the one shown when the link is posted. Only https, no service named.
 */

export type LinkFetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export class LinkError extends Error {}

/** The first https link in a text (a pasted line may carry more). */
export function linkIn(text: string): string | null {
  const m = /https:\/\/[^\s<>"']+/i.exec(text.trim());
  if (!m) return null;
  try {
    return new URL(m[0]).href;
  } catch {
    return null;
  }
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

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
      if (u.protocol === 'https:') return u.href;
    } catch {
      /* next */
    }
  }
  return null;
}

const MAX_PAGE = 2 * 1024 * 1024;

/** The picture behind a link: its bytes and type. Throws a LinkError with a sentence for the user. */
export async function pictureFromLink(link: string, fetchFn: LinkFetch, signal?: AbortSignal): Promise<{ data: Uint8Array; mimeType: string; from: string }> {
  const url = linkIn(link);
  if (!url) throw new LinkError('Das ist kein Link (https://…).');
  const get = async (u: string) => {
    const r = await fetchFn(u, { signal, headers: { Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' } });
    if (!r.ok) throw new LinkError(`Die Seite antwortet nicht (Fehler ${r.status}).`);
    return r;
  };
  let r = await get(url);
  let type = (r.headers.get('content-type') ?? '').toLowerCase();
  let from = url;
  if (!type.startsWith('image/')) {
    const html = (await r.text()).slice(0, MAX_PAGE);
    const pic = sharedPicture(html, url);
    if (!pic) throw new LinkError('Auf dieser Seite ist kein Bild angegeben.');
    r = await get(pic);
    type = (r.headers.get('content-type') ?? '').toLowerCase();
    from = pic;
    if (!type.startsWith('image/')) throw new LinkError('Hinter dem Link ist kein Bild.');
  }
  return { data: new Uint8Array(await r.arrayBuffer()), mimeType: type.split(';')[0].trim(), from };
}
