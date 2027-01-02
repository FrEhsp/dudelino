import { afterEach, describe, expect, it, vi } from 'vitest';
import { cardReaders, pickReader, rememberReader } from '../../src/features/cards/readerPick';

const SAM = 'ACS ACR1252 1S CL Reader [ACR1252 Dual Reader SAM] 01 00';
const PICC = 'ACS ACR1252 1S CL Reader [ACR1252 Dual Reader PICC] 00 00';
const PLAIN = 'Alcor Micro AU9560 00 00';

function storage(): void {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
}
afterEach(() => vi.unstubAllGlobals());

describe('which NFC reader', () => {
  it('skips the chip card slot and prefers one for contactless cards', () => {
    storage();
    expect(pickReader([SAM, PICC])).toBe(PICC);
    expect(pickReader([PLAIN, SAM, PICC])).toBe(PICC);
    expect(pickReader([SAM, PLAIN])).toBe(PLAIN);
    expect(pickReader([SAM])).toBe(SAM);
    expect(pickReader([])).toBe(null);
    expect(cardReaders([SAM, PICC])).toEqual([PICC]);
  });

  it('remembers the chosen one while it is there', () => {
    storage();
    rememberReader(PLAIN);
    expect(pickReader([PICC, PLAIN])).toBe(PLAIN);
    expect(pickReader([PICC])).toBe(PICC);
    rememberReader(SAM);
    expect(pickReader([SAM, PICC])).toBe(PICC);
  });

  it('works without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    rememberReader(PLAIN);
    expect(pickReader([SAM, PICC])).toBe(PICC);
  });
});
