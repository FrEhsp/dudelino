/**
 * Vollbild starts upright (Frank 26.11.2026: „Wieso sind die bei Vollbild eigentlich nicht automatisch hochkant“);
 * a format chosen in a style is kept for that style, and the other styles start across as before.
 */
import { describe, expect, it } from 'vitest';
import { changedDesign, DEFAULT_DESIGN, designFor, orientationDefault } from '../../src/features/stickers/design';

describe('the format by style', () => {
  it('is upright for Vollbild and across for the other styles', () => {
    expect(orientationDefault('full')).toBe('portrait');
    expect(orientationDefault('tape')).toBe('landscape');
    expect(orientationDefault('blur')).toBe('landscape');
    const d = changedDesign(DEFAULT_DESIGN, { style: 'full' });
    expect(d.orientation).toBe('portrait');
    expect(changedDesign(d, { style: 'tape' }).orientation).toBe('landscape');
  });

  it('keeps a format chosen on purpose in each style', () => {
    let d = changedDesign(DEFAULT_DESIGN, { style: 'full' });
    d = changedDesign(d, { orientation: 'landscape' });
    d = changedDesign(d, { style: 'tape' });
    d = changedDesign(d, { orientation: 'auto' });
    d = changedDesign(d, { style: 'full' });
    expect(d.orientation).toBe('landscape');
    d = changedDesign(d, { style: 'tape' });
    expect(d.orientation).toBe('auto');
  });

  it('turns a single Vollbild sticker on a sheet of another style upright too', () => {
    expect(designFor({ design: { style: 'full' } }, DEFAULT_DESIGN).orientation).toBe('portrait');
    const across = changedDesign(changedDesign(DEFAULT_DESIGN, { style: 'full' }), { orientation: 'landscape' });
    const tape = changedDesign(across, { style: 'tape' });
    expect(designFor({ design: { style: 'full' } }, tape).orientation).toBe('landscape');
  });
});
