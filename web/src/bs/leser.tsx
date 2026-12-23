// Box testen: Kartenleser (wie leser.ts der GTK-App und ReaderTestTool.tsx in 0.7.4). Die Prüfung macht ReaderTest,
// hier nur die Seiten: verbinden, Kartenleser prüfen, Karten testen, Ergebnis.
// Dazu die Gruppe „Box verbinden“ (verbindenGruppe in bastler.ts der GTK-App), die auch „USB an die Box“ beim
// Karte einrichten benutzt: im Browser wählt man die Box einmal im Auswahlfenster des Browsers.
import { useEffect, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { createPortal } from 'preact/compat';
import { plat } from '../app/state';
import { logSession, linkProblem, type LinkState } from '../features/workshop/logsession';
import { hasBootFacts } from '../features/workshop/boxfacts';
import { needsChooser, noChooserHint, portDetail, preselectPort, rankPorts } from '../features/workshop/ports';
import { nextChooserMiss, type ChooserMiss } from '../features/workshop/usbhelp';
import {
  ReaderTest, cardLabel, cardStats, cardTypeText, cardVerdict, failureText, overallVerdict, rateText, readerChipNote, readerText, resultOf, resultText,
  type Advice, type CardResult, type Tone,
} from '../features/workshop/readertest';
import type { SerialPortInfo } from '../platform/types';
import { alleDialogeZu, fehlerText, meldeFehler, meldung, push, seiten, zeigeWerkzeug } from './fenster';
import { fotoModus } from './foto';
import './karte.css';
import { Callout, CheckRow, EntryRow, ExpanderRow, Group, Icon, Knopf, Page, Progress, Row, Spinner } from './ui';

/** Die USB-Hilfe ist eine Unterseite: aus „Karte einrichten“ (USB an die Box) erst die Dialoge schließen, sonst läge sie
 *  gesperrt dahinter (Audit 2, Nr. 10). Auf einer Seite (Box testen, Firmware) ist kein Dialog offen. */
const usbHilfe = () => { alleDialogeZu(); zeigeWerkzeug('usb'); };

// ====================================================================== Box verbinden

/** Ob ein Box-Werkzeug offen ist (Seiten mit Tag „box-…“): dann bleibt die Verbindung. */
export function anschlussFreigeben() {
  setTimeout(() => {
    if (seiten.value.some((s) => s.tag?.startsWith('box-'))) return;
    if (logSession.link.peek().kind !== 'idle') void logSession.disconnect();
  }, 0);
}

// Wie SerialPromptHint.tsx: einmal eine Box gewählt? (gleicher Schlüssel wie 0.7.4)
const GEWAEHLT = 'tonuino-studio:serial-picked';
const merkeGewaehlt = () => { try { localStorage.setItem(GEWAEHLT, '1'); } catch { /* egal */ } };
const GESPERRT = 'Kein Auswahlfenster: Zugriff für diese Seite im Browser vielleicht gesperrt.';

// Die Anschlüsse, die die App sieht: ein Takt für alle Seiten, die sie gerade zeigen (Audit Web 1, Nr. 82: die
// Firmware-Seite fragte sie sonst doppelt ab). Er läuft, solange es mindestens einen Nutzer gibt.
const anschluesse = signal<SerialPortInfo[]>([]);
const anschluesseGeladen = signal(false);
let nutzer = 0;
let takt: ReturnType<typeof setInterval> | undefined;
let laeuft: Promise<SerialPortInfo[]> | null = null;
function liesAnschluesse(): Promise<SerialPortInfo[]> {
  return (laeuft ??= (async () => {
    try {
      const l = await plat().serial.list();
      const alt = anschluesse.peek();
      if (!(alt.length === l.length && alt.every((p, i) => p.id === l[i].id))) anschluesse.value = l;
      return l;
    } catch { return []; }
    finally { anschluesseGeladen.value = true; laeuft = null; }
  })());
}
const beiFokus = () => void liesAnschluesse();
function anmelden() {
  if (nutzer++ > 0) return;
  void liesAnschluesse();
  takt = setInterval(() => void liesAnschluesse(), 2000);
  window.addEventListener('focus', beiFokus);
}
function abmelden() {
  if (--nutzer > 0) return;
  clearInterval(takt); takt = undefined;
  window.removeEventListener('focus', beiFokus);
}

/** Die Anschlüsse, die die App sieht, alle 2 Sekunden neu (usePorts in PortPicker.tsx), für alle Nutzer ein Takt. */
export function useAnschluesse(aktiv = true) {
  useEffect(() => {
    if (!aktiv) return;
    anmelden();
    return abmelden;
  }, [aktiv]);
  return { ports: anschluesse.value, neu: liesAnschluesse, geladen: anschluesseGeladen.value };
}

/** „Box verbinden“: Anschluss wählen, verbinden, was schiefging. Unsichtbar, solange die Box verbunden ist. */
/** `fuss`: wohin die Hauptknöpfe kommen (unten im Dialog, immer sichtbar); sonst unter die Liste. */
/** `ohneTitel`: die Seite sagt schon „Schritt 1 von 4: Box verbinden“ (wie verbindenGruppe der GTK-App; Audit 2, Nr. 53). */
/** `ohneHilfe`: the page has its own row to the USB help (Box testen, „Einzelne Tests“). */
export function BoxVerbinden({ text, fuss, ohneTitel, ohneHilfe }: { text?: string; fuss?: HTMLElement | null; ohneTitel?: boolean; ohneHilfe?: boolean }) {
  const p = plat();
  const link = logSession.link.value;
  const { ports, neu, geladen } = useAnschluesse(link.kind !== 'connected');
  const ranked = rankPorts(ports);
  const [gewaehlt, setGewaehlt] = useState<string | undefined>(logSession.lastPort?.id);
  const [fragt, setFragt] = useState(false);
  const [verfehlt, setVerfehlt] = useState<ChooserMiss>(null);
  const [gesperrt, setGesperrt] = useState(false);
  const web = needsChooser(p.serial);
  useEffect(() => {
    if (!geladen) return;
    if (gewaehlt && ranked.some((r) => r.port.id === gewaehlt)) return;
    setGewaehlt(preselectPort(ranked, gewaehlt)?.id);
  }, [ports, geladen]);

  if (!p.capabilities.serial) {
    return (
      <Group title={ohneTitel ? undefined : 'Box verbinden'}>
        <Row icon="exclamation-triangle" iconTone="warning" title="Browser kann nicht mit der Box sprechen" subtitle="Nur Chrome, Edge oder Firefox ab 151 am Computer." chevron onClick={usbHilfe} />
      </Group>
    );
  }
  if (link.kind === 'connected') return null;

  const verbinden = (port: SerialPortInfo | undefined) => { if (port) void logSession.connect(p.serial, port); };
  const port = ranked.find((r) => r.port.id === gewaehlt)?.port;
  const waehlen = async (alle: boolean) => {
    if (!p.serial.request) return;
    setFragt(true); setGesperrt(false);
    const start = Date.now();
    try {
      const info = await p.serial.request(alle ? [] : undefined);
      const keinFenster = !info && noChooserHint(Date.now() - start, p.serial.mayAskForAddon);
      setGesperrt(keinFenster);
      if (!keinFenster) setVerfehlt((m) => nextChooserMiss(m, { kind: 'chooser-closed', chosen: !!info, filtered: false }));
      if (info) { merkeGewaehlt(); await neu(); setGewaehlt(info.id); verbinden(info); }
    } catch (e) { meldeFehler(`Auswahl nicht möglich: ${fehlerText(e)}`); }
    setFragt(false);
  };
  const verbindet = link.kind === 'connecting';
  const weg = link.kind === 'lost';
  const problem = link.kind === 'error' ? linkProblem(link as Extract<LinkState, { kind: 'error' }>, p.os) : null;
  const haupt = (
    <>
      {port ? <Knopf art="suggested" pill busy={verbindet} onClick={() => verbinden(port)}>{weg ? 'Neu verbinden' : verbindet ? 'Wird verbunden …' : 'Verbinden'}</Knopf> : null}
      {web ? <Knopf art={port ? 'default' : 'suggested'} pill busy={fragt} disabled={verbindet} icon="usb-symbol" onClick={() => void waehlen(false)}>{ranked.length ? 'Andere Box …' : 'Box verbinden …'}</Knopf> : null}
    </>
  );
  return (
    <Group
      title={weg ? 'Verbindung zur Box getrennt' : ohneTitel ? undefined : 'Box verbinden'}
      desc={weg ? undefined : (text ?? 'Beim Verbinden startet die Box meist neu.')}
      ohneListe
    >
      {problem ? (
        <div class="list-group boxed mb-3">
          <ExpanderRow icon="exclamation-triangle" title={problem.title} subtitle={problem.explanation} offen>
            {problem.steps.map((s, i) => <Row key={i} title={`${i + 1}. ${s}`} />)}
            {problem.technical ? <Row title="Technische Details" subtitle={<span class="font-monospace">{problem.technical}</span>} /> : null}
          </ExpanderRow>
        </div>
      ) : null}
      <div class="list-group boxed" role="radiogroup" aria-label="USB-Anschluss der Box">
        {ranked.map((r) => (
          <CheckRow key={r.port.id} radio name="bs-anschluss" checked={r.port.id === gewaehlt} disabled={verbindet} onChange={() => setGewaehlt(r.port.id)}
            title={r.port.label} subtitle={portDetail(r.port) || undefined}
            suffix={r.fits ? <span class="badge text-bg-success">wohl die Box</span> : undefined} />
        ))}
        {!ranked.length ? (
          <Row icon={web ? 'usb-plug' : undefined} prefix={web ? undefined : <Spinner />} title={!geladen ? 'Anschlüsse werden gesucht …' : web ? (verfehlt ? 'Keine Box ausgewählt' : 'Noch keine Box ausgewählt') : 'Keine Box gefunden'} />
        ) : null}
        {ohneHilfe ? null : <Row title="Box wird nicht erkannt?" chevron onClick={usbHilfe} />}
      </div>
      <div class="d-flex flex-wrap gap-2 mt-3 align-items-center">
        {fuss ? createPortal(haupt, fuss) : haupt}
        {web ? <Knopf art="flat" disabled={fragt || verbindet} onClick={() => void waehlen(true)}>Alle USB-Geräte zeigen</Knopf> : <Knopf art="flat" icon="arrow-clockwise" onClick={() => void neu()}>Aktualisieren</Knopf>}
      </div>
      {gesperrt ? <div class="mt-3"><Callout tone="warning"><div class="d-flex flex-wrap gap-2 align-items-center justify-content-between">{GESPERRT}<Knopf art="flat" onClick={usbHilfe}>Hilfe</Knopf></div></Callout></div> : null}
    </Group>
  );
}

// ====================================================================== Kartenleser testen

const TON: Record<Tone, [string, string]> = { ok: ['check-circle-fill', 'text-success-adw'], warn: ['exclamation-triangle-fill', 'text-warning-adw'], error: ['x-circle-fill', 'text-danger-adw'], neutral: ['info-circle', 'dim-label'] };
const AUSGANG: Record<string, string> = { read: 'Gelesen.', 'bad-version': 'Gelesen.', foreign: 'Gelesen.', unreadable: 'Bemerkt, aber nicht gelesen.', missed: 'Nicht bemerkt.', skipped: 'Zu kurz aufgelegt oder Box beschäftigt. Die Runde zählt nicht und kommt noch einmal.' };

/** Ein Kasten wie eine Karte: Symbol, Überschrift, Text (kopf() in leser.ts). */
export function Kopf({ titel, text, ton, ueber, children }: { titel: string; text?: string; ton?: Tone; ueber?: string; children?: any }) {
  return (
    <section class="pref-group">
      <div class="d-flex gap-3 align-items-start">
        {ton ? <Icon name={TON[ton][0]} class={TON[ton][1]} /> : null}
        <div class="flex-grow-1 min-w-0" style={{ marginTop: ton ? -6 : 0 }}>
          {ueber ? <div class="caption-heading dim-label">{ueber}</div> : null}
          <h2 class="title-3 mb-1">{titel}</h2>
          {text ? <p class="mb-0">{text}</p> : null}
          {children}
        </div>
      </div>
    </section>
  );
}
/** Knöpfe in einer Reihe unter einer Gruppe. */
export const Knoepfe = ({ children }: { children: any }) => <div class="d-flex flex-wrap gap-2 mb-4">{children}</div>;

function Ratschlag({ a, ueber }: { a: Advice; ueber?: string }) {
  return (
    <>
      <Kopf titel={a.title} text={a.text} ton={a.tone} ueber={ueber} />
      {a.steps.length ? <Group title="Was hilft">{a.steps.map((s, i) => <Row key={i} title={`${i + 1}. ${s}`} />)}</Group> : null}
      {a.notes.map((n) => <Group key={n}><Row icon="exclamation-triangle" iconTone="warning" title={n} /></Group>)}
    </>
  );
}

function KartenListe({ t, titel, nur }: { t: ReaderTest; titel: string; nur?: number[] }) {
  return (
    <Group title={titel}>
      {t.cards.map((c: CardResult, i: number) => {
        if (nur && !nur.includes(i)) return null;
        const v = cardVerdict(c, t.box), s = cardStats(c), typ = cardTypeText(c), fail = failureText(c);
        return (
          <Row key={i} icon={TON[v.tone][0]} iconTone={v.tone === 'ok' ? 'success' : v.tone === 'warn' ? 'warning' : v.tone === 'error' ? 'danger' : undefined}
            title={`${c.name || `Karte ${i + 1}`}${typ ? ` · ${typ}` : ''}`}
            subtitle={<span class="text-pre">{[v.title, v.text, fail].filter(Boolean).join('\n')}</span>}
            suffix={<span class={`numeric ${TON[v.tone][1]}`}>{s.total ? `${rateText(c)} gelesen` : 'nicht gezählt'}</span>} />
        );
      })}
    </Group>
  );
}

let test = new ReaderTest();

export function kartenleser() {
  push('Kartenleser testen', () => <LeserSeite />, 'box-test-leser');
}

function LeserSeite() {
  const [, setRev] = useState(0);
  const zeichne = () => setRev((n) => n + 1);
  const [name, setName] = useState('');
  const link = logSession.link.value;
  void logSession.revision.value;

  // Zeilen der Box an den Test geben (wie useFeed), dazu die Uhr für die Runden.
  useEffect(() => {
    let book = logSession.book;
    let lastId = book.entries.length ? book.entries[book.entries.length - 1].id : 0;
    let verbunden = logSession.link.peek().kind === 'connected';
    if (verbunden) { test.connected(Date.now()); if (hasBootFacts(book.info)) test.seed(book.info); }
    const stopLink = logSession.link.subscribe((l) => {
      const jetzt = l.kind === 'connected';
      if (jetzt !== verbunden) { verbunden = jetzt; if (jetzt) test.connected(Date.now()); else test.disconnected(); }
      zeichne();
    });
    const stopRev = logSession.revision.subscribe(() => {
      const b = logSession.book;
      if (b !== book) { book = b; lastId = 0; }
      const e = b.entries;
      let i = e.length;
      while (i > 0 && e[i - 1].id > lastId) i--;
      let neu = false;
      for (; i < e.length; i++) { const x = e[i]; lastId = x.id; if (x.kind === 'line' && test.observe(x.text, x.time ?? Date.now())) neu = true; }
      if (neu) zeichne();
    });
    const uhr = setInterval(() => { test.tick(Date.now()); zeichne(); }, 200);
    return () => { stopLink(); stopRev(); clearInterval(uhr); test.disconnected(); anschlussFreigeben(); };
  }, []);

  // Der Hauptknopf von „Box verbinden“ in einer festen Fußleiste: bei wenig Höhe (Handy quer) ohne Rollen zu sehen (G2).
  const [fuss, setFuss] = useState<HTMLElement | null>(null);
  const t = test, p = t.phase, live = link.kind === 'connected';
  const neuerTest = () => { const x = new ReaderTest(); if (logSession.link.peek().kind === 'connected') { x.connected(Date.now()); if (hasBootFacts(logSession.book.info)) x.seed(logSession.book.info); } test = x; setName(''); zeichne(); };
  const neuStart = async () => { t.restartRequested(Date.now()); zeichne(); try { await logSession.restartBox(); } catch (e) { meldeFehler(`Neustart nicht möglich: ${fehlerText(e)}`); } };
  const tun = (f: () => void) => () => { f(); zeichne(); };
  const card = 'card' in p ? t.cards[p.card] : null;
  const keineKarten = p.kind === 'results' && !t.cards.length;
  const schritte = keineKarten ? ['Box verbinden', 'Kartenleser prüfen', 'Ergebnis'] : ['Box verbinden', 'Kartenleser prüfen', 'Karten testen', 'Ergebnis'];
  const schritt = p.kind === 'results' ? schritte.length - 1 : !live || p.kind === 'connect' ? 0 : p.kind.startsWith('reader') ? 1 : 2;
  const frueher = p.kind === 'results' ? [] : t.cards.map((_, i) => i).filter((i) => !('card' in p) || i !== p.card);

  let inhalt: any = null;
  if (p.kind === 'results') {
    const r = resultOf(t);
    inhalt = (
      <>
        <Ratschlag a={overallVerdict(r)} ueber={`Kartenleser: ${readerText(r)}`} />
        <Knoepfe>
          <Knopf art="suggested" pill icon="clipboard" onClick={() => navigator.clipboard.writeText(resultText(r, t.rounds, Date.now())).then(() => meldung('Ergebnis kopiert'), (e) => meldeFehler(`Kopieren ging nicht: ${fehlerText(e)}`))}>Ergebnis kopieren</Knopf>
          <Knopf pill onClick={neuerTest}>Noch einmal testen</Knopf>
        </Knoepfe>
        {t.cards.length ? <KartenListe t={t} titel="Getestete Karten" /> : null}
        <Group title="Was der Test nicht sieht" desc="Seltene Fehler, etwa bei warmer Box, schwachem Akku oder Wackelkontakt." ohneListe />
      </>
    );
  } else if (!live) {
    inhalt = (
      <>
        {p.kind === 'connect' && !t.cards.length ? (
          <Group title="So geht der Test" desc={`Karten und SD-Karte bleiben unverändert. 2 bis ${t.maxCards} Karten bereitlegen, am besten verschiedene.`}>
            {['Box per USB verbinden. Beim Start meldet sie, ob der Kartenleser antwortet.', `Jede Karte ${t.rounds}-mal auflegen und wegnehmen.`, 'Ergebnis: wie oft jede Karte gelesen wurde, und was hilft.'].map((s, i) => <Row key={i} prefix={<span class="title-3 text-accent numeric" style={{ width: '1.5em', textAlign: 'center' }}>{i + 1}</span>} title={s} />)}
          </Group>
        ) : null}
        {t.interrupted ? <Kopf titel="Verbindung zur Box war getrennt" text="Die Karte danach noch einmal von vorn testen." ton="warn" /> : null}
        <BoxVerbinden ohneTitel fuss={fuss} />
      </>
    );
  } else if (p.kind === 'reader-check' || p.kind === 'connect') {
    inhalt = <Kopf titel="Die Box startet …" text="Kartenleser wird geprüft."><div class="mt-3"><Spinner /></div></Kopf>;
  } else if (p.kind === 'reader-missed') {
    inhalt = (
      <>
        <Kopf titel="Box nicht neu gestartet" text={`Nur beim Start meldet die Box, ob der Kartenleser antwortet.${t.restarts ? ' Box aus- und wieder einschalten, USB-Kabel stecken lassen.' : ''}`} />
        <Knoepfe><Knopf art="suggested" pill onClick={neuStart}>Box neu starten</Knopf><Knopf pill onClick={tun(() => t.skipReaderCheck())}>Ohne Prüfung weiter</Knopf></Knoepfe>
      </>
    );
  } else if (p.kind === 'reader-done') {
    const r = t.reader;
    if (r.state === 'broken') inhalt = <><Ratschlag a={overallVerdict(resultOf(t))} /><Knoepfe><Knopf art="suggested" pill onClick={neuStart}>Noch einmal prüfen</Knopf><Knopf pill onClick={tun(() => t.finish())}>Zum Ergebnis</Knopf></Knoepfe></>;
    else if (t.cardsUntestable) inhalt = <><Ratschlag a={overallVerdict(resultOf(t))} /><Knoepfe><Knopf pill onClick={() => zeigeWerkzeug('logbuch')}>Box-Logbuch öffnen</Knopf></Knoepfe></>;
    else {
      const bekannt = r.state !== 'unknown';
      inhalt = (
        <>
          <Kopf titel={bekannt ? 'Der Kartenleser antwortet' : 'Keine Meldung vom Kartenleser'} ton={r.state === 'ok' ? 'ok' : r.state === 'warn' ? 'warn' : 'neutral'}
            text={r.state === 'ok' ? `Beim Start gemeldet: ${r.chip}.` : r.state === 'warn' ? readerChipNote(r) ?? undefined : 'Karten testen geht trotzdem.'} />
          <Knoepfe><Knopf art="suggested" pill onClick={tun(() => t.startCards())}>Karten testen</Knopf>{bekannt ? null : <Knopf pill onClick={neuStart}>Box neu starten</Knopf>}</Knoepfe>
        </>
      );
    }
  } else if (p.kind === 'card-ready') {
    const erste = p.card === 0;
    const los = () => { t.startCard(name.trim(), Date.now()); setName(''); zeichne(); };
    inhalt = (
      <>
        <Kopf titel={`Karte ${p.card + 1}`} text={`${erste ? 'Erste' : 'Nächste'} Karte bereithalten: ${t.rounds}-mal auflegen und wegnehmen.`} />
        {t.interrupted ? <Kopf titel="Verbindung zur Box war kurz getrennt" text="Die Karte noch einmal von vorn testen." ton="warn" /> : null}
        {erste ? (
          <Group title="Tipps">
            {['Box leise stellen: Bei jeder Karte spielt sie kurz los.', 'Beschriebene Karten nehmen. Leere Karten und die Admin-Karte öffnen ein Menü.', 'Mehrere Karten testen, gern verschiedene Sorten.'].map((s) => <Row key={s} title={s} />)}
          </Group>
        ) : null}
        <Group>
          <EntryRow title="Name der Karte (freiwillig)" value={name} onInput={setName} onEnter={los} />
        </Group>
        <Knoepfe><Knopf art="suggested" pill onClick={los}>Los</Knopf>{t.cards.length ? <Knopf pill onClick={tun(() => t.finish())}>Fertig, zum Ergebnis</Knopf> : null}</Knoepfe>
      </>
    );
  } else if (p.kind === 'card-done' && card) {
    const v = cardVerdict(card, t.box), menue = ['blank', 'admin', 'busy'].includes(card.stop ?? ''), mehr = t.cards.length < t.maxCards;
    inhalt = (
      <>
        <Kopf titel={`${cardStats(card).total ? `${rateText(card)} gelesen: ` : ''}${v.title}`} text={v.text} ton={v.tone} ueber={cardLabel(card, p.card)} />
        {menue ? <><Kopf titel="Box vielleicht in einem Menü" text="Im Menü liest sie keine Karten." ton="neutral" /><Knoepfe><Knopf pill onClick={neuStart}>Box neu starten</Knopf></Knoepfe></> : null}
        {!mehr ? <Kopf titel={`Das waren ${t.maxCards} Karten`} text="Mehr gehen in einem Test nicht." /> : null}
        <Knoepfe>
          {mehr ? <Knopf art="suggested" pill onClick={tun(() => t.nextCard())}>Nächste Karte testen</Knopf> : null}
          <Knopf art={mehr ? 'default' : 'suggested'} pill onClick={tun(() => t.finish())}>Fertig, zum Ergebnis</Knopf>
          <Knopf pill onClick={tun(() => t.repeatCard(Date.now()))}>Diese Karte noch einmal</Knopf>
        </Knoepfe>
      </>
    );
  } else if (card && 'card' in p) {
    // Eine Runde: auflegen, lesen, wegnehmen.
    const runde = Math.min(card.rounds.length + 1, t.rounds);
    const zuletzt = t.last?.card === p.card ? t.last.outcome : undefined;
    const rest = t.remaining(Date.now());
    const [ansage, sub] = p.kind === 'clear' ? ['Karte von der Box nehmen.', 'Die Runde beginnt, wenn die Karte weg ist.'] : p.kind === 'lay' ? ['Karte auflegen.', 'Mitten über den Kartenleser, kurz liegen lassen.'] : p.kind === 'reading' ? ['Box liest die Karte …', 'Liegen lassen.'] : ['Karte wegnehmen.', rest !== undefined ? 'Gleich kommt die nächste Runde.' : 'Die nächste Runde beginnt, wenn die Karte weg ist.'];
    inhalt = (
      <>
        <Group title={cardLabel(card, p.card)} desc={`Runde ${runde} von ${t.rounds}`} ohneListe>
          <div class="d-flex gap-2 mb-3" aria-label="Runden">
            {Array.from({ length: t.rounds }, (_, i) => {
              const r = card.rounds[i];
              const [sym, ton] = !r ? [null, i === card.rounds.length ? 'text-accent border-primary' : 'dim-label'] : r.outcome === 'missed' ? ['dash-lg', 'text-danger-adw'] : r.outcome === 'unreadable' ? ['exclamation-lg', 'text-warning-adw'] : ['check-lg', 'text-success-adw'];
              return <span key={i} class={`d-inline-flex align-items-center justify-content-center rounded-3 border heading numeric ${ton}`} style={{ width: 36, height: 36 }}>{sym ? <Icon name={sym} /> : i + 1}</span>;
            })}
          </div>
          {zuletzt && (p.kind === 'lay' || p.kind === 'remove' || p.kind === 'clear') ? <p class={zuletzt === 'missed' ? 'text-danger-adw' : zuletzt === 'unreadable' ? 'text-warning-adw' : zuletzt === 'skipped' ? 'dim-label' : 'text-success-adw'}>{AUSGANG[zuletzt]}</p> : null}
          <h2 class="title-1 mt-2" aria-live="polite">{ansage}</h2>
          <p class="dim-label">{sub}</p>
          {rest !== undefined ? <Progress wert={rest} label="Zeit bis zur nächsten Runde" /> : null}
        </Group>
        {zuletzt === 'skipped' ? <><Kopf titel="Karte liegen lassen" text="Bis hier „Karte wegnehmen.“ steht. Passiert das oft, ist die Box vielleicht in einem Menü." ton="neutral" /><Knoepfe><Knopf pill onClick={neuStart}>Box neu starten</Knopf></Knoepfe></> : null}
        <Knoepfe><Knopf pill onClick={tun(() => t.cancelCard())}>Karte abbrechen</Knopf></Knoepfe>
      </>
    );
  }

  return (
    <Page titel="Kartenleser testen" unten={!live && p.kind !== 'results' && plat().capabilities.serial ? <div ref={setFuss} class="seiten-fuss fuss-sicher" /> : undefined}><div class="bs-karte">
      {t.poweredOff && live && p.kind !== 'results' ? <><Kopf titel="Box hat sich ausgeschaltet" text="Etwa durch den Standby-Timer." ton="warn" /><Knoepfe><Knopf pill onClick={neuStart}>Box neu starten</Knopf></Knoepfe></> : null}
      <div class="caption-heading dim-label mb-2">Schritt {schritt + 1} von {schritte.length}: {schritte[schritt]}</div>
      {inhalt}
      {frueher.length ? <KartenListe t={t} titel="Bisher getestet" nur={frueher} /> : null}
    </div></Page>
  );
}

fotoModus('leser', () => kartenleser());
