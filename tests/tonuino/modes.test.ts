import { describe, expect, it } from 'vitest';
import { CONTENT_KINDS } from '../../src/core/tonuino/catalog';
import { MODES, describeCard, describeReadCard, foldersInRowAfter, meansTwoThings, modeByCode, modesFor, specialSummary, modifierHints, modifierNeeds, modifiersFor, modifierUnsupportedFor, TNG_SEPTEMBER_2026 } from '../../src/core/tonuino/modes';

describe('describeCard', () => {
  it('Hörbuch over several folders is a random folder, not a continuation', () => {
    // TNG tonuino.cpp: random(folder, folder + special2 + 1), preferring a started folder.
    expect(describeCard({ folder: 5, mode: 5, special: 0, special2: 2 })).toBe('Hörbuch: zufällig eine der Nummern 05 bis 07.');
    expect(describeCard({ folder: 3, mode: 10, special: 1, special2: 2 })).toBe('Hörbuch einzeln: zufällig eine der Nummern 03 bis 05, 2 Titel pro Auflegen.');
    expect(describeCard({ folder: 5, mode: 5, special: 0, special2: 0 })).toBe('Hörbuch: Nr. 05.');
  });
});

describe('describeReadCard', () => {
  const card = (mode: number, folder = 5) => ({ folder, mode, special: 3, special2: 7 });

  it('gives both meanings of modes 7 to 9 while the firmware is not known (forum 8467)', () => {
    expect(describeReadCard(card(7), 'tng', false)).toBe('Hörspiel von-bis oder Album von-bis, je nach Firmware: Nr. 05, Titel 3 bis 7.');
    expect(describeReadCard(card(8), 'tng', false)).toBe('Album von-bis oder Party von-bis, je nach Firmware: Nr. 05, Titel 3 bis 7.');
    expect(describeReadCard(card(9), 'classic21', false)).toBe('Party von-bis oder Admin-Menü, je nach Firmware: Nr. 05, Titel 3 bis 7.');
  });

  it('says what the box does once its firmware is known', () => {
    for (const p of ['tng', 'classic21'] as const) {
      expect(describeReadCard(card(7), p, true)).toBe('Hörspiel von-bis: Nr. 05, Titel 3 bis 7.');
      expect(describeReadCard(card(8), p, true)).toBe('Album von-bis: Nr. 05, Titel 3 bis 7.');
      expect(describeReadCard(card(9), p, true)).toBe('Party von-bis: Nr. 05, Titel 3 bis 7.');
    }
  });

  it('knows mode 6 as a card of another firmware, but offers it nowhere', () => {
    for (const known of [true, false]) expect(describeReadCard(card(6), 'tng', known)).toBe('Hörspiel von-bis (nicht für TonUINO TNG und 2.1): Nr. 05, Titel 3 bis 7.');
    expect(modeByCode(6)?.params).toBe('range');
    expect([...MODES, ...modesFor('tng', { advanced: true }), ...modesFor('classic21', { advanced: true })].some((m) => m.code === 6)).toBe(false);
  });

  it('leaves the modes 1 to 5 and special cards alone', () => {
    for (const c of [card(1), card(5), card(16), card(6, 0), card(7, 0), card(0xff, 0)]) {
      expect(describeReadCard(c, 'tng', false)).toBe(describeCard(c, 'tng'));
      expect(meansTwoThings(c)).toBe(false);
    }
  });
});

describe('TNG special cards on a TonUINO 2.1 box', () => {
  it('are named, not shown as a bare code', () => {
    expect(specialSummary({ folder: 0, mode: 8, special: 0, special2: 0 }, 'classic21')).toBe('Gibt es nur bei TonUINO TNG.');
    expect(describeCard({ folder: 0, mode: 11, special: 0, special2: 0 }, 'classic21')).toBe('Endlos: gibt es nur bei TonUINO TNG.');
    // A code no firmware knows stays one.
    expect(specialSummary({ folder: 0, mode: 42, special: 0, special2: 0 }, 'classic21')).toBe('Unbekannte Spezialkarte (Code 42).');
  });
});

describe('modifierNeeds', () => {
  const needs = (code: number) => {
    const mod = modifiersFor('tng').find((m) => m.code === code);
    if (!mod) throw new Error(`no modifier ${code}`);
    return modifierNeeds(mod);
  };

  it('names the firmware a card needs', () => {
    // MODIFICATION_CARD_JUKEBOX is only in the "5f" builds, MODIFICATION_CARD_PAUSE_AFTER_TRACK in none.
    expect(needs(8)).toContain('5 Tasten mit allen Extras');
    expect(needs(9)).toContain('selbst gebauten');
    expect(needs(7)).toContain('Bluetooth');
    // The Endlos card came with the release of 17.09.2026.
    expect(needs(11)).toContain(TNG_SEPTEMBER_2026);
    // "Disable standby timer" came with TNG 3.3.2 (15.11.2025, issue 284).
    expect(needs(10)).toContain('erst ab TNG 3.3.2');
  });

  it('follows the TNG release the family names', () => {
    const mod = (code: number) => modifiersFor('tng').find((m) => m.code === code)!;
    // A box of 17.09.2026 or later knows every card.
    expect(modifierNeeds(mod(11), 'newer')).toBeUndefined();
    expect(modifierNeeds(mod(10), 'newer')).toBeUndefined();
    expect(modifierNeeds(mod(8), 'newer')).toContain('5 Tasten mit allen Extras');
    // An older box surely lacks only what came on 17.09.2026; it may have 3.3.2 or the first 3.3.3.
    expect(modifierUnsupportedFor(mod(11), 'older')).toContain(`älter als TNG ${TNG_SEPTEMBER_2026}`);
    expect(modifierUnsupportedFor(mod(10), 'older')).toBeUndefined();
    expect(modifierUnsupportedFor(mod(11), 'unknown')).toBeUndefined();
    expect(modifierUnsupportedFor(mod(11))).toBeUndefined();
  });

  it('says nothing for cards every box knows', () => {
    for (const code of [1, 2, 3, 4, 5, 6]) expect(needs(code)).toBeUndefined();
    for (const mod of modifiersFor('classic21')) expect(modifierNeeds(mod)).toBeUndefined();
  });
});

describe('what people took for a fault stands with the mode', () => {
  const tagline = (code: number) => MODES.find((m) => m.code === code)!.tagline;
  it('one random track: Vor and Zurück do not change it', () => {
    for (const code of [1, 7]) expect(tagline(code)).toContain('Vor und Zurück wechseln sie nicht.');
  });
  it('books in one folder share the remembered place', () => {
    expect(tagline(16)).toContain('je Ordner nur eine Stelle');
  });
});

describe('modifierHints', () => {
  it('only one modifier card works at a time, the switches go along', () => {
    expect(modifierHints(1, 'tng')[0]).toContain('immer nur eine');
    expect(modifierHints(4, 'classic21')).toEqual(['Von diesen Karten wirkt immer nur eine, die nächste löst sie ab.']);
    for (const code of [7, 10, 11]) expect(modifierHints(code, 'tng')).toEqual([]);
  });
  it('the KiTa-Modus does not go with a box that stops without a card', () => {
    expect(modifierHints(5, 'tng')[1]).toContain('ohne Karte anhält');
    expect(modifierHints(5, 'classic21')).toHaveLength(1);
  });
});

describe('foldersInRowAfter', () => {
  it('offers only folders that are on the card, without a gap', () => {
    // A card with four folders: from 01 the random choice reaches 04 at most.
    expect(foldersInRowAfter(1, new Set([1, 2, 3, 4]))).toBe(3);
    expect(foldersInRowAfter(4, new Set([1, 2, 3, 4]))).toBe(0);
    expect(foldersInRowAfter(1, new Set([1, 2, 4, 5]))).toBe(1);
  });

  it('stops at 20 folders and at folder 99', () => {
    const all = new Set(Array.from({ length: 99 }, (_, i) => i + 1));
    expect(foldersInRowAfter(1, all)).toBe(20);
    expect(foldersInRowAfter(95, all)).toBe(4);
  });
});

describe('the line under „Was ist drin?“', () => {
  it('reads as a whole sentence after „Die Karte“ for every kind', () => {
    for (const k of CONTENT_KINDS) {
      const tagline = MODES.find((m) => m.code === k.defaultMode)?.tagline;
      expect(tagline, k.id).toMatch(/^Spielt /);
    }
    expect(MODES.find((m) => m.code === 5)?.tagline).toBe('Spielt der Reihe nach und merkt sich den Titel.');
  });
});
