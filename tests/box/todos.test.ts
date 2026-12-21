import { describe, expect, it } from 'vitest';
import { todosOf } from '../../src/features/box/BoxPage';
import type { HealthReport, Issue } from '../../src/core/tonuino/health';

const issue = (id: string, severity: Issue['severity'], extra: Partial<Issue> = {}): Issue => ({ id, severity, title: id, detail: '', ...extra });
const report = (issues: Issue[]): HealthReport => ({ status: 'error', issues, counts: { error: 0, warning: 0, info: 0 } });

describe('„Noch zu tun“ on Meine Box (Frank 5.11.2026: only what is surely broken)', () => {
  it('names a missing title and a half copied one in a few words', () => {
    const t = todosOf(
      report([
        issue('gap:07', 'error', { folder: 7, detail: 'Es fehlt Titel 004. Bei einer Lücke bricht die Wiedergabe ab.', fix: { kind: 'close-gaps', folder: 7 } }),
        issue('unfinished-tracks:11', 'error', { folder: 11, fix: { kind: 'remove-empty-tracks', folder: 11 } }),
        issue('gap:03', 'error', { folder: 3, detail: 'Es fehlen die Titel 002, 005. Bei einer Lücke …' }),
      ]),
    );
    expect(t.map((x) => x.what)).toEqual(['Titel 4 fehlt', 'nur halb drauf', 'Titel 2 und 5 fehlen']);
  });

  it('leaves out hints, the announcements and everything not broken', () => {
    const t = todosOf(
      report([
        issue('junk', 'warning'),
        issue('cluster', 'info'),
        issue('system-missing', 'error', { fix: { kind: 'install-system-sounds' } }),
        issue('system-typo:advrt', 'error'),
      ]),
    );
    expect(t).toEqual([]);
  });

  it('has nothing without a report', () => {
    expect(todosOf(undefined)).toEqual([]);
  });
});
