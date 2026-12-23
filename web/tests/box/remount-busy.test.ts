import { describe, expect, it } from 'vitest';
import { busyText } from '../../src/features/box/writeAccess';

describe('Schreibrechte holen: card still in use (Frank 20.12.2026)', () => {
  it('names who holds the card in plain words', () => {
    expect(busyText({ code: 'busy', detail: 'pkexec remount: holders: nemo gjs tracker-miner-f' })).toBe('Die SD-Karte wird gerade benutzt, von Dateimanager, Dudelino, Dateisuche. Gleich noch einmal versuchen.');
    expect(busyText({ code: 'busy', detail: 'pkexec remount: holders: vlc' })).toContain('von vlc');
    expect(busyText({ code: 'busy', detail: 'pkexec remount: holders: ' })).toBe('Die SD-Karte wird gerade benutzt. Gleich noch einmal versuchen.');
    expect(busyText(new Error('x'))).toBe('Die SD-Karte wird gerade benutzt. Gleich noch einmal versuchen.');
  });
});
