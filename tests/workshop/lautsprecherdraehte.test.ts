// Die direkten Lautsprecher-Drähte der Grundpläne (scripts/bs/lautsprecher.ts): gefunden und im SVG vorhanden.
import { readdirSync, readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { lautsprecherDraehte } from '../../web/scripts/bs/lautsprecher';

const DIR = new URL('../../web/public-bs/bs-loetplan/', import.meta.url).pathname;
const plaene = readdirSync(DIR).filter((f) => f.endsWith('.fzz'));

describe('Lautsprecher-Drähte', () => {
  it('jeder Grundplan hat welche, und jede steht als Teil im SVG', () => {
    expect(plaene.length).toBeGreaterThan(10);
    for (const f of plaene) {
      const ids = lautsprecherDraehte(DIR + f);
      expect(ids.length, f).toBeGreaterThan(1);
      const svg = gunzipSync(readFileSync(DIR + f.replace(/\.fzz$/, '.svgz'))).toString('utf8');
      for (const id of ids) expect(svg, `${f} ${id}`).toContain(`partID="${id}"`);
    }
  });
  it('Classic v1.7 mit Lautsprecher: die sechs Drähte wie in GTK', () => {
    expect(lautsprecherDraehte(DIR + 'TonUINO-Classic-Platine-3Tasten-Lautsprecher.fzz')).toEqual(['104500', '104600', '104700', '104800', '104900', '105000']);
  });
  it('kaputte Datei: keine', () => {
    expect(lautsprecherDraehte(DIR + 'gibt-es-nicht.fzz')).toEqual([]);
  });
});
