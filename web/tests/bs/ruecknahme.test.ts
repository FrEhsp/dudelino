import { describe, expect, it } from 'vitest';
import type { CatalogFolder } from '../../../src/core/tonuino/catalog';
import { setzeZurueck } from '../../src/bs/ruecknahme';

const e = (x: Partial<CatalogFolder> = {}): CatalogFolder => ({ title: 'Alt', artist: 'Wer', tracks: [{ file: '001.mp3', title: 'Eins', durationSec: 60 }], addedAt: 1, updatedAt: 1, ...x });

describe('Sammeländerung zurücknehmen', () => {
  it('setzt nur zurück, was sie geändert hat', () => {
    const c = { folders: { '03': e({ title: 'Neu', color: '#112233' }) } };
    expect(setzeZurueck(c, '03', e({ title: 'Neu' }), e())).toBe(true);
    expect(c.folders['03']).toMatchObject({ title: 'Alt', artist: 'Wer', color: '#112233' });
  });
  it('nachgetragene Längen stören nicht', () => {
    const c = { folders: { '03': e({ title: 'Neu', tracks: [{ file: '001.mp3', title: 'Neu 1', durationSec: 61, durationExact: true }] }) } };
    expect(setzeZurueck(c, '03', e({ tracks: [{ file: '001.mp3', title: 'Neu 1' }], title: 'Neu' }), e())).toBe(true);
    expect(c.folders['03'].tracks[0].title).toBe('Eins');
  });
  it('lässt stehen, was inzwischen jemand geändert hat', () => {
    const c = { folders: { '03': e({ title: 'Von Hand' }) } }, vorher = structuredClone(c);
    expect(setzeZurueck(c, '03', e({ title: 'Neu' }), e())).toBe(false);
    expect(c).toEqual(vorher);
  });
  it('ein Interpret, den es nicht gab, ist danach wieder weg', () => {
    const c = { folders: { '03': e() } };
    expect(setzeZurueck(c, '03', e(), e({ artist: undefined }))).toBe(true);
    expect('artist' in c.folders['03']).toBe(false);
  });
  it('ein neuer Eintrag geht wieder, mit Cover bleibt er ohne Namen', () => {
    const c = { folders: { '03': e(), '04': e({ cover: '04.jpg' }) } as Record<string, CatalogFolder> };
    expect(setzeZurueck(c, '03', e(), undefined)).toBe(true);
    expect(c.folders['03']).toBeUndefined();
    expect(setzeZurueck(c, '04', e(), undefined)).toBe(true);
    expect(c.folders['04']).toMatchObject({ title: 'Ordner 04', cover: '04.jpg', tracks: [] });
  });
  it('ein neuer Eintrag behält, was danach dazukam', () => {
    const c = { folders: { '03': e({ color: '#112233' }) } as Record<string, CatalogFolder> };
    expect(setzeZurueck(c, '03', e(), undefined)).toBe(true);
    expect(c.folders['03']).toMatchObject({ title: 'Ordner 03', color: '#112233', tracks: [] });
  });
  it('schon zurückgenommen: nichts zu tun', () => {
    const c = { folders: { '03': e() } };
    expect(setzeZurueck(c, '03', e({ title: 'Neu' }), e())).toBe(true);
    expect(c.folders['03']).toEqual(e());
  });
});
