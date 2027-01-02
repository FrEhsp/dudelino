/**
 * "Jetzt aktualisieren" in the Windows and the Mac app (src-tauri/src/update.rs): the backend finds the newest release
 * itself, loads it, checks it and puts it in place of this one. The page only starts it and shows how far it is.
 */
import { Channel } from '@tauri-apps/api/core';
import type { SelfUpdate } from '../types';
import type { Bridge } from './bridge';

export class TauriSelfUpdate implements SelfUpdate {
  constructor(private readonly bridge: Bridge) {}

  possible(): Promise<boolean> {
    return this.bridge.call<boolean>('app', 'update_moeglich').catch(() => false);
  }

  async load(onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<string> {
    const events = new Channel<{ done: number; total: number }>();
    events.onmessage = (e) => onProgress(e.done, e.total);
    const stop = () => void this.discard();
    signal?.addEventListener('abort', stop, { once: true });
    try {
      return await this.bridge.call<string>('app', 'update_laden', { onProgress: events });
    } finally {
      signal?.removeEventListener('abort', stop);
    }
  }

  async discard(): Promise<void> {
    await this.bridge.call('app', 'update_abbrechen').catch(() => undefined);
  }

  async install(): Promise<void> {
    await this.bridge.call('app', 'update_einspielen');
  }

  async atExit(on: boolean): Promise<void> {
    await this.bridge.call('app', 'update_beim_beenden', { an: on });
  }

  metered(): Promise<boolean> {
    return this.bridge.call<boolean>('app', 'update_getaktet').catch(() => false);
  }

  attempt(): Promise<{ version: string; count: number } | null> {
    return this.bridge.call<{ version: string; count: number } | null>('app', 'update_versuch').catch(() => null);
  }
}
