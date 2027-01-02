// „SD-Karte testen“ wie kartentest.ts der Linux-App: behält die SD-Karte, was darauf geschrieben wird? Schreibt Testdateien
// auf freien Platz, wartet, bis die SD-Karte heraus und wieder hinein ist, liest zurück, räumt auf (cardtestRun.ts,
// Texte in cardtestTexts.ts).
import { useEffect, useRef, useState } from 'preact/hooks';
import { useSignal } from '@preact/signals';
import { card, needsPermission, plat, platform, volumeInfo } from '../../../src/app/state';
import type { TestMode } from '../../../src/core/tonuino/cardtest';
import { canTestCard, CardTest, cardTestLimits, offerOf } from '../../../src/features/box/cardtestRun';
import { modeText, resultText, stepText, TEST_ABOUT, TEST_BUSY, TEST_FAKE_WARNING, TEST_ROW, TEST_TITLE, TEST_TOO_FULL } from '../../../src/features/box/cardtestTexts';
import { auswurf, dialog, fehlerText, frage, meldeFehler, meldung, wiedergabeAnhalten } from './fenster';
import { AnhaltenKnopf } from './fachdialoge';
import { karteAufbauen } from './aufbauen';
import { fotoModus, PROBEN } from './foto';
import { kopieLaufwerk } from './kopiezustand';
import { Callout, CheckRow, Dialog, Group, Knopf, Progress, Row, Spinner } from './ui';

/** Nur für echte SD-Karten, nicht für die Arbeitskopie, das Beispiel, ein Paket oder einen Ordner auf dem Computer. */
const kartentestGeht = () => { const s = card.peek(); return canTestCard(s) && s?.volume.id !== kopieLaufwerk.peek(); };

/** Die Zeile, die hierher führt; nichts, wenn es hier nichts zu testen gibt. */
export function KartentestZeile({ vorher, zurueck }: { vorher: () => void; zurueck?: () => void }) {
  return kartentestGeht() ? <Row icon="sd-card" title={`${TEST_TITLE} …`} subtitle={TEST_ROW} chevron onClick={() => { vorher(); kartentest(zurueck); }} /> : null;
}

function KartentestDialog({ zu, zurueck }: { zu: () => void; zurueck?: () => void }) {
  const test = useRef<CardTest | null>(null);
  const t = (test.current ??= new CardTest());
  const st = t.state.value;
  const start = useRef(card.peek()!).current;
  const [wahl, setWahl] = useState<TestMode>('quick');
  const frei = useSignal(start.info.freeBytes);
  useEffect(() => {
    // Frisch gefragt: Seit dem Einlesen kann Platz dazugekommen oder verschwunden sein.
    void volumeInfo(start.volume, start.info).then((i) => { frei.value = i.freeBytes; });
    // Dass die SD-Karte weg ist, steht hier im Dialog.
    const ab = t.state.subscribe(() => { auswurf.laeuft = t.running; });
    return () => { ab(); t.stop(); auswurf.laeuft = false; };
  }, []);
  const schliessen = async () => {
    if (!t.running) { zu(); return; }
    if (await frage({ titel: 'Test anhalten?', text: 'Ein Ergebnis gibt es dann nicht.', ja: 'Anhalten', nein: 'Weiterlaufen lassen', art: 'default' })) t.stop();
  };

  if (st.step === 'ask') {
    const o = offerOf(frei.value);
    const art = o.only ?? wahl;
    return (
      <Dialog titel={TEST_TITLE} zu={zu} groesse="md"
        footer={<>{zurueck ? <Knopf onClick={() => { zu(); zurueck(); }}>Zurück</Knopf> : null}<Knopf art="suggested" disabled={o.tooFull} onClick={() => {
          // Ein Titel, der gerade spielt, hielte seine Datei auf der SD-Karte fest.
          wiedergabeAnhalten(true);
          if (!t.start(art)) meldung(TEST_BUSY);
        }}>{TEST_TITLE}</Knopf></>}>
        <p>{TEST_ABOUT}</p>
        {o.tooFull ? <Callout tone="warning">{TEST_TOO_FULL}</Callout> : (
          <>
            <Group>
              {o.only ? <Row title="Der ganze freie Platz" subtitle={modeText(o.only, o.only === 'quick' ? o.quick : o.full).subtitle} />
                : (['quick', 'full'] as TestMode[]).map((m) => <CheckRow key={m} radio name="kartentest" {...modeText(m, m === 'quick' ? o.quick : o.full)} checked={wahl === m} onChange={(an) => { if (an) setWahl(m); }} />)}
            </Group>
            <Callout tone="warning">{TEST_FAKE_WARNING}</Callout>
          </>
        )}
      </Dialog>
    );
  }
  if (st.step === 'done' || st.step === 'failed' || st.step === 'stopped') {
    const r = resultText(st);
    return (
      <Dialog key="ergebnis" titel={TEST_TITLE} zu={zu} groesse="md"
        footer={<>{r.move && card.value?.status === 'ready' ? <Knopf onClick={() => { zu(); karteAufbauen('move'); }}>Auf eine neue SD-Karte umziehen …</Knopf> : null}<Knopf art="suggested" onClick={zu}>Fertig</Knopf></>}>
        <Callout tone={r.tone === 'ok' ? 'success' : r.tone === 'error' ? 'danger' : 'warning'}>
          <strong class="d-block">{r.title}</strong>
          {r.lines.map((z, i) => <div key={i} class="mt-1">{z}</div>)}
        </Callout>
      </Dialog>
    );
  }
  const s = stepText(st, platform.value?.os);
  const v = platform.value?.volumes;
  const misst = st.step === 'write' || st.step === 'check';
  const wartet = st.step === 'in' || st.step === 'other';
  // Der Browser fragt nach dem Einstecken manchmal noch einmal, oder die SD-Karte liegt jetzt woanders.
  const weiter = st.step !== 'in' || !platform.value || platform.value.capabilities.sdAutoDetect ? null
    : needsPermission.value && v?.requestPermission ? <Knopf onClick={() => void v.requestPermission!().catch(() => false)}>Zugriff erlauben</Knopf>
    : <Knopf onClick={() => void plat().volumes.pick().catch((e) => meldeFehler(`SD-Karte lässt sich nicht öffnen: ${fehlerText(e)}`))}>SD-Karte wählen …</Knopf>;
  return (
    <Dialog key="laeuft" titel={TEST_TITLE} zu={() => void schliessen()} groesse="md"
      footer={st.step === 'eject' || st.step === 'delete' ? undefined
        : <>{st.step === 'other' ? <Knopf onClick={() => t.itIsTheSame()}>Es ist dieselbe SD-Karte</Knopf> : weiter}<AnhaltenKnopf key={wartet ? 'warten' : st.step} icon="stop-fill" onClick={() => t.stop()} /></>}>
      <div class="d-flex flex-column gap-2 py-3" aria-live={misst ? undefined : 'polite'}>
        <strong>{s.title}</strong>
        {misst ? <Progress wert={st.total ? st.done / st.total : undefined} label={s.title} /> : st.step === 'out' || st.step === 'other' ? null : <div class="text-center py-2"><Spinner /></div>}
        {s.text ? <span class="dim-label">{s.text}</span> : null}
      </div>
    </Dialog>
  );
}

/** „SD-Karte testen“; `zurueck` öffnet wieder, was davor offen war. */
export function kartentest(zurueck?: () => void) {
  if (!kartentestGeht()) { meldung('Keine SD-Karte geöffnet.'); return; }
  // Bewusst nicht an die offene SD-Karte gebunden: Sie muss ja heraus.
  void dialog((zu) => <KartentestDialog zu={() => zu()} zurueck={zurueck} />);
}

// Für Klick-Tests: kleine Mengen (MB für „Schnell“ und „Ganz“), in Dateien von 4 MB.
if (PROBEN) fotoModus('kartentest', (arg) => {
  const [schnell, ganz] = arg ? arg.split(',').map((x) => Number(x) * 1024 ** 2) : [];
  if (schnell) Object.assign(cardTestLimits, { quick: schnell, max: ganz, fileBytes: 4 * 1024 ** 2 });
  if (!arg) kartentest();
});
