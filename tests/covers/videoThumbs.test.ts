import { describe, expect, it } from 'vitest';
import { parseVideoResults, videoSearchUrl } from '../../src/core/covers/videoThumbs';

describe('video pictures', () => {
  it('reads the videos of a search page in order', () => {
    const data = { contents: { list: [
      { videoRenderer: { videoId: 'abcdefghijk', title: { runs: [{ text: 'Entlein in der ' }, { text: 'großen Stadt' }] }, ownerText: { runs: [{ text: 'klangentdecker' }] } } },
      { shelf: { items: [{ videoRenderer: { videoId: 'ABCDEFGHIJ_', title: { simpleText: 'Zwei' } } }, { videoRenderer: { videoId: 'abcdefghijk' } }] } },
      { videoRenderer: { videoId: 'kurz' } },
    ] } };
    const html = `<script>var ytInitialData = ${JSON.stringify(data)};</script>`;
    const hits = parseVideoResults(html);
    expect(hits.map((h) => [h.id, h.title, h.channel])).toEqual([['abcdefghijk', 'Entlein in der großen Stadt', 'klangentdecker'], ['ABCDEFGHIJ_', 'Zwei', '']]);
    expect(hits[0].pictureUrls[0]).toBe('https://i.ytimg.com/vi/abcdefghijk/maxresdefault.jpg');
    expect(parseVideoResults('<html></html>')).toEqual([]);
    expect(videoSearchUrl(' Entlein Stadt ')).toContain('search_query=Entlein%20Stadt');
  });
});
