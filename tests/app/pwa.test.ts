/** The web app's version notice (src/app/pwa.ts) and the version of a build (web/scripts/bs/pwa.ts). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildVersion, kopfZeilen, shellFiles } from '../../web/scripts/bs/pwa';
import { isNewer, newVersionWaiting, pageVersion, startServiceWorker } from '../../src/app/pwa';

describe('the build of the service worker', () => {
  it('finds the files the page loads itself', () => {
    const html =
      '<script type="module" crossorigin src="./assets/index-a.js"></script><link rel="modulepreload" href="./assets/rt-b.js"><link rel="stylesheet" href="./assets/index-c.css"><link rel="preload" as="font" href="./assets/f-d.woff2"><link rel="icon" href="favicon.svg">';
    expect(shellFiles(html)).toEqual(['assets/f-d.woff2', 'assets/index-a.js', 'assets/index-c.css', 'assets/rt-b.js']);
  });

  it('gets a new version when any file changes, and keeps it when nothing does', () => {
    const v = buildVersion(['assets/b.js', 'assets/a.js'], '<html>');
    expect(buildVersion(['assets/a.js', 'assets/b.js'], '<html>')).toBe(v);
    expect(buildVersion(['assets/a.js', 'assets/b2.js'], '<html>')).not.toBe(v);
    expect(buildVersion(['assets/a.js', 'assets/b.js'], '<html lang="de">')).not.toBe(v);
    expect(kopfZeilen(v)).toContain(`<meta name="tonuino-build" content="${v}" />`);
    expect(kopfZeilen(v)).toContain('rel="manifest"');
  });

  it('says "neu laden" only when another version waits', () => {
    const doc = { querySelector: () => ({ getAttribute: () => 'v1' }) } as unknown as Document;
    expect(pageVersion(doc)).toBe('v1');
    expect(isNewer('v1', 'v2')).toBe(true);
    expect(isNewer('v1', 'v1')).toBe(false);
    expect(isNewer('v1', undefined)).toBe(false);
    // The dev server and the tests have no version: never a notice.
    expect(isNewer('', 'v2')).toBe(false);
  });
});

describe('a waiting service worker', () => {
  afterEach(() => vi.unstubAllGlobals());

  /** The page of version `page` starts while a worker of version `waits` waits; gives back what the worker is told. */
  async function started(page: string, waits: string) {
    const told: string[] = [];
    const waiting = { postMessage: (m: { type: string }, ports?: MessagePort[]) => { told.push(m.type); if (m.type === 'version') ports![0].postMessage(waits); } };
    const reg = { waiting, installing: null, active: null, addEventListener: () => undefined, update: async () => undefined };
    vi.stubGlobal('window', { isSecureContext: true, addEventListener: () => undefined });
    vi.stubGlobal('document', { readyState: 'complete', addEventListener: () => undefined, querySelector: () => ({ getAttribute: () => page }) });
    vi.stubGlobal('requestIdleCallback', (f: () => void) => f());
    vi.stubGlobal('setInterval', () => 0);
    vi.stubGlobal('navigator', { serviceWorker: { controller: null, register: async () => reg, addEventListener: () => undefined } });
    startServiceWorker();
    await vi.waitFor(() => expect(told).toContain('version'));
    await new Promise((r) => setTimeout(r, 50));
    return told;
  }

  it('takes over at once when the page was loaded anew by hand and is the new version already', async () => {
    expect(await started('v2', 'v2')).toEqual(['version', 'skip-waiting']);
    expect(newVersionWaiting.value).toBe(false);
  });

  it('waits for "neu laden" while an older page is open', async () => {
    expect(await started('v1', 'v2')).toEqual(['version']);
    expect(newVersionWaiting.value).toBe(true);
  });
});
