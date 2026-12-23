import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { defaultGuideOs, guideSteps, macExtractCommand, namesList, needsPackageCheck, riskyDeletes, shQuote, type GuideInput } from '../../src/core/tonuino/guide';

const NAME = 'TonUINO-Paket-0610-1432-7KQ.zip';

/** What a POSIX shell makes of a quoted word. */
function shellSees(word: string): string {
  const r = spawnSync('sh', ['-c', `printf '%s' ${word}`], { encoding: 'utf8' });
  return r.stdout;
}

const input = (patch: Partial<GuideInput> = {}): GuideInput => ({
  os: 'windows',
  mode: 'changes',
  fresh: false,
  zipName: NAME,
  cardLabel: 'TONUINO',
  deleteFirst: ['mp3', '05'],
  ...patch,
});

const kinds = (i: GuideInput) => guideSteps(i).map((s) => s.kind);

describe('shQuote', () => {
  it('keeps spaces, quotes, ! and $ as they are', () => {
    for (const s of ['NO NAME', "Lenas Box's", 'Hallo!', '$HOME', 'a"b', 'TonUINO-Paket (1).zip', '']) {
      expect(shellSees(shQuote(s)), s).toBe(s);
    }
    expect(shQuote("it's")).toBe(`'it'\\''s'`);
  });
});

describe('commands', () => {
  it('the Mac command unpacks with ditto and cleans up the ._ files', () => {
    expect(macExtractCommand(NAME, 'NO NAME')).toBe(
      `ditto -x -k --norsrc --noextattr --noqtn --noacl ~/Downloads/'${NAME}' '/Volumes/NO NAME' && dot_clean -m '/Volumes/NO NAME'`,
    );
    expect(macExtractCommand('TonUINO-Paket-0610-1432-7KQ (1).zip', 'TONUINO')).toBe(
      `ditto -x -k --norsrc --noextattr --noqtn --noacl ~/Downloads/'TonUINO-Paket-0610-1432-7KQ (1).zip' '/Volumes/TONUINO' && dot_clean -m '/Volumes/TONUINO'`,
    );
  });

  it('lists names the German way', () => {
    expect(namesList(['05'])).toBe('05');
    expect(namesList(['05', 'mp3'])).toBe('05 und mp3');
    expect(namesList(['mp3', '05', '07'])).toBe('mp3, 05 und 07');
  });

  it('picks the guide for the computer', () => {
    expect(defaultGuideOs('macos')).toBe('macos');
    expect(defaultGuideOs('linux')).toBe('linux');
    expect(defaultGuideOs('windows')).toBe('windows');
    expect(defaultGuideOs('other')).toBe('windows');
  });
});

describe('guideSteps', () => {
  it('Windows, changes: check the Paket before deleting, then one click a step to unpack, and eject', () => {
    expect(kinds(input())).toEqual(['verify-package', 'delete', 'open', 'open', 'extract', 'extract', 'extract', 'eject']);
    const steps = guideSteps(input());
    expect(steps[1].text).toBe('Im Explorer die SD-Karte öffnen (zum Beispiel „TONUINO (E:)“) und dort diese Ordner: mp3 und 05 löschen.');
    expect(steps[1].warnings).toEqual(['Nichts löschen, was nicht in der Liste steht.']);
    expect(steps.slice(2, 7).map((x) => x.text)).toEqual([
      'Im Browser oben rechts auf den Download-Pfeil klicken.',
      `Auf „${NAME}“ klicken. Ein Explorer-Fenster geht auf.`,
      'Oben auf „Alle extrahieren“ klicken.',
      '„Durchsuchen …“, links die SD-Karte wählen, „Ordner auswählen“.',
      '„Extrahieren“ klicken. Bei vorhandenen Dateien: „Dateien im Ziel ersetzen“.',
    ]);
    expect(guideSteps(input({ foreign: true })).find((x) => x.kind === 'open')?.text).toBe(`Doppelklick auf „${NAME}“. Ein Explorer-Fenster geht auf.`);
    // No FAT32 warning for a card the box reads already (Frank 14.11.: only when the card does not fit).
    expect(steps.flatMap((s) => s.warnings ?? []).some((w) => w.includes('FAT32'))).toBe(false);
  });

  it('Windows, full: check the Paket before formatting', () => {
    const steps = guideSteps(input({ mode: 'full', deleteFirst: [] }));
    expect(steps.map((s) => s.kind)).toEqual(['verify-package', 'format', 'open', 'open', 'extract', 'extract', 'extract', 'eject']);
    expect(steps[1].warnings).toEqual([
      'Das Paket muss auf dem Computer liegen (meist in „Downloads“), nicht auf der SD-Karte.',
      'Beim Formatieren wird alles auf der SD-Karte gelöscht. Erst nach dem Prüfen des Pakets formatieren.',
      'Ohne „FAT32“ zur Wahl ist die SD-Karte größer als 32 GB.',
    ]);
  });

  it('a fresh card needs no gate, nothing deleted and no warning', () => {
    const fresh = input({ fresh: true, deleteFirst: [] });
    expect(kinds(fresh)).toEqual(['open', 'open', 'extract', 'extract', 'extract', 'eject']);
    expect(guideSteps(fresh).flatMap((s) => s.warnings ?? []).some((w) => w.includes('FAT32'))).toBe(false);
    expect(needsPackageCheck(fresh)).toBe(false);
    expect(needsPackageCheck(input())).toBe(true);
    expect(needsPackageCheck(input({ mode: 'full', deleteFirst: [] }))).toBe(true);
  });

  it('checks the Paket first only when deleting tracks that only the card has (Fable 5.2, 14.11.)', () => {
    const files = [
      { path: '05/001.mp3', isNew: false },
      { path: '05/002.mp3', isNew: true },
      { path: 'MP3/0001.mp3', isNew: true },
    ];
    expect(riskyDeletes({ deleteFirst: ['mp3', '05'], files })).toEqual(['05']);
    expect(riskyDeletes({ deleteFirst: ['mp3'], files })).toEqual([]);
    expect(needsPackageCheck(input({ deleteFirst: ['mp3'], files }))).toBe(false);
    expect(kinds(input({ deleteFirst: ['mp3'], files }))).toEqual(['delete', 'open', 'open', 'extract', 'extract', 'extract', 'eject']);
    expect(needsPackageCheck(input({ deleteFirst: ['05'], files }))).toBe(true);
    // Without the Paket's files every deleted folder counts.
    expect(riskyDeletes({ deleteFirst: ['mp3'] })).toEqual(['mp3']);
  });

  it('one folder to delete reads as one', () => {
    expect(guideSteps(input({ deleteFirst: ['05'] }))[1].text).toBe('Im Explorer die SD-Karte öffnen (zum Beispiel „TONUINO (E:)“) und dort den Ordner 05 löschen.');
    expect(guideSteps(input({ deleteFirst: ['05'], cardLabel: 'SD-Karte' }))[1].text).toContain('„TONUINO (E:)“');
  });

  it('Mac: Safari note, Terminal with the ditto command and a way out', () => {
    const steps = guideSteps(input({ os: 'macos', cardLabel: 'NO NAME' }));
    expect(steps.map((s) => s.kind)).toEqual(['note', 'note', 'verify-package', 'delete', 'open', 'extract', 'note', 'extract', 'eject']);
    expect(steps[0].text).toBe('Am Mac geht es in Chrome ohne Paket direkt auf die SD-Karte.');
    const extract = steps[5];
    expect(extract.command).toBe(macExtractCommand(NAME, 'NO NAME'));
    expect(extract.troubleshoot?.map((t) => t.command)).toEqual(['ditto -x -k --norsrc --noextattr --noqtn --noacl ', 'dot_clean -m ', undefined]);
    expect(steps[3].text).toBe('Im Finder die SD-Karte öffnen, diese Ordner in den Papierkorb legen: mp3 und 05. Danach den Papierkorb leeren, solange die SD-Karte steckt.');
    expect(guideSteps(input({ os: 'macos', deleteFirst: ['05'] }))[3].text).toBe(
      'Im Finder die SD-Karte öffnen, den Ordner 05 in den Papierkorb legen. Danach den Papierkorb leeren, solange die SD-Karte steckt.',
    );
    const full = guideSteps(input({ os: 'macos', mode: 'full', deleteFirst: [] }));
    expect(full.map((s) => s.kind)).toEqual(['note', 'note', 'verify-package', 'format', 'open', 'extract', 'note', 'extract', 'eject']);
  });

  it('Linux: no terminal, one step in the archive manager straight onto the card', () => {
    const steps = guideSteps(input({ os: 'linux' }));
    expect(steps.map((s) => s.kind)).toEqual(['verify-package', 'delete', 'open', 'open', 'extract', 'extract', 'extract', 'eject']);
    expect(steps[1].text).toBe('SD-Karte im Dateimanager öffnen und diese Ordner mit Umschalt+Entf (sonst landen sie im Papierkorb auf der SD-Karte): mp3 und 05 löschen.');
    expect(guideSteps(input({ os: 'linux', deleteFirst: ['05'] }))[1].text).toBe(
      'SD-Karte im Dateimanager öffnen und den Ordner 05 mit Umschalt+Entf (sonst landet er im Papierkorb auf der SD-Karte) löschen.',
    );
    expect(steps.slice(2, 7).map((x) => x.text)).toEqual([
      'Im Browser oben rechts auf den Download-Pfeil klicken.',
      `Auf „${NAME}“ klicken. Die Archivverwaltung geht auf.`,
      'Oben auf „Entpacken“ klicken.',
      'Links die SD-Karte wählen, unten „Entpacken“.',
      'Bei vorhandenen Dateien: „Alle ersetzen“.',
    ]);
    expect(steps.some((s) => s.command || s.altCommands || /Terminal|unzip|python/.test(JSON.stringify(s)))).toBe(false);
    // „Hier entpacken“ puts a folder named like the Paket in between: the way out is folded away.
    expect(steps[5].troubleshoot?.[0].text).toContain('„TonUINO-Paket-0610-1432-7KQ“');
    const full = guideSteps(input({ os: 'linux', mode: 'full', deleteFirst: [] }));
    expect(full.map((s) => s.kind)).toEqual(['verify-package', 'format', 'open', 'open', 'extract', 'extract', 'extract', 'eject']);
    expect(guideSteps(input({ os: 'linux', fresh: true, deleteFirst: [] })).map((s) => s.kind)).toEqual(['open', 'open', 'extract', 'extract', 'extract', 'eject']);
  });

  it('after a Paket was thrown away, says to take the newest one', () => {
    const steps = guideSteps(input({ replacesOlder: true }));
    expect(steps[0]).toEqual({ kind: 'note', text: `Nur das neueste Paket nehmen, „${NAME}“.` });
    expect(guideSteps(input({ os: 'macos', replacesOlder: true })).filter((s) => s.text.startsWith('Nur das neueste Paket nehmen'))).toHaveLength(1);
    expect(guideSteps(input()).some((s) => s.text.startsWith('Nimm nur'))).toBe(false);
  });

  it('a Paket from elsewhere: delete its folders only where they exist', () => {
    const foreign = (patch: Partial<GuideInput>) => guideSteps(input({ foreign: true, ...patch })).find((s) => s.kind === 'delete')?.text;
    expect(foreign({})).toBe('Im Explorer die SD-Karte öffnen (zum Beispiel „TONUINO (E:)“) und dort diese Ordner, falls es sie gibt: mp3 und 05 löschen.');
    expect(foreign({ deleteFirst: ['05'] })).toBe('Im Explorer die SD-Karte öffnen (zum Beispiel „TONUINO (E:)“) und dort den Ordner 05, falls es ihn gibt löschen.');
    expect(foreign({ os: 'macos', deleteFirst: ['05'] })).toBe(
      'Im Finder die SD-Karte öffnen, den Ordner 05 in den Papierkorb legen, falls es ihn gibt. Danach den Papierkorb leeren, solange die SD-Karte steckt.',
    );
    expect(foreign({ os: 'macos' })).toBe(
      'Im Finder die SD-Karte öffnen, diese Ordner in den Papierkorb legen, falls es sie gibt: mp3 und 05. Danach den Papierkorb leeren, solange die SD-Karte steckt.',
    );
    expect(foreign({ os: 'linux' })).toBe(
      'SD-Karte im Dateimanager öffnen und diese Ordner, falls es sie gibt, mit Umschalt+Entf (sonst landen sie im Papierkorb auf der SD-Karte): mp3 und 05 löschen.',
    );
    expect(foreign({ os: 'linux', deleteFirst: ['05'] })).toBe(
      'SD-Karte im Dateimanager öffnen und den Ordner 05, falls es ihn gibt, mit Umschalt+Entf (sonst landet er im Papierkorb auf der SD-Karte) löschen.',
    );
  });

  it('says which file to show the app at "Paket prüfen", and that more steps follow', () => {
    const gate = guideSteps(input()).find((s) => s.kind === 'verify-package');
    expect(gate?.text).toBe(
      `„Paket prüfen“ und im Download-Ordner „${NAME}“ wählen.`,
    );
  });

  it('a Paket from elsewhere: the Mac command looks in Downloads, and says where the other way is', () => {
    const elsewhere = 'Der Befehl sucht das Paket im Ordner „Downloads“. Liegt es woanders: „Klappt das nicht?“.';
    expect(guideSteps(input({ os: 'macos', foreign: true })).find((s) => s.command)?.warnings).toContain(elsewhere);
    expect(guideSteps(input({ os: 'macos' })).find((s) => s.command)?.warnings ?? []).not.toContain(elsewhere);
  });

  it('Chromebook: Chrome writes to the card itself', () => {
    expect(guideSteps(input({ os: 'chromebook' }))).toEqual([{ kind: 'note', text: 'In Chrome geht es direkt auf die SD-Karte, ohne Paket.' }]);
  });
});

describe('hidden files to delete by hand', () => {
  it('lists them with the way to show hidden files, for each system', () => {
    const junk = (os: GuideInput['os']) => guideSteps(input({ os, deleteFirst: [], deleteJunk: ['05/._001.mp3'] })).find((s) => s.kind === 'delete')?.text;
    expect(junk('windows')).toMatch(/^Auf der SD-Karte die versteckte Datei 05\/\._001\.mp3 löschen\. .*Ausgeblendete Elemente/);
    expect(junk('macos')).toContain('⌘, Umschalt und Punkt');
    expect(junk('linux')).toContain('Strg+H');
    // A whole-card Paket formats the card: nothing to delete by hand.
    expect(kinds(input({ mode: 'full', deleteFirst: [], deleteJunk: ['05/._001.mp3'] }))).not.toContain('delete');
    // Hidden files alone need no check of the Paket first.
    expect(needsPackageCheck(input({ deleteFirst: [], deleteJunk: ['05/._001.mp3'] }))).toBe(false);
  });
});
