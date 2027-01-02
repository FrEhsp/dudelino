import type JSZip from 'jszip';
import type { Dir } from '../../platform/types';
import type { FirmwareProfile } from './card';
import { innerFolders, parseNumberedAudio, systemTrackName, type ParsedTrackName, type SystemDirName } from './sd';
import { CLASSIC21_SOUNDS_URL, TNG_SYSTEM_SOUNDS } from './systemsounds';

/**
 * Installs the system announcements (folders mp3 and advert) from the
 * official TonUINO-TNG download. Both folders are replaced as a whole and
 * written in ascending order. The old ones go only once every new file is
 * unpacked and there is room for them.
 */

export const TNG_SOUNDS_URL = 'https://tonuino.github.io/TonUINO-TNG/sd-card.zip';

/** The announcements offered while an SD card is set up, one set per firmware. */
export const SOUND_SETS: Record<FirmwareProfile, { url: string; label: string; version: string }> = {
  tng: { url: TNG_SOUNDS_URL, label: 'Für TonUINO TNG', version: TNG_SYSTEM_SOUNDS.version },
  classic21: { url: CLASSIC21_SOUNDS_URL, label: 'Für TonUINO 2.1', version: '2.1' },
};

export interface SoundFile {
  dir: SystemDirName;
  number: number;
  /** Name inside the zip, e.g. "0300_new_tag.mp3". */
  original: string;
  /** Text after the number, e.g. "_new_tag". */
  suffix: string;
  ext: ParsedTrackName['ext'];
  entry: JSZip.JSZipObject;
}

export interface SoundPackage {
  files: SoundFile[];
  bytes: number;
}

/** Reads the zip and finds mp3/ and advert/ at any depth ("sd-card/mp3/0001.mp3"). */
export async function readSoundPackage(zipBytes: Uint8Array): Promise<SoundPackage> {
  const { default: JSZipLib } = await import('jszip');
  const zip = await JSZipLib.loadAsync(zipBytes);
  const files: SoundFile[] = [];
  let bytes = 0;
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue;
    const parts = entry.name.split('/');
    const name = parts.pop()!;
    const dir = parts.pop()?.toLowerCase();
    if (dir !== 'mp3' && dir !== 'advert') continue;
    if (name.startsWith('._') || parts.includes('__MACOSX')) continue;
    const parsed = parseNumberedAudio(name);
    if (!parsed) continue;
    files.push({ dir, number: parsed.number, original: name, suffix: parsed.suffix, ext: parsed.ext, entry });
    bytes += (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0;
  }
  if (!files.some((f) => f.dir === 'mp3') || !files.some((f) => f.dir === 'advert')) {
    throw new Error('Die Datei enthält keine Systemansagen (Ordner mp3 und advert fehlen).');
  }
  files.sort((a, b) => (a.dir === b.dir ? a.number - b.number : a.dir === 'mp3' ? -1 : 1));
  return { files, bytes };
}

export interface InstallProgress {
  done: number;
  total: number;
  current: string;
}

export async function installSystemSounds(
  root: Dir,
  pkg: SoundPackage,
  opts: { onProgress?: (p: InstallProgress) => void; signal?: AbortSignal; freeBytes?: number; clusterSize?: number } = {},
): Promise<{ written: number }> {
  let written = 0;
  const total = pkg.files.length;
  // Both folders go as a whole. Folders of titles someone put into them would go with them: nothing is touched then.
  const kept: string[] = [];
  for (const e of await root.list()) {
    if (e.kind !== 'directory' || !/^(mp3|advert)$/i.test(e.name)) continue;
    const dir = await root.dir(e.name);
    for (const f of await innerFolders(dir, await dir.list())) kept.push(`${e.name}/${f.name}`);
  }
  if (kept.length) {
    throw new Error(`Zwischen den Ansagen ${kept.length === 1 ? 'liegt ein Ordner' : 'liegen Ordner'} mit Titeln: ${kept.slice(0, 5).join(', ')}${kept.length > 5 ? ' …' : ''}. Beim Aufspielen ${kept.length === 1 ? 'ginge er' : 'gingen sie'} verloren. Zuerst unter „SD-Karte prüfen“ nachsehen.`);
  }
  // A damaged download and a full card show before anything is deleted.
  const unpacked = new Map<SoundFile, Uint8Array>();
  for (const f of pkg.files) {
    opts.signal?.throwIfAborted();
    unpacked.set(f, await f.entry.async('uint8array').catch((e: unknown) => Promise.reject(new Error(`In der ZIP-Datei ist ${f.original} beschädigt. Nichts geändert.`, { cause: e }))));
  }
  if (opts.freeBytes !== undefined) {
    const cluster = opts.clusterSize || 4096;
    const on = (sizes: number[]) => sizes.reduce((n, s) => n + Math.ceil(s / cluster) * cluster, 0);
    let free = opts.freeBytes;
    for (const e of await root.list()) if (e.kind === 'directory' && /^(mp3|advert)$/i.test(e.name)) free += on((await (await root.dir(e.name)).list()).map((x) => x.size ?? 0));
    const missing = on([...unpacked.values()].map((b) => b.length)) - free;
    if (missing > 0) throw new Error(`Auf der SD-Karte fehlen ${Math.ceil(missing / 1e6)} MB Platz für die Ansagen. Nichts geändert.`);
  }
  for (const dirName of ['mp3', 'advert'] as const) {
    // Find the folder whatever its case and replace it.
    const existing = (await root.list()).find((e) => e.kind === 'directory' && e.name.toLowerCase() === dirName);
    if (existing) await root.remove(existing.name, { recursive: true });
    const dir = await root.dir(dirName, { create: true });
    const seen = new Set<number>();
    for (const f of pkg.files) {
      if (f.dir !== dirName) continue;
      opts.signal?.throwIfAborted();
      // The download has a few numbers twice in some versions; the first one wins.
      if (seen.has(f.number)) continue;
      seen.add(f.number);
      const name = soundFileName(f);
      opts.onProgress?.({ done: written, total, current: `${dirName}/${name}` });
      await dir.write(name, unpacked.get(f)!);
      written++;
    }
  }
  opts.onProgress?.({ done: total, total, current: '' });
  return { written };
}

/**
 * The name on the card: the four-digit number alone, "0300.mp3" for
 * "0300_new_tag.mp3" or "300_neue_karte.mp3". Some players (the AiO board,
 * the LKP player) find announcements only under the pure number, so the
 * text after it is dropped, whatever the setting for tracks says.
 */
export function soundFileName(f: Pick<SoundFile, 'number' | 'ext'>): string {
  return systemTrackName(f.number, f.ext);
}

/**
 * Without a network fetch only says "Failed to fetch" (in English). Says it
 * in plain words instead; a cancel stays a cancel.
 */
function offline(e: unknown): unknown {
  if (e instanceof DOMException && e.name === 'AbortError') return e;
  return new Error('Die Ansagen ließen sich nicht herunterladen.', { cause: e });
}

/** Downloads with progress. `fetchFn` is the platform's fetch (no CORS limits on desktop). */
export async function downloadWithProgress(
  fetchFn: (url: string, init?: RequestInit) => Promise<Response>,
  url: string,
  onProgress?: (received: number, total?: number) => void,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  let res: Response;
  try {
    res = await fetchFn(url, { signal });
  } catch (e) {
    throw offline(e);
  }
  if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}).`);
  const total = Number(res.headers.get('content-length')) || undefined;
  if (!res.body) {
    let b: Uint8Array;
    try {
      b = new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      throw offline(e);
    }
    onProgress?.(b.length, b.length);
    return b;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    let chunk: ReadableStreamReadResult<Uint8Array>;
    try {
      chunk = await reader.read();
    } catch (e) {
      throw offline(e);
    }
    const { value, done } = chunk;
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress?.(received, total);
  }
  const out = new Uint8Array(received);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Loads the announcements of one firmware. GitHub sends the ones of 2.1
 * without a CORS header: a WebView cannot read them, the desktop app's
 * backend can (`native`, sources_net.rs). It hands redirects back.
 */
export async function downloadSounds(set: FirmwareProfile, nets: { fetch: Fetch; native?: Fetch }, onProgress?: (received: number, total?: number) => void, signal?: AbortSignal): Promise<Uint8Array> {
  const native = set === 'classic21' ? nets.native : undefined;
  const ask: Fetch = native
    ? async (url, init) => {
        const r = await native(url, init);
        const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
        return next ? native(new URL(next, url).href, init) : r;
      }
    : nets.fetch;
  return downloadWithProgress(ask, SOUND_SETS[set].url, onProgress, signal);
}
