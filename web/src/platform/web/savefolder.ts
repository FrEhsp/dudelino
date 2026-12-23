import type { Dir, SaveFolderPurpose } from '../types';
import { CardGate, CardLock } from './cardgate';
import { FsaDir } from './fsa';

/**
 * A folder the app may write into that is not the SD card: a place on the
 * computer for a backup, or another card to copy folders to. Chrome keeps a
 * separate start folder for each purpose. Unlike WebVolumes.pick() nothing
 * is stored, so the folder never shows up as an SD card. The other card gets
 * a gate all the same: swapped while a copy runs, the next one gets nothing.
 */

interface PickerHost {
  showDirectoryPicker?: (options?: DirectoryPickerOptions) => Promise<FileSystemDirectoryHandle>;
}

const PICKER_ID: Record<SaveFolderPurpose, string> = { backup: 'tonuino-backup', copy: 'tonuino-copy', export: 'tonuino-export' };

export async function pickSaveFolder(opts: { purpose?: SaveFolderPurpose } = {}, host: PickerHost | undefined = typeof window === 'undefined' ? undefined : (window as PickerHost)): Promise<Dir | null> {
  if (!host?.showDirectoryPicker) return null;
  try {
    const handle = await host.showDirectoryPicker({ id: PICKER_ID[opts.purpose ?? 'backup'], mode: 'readwrite' });
    return new FsaDir(handle, undefined, opts.purpose === 'copy' ? new CardGate(handle, new CardLock(`copy-${Date.now()}`), { gone: () => undefined }) : undefined);
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') return null;
    if (e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) {
      throw new Error('Speichern in diesem Ordner nicht erlaubt. Manche Ordner sperrt der Browser ganz, ein neuer Ordner unter „Dokumente“ geht meist.');
    }
    throw e;
  }
}

/** Whether `inner` is `outer` or lies inside it; null for folders that are not from the browser's folder access. */
export async function fsaWithin(inner: Dir, outer: Dir): Promise<boolean | null> {
  if (!(inner instanceof FsaDir) || !(outer instanceof FsaDir)) return null;
  try {
    if (await outer.handle.isSameEntry(inner.handle)) return true;
    return (await outer.handle.resolve(inner.handle)) !== null;
  } catch {
    return null;
  }
}
