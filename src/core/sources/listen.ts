/**
 * "Reinhören" for link titles: many broadcasters publish the same episodes
 * in a podcast feed of their own, made to be played in other programs. The
 * list carries the feed's file address of a title (`IndexItem.listen`), and
 * the app plays and loads it from the broadcaster's server. A title without
 * one keeps the file its page releases (build.ts), if any.
 *
 * Only an address that stands in the feed the catalogue names (`listenFeed`)
 * and lies on a host of the provider's row is used. A title is matched by its
 * name and length; an unclear match gives no address.
 */
import { listenAllowed, webLoadsFile } from './providers';
import { parseRss, type RssItem } from './rss';
import { parseDuration, plainText } from './text';
import type { BuilderState } from './collect';
import type { Net } from './net';
import type { SourceCatalog, SourceIndex } from './types';

/** A feed is read again after this many days, or when a title is new. */
export const LISTEN_REFRESH_DAYS = 7;
/** Catalogue lengths are often rounded to minutes; a feed file this much off is another version. */
const LENGTH_TOLERANCE_SEC = 90;

const plain = (s: string) => s.normalize('NFKD').toLowerCase().replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]/gu, '');

/** The names a feed title may stand for: as written, without " | Hörspiel ab 8 Jahren", without "(3/26)" or "*retro-vibes*" at the end. */
function namesOf(title: string): string[] {
  const full = plainText(title).trim();
  const head = full.split(/\s+\|\s+/)[0].trim();
  const bare = head.replace(/\s*\*[^*]+\*\s*$/, '').replace(/\s*\(\d+\s*\/\s*\d+\)\s*$/, '');
  return [full, head, bare].map(plain);
}

/** The feed's file for a title: the closest way of writing the name wins; two different files that fit equally give none. */
export function listenUrl(title: string, durationSec: number | undefined, items: readonly RssItem[]): string | undefined {
  const want = plain(plainText(title));
  if (!want) return undefined;
  for (const level of [0, 1, 2]) {
    const hits = items.filter((it) => {
      if (!it.enclosure?.url || !it.title || namesOf(it.title)[level] !== want) return false;
      const len = parseDuration(it.duration);
      return !len || !durationSec || Math.abs(len - durationSec) <= LENGTH_TOLERANCE_SEC;
    });
    const urls = [...new Set(hits.map((h) => h.enclosure!.url))];
    if (urls.length === 1) return urls[0];
    if (urls.length > 1) return undefined;
  }
  return undefined;
}

/**
 * The index with `listen` on the link titles whose feed has them. Feeds are
 * read at most once in LISTEN_REFRESH_DAYS while the titles stay the same; one
 * that does not answer keeps what was known. Never throws.
 */
export async function withListen(
  index: SourceIndex,
  catalog: SourceCatalog,
  opts: { net: Net; state: BuilderState; previous?: SourceIndex; now: Date; log?: (m: string) => void },
): Promise<SourceIndex> {
  const kept = (opts.state.listen ??= {});
  const entries = [];
  for (const entry of index.entries) {
    const source = catalog.entries.find((c) => c.id === entry.id);
    if (source?.type !== 'link' || !source.listenFeed) {
      entries.push(entry);
      continue;
    }
    const old = kept[entry.id];
    const recent = !!old && old.feed === source.listenFeed && opts.now.getTime() - Date.parse(old.at) < LISTEN_REFRESH_DAYS * 86_400_000;
    let urls: Record<string, string>;
    if (recent && entry.items.every((it) => it.key in old.urls)) urls = old.urls;
    else {
      try {
        const feed = parseRss(await opts.net.text(source.listenFeed, { conditional: false }));
        // '' remembers that the feed does not have the title.
        urls = Object.fromEntries(entry.items.map((it) => [it.key, listenUrl(it.originalTitle ?? it.title, it.durationSec, feed.items) ?? '']));
        kept[entry.id] = { at: opts.now.toISOString(), feed: source.listenFeed, urls };
      } catch (e) {
        opts.log?.(`${entry.id}: Podcast zum Reinhören nicht gelesen: ${e instanceof Error ? e.message : String(e)}`);
        const before = opts.previous?.entries.find((x) => x.id === entry.id)?.items ?? [];
        urls = { ...Object.fromEntries(before.map((it) => [it.key, it.listen ?? ''])), ...old?.urls };
      }
    }
    entries.push({
      ...entry,
      items: entry.items.map((it) => {
        const { listen: page, ...rest } = it;
        const allowed = [urls[it.key], page].filter((u) => listenAllowed(entry.rights, u));
        // The feed's file first, unless only the page's lies where the web app may load it too (BR).
        const url = allowed.find((u) => webLoadsFile(entry.rights, u)) ?? allowed[0];
        if (!url) return rest;
        const { noSave: _kept, ...open } = rest;
        return { ...open, listen: url };
      }),
    });
  }
  return { ...index, entries };
}
