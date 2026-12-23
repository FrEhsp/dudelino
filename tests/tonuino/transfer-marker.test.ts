import { describe, expect, it } from 'vitest';
import { memDir } from '../../src/platform/memory';
import { checkHealth, type HealthContext } from '../../src/core/tonuino/health';
import { planFix } from '../../src/core/tonuino/repair';
import { isJunk, parseTransferMarker, scanSd, transferMarker } from '../../src/core/tonuino/sd';

const ctx: HealthContext = { profile: 'tng', trustsDirectoryOrder: true };

describe('Übertragung abgebrochen (Audit 0.4.5, L1)', () => {
  it('benennt und erkennt die Marke', () => {
    expect(transferMarker(5)).toBe('tonuino-studio-uebertragung-05');
    expect(parseTransferMarker('tonuino-studio-uebertragung-05')).toBe(5);
    expect(parseTransferMarker('tonuino-studio-uebertragung-123')).toBe(123);
    expect(parseTransferMarker('tonuino-studio.json')).toBeNull();
    expect(isJunk('tonuino-studio-uebertragung-05')).toBe(true);
    expect(isJunk('.goutputstream-ABC123')).toBe(true);
  });

  it('meldet den Ordner nach einem Abbruch und räumt die Marke mit auf', async () => {
    const root = memDir({ '01': { '001.mp3': new Uint8Array(2000) }, 'tonuino-studio-uebertragung-01': new Uint8Array(0) });
    const scan = await scanSd(root);
    expect(scan.kind).toBe('tonuino');
    expect(scan.interruptedTransfers).toEqual([1]);
    const issues = checkHealth(scan, ctx).issues;
    const t = issues.find((i) => i.id === 'transfer-interrupted');
    expect(t?.title).toBe('Übertragung abgebrochen');
    expect(t?.folder).toBe(1);
    expect(issues.find((i) => i.id === 'junk')?.items).toContain('tonuino-studio-uebertragung-01');
  });

  it('räumt die Marke auch auf einem Ordner des Computers auf (keepRoot)', async () => {
    const root = memDir({ '01': { '001.mp3': new Uint8Array(2000) }, 'tonuino-studio-uebertragung-01': new Uint8Array(0), '.Trash-1000': {} });
    const scan = await scanSd(root);
    const junk = checkHealth(scan, { ...ctx, keepRootJunk: true }).issues.find((i) => i.id === 'junk');
    expect(junk?.items).toEqual(['tonuino-studio-uebertragung-01']);
    const plan = planFix(scan, { kind: 'clean-junk', keepRoot: true });
    expect(plan.steps).toEqual([{ op: 'delete', path: ['tonuino-studio-uebertragung-01'], recursive: false }]);
  });

  it('meldet nichts ohne Marke', async () => {
    const scan = await scanSd(memDir({ '01': { '001.mp3': new Uint8Array(2000) } }));
    expect(scan.interruptedTransfers).toBeUndefined();
    expect(checkHealth(scan, ctx).issues.find((i) => i.id === 'transfer-interrupted')).toBeUndefined();
  });
});
