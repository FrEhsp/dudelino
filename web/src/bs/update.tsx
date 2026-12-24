// „Jetzt aktualisieren“ (Frank 24.12.2026: „wieso kann man nicht auf Klick ein Update machen“): Windows und Mac laden die
// neue Fassung selbst und starten sie (platform.selfUpdate). Die Web-Version ist nach dem Neuladen neu.
import { useEffect, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { platform } from '../app/state';
import type { Release } from '../app/updatecheck';
import { CLOSE_RISKS, writeGuard } from '../app/writeguard';
import { fehlercode, updateFehler } from '../app/updateself';
import { dialog, linkOeffnen, neuLaden } from './fenster';
import { Callout, Dialog, Knopf, Progress } from './ui';

/** Dieses Programm kann sich selbst ersetzen: installiert, und der Ort ist beschreibbar. Bis die Antwort da ist: nein. */
export const kannSelbst = signal(false);
export function fragKannSelbst(): void {
  const u = platform.peek()?.selfUpdate;
  if (u) void u.possible().then((ja) => { kannSelbst.value = ja; }, () => undefined);
}

/** Erst das offene Feld speichern und nach einer ungespeicherten Reihenfolge fragen, dann laden: danach startet Dudelino neu. */
export function aktualisieren(r: Release): void {
  neuLaden(() => void dialog((zu) => <UpdateDialog r={r} zu={() => zu()} />));
}

const mb = (n: number) => Math.round(n / 1e6);

function UpdateDialog({ r, zu }: { r: Release; zu: () => void }) {
  const [stand, setStand] = useState<{ done: number; total: number } | null>(null);
  const [geladen, setGeladen] = useState(false);
  const [spieltEin, setSpieltEin] = useState(false);
  const [versuch, setVersuch] = useState(0);
  const [fehler, setFehler] = useState<string | null>(null);
  const ctl = useRef(new AbortController()).current;
  const u = platform.value?.selfUpdate;
  const laeuft = writeGuard.running.value;

  const laden = async () => {
    setFehler(null); setGeladen(false); setStand(null);
    try {
      await u!.load((done, total) => setStand({ done, total }), ctl.signal);
      if (!ctl.signal.aborted) setGeladen(true);
    } catch (e) {
      if (!ctl.signal.aborted) { console.error(e); setFehler(updateFehler(fehlercode(e))); }
    }
  };
  useEffect(() => { void laden(); return () => { ctl.abort(); void u?.discard(); }; }, []);
  // Solange etwas geschrieben wird, wartet das Update; danach geht es von selbst weiter.
  useEffect(() => {
    if (!geladen || laeuft.length || spieltEin || fehler) return;
    setSpieltEin(true);
    void u!.install().catch((e) => {
      setSpieltEin(false);
      // Gerade eben hat doch noch etwas zu schreiben angefangen: gleich noch einmal.
      if (fehlercode(e) === 'busy') { setTimeout(() => setVersuch((n) => n + 1), 1000); return; }
      console.error(e); setGeladen(false); setFehler(updateFehler(fehlercode(e)));
    });
  }, [geladen, laeuft.length, versuch]);

  const text = spieltEin ? 'Wird installiert. Dudelino schließt sich und startet neu.'
    : geladen ? 'Geladen. Das Update wartet noch:'
      : stand ? `${mb(stand.done)} von ${mb(stand.total)} MB geladen` : 'Wird gesucht …';
  return (
    <Dialog titel={`Dudelino ${r.version}`} groesse="sm" zu={() => { if (!spieltEin) zu(); }}
      footer={fehler
        ? <><Knopf onClick={() => { linkOeffnen(r.url); zu(); }}>Download-Seite</Knopf><Knopf art="suggested" onClick={() => void laden()}>Erneut versuchen</Knopf></>
        : <Knopf disabled={spieltEin} onClick={zu}>Abbrechen</Knopf>}>
      {fehler ? <Callout tone="danger">{fehler}</Callout> : (
        <div class="d-flex flex-column gap-2" role="status">
          <span>{text}</span>
          {geladen && !spieltEin ? laeuft.map((k) => <span key={k} class="caption dim-label">{CLOSE_RISKS[k].split(' Beim Schließen')[0]}</span>)
            : <Progress wert={stand && !spieltEin ? stand.done / stand.total : undefined} label="Update" />}
        </div>
      )}
    </Dialog>
  );
}
