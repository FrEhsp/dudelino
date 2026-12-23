import { expect, it } from 'vitest';
import { noteBoxFirmware, releaseDecision } from '../../src/app/state';
import { boxGuide } from '../../src/core/tonuino/boxguide';

// K1, 22.12.2026: a box that said "V3.4.0 14.12.26" got the guide of an unknown one.
it('the guide goes by the version the box said, also without its SD card in the computer', async () => {
  const steps = () => {
    const g = boxGuide({ folder: 5, mode: 5, special: 0, special2: 0 }, 'tng', { start: 'blank', release: releaseDecision.value.release });
    if (!g.ok) throw new Error(g.reason);
    return g.guide.steps;
  };
  expect(steps().find((s) => s.text.startsWith('Letzter Ordner'))?.optional).toBe(true);
  await noteBoxFirmware({ firmware: 'tng', version: '3.4.0', versionDate: '2026-12-14' });
  expect(steps().find((s) => s.text.startsWith('Letzter Ordner'))?.optional).toBeUndefined();
  expect(steps()).toHaveLength(5);
  await noteBoxFirmware({ firmware: 'tng', version: '3.3.3', versionDate: '2026-02-25' });
  expect(steps()).toHaveLength(4);
});
