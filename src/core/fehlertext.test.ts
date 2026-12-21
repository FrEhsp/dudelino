import { describe, expect, it } from 'vitest';
import { fehlerAufDeutsch, fehlerMeldung } from './fehlertext';

describe('fehlerAufDeutsch', () => {
  it('übersetzt GStreamer-Meldungen', () => {
    expect(fehlerAufDeutsch('Failed to pause')).toBe('Abspielen hat nicht geklappt.');
    expect(fehlerAufDeutsch('Internal data stream error.')).toBe('Die Datei ließ sich nicht abspielen.');
  });
  it('übersetzt Dateifehler und behält den Pfad', () => {
    expect(fehlerAufDeutsch('Error opening file /media/x/01/001.mp3: No such file or directory')).toBe('Datei oder Ordner nicht gefunden. (/media/x/01/001.mp3)');
    expect(fehlerAufDeutsch('Permission denied (os error 13)')).toBe('Keine Schreibrechte.');
    expect(fehlerAufDeutsch('No space left on device')).toBe('Auf der SD-Karte ist kein Platz mehr.');
  });
  it('lässt deutsche und unbekannte Meldungen stehen', () => {
    expect(fehlerAufDeutsch('Die Karte ist voll.')).toBe('Die Karte ist voll.');
    expect(fehlerAufDeutsch('Something odd')).toBe('Something odd');
    expect(fehlerAufDeutsch('')).toBe('Unbekannter Fehler.');
  });
  it('nimmt Error und Zeichenketten', () => {
    expect(fehlerMeldung(new Error('Failed to play'))).toBe('Abspielen hat nicht geklappt.');
    expect(fehlerMeldung('Read-only file system')).toBe('Die SD-Karte ist schreibgeschützt.');
  });
});
