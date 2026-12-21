/**
 * The long list of known works (0.7.2, Frank 3.11.2026: "Mach ma Top 1000"): every work is found by
 * its own name and never taken for another, plain folder names stay unknown, and looking through
 * a thousand works stays cheap.
 */
import { describe, expect, it } from 'vitest';
import { recognize } from '../../src/core/covers/recognize';
import { recognizeWork, WORKS, type WorkScheme } from '../../src/core/stickers/works';
import { MORE_WORKS } from '../../src/core/stickers/works-mehr';

const id = (title: string, artist?: string) => recognizeWork({ title, ...(artist ? { artist } : {}) })?.id ?? null;

/** A folder as a card would name it for this work. */
function folderOf(w: WorkScheme): { title: string; artist?: string } {
  const t = w.erkennen.titel?.[0];
  const k = w.erkennen.kuenstler?.[0];
  if (w.art === 'kuenstler') return { title: t ?? 'Die schönsten Lieder', artist: k };
  return { title: w.art === 'serie' ? `${t} 3` : t!, ...(k ? { artist: k } : {}) };
}

describe('the thousand works', () => {
  it('knows about a thousand works, each with an id of its own', () => {
    expect(WORKS.length).toBeGreaterThanOrEqual(950);
    expect(new Set(WORKS.map((w) => w.id)).size).toBe(WORKS.length);
    expect(MORE_WORKS.length).toBeGreaterThan(700);
  });

  it('finds every work by its own name, never another one', () => {
    const wrong: string[] = [];
    for (const w of WORKS) {
      const f = folderOf(w);
      const got = recognizeWork(f)?.id ?? null;
      if (got !== w.id) wrong.push(`${w.id}: "${f.title}" / ${f.artist ?? '-'} → ${got}`);
    }
    expect(wrong).toEqual([]);
  });

  it('leaves plain folder names unknown', () => {
    const plain = [
      'Kinderlieder', 'Die schönsten Kinderlieder', 'Weihnachtslieder', 'Schlaflieder', 'Gute Nacht Geschichten', 'Hörspiel 1', 'Folge 12',
      'Urlaub 2024', 'Musik für Kinder', 'Tanzen', 'Kinderdisco', 'Lieder zum Mitsingen', 'Mama', 'Papa', 'Geburtstag', 'Autofahrt',
      'Einschlafmusik', 'Märchen', 'Geschichten', 'Abenteuer', 'Freunde', 'Wunder', 'Die Welle', 'Rio', 'Sing', 'Coco', 'Oben', 'Bolt',
      'Planes', 'Pets', 'Matilda', 'Reckless', 'Lindbergh', 'Armstrong', 'Edison', 'Zogg', 'Elmar', 'Frederick', 'Swimmy', 'Cinderella',
      'Aladdin', 'Mulan', 'Tarzan', 'Hercules', 'Luca', 'Wish', 'Zombies', 'Violetta', 'Trolls', 'Rapunzel', 'Stockmann',
    ];
    const found = plain.map((t) => [t, id(t, 'Irgendeine Band')]).filter(([, w]) => w);
    expect(found).toEqual([]);
  });

  it('still finds short titles with their maker', () => {
    expect(id('Matilda', 'Roald Dahl')).toBe('matilda');
    expect(id('Aladdin', 'Disney')).toBe('aladdin');
    expect(id('Frederick', 'Leo Lionni')).toBe('frederick');
  });

  it('looks through all works quickly', () => {
    const folders = Array.from({ length: 400 }, (_, i) => ({
      title: `Ordner ${i} Folge ${i % 50}`,
      artist: i % 3 ? 'Unbekannt' : 'Diverse Interpreten',
      tracks: Array.from({ length: 12 }, (_, j) => ({ title: `Kapitel ${j}`, file: `${String(j + 1).padStart(3, '0')}.mp3` })),
    }));
    recognize(folders[0], WORKS);
    const t0 = performance.now();
    for (const f of folders) recognize(f, WORKS);
    // A full card of 400 folders: well below a second even on an old laptop (here a few ms per folder at most).
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
