import { describe, expect, it } from 'vitest';
import { linkIn, pictureFromLink, sharedPicture } from '../../src/core/covers/fromLink';

const res = (type: string, body: string | Uint8Array, status = 200) => ({
  ok: status < 400,
  status,
  headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? type : null) },
  text: async () => (typeof body === 'string' ? body : ''),
  arrayBuffer: async () => (typeof body === 'string' ? new TextEncoder().encode(body) : body).buffer as ArrayBuffer,
});

describe('picture from a link', () => {
  it('finds the link in a pasted line', () => {
    expect(linkIn('schau mal https://example.org/a?b=1 toll')).toBe('https://example.org/a?b=1');
    expect(linkIn('http://example.org')).toBeNull();
  });
  it('reads the sharing picture of a page', () => {
    const html = `<head><meta name="twitter:image" content="https://x.org/t.jpg"><meta content="/bild.jpg?a=1&amp;b=2" property="og:image"></head>`;
    expect(sharedPicture(html, 'https://seite.de/x/y')).toBe('https://seite.de/bild.jpg?a=1&b=2');
    expect(sharedPicture('<meta property="og:title" content="x">', 'https://a.de')).toBeNull();
  });
  it('takes a picture link as it is, a page through its sharing picture', async () => {
    const pic = new Uint8Array([1, 2, 3]);
    const direct = await pictureFromLink('https://a.de/b.png', async () => res('image/png', pic));
    expect([...direct.data]).toEqual([1, 2, 3]);
    const seen: string[] = [];
    const viaPage = await pictureFromLink('https://a.de/seite', async (u) => {
      seen.push(u);
      return u.endsWith('seite') ? res('text/html; charset=utf-8', '<meta property="og:image" content="https://cdn.a.de/c.jpg">') : res('image/jpeg', pic);
    });
    expect(seen).toEqual(['https://a.de/seite', 'https://cdn.a.de/c.jpg']);
    expect(viaPage.mimeType).toBe('image/jpeg');
    await expect(pictureFromLink('https://a.de/leer', async () => res('text/html', '<p>nix</p>'))).rejects.toThrow(/kein Bild angegeben/);
  });
});
