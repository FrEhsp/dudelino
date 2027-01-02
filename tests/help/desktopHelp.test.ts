import { describe, expect, it } from 'vitest';
import { DESK_ALIASES, DROPPED_PARTS, DROPPED_SECTIONS, DROPPED_TEXTS, REWRITES, deskTopics } from '../../src/features/help/desktopHelp';
import { ALL_TOPICS, HELP_TOPICS, blockTexts, sectionParts } from '../../src/features/help/topics';

const texts = (topics: typeof ALL_TOPICS) =>
  topics.flatMap((t) => [t.summary, ...t.sections.flatMap((s) => [s.summary ?? '', ...s.blocks.flatMap((b) => (b.kind === 'mehr' ? [b.title] : blockTexts(b)))])]);

describe('the help in the desktop app for Windows and macOS', () => {
  const raw = texts(ALL_TOPICS);
  const desk = deskTopics(ALL_TOPICS);

  it('leaves the web app as it is written', () => {
    expect(HELP_TOPICS).toBe(ALL_TOPICS);
  });

  it('every rule still finds its text', () => {
    // A rule may match only after an earlier one, never not at all.
    expect(REWRITES.filter(([from]) => !raw.some((t) => t.includes(from))).map(([from]) => from)).toEqual([]);
    expect(DROPPED_TEXTS.filter((d) => !raw.some((t) => t.startsWith(d)))).toEqual([]);
    expect(DROPPED_PARTS.filter((d) => !ALL_TOPICS.some((t) => t.sections.some((s) => sectionParts(s).parts.some((p) => p.title === d))))).toEqual([]);
    expect(DROPPED_SECTIONS.filter((d) => !ALL_TOPICS.some((t) => t.sections.some((s) => s.id === d)))).toEqual([]);
  });

  it('names no browser and compares nothing with the web app', () => {
    expect(texts(desk).filter((t) => /Firefox|Safari|Chrome\b|Edge\b|Web-App|Desktop-App/.test(t))).toEqual([]);
  });

  it('leaves no empty list and no link to a dropped page', () => {
    for (const t of desk) for (const s of t.sections) {
      expect(s.blocks.length, s.id).toBeGreaterThan(0);
      for (const b of s.blocks) if ('items' in b) expect(b.items.length, s.id).toBeGreaterThan(0);
      for (const p of sectionParts(s).parts) expect(p.blocks.length, `${s.id}: ${p.title}`).toBeGreaterThan(0);
    }
    const ids = new Set(desk.flatMap((t) => [t.id, ...t.sections.flatMap((s) => [s.id, ...sectionParts(s).parts.map((p) => p.id)])]));
    for (const to of Object.values(DESK_ALIASES)) expect(ids.has(to), to).toBe(true);
    for (const from of Object.keys(DESK_ALIASES)) expect(ids.has(from), from).toBe(false);
    expect(texts(desk).filter((t) => /#\/hilfe\/(?:paket|browser)|#\/werkstatt\/paket/.test(t))).toEqual([]);
  });
});
