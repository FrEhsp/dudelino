// Tasten und Teile testen (teile.ts der Linux-App). Die Prüfung macht PartsTest.
// Ohne die gezeichnete Box: die Liste zeigt, was angekommen ist.
import { useEffect, useRef, useState } from 'preact/hooks';
import { plat } from '../../../src/app/state';
import { logSession } from '../../../src/features/workshop/logsession';
import { hasBootFacts } from '../../../src/features/workshop/boxfacts';
import { clockTime } from '../../../src/features/workshop/logbook';
import { PartsTest, instruction, otherHint, rowHint, summary } from '../../../src/features/workshop/partstest';
import { fehlerText, push, meldeFehler } from './fenster';
import { fotoModus } from './foto';
import { Group, Icon, Knopf, Page, Progress, Row, SchrittNr } from './ui';
import { BoxVerbinden, Kopf, Knoepfe, anschlussFreigeben, kartenleser } from './leser';
import { bastler, logbuch } from './bastler';

let test = new PartsTest();

/** Liest neue Zeilen der Box in den Test, solange die Seite offen ist. Liefert einen Zähler, der bei jeder Änderung steigt. */
function useMitlesen(beobachte: (text: string, at: number) => boolean): number {
  const [n, setN] = useState(0);
  const stand = useRef({ book: logSession.book, lastId: 0 });
  useEffect(() => {
    const b = logSession.book;
    stand.current = { book: b, lastId: b.entries.length ? b.entries[b.entries.length - 1].id : 0 };
    const aus1 = logSession.revision.subscribe(() => {
      const b = logSession.book;
      if (b !== stand.current.book) stand.current = { book: b, lastId: 0 };
      const entries = b.entries;
      let i = entries.length;
      while (i > 0 && entries[i - 1].id > stand.current.lastId) i--;
      let changed = false;
      for (; i < entries.length; i++) { const e = entries[i]; stand.current.lastId = e.id; if (e.kind === 'line' && beobachte(e.text, e.time ?? Date.now())) changed = true; }
      if (changed) setN((x) => x + 1);
    });
    const aus2 = logSession.link.subscribe(() => setN((x) => x + 1));
    return () => { aus1(); aus2(); };
  }, []);
  return n;
}

function TeileSeite() {
  const [, setN] = useState(0);
  const neu = () => setN((x) => x + 1);
  useEffect(() => { if (hasBootFacts(logSession.book.info)) test.seed(logSession.book.info); return () => anschlussFreigeben(); }, []);
  useMitlesen((text, at) => {
    return test.observe(text, at);
  });
  // Der Hauptknopf von „Box verbinden“ in einer festen Fußleiste: bei wenig Höhe (Handy quer) ohne Rollen zu sehen.
  const [fuss, setFuss] = useState<HTMLElement | null>(null);
  const t = test, live = logSession.link.value.kind === 'connected', rows = t.rows();
  const started = rows.some((r) => r.at !== undefined);
  const neuStart = async () => { try { await logSession.restartBox(); } catch (e) { meldeFehler(`Neustart fehlgeschlagen: ${fehlerText(e)}`); } };
  const nochmal = () => { const x = new PartsTest(); if (hasBootFacts(logSession.book.info)) x.seed(logSession.book.info); test = x; neu(); };

  let oben;
  if (!live) {
    oben = (
      <>
        {!started ? (
          <Group title="So geht der Test" desc="Box, Karten und SD-Karte bleiben unverändert.">
            {['Box per USB verbinden. Beim Start meldet sie ihre Tasten.', 'Karte auflegen. Jede Taste einmal kurz und einmal lang drücken.'].map((s, i) => <Row key={i} prefix={<SchrittNr n={i + 1} />} title={s} />)}
          </Group>
        ) : null}
        <BoxVerbinden fuss={fuss} />
      </>
    );
  } else if (t.support !== 'ok') {
    const aio = t.support === 'aio';
    oben = (
      <>
        <Kopf titel="Test mit dieser Firmware nicht möglich" text={aio ? 'Die Firmware der AiO-Platine meldet Tasten und Karten nicht über USB. Die AiO+ meldet sie.' : 'TonUINO 2.1 meldet keine lesbaren Tastendrücke. Der Test braucht TonUINO TNG.'} ton="warn" />
        <Knoepfe>
          <Knopf pill onClick={logbuch}>Box-Logbuch öffnen</Knopf>
          {aio ? null : <Knopf pill onClick={kartenleser}>Kartenleser testen</Knopf>}
        </Knoepfe>
      </>
    );
  } else if (t.finished) {
    const s = summary(t);
    oben = (
      <>
        <Kopf titel={s.title} text={s.text} ton={s.tone === 'ok' ? 'ok' : 'warn'} />
        <Knoepfe>
          <Knopf art="suggested" pill onClick={() => { t.resume(); neu(); }}>Weiter testen</Knopf>
          <Knopf pill onClick={nochmal}>Noch einmal testen</Knopf>
        </Knoepfe>
      </>
    );
  } else {
    const { done, total } = t.progress();
    const next = t.current();
    const say = next ? instruction(t, next) : { say: 'Alles abgehakt.', sub: '' };
    const hitRow = t.lastHit ? rows.find((r) => r.id === t.lastHit?.id) : undefined;
    const mismatch = t.lastMismatch && next?.id === t.lastMismatch.want ? t.lastMismatch : undefined;
    oben = (
      <>
        <Group title="Jede Taste einmal kurz und einmal lang drücken" suffix={<span class="dim-label numeric">{done} von {total}</span>} ohneListe>
          <div aria-live="polite">
            {mismatch ? <div class="text-warning-adw">Gemeldet: „{mismatch.got}“. Noch einmal drücken.</div>
              : hitRow ? <div class="text-success-adw"><Icon name="check-lg" /> {hitRow.label}: angekommen.</div> : null}
            <div class="title-1 mt-2">{say.say}</div>
            <div class="dim-label mb-3">{say.sub}</div>
          </div>
          <Progress wert={total ? done / total : 0} label="Fortschritt" />
        </Group>
        {!t.variantKnown ? (
          <>
            <Kopf titel="Wie viele Tasten?" text="Anzahl der Tasten noch unbekannt. Die Box meldet sie beim Start." ton="neutral" />
            <Knoepfe><Knopf pill onClick={neuStart}>Box neu starten</Knopf></Knoepfe>
          </>
        ) : null}
        <Knoepfe><Knopf art={next ? 'default' : 'suggested'} pill onClick={() => { t.finish(); neu(); }}>Fertig</Knopf></Knoepfe>
      </>
    );
  }

  const next = t.finished ? undefined : t.current();
  return (
    <Page titel="Tasten und Teile testen" unten={!live && plat().capabilities.serial ? <div ref={setFuss} class="seiten-fuss fuss-sicher" /> : undefined}>
      {oben}
      {rows.length && (live || started) ? (
        <Group title="Was die Box gemeldet hat" desc={t.variantKnown && t.buttonCount === 3 && t.buttons !== '3x3' ? 'Firmware für 3 Tasten. Bei einer Box mit 5 Tasten melden sich Lauter und Leiser nie.' : undefined}>
          {rows.map((r) => {
            const hint = rowHint(t, r);
            const ton = r.at !== undefined ? (r.doubled || r.unreadable ? 'warn' : 'ok') : t.finished ? 'error' : null;
            const ziel = hint?.readerTest ? kartenleser : hint?.logbook ? logbuch : undefined;
            return (
              <Row key={r.id} active={r.id === next?.id}
                icon={ton === 'ok' ? 'check-circle-fill' : ton === 'warn' ? 'exclamation-triangle-fill' : ton === 'error' ? 'x-circle-fill' : 'circle'}
                iconTone={ton === 'ok' ? 'success' : ton === 'warn' ? 'warning' : ton === 'error' ? 'danger' : undefined}
                title={`${r.label}${r.id === next?.id ? ' · jetzt' : t.lastHit?.id === r.id ? ' · gerade gemeldet' : ''}`}
                subtitle={[r.detail, hint?.text].filter(Boolean).length ? <span class="text-pre">{[r.detail, hint?.text].filter(Boolean).join('\n')}</span> : undefined}
                suffix={<span class="numeric dim-label">{r.at !== undefined ? clockTime(r.at) : t.finished ? 'fehlt' : 'wartet'}</span>}
                chevron={!!ziel} onClick={ziel} />
            );
          })}
        </Group>
      ) : null}
      {t.others.length ? (
        <Group title="Andere Meldungen">
          {t.others.map((o, i) => <Row key={i} title={`${o.label} · ${clockTime(o.at)}`} subtitle={<span class="text-pre">{`${o.text}\n${otherHint(o)}`}</span>} />)}
        </Group>
      ) : null}
    </Page>
  );
}

export function teileTesten() {
  push('Tasten und Teile testen', () => <TeileSeite />, 'box-test-teile');
}

fotoModus('teile', () => { bastler(); teileTesten(); });
