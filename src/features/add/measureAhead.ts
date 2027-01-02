/**
 * Measures the loudness of the picked files while the review is looked at,
 * one file after the other, so the transfer starts with the files instead of
 * the measuring. What is not ready when "übertragen" is pressed is measured
 * by the transfer as always; the file being measured just then is waited for.
 */
import { effect } from '@preact/signals';
import { settings } from '../../app/state';
import { plat } from '../../app/state';
import type { AudioAnalysis, ByteSource } from '../../platform/types';
import { session, type ImportSession } from './session';
import { measuredOf, rememberMeasured, setMeasuringNow } from './wholeAlbum';

/** So much playing time is measured ahead: the measurements stay in memory (about 3 MB an hour). */
const MAX_AHEAD_SEC = 4 * 3600;

/** The files the transfer will measure, in its order, up to the limit. */
export function toMeasureAhead(s: Pick<ImportSession, 'albums'>, normalizeLoudness: boolean): ByteSource[] {
  const out: ByteSource[] = [];
  let sec = 0;
  for (const a of [...s.albums].sort((x, y) => x.target - y.target)) {
    if (!(normalizeLoudness && !a.unchanged && !a.resume?.gain)) continue;
    for (const t of a.tracks) {
      sec += t.info?.durationSec ?? t.source.size / 16_000;
      if (sec > MAX_AHEAD_SEC) return out;
      out.push(t.source);
    }
  }
  return out;
}

/** Starts it for the whole run of the app; returns how to stop it. */
export function measureAhead(): () => void {
  /** Files it could not measure: the transfer says what is wrong with them. */
  const failed = new WeakSet<ByteSource>();
  let now: { source: ByteSource; ctrl: AbortController } | undefined;
  let wanted: ByteSource[] = [];

  const next = () => {
    if (now) return;
    const source = wanted.find((s) => !measuredOf(s) && !failed.has(s));
    if (!source) return;
    const ctrl = new AbortController();
    const listeners = new Set<(fraction: number) => void>();
    now = { source, ctrl };
    const run: Promise<AudioAnalysis | undefined> = (async () => {
      try {
        const analysis = await plat().audio.analyze(source, (f) => listeners.forEach((tell) => tell(f)), ctrl.signal);
        if (ctrl.signal.aborted) return undefined;
        rememberMeasured(source, analysis);
        return analysis;
      } catch {
        if (!ctrl.signal.aborted) failed.add(source);
        return undefined;
      } finally {
        now = undefined;
        setMeasuringNow(undefined);
        next();
      }
    })();
    if (now) setMeasuringNow({ source, run, listeners });
  };

  const stop = effect(() => {
    const s = session.value;
    // The transfer has started: it takes over, also the file being measured.
    if (s.phase === 'writing') {
      wanted = [];
      return;
    }
    // More files are being read: the running one goes on, the next waits, so the two do not slow each other down.
    if (s.phase === 'reading') {
      wanted = [];
      return;
    }
    wanted = s.phase === 'review' ? toMeasureAhead(s, settings.value.normalizeLoudness) : [];
    if (now && !wanted.includes(now.source)) now.ctrl.abort();
    next();
  });
  return () => {
    stop();
    wanted = [];
    now?.ctrl.abort();
  };
}
