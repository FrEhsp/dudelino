import { describe, expect, it } from 'vitest';
import { coverFarben } from '../../src/bs/startcover';

function bild(...teile: [number, [number, number, number]][]): Uint8ClampedArray {
  const px: number[] = [];
  for (const [n, [r, g, b]] of teile) for (let i = 0; i < n; i++) px.push(r, g, b, 255);
  return new Uint8ClampedArray(px);
}

describe('colours of the logo card from its cover', () => {
  it('takes the strong colour: a dark spine and a light flap of the same hue (as farben.py)', () => {
    const f = coverFarben(bild([3000, [200, 30, 30]], [1096, [250, 250, 250]]));
    expect(f.ruecken).toBe('#a91919');
    expect(f.klappe).toBe('#f6dfdf');
  });
  it('ranks yellow down, as the yellow card of the old logo would', () => {
    const f = coverFarben(bild([2400, [240, 210, 40]], [1696, [40, 80, 200]]));
    const [r, , b] = [1, 3, 5].map((i) => parseInt(f.ruecken.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r);
  });
  it('gives a colour even for a grey picture', () => {
    expect(coverFarben(bild([4096, [128, 128, 128]])).ruecken).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe('covers for the start card from Entdecken', () => {
  it('takes only the clearly recognisable show covers of sources Entdecken has, no episode covers', async () => {
    const { readFileSync } = await import('node:fs');
    const { startcoverAuswahl } = await import('../../src/bs/startcover');
    const erlaubt: { id: string; cover: string }[] = JSON.parse(readFileSync('web/src/bs/startkarte-erlaubt.json', 'utf8')).erlaubt;
    const index = JSON.parse(readFileSync('sources/snapshot/index-v1.json', 'utf8'));
    const got = startcoverAuswahl();
    expect(got.length).toBeGreaterThan(5);
    // Der Klick auf die Startkarte öffnet die Sendung in Entdecken: jede muss dort sein.
    expect(got.filter((k) => !index.entries.some((e: { id: string }) => e.id === k.id)).map((k) => k.id)).toEqual([]);
    expect(got.every((k) => !k.folge && erlaubt.some((x) => x.id === k.id && x.cover === k.cover))).toBe(true);
    expect(got.map((k) => k.id)).not.toContain('ard-hoerspielklassiker');
    expect(got.find((k) => k.id === 'rbb-ohrenbaer')?.titel).toBe('Ohrenbär');
  });
});
