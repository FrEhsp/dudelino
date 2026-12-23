// Audit Web 2, Nr. 41: back in the window the card is read again at most every 5 s and never while the app writes.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFocusRefresh, REFRESH_GAP_MS } from '../../src/app/autoRefresh';
import { card, type CardState } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';

const ready = (access?: string) => ({ status: 'ready', volume: { id: 'sd', label: 'SD', access } }) as unknown as CardState;

afterEach(() => {
  card.value = null;
});

describe('createFocusRefresh', () => {
  it('reads at most once every few seconds', () => {
    let t = 1000;
    const read = vi.fn(async () => undefined);
    const focus = createFocusRefresh(() => t, read);
    card.value = ready();
    focus();
    t += 1000;
    focus();
    expect(read).toHaveBeenCalledTimes(1);
    t += REFRESH_GAP_MS;
    focus();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('not while writing, not for a snapshot, not without a card', () => {
    const read = vi.fn(async () => undefined);
    const focus = createFocusRefresh(() => 0, read);
    focus();
    card.value = ready('snapshot');
    focus();
    card.value = ready();
    const release = writeGuard.hold('tracks');
    focus();
    release();
    expect(read).not.toHaveBeenCalled();
    focus();
    expect(read).toHaveBeenCalledTimes(1);
  });
});
