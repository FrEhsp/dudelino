/** The words of „SD-Karte testen“, the same in both apps. */
import { formatBytes, plural } from '../../app/format';
import { printedSize, testMinutes, type TestMode } from '../../core/tonuino/cardtest';
import { durationText } from '../../core/tonuino/rebuild';
import type { CardTestState } from './cardtestRun';

export const TEST_TITLE = 'SD-Karte testen';
export const TEST_ROW = 'Findet SD-Karten, die nichts behalten oder weniger speichern, als draufsteht';
export const TEST_ABOUT = 'Dudelino füllt freien Platz mit Testdateien und liest sie wieder zurück. Dazwischen muss die SD-Karte einmal heraus und wieder hinein. Am Ende löscht Dudelino die Testdateien.';
/** Writing behind the real end of a fake card lands on its older files, also with the short test. */
export const TEST_FAKE_WARNING = 'Auf einer gefälschten SD-Karte kann dieser Test Titel überschreiben. Die Musik vorher sichern.';
export const TEST_TOO_FULL = 'Auf der SD-Karte ist zu wenig Platz frei für einen Test.';
export const TEST_BUSY = 'Auf die SD-Karte wird gerade geschrieben. Danach noch einmal versuchen.';
export const TEST_OTHER = 'Diese SD-Karte sieht anders aus als die getestete.';
/** The same list, but no test files: it forgot them, or it is a copy of that card. */
export const TEST_MISSING = 'Auf dieser SD-Karte fehlen die Testdateien.';
export const TEST_LEFTOVER = 'Auf der SD-Karte liegen noch Testdateien. Löschen geht unter „SD-Karte prüfen“.';
const READER = 'Mit einem anderen Kartenleser oder Adapter noch einmal testen. Bleibt es dabei, hilft nur eine andere SD-Karte.';

export function modeText(mode: TestMode, bytes: number | undefined): { title: string; subtitle: string } {
  const how = bytes === undefined ? 'Der ganze freie Platz, kann Stunden dauern' : `${formatBytes(bytes)}, ${durationText(testMinutes(bytes))}`;
  return mode === 'quick'
    ? { title: 'Schnell', subtitle: `${how}. Findet SD-Karten, die nichts behalten.` }
    : { title: 'Ganz', subtitle: `${how}. Findet auch gefälschte SD-Karten, die weniger speichern, als draufsteht.` };
}

const leftText = (sec: number | undefined) => (sec === undefined ? '' : `, noch ${durationText(sec < 60 ? 0 : Math.ceil(sec / 60))}`);

/** Title and line of what runs right now. `os` names the place to eject a card the app cannot eject itself. */
export function stepText(s: CardTestState, os?: string): { title: string; text: string } {
  switch (s.step) {
    case 'write':
      return { title: 'Testdateien werden geschrieben …', text: `${formatBytes(s.done)}${s.total ? ` von ${formatBytes(s.total)}` : ''}${leftText(s.left)}` };
    case 'check':
      return { title: 'Testdateien werden geprüft …', text: `${formatBytes(s.done)}${s.total ? ` von ${formatBytes(s.total)}` : ''}${leftText(s.left)}` };
    case 'eject':
      return { title: 'SD-Karte wird ausgeworfen …', text: '' };
    case 'delete':
      return { title: 'Testdateien werden gelöscht …', text: '' };
    case 'out':
      return { title: 'Jetzt die SD-Karte herausziehen', text: `${s.ejected ? 'Sie ist ausgeworfen.' : `Vorher ${os === 'windows' ? 'im Explorer' : os === 'macos' ? 'im Finder' : 'im Dateimanager'} auswerfen.`} Nach ein paar Sekunden wieder einstecken, dann geht es von selbst weiter.` };
    case 'in':
      return { title: 'Jetzt die SD-Karte wieder einstecken', text: s.again ? 'Sie war beim Prüfen plötzlich weg. Steckt sie wieder, beginnt das Prüfen von vorn.' : 'Dann geht es von selbst weiter. Taucht sie auch beim zweiten Einstecken nicht auf, ist sie vermutlich kaputt.' };
    case 'other':
      return { title: 'Ist das die richtige SD-Karte?', text: `${s.missing ? TEST_MISSING : TEST_OTHER} Die getestete einstecken, dann geht es weiter.` };
    default:
      return { title: TEST_TITLE, text: '' };
  }
}

export interface ResultText {
  tone: 'ok' | 'warning' | 'error';
  title: string;
  lines: string[];
  /** Another card is the way out: the button „Auf eine neue SD-Karte umziehen …“ fits. */
  move: boolean;
}

/** About how much a card holds: whole GB, below 10 with one place, below 1 in MB. */
const about = (bytes: number) => {
  const gb = bytes / 1e9;
  if (gb < 0.95) return `${gb < 0.1 ? Math.max(1, Math.round(gb * 1000)) : Math.round(gb * 10) * 100} MB`;
  return `${(gb < 9.95 ? Math.round(gb * 10) / 10 : Math.round(gb)).toLocaleString('de-DE')} GB`;
};

export function resultText(s: Extract<CardTestState, { step: 'done' | 'failed' | 'stopped' }>): ResultText {
  const left = s.leftover ? [TEST_LEFTOVER] : [];
  if (s.step === 'stopped') return { tone: 'warning', title: 'Test angehalten', lines: left.length ? left : ['Die Testdateien sind gelöscht.'], move: false };
  if (s.step === 'failed') {
    switch (s.why) {
      case 'gone':
        return { tone: 'warning', title: 'Die SD-Karte wurde herausgezogen', lines: ['Der Test ist abgebrochen.', ...left], move: false };
      case 'protected':
        return { tone: 'warning', title: 'Die SD-Karte lässt sich nicht beschreiben', lines: ['Oft ist der kleine Schalter an der Seite der SD-Karte oder des Adapters auf „Lock“. Bleibt es trotz offenem Schalter so, ist der Adapter oder die SD-Karte kaputt.', ...left], move: false };
      case 'full':
        return { tone: 'warning', title: 'Auf der SD-Karte ist kein Platz mehr', lines: [TEST_TOO_FULL, ...left], move: false };
      default:
        return { tone: 'error', title: 'Beim Schreiben kam ein Fehler', lines: [s.message, READER, ...left], move: false };
    }
  }
  const v = s.verdict;
  switch (v.kind) {
    case 'fine':
      return {
        tone: 'ok',
        title: 'Die SD-Karte hat alle Testdateien behalten',
        lines: [`${formatBytes(v.bytes)} geschrieben und nach dem Einstecken richtig zurückgelesen.${s.mode === 'quick' ? ' Ob sie so viel speichert, wie draufsteht, zeigt nur der Test „Ganz“.' : ''}`, ...left],
        move: false,
      };
    case 'small': {
      const printed = printedSize(s.totalBytes);
      return {
        tone: 'error',
        title: `Die SD-Karte speichert nur etwa ${about(v.holds)}${printed ? `, obwohl sie ${printed} GB angibt` : ', gibt aber mehr an'}`,
        lines: [
          `Wahrscheinlich ist sie gefälscht. ${v.over ? 'Was mehr darauf kommt, überschreibt ältere Titel. Auch beim Test kann das passiert sein.' : 'Was mehr darauf kommt, geht verloren.'}`,
          'Die Musik sichern und eine andere SD-Karte nehmen.',
          ...left,
        ],
        move: true,
      };
    }
    case 'forgets':
      return {
        tone: 'error',
        title: 'Die SD-Karte behält nicht, was darauf geschrieben wird',
        lines: [
          v.kept ? `Von ${formatBytes(v.bytes)} ${v.kept < 1024 ** 2 * 1.5 ? 'war' : 'waren'} nach dem Einstecken nur ${formatBytes(v.kept)} richtig da.` : `Von den ${formatBytes(v.bytes)} Testdateien war nach dem Einstecken ${v.missing ? 'nichts mehr da' : 'nichts mehr richtig'}.`,
          READER,
          ...left,
        ],
        move: true,
      };
    case 'errors':
      return {
        tone: 'error',
        title: 'Die SD-Karte macht Fehler',
        lines: [
          [v.wrong ? `An ${plural(v.wrong, 'Stelle', 'Stellen')} stand etwas anderes als geschrieben.` : '', v.unread ? `${plural(v.unread, 'Stelle ließ', 'Stellen ließen')} sich nicht lesen.` : ''].filter(Boolean).join(' '),
          READER,
          ...left,
        ],
        move: true,
      };
  }
}
