/**
 * Hörbuch and Hörbuch einzeln „An der Box“ against the real firmware, on
 * every TNG state: boxes from 17.09.2026 on ask for a last folder, older
 * ones do not (K1, 22.12.2026). The guide is followed as the pages show it:
 * the step marked „Nur falls die Box fragt“ only when the box asks. With the
 * state the box named (tngReleaseOf) there is no such step at all.
 *
 *   npm run test:boxsim -- hoerbuch                    the shipped state
 *   BOXSIM_BAUKASTEN=DIR npm run test:boxsim -- hoerbuch
 *                                                      an older one, from
 *   python3 scripts/firmware/build_baukasten.py --tng "V3.3.3 25.02.26" --candidate DIR
 */
import { afterEach, describe, expect, it } from 'vitest';
import { CARD_COOKIE, type CardData } from '../../src/core/tonuino/card';
import { boxGuide, type GuideStart } from '../../src/core/tonuino/boxguide';
import { tngReleaseOf } from '../../src/core/tonuino/firmwaredetect';
import { BoxSim, canSimulate, SIM_TNG } from './boxsim';
import { follow, spoken, unheard, type StepRun } from './guide';

let sim: BoxSim | undefined;
afterEach(async () => {
  await sim?.stop();
  sim = undefined;
});

const asks = tngReleaseOf(SIM_TNG) === 'newer';
const CARDS: [string, CardData][] = [
  ['Hörbuch', { folder: 5, mode: 5, special: 0, special2: 0 }],
  ['Hörbuch einzeln', { folder: 5, mode: 10, special: 2, special2: 0 }],
];

describe.skipIf(!canSimulate)(`Hörbuch-Karten an der Box, TNG ${SIM_TNG.versionString}`, () => {
  for (const [name, card] of CARDS)
    for (const start of ['blank', 'reuse'] as GuideStart[])
      for (const known of [true, false])
        it(`${name}, ${start === 'blank' ? 'leere' : 'benutzte'} Karte, Stand ${known ? 'erkannt' : 'unbekannt'}`, async () => {
          const s = (sim = BoxSim.start({ build: 'classic-3', sd: '3:10,5:10', args: ['--reqa-answers'] }));
          await s.until('enter Idle', 60);
          await s.do('wait 1');
          const r = boxGuide(card, 'tng', { start, release: known ? tngReleaseOf(SIM_TNG) : 'unknown', buttons: 3, trackCount: () => 10 });
          if (!r.ok) throw new Error(r.reason);
          expect(r.guide.steps.some((st) => st.optional)).toBe(!known);
          const from = s.events.length;
          const placed = start === 'blank' ? 'classic uid=c0ffee01' : 'classic uid=c0ffee01 tonuino=3,2';
          const runs: StepRun[] = [];
          for (const [i, st] of r.guide.steps.entries()) {
            if (!st.optional) continue;
            // Up to the step some boxes ask, listen, then go on as the box says.
            runs.push(...(await follow(s, r.guide.steps.slice(0, i), { card: placed })));
            const asked = spoken(s.events.slice(from)).some((t) => /letz(t)?en Ordner/.test(t));
            expect(asked).toBe(asks);
            const rest = r.guide.steps.slice(asked ? i : i + 1);
            // „OK“ came while listening: the card is done.
            const over = !asked && spoken(s.events.slice(from)).some((t) => /^OK\. Ich habe die Karte/.test(t));
            if (!over) runs.push(...(await follow(s, rest, { card: placed })));
          }
          if (known) runs.push(...(await follow(s, r.guide.steps, { card: placed })));
          expect(unheard(runs), s.dump(60)).toEqual([]);
          await s.do('wait 5');
          const data = (await s.cards()).get('c0ffee01')?.data.slice(0, 9);
          expect(data).toEqual([...CARD_COOKIE, 2, card.folder, card.mode, card.special, card.special2]);
        });
});
