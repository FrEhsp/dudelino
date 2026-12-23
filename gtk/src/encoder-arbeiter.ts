// Eigener Prozess, der MP3 kodiert (wie der Web Worker im Browser): mehrere davon laufen
// gleichzeitig auf mehreren Kernen. Liest Anfragen von stdin, schreibt Antworten nach stdout.
import System from 'system';
import Gio from 'gi://Gio';
import { loadMp3Encoder, Mp3StreamEncoder, type EncoderRequest, type EncoderResponse } from '../../src/core/audio/mp3encoder';
import { serializeError } from '../../src/core/audio/errors';
import { leseWartend, packe } from './rahmen';

// GioUnix gibt es erst ab GLib 2.80, davor heißen sie Gio.UnixInputStream / Gio.UnixOutputStream.
const GU: any = await import('gi://GioUnix').then((m) => m.default).catch(() => null);
const ein = GU ? new GU.InputStream({ fd: 0, close_fd: false }) : new (Gio as any).UnixInputStream({ fd: 0, close_fd: false });
const aus = GU ? new GU.OutputStream({ fd: 1, close_fd: false }) : new (Gio as any).UnixOutputStream({ fd: 1, close_fd: false });
await loadMp3Encoder();
const post = (msg: EncoderResponse) => {
  try { aus.write_all(packe(msg), null); aus.flush(null); }
  catch (e) { printerr(`encoder-arbeiter: ${e}`); System.exit(1); }
};
// Wie createEncoderWorkerHandler, aber ohne Promise-Kette: in diesem Prozess liefen deren Schritte nicht an.
let enc: Mp3StreamEncoder | null = null;
const handler = (msg: EncoderRequest) => {
  const seq = msg.type === 'init' ? 0 : msg.seq;
  try {
    if (msg.type === 'init') enc = new Mp3StreamEncoder(msg.options);
    else if (!enc) throw new Error('Kodierer nicht bereit');
    else if (msg.type === 'push') { enc.push({ channels: msg.channels, sampleRate: msg.sampleRate }); post({ type: 'frames', seq, frames: enc.takeOutput() }); }
    else { const frames = enc.finish(); post({ type: 'done', seq, frames, info: enc.infoFrame() }); }
  } catch (err) { post({ type: 'error', seq, error: serializeError(err) }); }
};
// Wartend lesen statt mit Rückrufen: GJS 1.80 verwirft Rückrufe, die während einer Speicherbereinigung fällig werden.
// Dann las der Helfer nie weiter, die Pipe lief voll, und Dudelino stand mitten in der Übertragung (22.12.2026, 15-Minuten-WAV).
leseWartend(ein, handler);
