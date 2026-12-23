import { describe, expect, it } from 'vitest';
import { fitText } from '../../src/core/stickers/text';

// Fable 17.11.2026: a long word on the narrow flap breaks once, where the parts of a compound meet.
const measure = (s: string, size: number) => s.length * size * 0.6;

describe('the flap title of "Kassette"', () => {
  it('breaks a compound where its parts meet, not inside a part', () => {
    const r = fitText('Der Regenbogenfisch', measure, { maxWidth: 20, maxHeight: 30, maxLines: 4, maxSize: 6, minSize: 2.6, lineHeight: 1.08, hyphenGain: 1.15, compound: true });
    expect(r.lines.join(' ')).toContain('Regenbogen- fisch');
    expect(r.lines.join(' ')).not.toContain('Regenbo-');
  });

  it('keeps a word without a known joint whole and a little smaller', () => {
    const r = fitText('Pinocchio', measure, { maxWidth: 20, maxHeight: 30, maxLines: 4, maxSize: 6, minSize: 2.6, lineHeight: 1.08, hyphenGain: 1.15, compound: true });
    expect(r.lines).toEqual(['Pinocchio']);
  });
});
