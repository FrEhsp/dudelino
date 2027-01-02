/**
 * Titles without a name ("Track 01") are looked up by their sound while the
 * review is looked at, one album after the other. Nothing is
 * changed by it: the review says how many were recognised and offers them.
 * Quiet when it does not work: the button for searching is there as always.
 */
import { effect, signal } from '@preact/signals';
import { plat } from '../../app/state';
import { isNamelessTitle } from '../../core/library/tidy';
import { hasAlbumCuts, type DraftTrack } from '../../core/library/grouping';
import { recogniseSounds, type SoundList, type SoundRun } from '../../core/library/soundlookup';
import type { ByteSource } from '../../platform/types';
import { session, type ImportAlbum } from './session';

/** More titles than that in one album are recognised when asked to. */
const MAX_TITLES = 120;

export interface SoundAhead {
  /** Which files it is about (`soundKey`). */
  key: string;
  /** What was heard: the dialog goes on from here. */
  run: SoundRun;
  /** Titles looked at, and how many there are. */
  done: number;
  count: number;
  /** When it is ready: how many were recognised. */
  found?: number;
}

/** One per album (its id) that is being looked at or is ready. */
export const soundAheads = signal<ReadonlyMap<string, SoundAhead>>(new Map());

/** What a file is called in the suggestions. */
export const soundFile = (t: DraftTrack): string => t.source.relativePath ?? t.source.name;
/** A cut title is only in memory: its file from before sounds the same. */
export const soundSource = (t: DraftTrack): { source: ByteSource; durationSec?: number } => {
  const before = t.source.path ? undefined : t.trimmed;
  return before ? { source: before.source, durationSec: before.info?.durationSec } : { source: t.source, durationSec: t.info?.durationSec };
};
/** The titles to recognise: those without a name, or all when every one has one. */
export function soundTracks(a: Pick<ImportAlbum, 'tracks'>): DraftTrack[] {
  const nameless = a.tracks.some((t) => isNamelessTitle(t.title));
  return a.tracks.filter((t) => !hasAlbumCuts(t) && (!nameless || isNamelessTitle(t.title)));
}
const soundKey = (tracks: readonly DraftTrack[]) => tracks.map(soundFile).join('\n');

/** What was heard ahead about this album, when it is still about the same files. */
export function soundAheadOf(a: Pick<ImportAlbum, 'id' | 'tracks'>): SoundAhead | undefined {
  const s = soundAheads.value.get(a.id);
  return s && s.key === soundKey(soundTracks(a)) ? s : undefined;
}

const wants = (a: ImportAlbum) => {
  if (a.append || a.unchanged || !a.tracks.some((t) => isNamelessTitle(t.title))) return false;
  const n = soundTracks(a).length;
  return n > 0 && n <= MAX_TITLES;
};

/** Starts it for the whole run of the app; returns how to stop it. */
export function soundAhead(list: () => SoundList): () => void {
  let now: { id: string; key: string; ctrl: AbortController } | undefined;
  let wanted: ImportAlbum[] = [];
  /** Ready, or not to be tried again. */
  const over = new Set<string>();
  const put = (id: string, s?: SoundAhead) => {
    const m = new Map(soundAheads.peek());
    if (s) m.set(id, s);
    else m.delete(id);
    soundAheads.value = m;
  };

  const next = () => {
    if (now) return;
    const a = wanted.find((x) => !over.has(`${x.id}\n${soundKey(soundTracks(x))}`));
    if (!a) return;
    const tracks = soundTracks(a);
    const key = soundKey(tracks);
    const ctrl = new AbortController();
    const mine = (now = { id: a.id, key, ctrl });
    const run: SoundRun = { prints: [], found: [] };
    const state: SoundAhead = { key, run, done: 0, count: tracks.length };
    put(a.id, state);
    void (async () => {
      try {
        const { fingerprintOf } = await import('../../core/audio/fingerprint');
        const answer = await recogniseSounds(
          list(),
          run,
          tracks.length,
          async (i) => {
            const { source, durationSec } = soundSource(tracks[i]);
            try {
              const pcm = await plat().audio.openPcm(source, { signal: ctrl.signal });
              try {
                const f = await fingerprintOf(pcm, { signal: ctrl.signal });
                return f && { ...f, durationSec: durationSec ?? f.durationSec };
              } finally {
                await pcm.close();
              }
            } catch (e) {
              if (ctrl.signal.aborted) throw e;
              return undefined;
            }
          },
          { signal: ctrl.signal, onFile: (i) => put(a.id, { ...state, done: i }) },
        );
        over.add(`${a.id}\n${key}`);
        const found = tracks.length === 1 ? Number(answer.choices[0].length > 0) : answer.hits.filter(Boolean).length;
        put(a.id, { ...state, done: tracks.length, found });
      } catch {
        // Stopped, no network, a web filter: as if it had not been tried.
        if (!ctrl.signal.aborted) over.add(`${a.id}\n${key}`);
        put(a.id);
      } finally {
        if (now === mine) now = undefined;
        next();
      }
    })();
  };

  const stop = effect(() => {
    const s = session.value;
    wanted = s.phase === 'review' && (typeof navigator === 'undefined' || navigator.onLine !== false) ? s.albums.filter(wants) : [];
    const on = now && wanted.find((a) => a.id === now!.id);
    if (now && (!on || soundKey(soundTracks(on)) !== now.key)) now.ctrl.abort();
    for (const id of soundAheads.peek().keys()) if (!s.albums.some((a) => a.id === id)) put(id);
    next();
  });
  return () => {
    stop();
    wanted = [];
    now?.ctrl.abort();
  };
}
