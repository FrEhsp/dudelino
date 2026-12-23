// Cover-Suche bei Deezer und Apple: beide antworten einer Webseite nur mit einem Skript (JSONP). In der Seite selbst hätte
// es alle ihre Rechte, auch auf die offene SD-Karte (messung-web.md, M8). Darum läuft es in einem eigenen Rahmen
// (coverdienst.html, sandbox ohne allow-same-origin): der kommt weder an die Seite noch an ihre Daten, zurück kommt nur
// Text, der hier als JSON gelesen wird. Je Frage ein Rahmen, danach ist er weg.
import rahmenUrl from './coverdienst.html?url&no-inline';

const ERLAUBT = /^https:\/\/(api\.deezer\.com|itunes\.apple\.com)\//;
/** Größer ist keine Antwort eines der beiden Dienste (12 Treffer sind rund 20 kB). */
const HOECHSTENS = 2_000_000;
let letzte = 0;

/** Die Antwort des Dienstes als Daten. Wirft bei Zeitablauf, Abbruch (AbortError) und wenn keine brauchbare kommt. */
export function frageCoverdienst(url: string, signal?: AbortSignal, fristMs = 12_000): Promise<unknown> {
  return new Promise((fertig, fehler) => {
    if (!ERLAUBT.test(url)) { fehler(new Error('JSONP failed')); return; }
    if (signal?.aborted) { fehler(new DOMException('Abgebrochen', 'AbortError')); return; }
    const nr = ++letzte;
    const rahmen = document.createElement('iframe');
    rahmen.setAttribute('sandbox', 'allow-scripts');
    rahmen.setAttribute('aria-hidden', 'true');
    rahmen.referrerPolicy = 'no-referrer';
    rahmen.tabIndex = -1;
    rahmen.title = 'Cover-Suche';
    rahmen.style.display = 'none';
    const ende = (f: () => void) => {
      clearTimeout(uhr);
      window.removeEventListener('message', hoere);
      signal?.removeEventListener('abort', abbruch);
      rahmen.remove();
      f();
    };
    const hoere = (e: MessageEvent) => {
      // Nur aus diesem Rahmen, und nur ein abgeschotteter (seine Herkunft ist dann „null“).
      if (e.source !== rahmen.contentWindow || e.origin !== 'null' || e.data?.coverdienst !== nr) return;
      const { json } = e.data as { json: unknown };
      ende(() => {
        try {
          if (typeof json !== 'string' || json.length > HOECHSTENS) throw new Error();
          const daten: unknown = JSON.parse(json);
          if (!daten || typeof daten !== 'object' || Array.isArray(daten)) throw new Error();
          fertig(daten);
        } catch { fehler(new Error('JSONP failed')); }
      });
    };
    const abbruch = () => ende(() => fehler(new DOMException('Abgebrochen', 'AbortError')));
    const uhr = setTimeout(() => ende(() => fehler(new Error('timeout'))), fristMs);
    window.addEventListener('message', hoere);
    signal?.addEventListener('abort', abbruch, { once: true });
    // Die Herkunft des Rahmens ist „null“: ein anderes Ziel als '*' gibt es dafür nicht. Gesagt wird nur die Suchadresse.
    rahmen.onload = () => rahmen.contentWindow?.postMessage({ nr, url }, '*');
    rahmen.src = rahmenUrl;
    document.body.append(rahmen);
  });
}
