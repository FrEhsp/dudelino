/**
 * Zufällige Abläufe in der App (tests/ablaeufe/welt.ts), danach liegt jede Karte der Liste auf der nachgebauten Box: die
 * echte TNG-Firmware muss genau die Lieder spielen, die gemeint sind. `ABLAEUFE=40 AB=100 npm run test:boxsim -- ablaeufe` für mehr.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Welt, zufall } from '../ablaeufe/welt';
import { BoxSim, canSimulate } from './boxsim';

const viele = Number(process.env.ABLAEUFE ?? 3), ab = Number(process.env.AB ?? 1);
const LANG = 2;

describe.skipIf(!canSimulate)('Ganze Abläufe, dann jede Karte auf die Box', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ablaeufe-'));
  let sim: BoxSim | undefined;
  afterEach(async () => { await sim?.stop(); sim = undefined; });
  it.each(Array.from({ length: viele }, (_, i) => ab + i))('Ablauf %i', { timeout: 300_000 }, async (seed) => {
    const w = new Welt(zufall(seed), seed % 3 !== 0);
    await w.start();
    for (let i = 0; i < 2; i++) await w.neuesAlbum();
    for (let i = 0; i < 12; i++) await w.irgendwas();
    const lied = new Map<string, string>();
    for (const n of w.folders.keys()) for (const x of await w.dateien(n)) lied.set(`${String(n).padStart(2, '0')}/${String(x.number).padStart(3, '0')}`, x.song);
    const file = join(dir, `${seed}.txt`);
    writeFileSync(file, `${[...lied.keys()].map((k) => `${Number(k.slice(0, 2))} ${Number(k.slice(3))} ${LANG}`).join('\n')}\n`);
    const s = (sim = BoxSim.start({ build: 'classic-3', args: ['--reqa-answers', '--tracks', file] }));
    await s.until('enter Idle', 60);
    await s.do('wait 1');
    let uid = 0xc0ff0000, gespielt = 0;
    for (const x of w.liste()) {
      const soll = await w.box(x.data);
      if (!soll.length || w.kaputt.has(x.key)) continue;
      const from = s.events.length, { folder, mode, special, special2 } = x.data;
      await s.do(`card classic uid=${(++uid).toString(16)} tonuino=${folder},${mode},${special},${special2}`);
      await s.do(`wait ${6 + soll.length * (LANG + 1.5)}`);
      const ist = s.events.slice(from).filter((e) => e.tag === 'mp3').map((e) => /^play (\d\d\/\d\d\d)/.exec(e.text)?.[1]).filter((y): y is string => !!y).map((k) => lied.get(k) ?? `? ${k}`);
      const wo = `Karte „${x.label}“ ${JSON.stringify(x.data)}\n${w.log.join('\n')}\n${s.dump(25)}`;
      // Album, Einzeltitel und Hörbuch der Reihe nach; Hörspiel spielt eins; Party mischt alle.
      if ([2, 4, 5, 8].includes(mode)) expect(ist, wo).toEqual(soll);
      else if ([1, 7].includes(mode)) { expect(ist, wo).toHaveLength(1); expect(soll, wo).toContain(ist[0]); }
      else if ([3, 9].includes(mode)) expect([...new Set(ist.slice(0, soll.length))].sort(), wo).toEqual([...soll].sort());
      else throw new Error(`Modus ${mode} fehlt hier`);
      gespielt++;
      await s.do('card off');
      await s.do('wait 2');
      if ([3, 9].includes(mode)) await s.do('wait 1');
    }
    expect(gespielt).toBeGreaterThan(0);
    rmSync(file, { force: true });
  });
});
