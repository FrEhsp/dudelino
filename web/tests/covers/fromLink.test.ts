import { describe, expect, it } from 'vitest';
import { LinkError, linkIn, pictureFromLink, sharedPicture } from '../../src/core/covers/fromLink';
import { tinyJpeg, tinyPng } from '../stickers/fixtures';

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
    expect(linkIn('http://example.org')).toBe('https://example.org/');
    expect(linkIn('auf www.example.org/a.jpg, ja')).toBe('https://www.example.org/a.jpg');
    expect(linkIn('kein link')).toBeNull();
    expect(linkIn('ftp://example.org')).toBeNull();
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

  it('knows a picture by its bytes, whatever the server calls it (N9)', async () => {
    const got = await pictureFromLink('https://a.de/b', async () => res('application/octet-stream', tinyPng()));
    expect(got.mimeType).toBe('image/png');
    expect((await pictureFromLink('https://a.de/b', async () => res('', tinyJpeg()))).mimeType).toBe('image/jpeg');
    expect((await pictureFromLink('https://a.de/b.svg', async () => res('image/svg+xml', '<svg/>'))).mimeType).toBe('image/svg+xml');
    await expect(pictureFromLink('https://a.de/b.mp3', async () => res('audio/mpeg', new Uint8Array([73, 68, 51])))).rejects.toThrow(LinkError);
  });

  it('asks over https for a picture named with http, reads numbered characters, drops the full stop behind a link (N9)', () => {
    expect(sharedPicture('<meta property="og:image" content="http://a.de/x.jpg">', 'https://a.de')).toBe('https://a.de/x.jpg');
    expect(sharedPicture('<meta property="og:image" content="https:&#x2F;&#47;a.de&#x2F;x.jpg?a&#61;1&amp;b">', 'https://a.de')).toBe('https://a.de/x.jpg?a=1&b');
    expect(linkIn('(https://a.de/x.jpg)')).toBe('https://a.de/x.jpg');
    expect(linkIn('Schau: https://a.de/x.jpg.')).toBe('https://a.de/x.jpg');
    expect(linkIn('„https://a.de/x.jpg“, ja')).toBe('https://a.de/x.jpg');
    expect(linkIn('https://a.de/Bild_(2)')).toBe('https://a.de/Bild_(2)');
    expect(linkIn('https://a.de/seite/')).toBe('https://a.de/seite/');
  });

  /** An answer without end, in pieces of 1 MB; counts what was read of it. */
  const endless = (type: string, head = '') => {
    const seen = { mb: 0, cancelled: false };
    const piece = new Uint8Array(1024 * 1024).fill(32);
    piece.set(new TextEncoder().encode(head));
    const answer = {
      ...res(type, ''),
      body: { getReader: () => ({ read: async () => (++seen.mb > 200 ? { done: true } : { done: false, value: piece }), cancel: async () => void (seen.cancelled = true) }) },
    };
    return { seen, answer };
  };

  it('stops reading a page and a picture that are far too large (N8)', async () => {
    const page = endless('text/html', '<meta property="og:image" content="https://a.de/c.jpg">');
    const got = await pictureFromLink('https://a.de/seite', async (u) => (u.endsWith('seite') ? page.answer : res('image/jpeg', tinyJpeg())));
    expect(got.from).toBe('https://a.de/c.jpg');
    expect(page.seen).toEqual({ mb: 3, cancelled: true });
    const picture = endless('image/jpeg');
    await expect(pictureFromLink('https://a.de/b.jpg', async () => picture.answer)).rejects.toThrow(/mehr als 30 MB/);
    expect(picture.seen).toEqual({ mb: 31, cancelled: true });
    // The size said beforehand is enough.
    const said = endless('image/jpeg');
    await expect(pictureFromLink('https://a.de/b.jpg', async () => ({ ...said.answer, headers: { get: (n: string) => (n === 'content-length' ? '734003200' : 'image/jpeg') } }))).rejects.toThrow(/mehr als 30 MB/);
    expect(said.seen).toEqual({ mb: 0, cancelled: true });
  });
});
