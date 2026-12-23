import { describe, expect, it } from 'vitest';
import { memSource } from '../../src/platform/memory';
import { recordingBlocked, startsAfresh } from '../../src/features/add/recordingImport';
import { markRecording, nameRecording, resetImport, session, type ImportSession } from '../../src/features/add/session';

const album = { id: 'a' } as ImportSession['albums'][number];
const s = (patch: Partial<ImportSession>): Pick<ImportSession, 'phase' | 'forFolder' | 'albums' | 'result'> => ({ phase: 'pick', albums: [], ...patch });

describe('a recording joins the import', () => {
  it('starts afresh when nothing else waits for another place', () => {
    expect(startsAfresh(s({}), 3)).toBe(true);
    expect(startsAfresh(s({ phase: 'review', forFolder: 3, albums: [album] }), 3)).toBe(false);
    expect(startsAfresh(s({ phase: 'review', forFolder: 3, albums: [album] }), undefined)).toBe(true);
    expect(startsAfresh(s({ phase: 'done', forFolder: 3, albums: [album] }), 3)).toBe(true);
  });

  it('joins the files picked for the same place', () => {
    expect(recordingBlocked(s({ phase: 'review', albums: [album] }), undefined)).toBeNull();
    expect(recordingBlocked(s({ phase: 'review', forFolder: 4, albums: [album] }), 4)).toBeNull();
    expect(recordingBlocked(s({ phase: 'done', result: { rest: [] } as unknown as ImportSession['result'] }), 4)).toBeNull();
  });

  it('waits while tracks go to the card, and for other files picked elsewhere', () => {
    expect(recordingBlocked(s({ phase: 'writing' }), 4)).toBe('Gerade kommen Titel auf die SD-Karte.');
    expect(recordingBlocked(s({ phase: 'review', forFolder: 2, albums: [album] }), 4)).toMatch(/andere Auswahl/);
    expect(recordingBlocked(s({ phase: 'review', albums: [album] }), 4)).toMatch(/andere Auswahl/);
    expect(recordingBlocked(s({ phase: 'done', result: { rest: [album] } as unknown as ImportSession['result'] }), 4)).toBe('Ein Rest vom letzten Übertragen ist noch nicht auf der SD-Karte.');
    // Only the state: no request to the reader (du/Sie).
    for (const st of [s({ phase: 'writing' }), s({ phase: 'review', albums: [album] })]) expect(recordingBlocked(st, 4)).not.toMatch(/\b(übertrage|verwirf|übernimm|warte|du|Sie)\b/i);
  });
});

describe('the name of a recording (Prüfung 23.12., musik 7)', () => {
  it('stays as typed, also with what a file name may not have', () => {
    const source = memSource('Oma liest Frau Holle Teil 1.wav', new Uint8Array(4));
    const title = 'Oma liest: Frau Holle / Teil 1? 🎄';
    const a = { id: 'a', title: 'Oma liest Frau Holle Teil 1', append: false, tracks: [{ source, title: 'Oma liest Frau Holle Teil 1' }] } as unknown as ImportSession['albums'][number];
    session.value = { phase: 'review', albums: [a], rejected: [] };
    nameRecording(source, title);
    expect(session.value.albums[0]).toMatchObject({ title, tracks: [{ title }] });
    // Added to a folder, only the title is the recording's.
    session.value = { phase: 'review', albums: [{ ...a, title: 'Omas Ordner', append: true }], rejected: [] };
    nameRecording(source, title);
    expect(session.value.albums[0]).toMatchObject({ title: 'Omas Ordner', tracks: [{ title }] });
    expect(session.value.edited).toBeFalsy();
    resetImport();
  });
});

describe('the review of a recording', () => {
  it('knows it holds a recording until the import starts anew', () => {
    resetImport();
    expect(session.value.recording).toBeUndefined();
    markRecording();
    expect(session.value.recording).toBe(true);
    resetImport();
    expect(session.value.recording).toBeUndefined();
  });
});
