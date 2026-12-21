import { describe, expect, it } from 'vitest';
import { anchorScroll, clampZoom, stepZoom, ZOOM_MAX } from '../../src/ui/components/ZoomBox';

describe('zoom for the sticker sheet and the Lötplan (Frank 6.11.2026)', () => {
  it('stays between the whole picture and four times', () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(9)).toBe(ZOOM_MAX);
    expect(clampZoom(Number.NaN)).toBe(1);
  });

  it('goes in and out in steps, and snaps back to the whole picture', () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1.25, -1)).toBe(1);
    expect(stepZoom(1.3, -1)).toBe(1);
    expect(stepZoom(ZOOM_MAX, 1)).toBe(ZOOM_MAX);
  });

  it('keeps the point under the pointer in place', () => {
    // At 1×, the pointer 100 px into the box; at 2× the same spot of the picture is 200 px in, so scroll by 100.
    expect(anchorScroll({ left: 0, top: 0 }, { x: 100, y: 50 }, 1, 2)).toEqual({ left: 100, top: 50 });
    expect(anchorScroll({ left: 100, top: 50 }, { x: 100, y: 50 }, 2, 1)).toEqual({ left: 0, top: 0 });
  });
});
