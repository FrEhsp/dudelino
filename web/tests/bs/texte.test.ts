/**
 * Words of the web version (audit round 1, texts): what the logic shows names the SD card "SD-Karte"
 * ("Karte" alone is the NFC card, T4, G11), names only buttons the web version has (T3, T9), and the help
 * names neither the dropped playlist import nor a downloader (T1, T2).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { guideSteps } from '../../src/core/tonuino/guide';
import { HELP_TOPICS, resolveHelp } from '../../src/features/help/topics';

const src = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
/** String literals of a file, without comments: what can reach the screen. */
const strings = (p: string) => (src(p).replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '').match(/'[^'\n]*'|`[^`]*`/g) ?? []).join('\n');

/** Files whose texts are about the SD card only (no NFC card in them). */
const SD_ONLY = [
  'src/platform/web/abilities.ts',
  'src/features/workshop/sounds.ts',
  'src/features/add/recordingImport.ts',
  'src/app/pending.ts',
  'src/app/waiting.ts',
  'src/core/tonuino/rebuild.ts',
  'src/features/box/packRun.ts',
  'src/features/box/packageTexts.ts',
  'src/features/box/writeAccess.ts',
];

describe('texts the web version shows', () => {
  it('say "SD-Karte" where the SD card is meant', () => {
    for (const f of SD_ONLY) expect(strings(f), f).not.toMatch(/(?<!SD-)(?<![\w-])Karte(?![\w-])/);
  });

  it('say "SD-Karte" in the instructions for a Paket, on every system', () => {
    for (const os of ['windows', 'macos', 'linux', 'chromebook'] as const) {
      for (const mode of ['changes', 'full'] as const) {
        const steps = guideSteps({ os, mode, fresh: false, zipName: 'TonUINO-Paket.zip', cardLabel: 'TONUINO', deleteFirst: ['mp3', '05'], deleteJunk: ['05/._001.mp3'] });
        expect(JSON.stringify(steps), `${os} ${mode}`).not.toMatch(/(?<!SD-)(?<![\w-])Karte(?![\w-])/);
      }
    }
  });

  it('name no button the web version does not have', () => {
    for (const f of ['src/features/add/session.ts', 'src/core/tonuino/repair.ts', 'src/core/tonuino/pack.ts', 'src/features/cards/boxcheck.ts']) {
      expect(strings(f), f).not.toContain('Ansehen und reparieren');
    }
    // "Ansagen aufspielen", as the button says, also in the health check and the help (T9).
    expect(strings('src/core/tonuino/health.ts')).not.toMatch(/installieren/);
    expect(strings('src/features/workshop/sounds.ts')).not.toMatch(/installier/i);
  });

  it('help: no playlist import, no downloader names (Frank)', () => {
    const all = JSON.stringify(HELP_TOPICS);
    expect(all).not.toMatch(/playlist|spotidownloader|downloader|spotdl|yt-dlp/i);
  });

  it('help start page: every question leads to its own page (T19)', () => {
    const fragen = [...src('src/bs/hilfe.tsx').matchAll(/\['([^']+)', '([a-z0-9-]+)'\]/g)].map((m) => [m[1], m[2]] as const);
    expect(fragen.length).toBeGreaterThan(5);
    expect(new Set(fragen.map(([, ziel]) => ziel)).size).toBe(fragen.length);
    for (const [, ziel] of fragen) expect(resolveHelp(ziel).kind, ziel).toBe('topic');
    const weg = resolveHelp(fragen.find(([t]) => t === 'Eine Karte ist kaputt oder weg')![1]);
    expect(weg.kind === 'topic' && weg.part?.title).toBe('Eine Karte ist kaputt oder weg');
  });
});
