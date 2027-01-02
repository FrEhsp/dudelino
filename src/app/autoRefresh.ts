import { useEffect } from 'preact/hooks';
import { card, rescan } from './state';
import { writeGuard } from './writeguard';

/** At most one read every so many ms when the window gets the focus back (as in the GTK app). */
export const REFRESH_GAP_MS = 5000;

/**
 * What to do when the window gets the focus back: reads the card again (something may have changed on it meanwhile),
 * at most every REFRESH_GAP_MS and never while the app writes to it. `now` and `read` are for tests.
 */
export function createFocusRefresh(now: () => number = () => Date.now(), read: () => Promise<unknown> = rescan): () => void {
  let last = -Infinity;
  return () => {
    const c = card.peek();
    // A snapshot does not change behind the app's back: nothing to look at again.
    if (c?.status !== 'ready' || c.volume.access === 'snapshot' || writeGuard.running.peek().length) return;
    const t = now();
    if (t - last < REFRESH_GAP_MS) return;
    last = t;
    void read().catch(() => undefined);
  };
}

/** Back in the window: the card is read again. */
export function useAutoRefresh() {
  useEffect(() => {
    const onFocus = createFocusRefresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);
}
