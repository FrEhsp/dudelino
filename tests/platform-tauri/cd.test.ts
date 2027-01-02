/** The desktop bridge to the CD drive (src-tauri/src/cd.rs), against a fake IPC. */
import { describe, expect, it } from 'vitest';
import { createTauriPlatform } from '../../src/platform/tauri';
import { EVENT_CD_PROGRESS, TauriCd } from '../../src/platform/tauri/cd';
import { FakeIpc, fakeBridge } from './fake-ipc';

const FILE = { path: '/c/cd-1-2.wav', name: 'cd-1-2.wav', size: 44, badSec: 0.5 };
const argsOf = (ipc: FakeIpc, cmd: string) => ipc.calls.filter((c) => c.cmd === cmd).map((c) => c.args as Record<string, unknown>);

describe('TauriCd', () => {
  it('reads a title into a file with the names of the page, and tells how far it is', async () => {
    const { ipc, bridge } = fakeBridge();
    ipc.on('cd_read', (a) => {
      const { job } = a as { job: string };
      ipc.emit(EVENT_CD_PROGRESS, { job: 'other', done: 1, total: 2, bad: 0 });
      ipc.emit(EVENT_CD_PROGRESS, { job, done: 30, total: 40, bad: 0 });
      return FILE;
    });
    const told: number[] = [];
    const r = await new TauriCd(bridge).read('/dev/sr0', '1+1', 3, { name: '03 Lied.wav', relativePath: 'CD/03 Lied.wav', onProgress: (f) => told.push(f) });
    expect(r.source).toMatchObject({ name: '03 Lied.wav', relativePath: 'CD/03 Lied.wav', path: FILE.path, size: 44 });
    expect([r.badSec, told]).toEqual([0.5, [0.75]]);
    expect(argsOf(ipc, 'cd_read')).toMatchObject([{ drive: '/dev/sr0', toc: '1+1', track: 3 }]);
  });

  it('stops the drive when aborted, and deletes a file that was ready just then', async () => {
    const { ipc, bridge } = fakeBridge();
    const ctl = new AbortController();
    ipc.on('cd_cancel', () => null).on('cd_remove', () => null).on('cd_read', () => (ctl.abort(), FILE));
    await expect(new TauriCd(bridge).read('d', 't', 1, { name: 'a', relativePath: 'a', signal: ctl.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(argsOf(ipc, 'cd_cancel')[0].job).toBe(argsOf(ipc, 'cd_read')[0].job);
    expect(argsOf(ipc, 'cd_remove')).toEqual([{ path: FILE.path }]);
  });

  it('passes the reasons on', async () => {
    const { ipc, bridge } = fakeBridge();
    ipc.on('cd_read', () => {
      throw { code: 'disc-gone', detail: 'x' };
    });
    await expect(new TauriCd(bridge).read('d', 't', 1, { name: 'a', relativePath: 'a' })).rejects.toMatchObject({ code: 'disc-gone', message: 'Die CD ist nicht mehr im Laufwerk.' });
    ipc.on('cd_look', () => ({ drives: [], freeBytes: null }));
    expect(await new TauriCd(bridge).look()).toEqual({ drives: [] });
  });

  it('is part of the desktop platform only where the app is built for it', () => {
    expect(!!createTauriPlatform({ ipc: new FakeIpc(), os: 'windows' }).cd).toBe(__DESKTOP_BUILD__);
  });
});
