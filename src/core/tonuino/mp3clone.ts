/**
 * A copied MP3 player in the box: the box counts the tracks of a folder
 * through its MP3 player, and some copies of the DFPlayer count wrong. Then
 * the box skips tracks, stops early or plays the wrong one, and the SD card
 * is fine. The app compares what the box logged per folder ("folder-tracks"
 * in the Box-Logbuch) with the open SD card.
 *
 * Patterns from the forum:
 * - TD5580A: says 2 tracks for every folder. No firmware helps; another
 *   player does.
 * - GD3200B/GD3200D: says the number of folder 01 for every folder. This
 *   file only counts; which chip that is and what helps is the rule of
 *   core/firmware/mp3chip.ts (suggestChip), fed with chipEvidence().
 * - GD3200B again: in other boxes it says the number of the folder played or
 *   copied last, often that of "mp3" (263, 332: more than a folder can
 *   hold), and another one the next time.
 * - MH2024K-24SS: starts tracks so late that the box skips one after the
 *   other. A loose busy wire or files in pieces on the SD card do the same,
 *   so the advice names them too.
 * Any other difference can be a copy too, or another SD card than the one in
 * the box; the text says both.
 */
import type { BoxInfo } from '../firmware/bootlog';
import { CHIP_TEXTS, SKIPPED_MIN, suggestChip, type ChipEvidence, type ChipSuggestion, type Mp3Chip } from '../firmware/mp3chip';

/** 'foreign-count' and 'skips' show in the log alone, without the SD card. */
export type ClonePattern = 'always-two' | 'folder-one' | 'mismatch' | 'foreign-count' | 'skips';

export interface FolderCount {
  folder: number;
  /** What the box said. */
  box: number;
  /** Tracks on the SD card. */
  sd: number;
}

export interface CloneFinding {
  pattern: ClonePattern;
  /** The folders the counts differ in, by number. */
  differ: FolderCount[];
  /** How many folders were compared. */
  compared: number;
  /** 'foreign-count': the folder and what the box said for it, in this order. */
  counts?: { folder: number; box: number[] };
  /** 'skips': tracks skipped in a row. */
  skipped?: number;
}

/** Compares the box's counts with the SD card's; undefined when they agree or nothing can be compared. */
export function detectClonePlayer(boxCounts: Readonly<Record<number, number>>, sdCounts: ReadonlyMap<number, number>): CloneFinding | undefined {
  const both: FolderCount[] = [];
  for (const [key, box] of Object.entries(boxCounts)) {
    const folder = Number(key);
    const sd = sdCounts.get(folder);
    if (sd === undefined || sd === 0) continue;
    both.push({ folder, box, sd });
  }
  both.sort((a, b) => a.folder - b.folder);
  const differ = both.filter((c) => c.box !== c.sd);
  if (!differ.length) return undefined;
  const compared = both.length;
  if (compared >= 2 && both.every((c) => c.box === 2)) return { pattern: 'always-two', differ, compared };
  const one = sdCounts.get(1);
  if (one !== undefined && differ.some((c) => c.folder !== 1) && both.every((c) => c.box === one)) return { pattern: 'folder-one', differ, compared };
  return { pattern: 'mismatch', differ, compared };
}

/** More tracks than 001 to 255: the count of another folder ("mp3"), unless the card really has them. */
const FOLDER_MAX = 255;

/**
 * What the log of the box tells about its MP3 player, with the SD card when it is open (`sdCounts`), else from the log
 * alone. The clearest sign first; undefined when nothing points to the player.
 */
export function playerFinding(info: Pick<BoxInfo, 'folderTracks' | 'folderCounts' | 'skippedTracks'>, sdCounts?: ReadonlyMap<number, number>): CloneFinding | undefined {
  const compared = sdCounts ? detectClonePlayer(info.folderTracks, sdCounts) : undefined;
  if (compared && compared.pattern !== 'mismatch') return compared;
  for (const [key, counts] of Object.entries(info.folderCounts ?? {})) {
    const folder = Number(key), sd = sdCounts?.get(folder);
    if (counts.length > 1 || (counts[0] > FOLDER_MAX && counts[0] !== sd)) return { pattern: 'foreign-count', differ: [], compared: 1, counts: { folder, box: [...counts] } };
  }
  if (compared) return compared;
  const skipped = info.skippedTracks ?? 0;
  return skipped >= SKIPPED_MIN ? { pattern: 'skips', differ: [], compared: 0, skipped } : undefined;
}

/** What the counts tell suggestChip. */
export function chipEvidence(f: CloneFinding): ChipEvidence {
  if (f.pattern === 'folder-one') return { sameCountEveryFolder: true };
  if (f.pattern === 'foreign-count') return { foreignCount: true };
  return f.pattern === 'skips' ? { skippedTracks: f.skipped } : {};
}

export interface CloneAdvice {
  title: string;
  text: string;
  example: string;
  /** What helps, when no chip firmware does. */
  remedy?: string;
  /** A firmware for the player's chip helps (Firmware-Baukasten). */
  chip?: ChipSuggestion & { look?: string };
}

/** What the finding means, in plain German. `current`: the chip the box's firmware is already made for, when known. */
export function cloneAdvice(f: CloneFinding, current?: Mp3Chip): CloneAdvice {
  if (f.pattern === 'skips' || f.pattern === 'foreign-count') return logAdvice(f, current);
  const first = f.differ[0];
  const example = `Ordner ${String(first.folder).padStart(2, '0')}: Die Box zählt ${first.box} Titel, auf der SD-Karte sind ${first.sd}.`;
  const other = 'Abhilfe: ein anderer MP3-Player (wer die Box gebaut hat, weiß mehr). Die SD-Karte bleibt, wie sie ist.';
  if (f.pattern === 'always-two') {
    return {
      title: 'Vermutlich ein nachgebauter MP3-Player',
      text: 'Die Box meldet für jeden Ordner 2 Titel. So zählt ein nachgebauter Player (TD5580A). Die Box spielt dann nur die ersten Titel.',
      example,
      remedy: other,
    };
  }
  const suggestion = suggestChip({ ...chipEvidence(f), current });
  if (suggestion) {
    return {
      title: 'Vermutlich ein nachgebauter MP3-Player',
      text: `${suggestion.reason} Die Box springt dann oder hört zu früh auf.`,
      example,
      chip: { ...suggestion, look: CHIP_TEXTS[suggestion.chip].look },
    };
  }
  return {
    title: 'Die Box zählt anders als die SD-Karte',
    text: 'Steckt diese SD-Karte gerade in der Box? Dann zählt ihr MP3-Player falsch. Das machen manche nachgebauten Player. Die Box springt dann oder spielt Titel nicht.',
    example,
    remedy: other,
  };
}

/** The advice for what the log alone shows. */
function logAdvice(f: CloneFinding, current?: Mp3Chip): CloneAdvice {
  const suggestion = suggestChip({ ...chipEvidence(f), current });
  const chip = suggestion && { ...suggestion, look: CHIP_TEXTS[suggestion.chip].look };
  if (f.pattern === 'skips') {
    return {
      title: 'Die Box überspringt Titel',
      text: suggestion?.reason ?? 'Der MP3-Player startet Titel zu langsam. Die Box hält sie für beendet und springt weiter.',
      example: `${f.skipped} Titel hintereinander waren gleich nach dem Start zu Ende.`,
      chip,
      remedy: `${chip ? 'Steht etwas anderes auf dem Chip' : 'Hilft die Firmware für den Chip nicht'}: Das Kabel von BUSY am MP3-Player prüfen und die SD-Karte neu aufbauen.`,
    };
  }
  const { folder, box } = f.counts!;
  const nr = `Ordner ${String(folder).padStart(2, '0')}`;
  return {
    title: 'Vermutlich ein nachgebauter MP3-Player',
    text: `${suggestion?.reason ?? 'Der MP3-Player nennt die Titelzahl eines anderen Ordners.'} Die Box springt dann oder hört zu früh auf.`,
    example: box.length > 1 ? `${nr}: Die Box zählt erst ${box[0]} Titel, dann ${box[1]}.` : `${nr}: Die Box zählt ${box[0]} Titel. In einen Ordner passen nur ${FOLDER_MAX}.`,
    chip,
    remedy: chip ? undefined : 'Abhilfe: ein anderer MP3-Player.',
  };
}
