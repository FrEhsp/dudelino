/**
 * "Lautstärke anpassen" for many folders in one run (forum 14978#68–73): each
 * is measured, planned, written and checked like one folder in its own
 * dialog (folderSound.ts), one after the other. A folder keeps the level it
 * was given on purpose (levelOffsetDb). Stopping ends the run after the
 * folder that is being written, so no album is left half changed. The first
 * error on the card stops it too: the next folder would only fail as well.
 */
import { isAbortError } from '../../core/audio';
import type { CatalogFolder } from '../../core/tonuino/catalog';
import type { AudioBackend, Dir } from '../../platform/types';
import { cardLoudnessGroups, measureFolder, planLevel, runFolderPlan, type FolderRun } from './folderSound';
import { levelOffsetOf } from './levelOffset';

/** What became of one folder. */
export interface LevelledFolder {
  number: number;
  /**
   * `quiet`: too quiet, but only converting would help, which the setting forbids.
   * `silent`: nothing in it could be measured. `gone`: not on the card any more.
   */
  outcome: 'changed' | 'already' | 'quiet' | 'silent' | 'gone' | 'failed';
  run: FolderRun;
  /** MP3s that could not be read or decoded: they stay as they are. */
  unread: string[];
  /** Files converted anew, not changed losslessly. */
  converted: number;
  error?: string;
}

export interface LevelManyProgress {
  /** Folders done, and in all. */
  done: number;
  total: number;
  folder: number;
  step: 'measure' | 'write';
  /** Of this folder, both steps together: 0 to 1. */
  fraction: number;
}

export interface LevelManyOptions {
  audio: AudioBackend;
  boostQuietMp3: boolean;
  bitrateKbps: number;
  signal: AbortSignal;
  /** The folder as it is on the card when its turn comes: name, MP3 files, entry in the list; undefined when it is gone. */
  folder(number: number): { name: string; files: readonly string[]; entry?: Pick<CatalogFolder, 'kind' | 'levelOffsetDb'> } | undefined;
  /** Runs the work on one folder on the card, from its first byte read to its last written. */
  onCard(number: number, work: (root: Dir) => Promise<void>): Promise<void>;
  /** The first file of the folder is about to be written. */
  beforeWrite?(number: number): void;
  /** Files of the folder were written (inside onCard): bring the list up to date. Also called when the folder failed half-way. */
  afterWrite(number: number, dir: Dir, run: FolderRun): Promise<void>;
  onProgress?(p: LevelManyProgress): void;
}

/** Measuring decodes every title, writing changes a few bytes in it. */
const MEASURE_SHARE = 0.7;

export async function levelFolders(numbers: readonly number[], o: LevelManyOptions): Promise<{ folders: LevelledFolder[]; stopped: boolean }> {
  const folders: LevelledFolder[] = [];
  for (const [done, number] of numbers.entries()) {
    if (o.signal.aborted) return { folders, stopped: true };
    const report = (step: LevelManyProgress['step'], f: number) => o.onProgress?.({ done, total: numbers.length, folder: number, step, fraction: step === 'measure' ? f * MEASURE_SHARE : MEASURE_SHARE + f * (1 - MEASURE_SHARE) });
    const f = o.folder(number);
    const r: LevelledFolder = { number, outcome: 'gone', run: { written: [], left: [] }, unread: [], converted: 0 };
    if (!f) {
      folders.push(r);
      continue;
    }
    report('measure', 0);
    try {
      await o.onCard(number, async (root) => {
        const dir = await root.dir(f.name);
        const files = await Promise.all(f.files.map(async (file) => ({ file, source: await dir.source(file) })));
        const measured = await measureFolder(files, o.audio, { analyze: true, signal: o.signal, onProgress: (x) => report('measure', x) });
        r.unread = measured.filter((m) => !m.index || !m.analysis).map((m) => m.file);
        const plan = planLevel(measured, { boostQuietMp3: o.boostQuietMp3, bitrateKbps: o.bitrateKbps, offsetDb: levelOffsetOf(f.entry), groups: cardLoudnessGroups(measured, f.entry) });
        if (plan.lufs === undefined) r.outcome = 'silent';
        else if (plan.already) r.outcome = 'already';
        else if (!plan.actions.some((a) => a.kind !== 'keep')) r.outcome = 'quiet';
        if (r.outcome !== 'gone') return;
        r.outcome = 'failed';
        o.beforeWrite?.(number);
        try {
          await runFolderPlan(dir, measured, plan, { audio: o.audio, signal: o.signal, whole: true, into: r.run, onFile: (n, total, x) => report('write', Math.min(1, (n + x) / Math.max(1, total))) });
        } finally {
          const converted = new Set(measured.flatMap((m, i) => (plan.actions[i].kind === 'convert' ? [m.file] : [])));
          r.converted = r.run.written.filter((w) => converted.has(w.file)).length;
          if (r.run.written.length) await o.afterWrite(number, dir, r.run);
        }
        if (r.run.written.length) r.outcome = 'changed';
      });
    } catch (e) {
      if (o.signal.aborted && isAbortError(e)) return { folders, stopped: true };
      folders.push({ ...r, outcome: 'failed', error: e instanceof Error ? e.message : String(e) });
      return { folders, stopped: true };
    }
    // Stopped before its first file was written: nothing happened to it.
    if (o.signal.aborted && r.outcome === 'failed') return { folders, stopped: true };
    folders.push(r);
  }
  return { folders, stopped: false };
}
