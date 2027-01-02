import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_TRIES, mayAuto, nextAttempt, noticeWanted } from '../../src/app/autoupdate';
import { signedSum } from '../../src/app/updateself';

const release = { version: '0.7.0', url: 'https://github.com/FrEhsp/dudelino/releases/tag/v0.7.0' };

describe('automatic updates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('are on until switched off', async () => {
    const saved: Record<string, string> = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved[k] ?? null, setItem: (k: string, v: string) => void (saved[k] = v) });
    vi.resetModules();
    let m = await import('../../src/app/autoupdate');
    expect(m.autoUpdate.value).toBe(true);
    m.setAutoUpdate(false);
    vi.resetModules();
    m = await import('../../src/app/autoupdate');
    expect(m.autoUpdate.value).toBe(false);
    m.setAutoUpdate(true);
    vi.resetModules();
    expect((await import('../../src/app/autoupdate')).autoUpdate.value).toBe(true);
  });

  it('take only a newer version, only where the app can, and not over and over', () => {
    const on = { on: true, able: true };
    expect(mayAuto(release, '0.6.17', on)).toBe(true);
    expect(mayAuto(release, '0.7.0', on)).toBe(false);
    expect(mayAuto(null, '0.6.17', on)).toBe(false);
    expect(mayAuto(release, '0.6.17', { ...on, on: false })).toBe(false);
    expect(mayAuto(release, '0.6.17', { ...on, able: false })).toBe(false);
    let attempt = nextAttempt({ version: '0.6.17', count: 9 }, '0.7.0');
    expect(attempt).toEqual({ version: '0.7.0', count: 1 });
    for (; attempt.count < MAX_TRIES; attempt = nextAttempt(attempt, '0.7.0')) expect(mayAuto(release, '0.6.17', { ...on, attempt })).toBe(true);
    expect(mayAuto(release, '0.6.17', { ...on, attempt })).toBe(false);
    // The next version gets its own tries.
    expect(mayAuto({ ...release, version: '0.7.1' }, '0.6.17', { ...on, attempt })).toBe(true);
  });

  it('hide the notice only while they take care of this version', () => {
    expect(noticeWanted({ kind: 'off' }, '0.7.0')).toBe(true);
    expect(noticeWanted({ kind: 'loading', version: '0.7.0' }, '0.7.0')).toBe(false);
    expect(noticeWanted({ kind: 'ready', version: '0.7.0' }, '0.7.0')).toBe(false);
    expect(noticeWanted({ kind: 'ready', version: '0.7.0' }, '0.7.1')).toBe(true);
    expect(noticeWanted({ kind: 'failed', version: '0.7.0' }, '0.7.0')).toBe(true);
  });
});

describe('the signed list of checksums', () => {
  const a = 'a'.repeat(64), b = 'b'.repeat(64);
  const list = `Dudelino 0.7.0\n${a}  Dudelino-Linux.deb\n${b}  Dudelino-Fedora.rpm\n`;
  it('names one checksum for one file of one version', () => {
    expect(signedSum(list, '0.7.0', 'Dudelino-Linux.deb')).toBe(a);
    expect(signedSum(list, '0.7.0', 'Dudelino-Fedora.rpm')).toBe(b);
    for (const [l, v, f] of [[list, '0.7.1', 'Dudelino-Linux.deb'], [list, '0.7.0', 'Linux.deb'], [list + `${b}  Dudelino-Linux.deb\n`, '0.7.0', 'Dudelino-Linux.deb'], ['', '0.7.0', 'Dudelino-Linux.deb'], [`<html>${list}`, '0.7.0', 'Dudelino-Linux.deb']]) {
      expect(() => signedSum(l, v, f)).toThrow(expect.objectContaining({ code: 'update-unsigned' }));
    }
  });
});
