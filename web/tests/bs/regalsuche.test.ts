import { describe, expect, it } from 'vitest';
import type { ShelfItem } from '../../src/core/tonuino/catalog';
import { artUndSpiel, sortiere, sucheTrifft } from '../../src/bs/regalsuche';

const ordner = (number: number, title: string, x: { artist?: string; kind?: string; tracks?: string[]; addedAt?: number } = {}): ShelfItem =>
  ({ number, name: String(number).padStart(2, '0'), title, state: 'ok', trackCount: x.tracks?.length ?? 0, entry: { title, artist: x.artist, kind: x.kind, addedAt: x.addedAt, updatedAt: 0, tracks: (x.tracks ?? []).map((t, i) => ({ file: `00${i + 1}.mp3`, title: t })) } }) as unknown as ShelfItem;

const bibi = ordner(7, 'Bibi Blocksberg – Folge 17', { artist: 'Elfie Donnelly', kind: 'hoerspiel', tracks: ['Titel 3', 'Der Drache'] });
const lieder = ordner(17, 'Kinderlieder', { kind: 'musik', tracks: ['Titel 7'] });

describe('Suche im Regal', () => {
  it('findet jedes Wort, in beliebiger Reihenfolge', () => {
    expect(sucheTrifft('drache bibi', bibi)).toBe(true);
    expect(sucheTrifft('drache lieder', bibi)).toBe(false);
  });
  it('Zahl: Nummer und Zahlen im Namen vom Anfang, nicht in Titeln', () => {
    expect(sucheTrifft('7', bibi)).toBe(true);
    expect(sucheTrifft('07', bibi)).toBe(true);
    expect(sucheTrifft('7', lieder)).toBe(false);
    expect(sucheTrifft('07', lieder)).toBe(false);
    expect(sucheTrifft('17', bibi)).toBe(true);
    expect(sucheTrifft('17', lieder)).toBe(true);
    expect(sucheTrifft('3', bibi)).toBe(false);
  });
  it('findet Art und Spielweise', () => {
    const [art] = artUndSpiel(bibi);
    expect(art).toBeTruthy();
    expect(sucheTrifft(art, bibi)).toBe(true);
    expect(sucheTrifft(art, lieder)).toBe(false);
  });
});

describe('Sortieren im Regal', () => {
  const alle = [ordner(1, 'Folge 10', { addedAt: 1 }), ordner(2, 'Folge 9', { addedAt: 3 }), ordner(3, 'Äpfel', { addedAt: 2 })];
  const nr = (l: ShelfItem[]) => l.map((s) => s.number).join();
  it('nach Nummer, Name (mit Zahlen) und zuletzt hinzugefügt', () => {
    expect(nr(sortiere([alle[2], alle[0], alle[1]], 'nummer'))).toBe('1,2,3');
    expect(nr(sortiere(alle, 'name'))).toBe('3,2,1');
    expect(nr(sortiere(alle, 'neu'))).toBe('2,3,1');
  });
});
