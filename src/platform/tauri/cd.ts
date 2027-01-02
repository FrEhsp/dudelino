/**
 * Audio CDs in the computer's drive (see src-tauri/src/cd.rs).
 *
 *   cd_look, cd_read (+ "cd-progress", cd_cancel), cd_remove, cd_eject
 */
import type { ByteSource, CdAccess, CdDrive, CdReadOptions, CdSound } from '../types';
import { uniqueId, type Bridge } from './bridge';
import { abortReason } from './errors';
import { PathByteSource } from './fs';

export const EVENT_CD_PROGRESS = 'cd-progress';

interface LookDto {
  drives: CdDrive[];
  freeBytes: number | null;
}

interface FileDto {
  path: string;
  name: string;
  size: number;
  badSec: number;
}

interface ProgressDto {
  job: string;
  done: number;
  total: number;
  bad: number;
}

export class TauriCd implements CdAccess {
  constructor(private readonly bridge: Bridge) {}

  async look(): Promise<{ drives: CdDrive[]; freeBytes?: number }> {
    const dto = await this.bridge.call<LookDto>('cd', 'cd_look');
    return { drives: dto.drives, ...(dto.freeBytes === null ? {} : { freeBytes: dto.freeBytes }) };
  }

  async read(drive: string, toc: string, track: number, opts: CdReadOptions): Promise<CdSound> {
    if (opts.signal?.aborted) throw abortReason(opts.signal);
    const job = uniqueId('cd');
    const stop = () => void this.bridge.call('cd', 'cd_cancel', { job }).catch(() => undefined);
    const unlisten = await this.bridge.ipc.listen<ProgressDto>(EVENT_CD_PROGRESS, (p) => {
      if (p.job === job) opts.onProgress?.(p.total ? p.done / p.total : 1);
    });
    opts.signal?.addEventListener('abort', stop, { once: true });
    try {
      if (opts.signal?.aborted) throw abortReason(opts.signal);
      const f = await this.bridge.call<FileDto>('cd', 'cd_read', { drive, toc, track, job });
      const source = new PathByteSource(this.bridge, { path: f.path, size: f.size, name: opts.name, relativePath: opts.relativePath });
      if (opts.signal?.aborted) {
        void this.remove(source).catch(() => undefined);
        throw abortReason(opts.signal);
      }
      return { source, badSec: f.badSec };
    } catch (e) {
      throw opts.signal?.aborted ? abortReason(opts.signal) : e;
    } finally {
      opts.signal?.removeEventListener('abort', stop);
      unlisten();
    }
  }

  named(source: ByteSource, names: Pick<CdReadOptions, 'name' | 'relativePath'>): ByteSource {
    return source.path ? new PathByteSource(this.bridge, { path: source.path, size: source.size, ...names }) : source;
  }

  async remove(source: ByteSource): Promise<void> {
    if (source.path) await this.bridge.call('cd', 'cd_remove', { path: source.path });
  }

  async eject(drive: string): Promise<void> {
    await this.bridge.call('cd', 'cd_eject', { drive });
  }
}
