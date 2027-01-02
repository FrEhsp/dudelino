import { describe, expect, it } from 'vitest';
import { fehlercode, pickPackage, RELEASE_FILES, updateFehler } from '../../src/app/updateself';

const SUM = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const FILE = 'Dudelino-Linux.deb';
const answer = (tag: string, a: Record<string, unknown> = {}, r: Record<string, unknown> = {}) => ({
  tag_name: tag,
  assets: [
    { name: 'Dudelino-Mac.dmg', size: 5, digest: null, browser_download_url: `${RELEASE_FILES}${tag}/Dudelino-Mac.dmg` },
    { name: FILE, size: 3, digest: `sha256:${SUM}`, browser_download_url: `${RELEASE_FILES}${tag}/${FILE}`, ...a },
  ],
  ...r,
});
const code = (json: unknown, current = '0.6.4') => {
  try {
    pickPackage(json, FILE, current);
    return 'ok';
  } catch (e) {
    return fehlercode(e);
  }
};

describe('the package the app replaces itself with', () => {
  it('is the file of a newer release, with its checksum', () => {
    expect(pickPackage(answer('v0.10.0'), FILE, '0.6.4')).toEqual({ version: '0.10.0', url: `${RELEASE_FILES}v0.10.0/${FILE}`, size: 3, sha256: SUM });
    expect(code(answer('v1.0.0'))).toBe('ok');
  });

  it('is never the same, an older or an unfinished version', () => {
    for (const v of ['v0.6.4', 'v0.6.3', 'v0.5.10']) expect(code(answer(v)), v).toBe('update-none');
    expect(code(answer('v0.7.0', {}, { draft: true }))).toBe('update-none');
    expect(code(answer('v0.7.0', {}, { prerelease: true }))).toBe('update-none');
    expect(code(answer('v0.7.0-beta'))).toBe('bad-response');
    expect(code({ message: 'rate limit' })).toBe('bad-response');
    expect(code(null)).toBe('bad-response');
  });

  it('needs a checksum, our address and a sensible size', () => {
    for (const digest of [undefined, null, '', 'md5:12', `sha256:${SUM.slice(1)}`]) expect(code(answer('v0.7.0', { digest })), String(digest)).toBe('update-altered');
    for (const url of ['https://github.com/other/dudelino/releases/download/v0.7.0/Dudelino-Linux.deb', `${RELEASE_FILES}v0.6.0/${FILE}`, `http://github.com/FrEhsp/dudelino/releases/download/v0.7.0/${FILE}`]) expect(code(answer('v0.7.0', { browser_download_url: url })), url).toBe('update-altered');
    for (const size of [0, -1, 1.5, 700 * 1024 * 1024, 'x']) expect(code(answer('v0.7.0', { size })), String(size)).toBe('update-altered');
  });

  it('says of every failure that nothing was installed or nothing is there', () => {
    for (const c of ['update-altered', 'unreachable', 'no-space', 'busy', 'whatever']) expect(updateFehler(c), c).toContain('nstalliert wurde nichts');
    expect(fehlercode(undefined)).toBe('other');
  });
});
