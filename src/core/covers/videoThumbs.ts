import type { LinkFetch } from './fromLink';

/**
 * YouTube preview pictures as a last way to a cover (Frank 15.11.2026, „halt eher unten eingereiht, aber wenn er
 * bei sowas nichts findet, wär das doch gut“): only asked when the album search found nothing. Only the
 * search page and the preview picture are fetched, never a video or its sound.
 */

export interface VideoHit {
  id: string;
  title: string;
  channel: string;
  /** Small picture for the list (320×180). */
  thumbUrl: string;
  /** Large pictures, best first: 1280×720 is not there for every video. */
  pictureUrls: string[];
}

export const VIDEO_SOURCE = 'YouTube';

export function videoSearchUrl(query: string): string {
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query.trim())}&hl=de&gl=DE`;
}

const pics = (id: string) => ({
  thumbUrl: `https://i.ytimg.com/vi/${id}/mqdefault.jpg`,
  pictureUrls: [`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`, `https://i.ytimg.com/vi/${id}/hqdefault.jpg`],
});

const text = (t: unknown): string => {
  const o = t as { runs?: { text?: string }[]; simpleText?: string } | undefined;
  return (o?.simpleText ?? o?.runs?.map((r) => r.text ?? '').join('') ?? '').trim();
};

/** The videos on a search page, in its order, at most `limit`. */
export function parseVideoResults(html: string, limit = 12): VideoHit[] {
  const at = html.indexOf('ytInitialData');
  const start = at < 0 ? -1 : html.indexOf('{', at);
  const end = start < 0 ? -1 : html.indexOf(';</script>', start);
  if (start < 0 || end < 0) return [];
  let data: unknown;
  try {
    data = JSON.parse(html.slice(start, end));
  } catch {
    return [];
  }
  const out: VideoHit[] = [];
  const seen = new Set<string>();
  const walk = (o: unknown) => {
    if (out.length >= limit || !o || typeof o !== 'object') return;
    if (Array.isArray(o)) {
      for (const x of o) walk(x);
      return;
    }
    const v = (o as { videoRenderer?: { videoId?: string; title?: unknown; ownerText?: unknown } }).videoRenderer;
    if (v?.videoId && /^[\w-]{11}$/.test(v.videoId) && !seen.has(v.videoId)) {
      seen.add(v.videoId);
      out.push({ id: v.videoId, title: text(v.title), channel: text(v.ownerText), ...pics(v.videoId) });
    }
    for (const x of Object.values(o)) walk(x);
  };
  walk(data);
  return out;
}

export async function searchVideoPictures(query: string, fetchFn: LinkFetch, signal?: AbortSignal): Promise<VideoHit[]> {
  if (!query.trim()) return [];
  // SOCS=CAI: Cookies abgelehnt; sonst kommt in der EU zuerst die Seite zum Zustimmen.
  const r = await fetchFn(videoSearchUrl(query), { signal, headers: { 'Accept-Language': 'de', Accept: 'text/html', Cookie: 'SOCS=CAI' } });
  if (!r.ok) throw new Error(`Fehler ${r.status}`);
  return parseVideoResults(await r.text());
}
