// Neue Fassungen unter Windows und am Mac (platform.selfUpdate). Von selbst: im Hintergrund geladen, beim Schließen installiert. Mit „Jetzt aktualisieren“ sofort, danach startet Dudelino neu. Die Web-Version ist nach dem
// Neuladen neu (regalextras.tsx).
import { useEffect, useRef, useState } from 'preact/hooks';
import { effect, signal } from '@preact/signals';
import { autoCovers, autoState, autoUpdate, mayAuto } from '../../../src/app/autoupdate';
import { platform } from '../../../src/app/state';
import { APP_VERSION } from '../../../src/app/version';
import { pendingUpdate, updateCheck, type Release } from '../../../src/app/updatecheck';
import { CLOSE_RISKS, writeGuard } from '../../../src/app/writeguard';
import { fehlercode, RELEASE_FILES, updateFehler } from '../../../src/app/updateself';
import { dialog, linkOeffnen, meldung, neuLaden } from './fenster';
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

// ---------- Von selbst ----------

let vonSelbst: AbortController | null = null;
/** GitHub war nicht zu erreichen: bei der nächsten Antwort noch einmal versuchen, bei anderen Fehlern erst nach dem nächsten Start. */
let spaeterNochmal = false;

/** Hört auf, von selbst zu laden (es geht jetzt mit Balken weiter, oder der Schalter ist aus). */
const anhalten = () => { vonSelbst?.abort(); vonSelbst = null; };

async function ladeVonSelbst(r: Release, ctl: AbortController) {
  const u = platform.peek()!.selfUpdate!;
  try {
    if (!mayAuto(r, APP_VERSION, { on: autoUpdate.peek(), able: true, attempt: await u.attempt() })) { if (!ctl.signal.aborted) autoState.value = { kind: 'failed', version: r.version }; return; }
    // Über ein Handy als Hotspot nichts von selbst laden; dann steht der Hinweis da.
    if (await u.metered()) { if (!ctl.signal.aborted) autoState.value = { kind: 'failed', version: r.version }; return; }
    if (ctl.signal.aborted) return;
    const version = await u.load(() => undefined, ctl.signal);
    if (ctl.signal.aborted) return;
    await u.atExit(true);
    if (ctl.signal.aborted) return;
    autoState.value = { kind: 'ready', version };
    if (localStorage.getItem('tonuino-studio:auto-update-told') === version) return;
    localStorage.setItem('tonuino-studio:auto-update-told', version);
    meldung(`Dudelino ${version} ist geladen und wird beim Schließen installiert`, { label: 'Jetzt neu starten', tun: () => aktualisieren(r) }, 10);
  } catch (e) {
    if (ctl.signal.aborted) return;
    console.error(e);
    spaeterNochmal = fehlercode(e) === 'unreachable';
    autoState.value = { kind: 'failed', version: r.version };
  }
}

/** Beim Start: Was ist aus dem letzten Update geworden, und ab dann neue Fassungen von selbst laden. Kann sich dieses Programm nicht ersetzen, bleibt es beim Hinweis. */
export function selbstAktualisieren(): () => void {
  const u = platform.peek()?.selfUpdate;
  if (!u) return () => undefined;
  void u.attempt().then((a) => { if (a?.version === APP_VERSION) meldung(`Dudelino ${APP_VERSION} ist installiert`, { label: 'Was ist neu?', tun: () => linkOeffnen(`${RELEASE_FILES.replace(/download\/$/, 'tag/')}v${APP_VERSION}`) }, 10); });
  return effect(() => {
    const r = kannSelbst.value ? pendingUpdate({ ...updateCheck.value, dismissed: undefined }, APP_VERSION) : null;
    if (!r || !autoUpdate.value) {
      if (autoState.peek().kind === 'off') return;
      anhalten(); void u.discard();
      autoState.value = { kind: 'off' };
      return;
    }
    const st = autoState.peek();
    if (autoCovers(st, r.version) && !(st.kind === 'failed' && spaeterNochmal)) return;
    anhalten();
    const ctl = (vonSelbst = new AbortController());
    spaeterNochmal = false;
    autoState.value = { kind: 'loading', version: r.version };
    void ladeVonSelbst(r, ctl);
  });
}

// ---------- Mit Klick ----------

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
    // Von selbst schon geladen: gleich installieren.
    if (autoState.peek().kind === 'ready') { setGeladen(true); return; }
    // Es lädt gerade von selbst: hier weiter, mit Balken. Danach gilt wieder der Hinweis.
    if (autoState.peek().kind === 'loading') { anhalten(); autoState.value = { kind: 'failed', version: r.version }; }
    setFehler(null); setGeladen(false); setStand(null);
    try {
      await u!.load((done, total) => setStand({ done, total }), ctl.signal);
      if (!ctl.signal.aborted) setGeladen(true);
    } catch (e) {
      if (!ctl.signal.aborted) { console.error(e); setFehler(updateFehler(fehlercode(e))); }
    }
  };
  useEffect(() => { void laden(); return () => { ctl.abort(); if (autoState.peek().kind !== 'ready') void u?.discard(); }; }, []);
  // Solange etwas geschrieben wird, wartet das Update; danach geht es von selbst weiter.
  useEffect(() => {
    if (!geladen || laeuft.length || spieltEin || fehler) return;
    setSpieltEin(true);
    void u!.install().catch((e) => {
      setSpieltEin(false);
      // Gerade eben hat doch noch etwas zu schreiben angefangen: gleich noch einmal.
      if (fehlercode(e) === 'busy') { setTimeout(() => setVersuch((n) => n + 1), 1000); return; }
      if (autoState.peek().kind === 'ready') autoState.value = { kind: 'failed', version: r.version };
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
