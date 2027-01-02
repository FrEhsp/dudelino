// Das Box-Logbuch (bastler.ts der Linux-App) und bastler(), das zum Reiter „Werkstatt“ springt
// (bastler() in main.ts der Linux-App). Die Arbeit machen logSession, Logbook und boxFacts;
// hier ist nur die Oberfläche neu. „Box verbinden“ ist BoxVerbinden aus leser.tsx.
import type { VNode } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { card, plat } from '../../../src/app/state';
import { plural } from '../../../src/app/format';
import { logSession } from '../../../src/features/workshop/logsession';
import { clockTime, emptyLogText, entryLevel, exportText, forumText, logFileName, readLogFile, visibleEntries, type LogEntry, type LogFilter } from '../../../src/features/workshop/logbook';
import { boxFacts, hasBootFacts } from '../../../src/features/workshop/boxfacts';
import { AFTER_CALIBRATION, BatCalibration, batNote, calibrationOffered, gapWarning, readMeter, readingProblem, statusText, voltsText } from '../../../src/core/firmware/batcalib';
import { parseLogLine } from '../../../src/core/firmware/logline';
import { cloneAdvice, playerFinding } from '../../../src/core/tonuino/mp3clone';
import { trackCounts } from '../../../src/features/cards/items';
import type { BoxInfo } from '../../../src/core/firmware/bootlog';
import type { LogIssue } from '../../../src/core/firmware/bootlog';
import { fehlerText, meldung, mittel, popZu, push, schmal, tab, zeigeWerkzeug, meldeFehler } from './fenster';
import { fotoModus } from './foto';
import { Banner, Callout, EntryRow, Group, Icon, Knopf, Menu, Page, Progress, Row, StatusPage } from './ui';
import { Umschalter } from './druck';
import { BoxVerbinden, anschlussFreigeben } from './leser';
import { kopiereText } from './zwischenablage';
// Andere Werkzeuge über ihren Namen (fenster.tsx), damit sie erst beim Öffnen laden.
const boxEinstellen = () => zeigeWerkzeug('einstellen');
const systemAnsagen = () => zeigeWerkzeug('ansagen');
const firmwareAufspielen = () => zeigeWerkzeug('firmware');
const kartenleser = () => zeigeWerkzeug('kartenleser');
import './bastler.css';

// ====================================================================== Werkstatt

/** Früher die Unterseite „Für Bastler“, jetzt der Reiter „Werkstatt“ (werkstatt.tsx): alle Unterseiten zu, Reiter auf.
 *  Wer vor einer Werkzeug-Seite bastler() ruft (Foto-Modi, Hilfe), landet so mit Zurück in der Werkstatt. */
export function bastler() {
  popZu();
  tab.value = 'werkstatt';
}

// ====================================================================== Box-Logbuch

let filter: LogFilter = 'important';
interface Pause { book: unknown; entries: LogEntry[]; lastId: number }

/** Eine Zeile des Logbuchs: Uhrzeit, Erklärung (falls es eine gibt), die Zeile selbst. */
function Eintrag({ e }: { e: LogEntry }) {
  const x = e.explanation, level = entryLevel(e);
  const stempel = e.time !== undefined ? clockTime(e.time) : e.lineNo !== undefined ? `Z. ${e.lineNo}` : '';
  let inhalt: VNode;
  if (x) {
    const fix = x.fixIn === 'settings' ? ['Box einstellen', boxEinstellen] as const : x.fixIn === 'sounds' ? ['Systemansagen', systemAnsagen] as const : x.fixIn === 'rebuild' ? ['SD-Karte neu aufbauen', () => zeigeWerkzeug('neu-aufbauen')] as const : null;
    inhalt = (
      <>
        <div class={`heading${level === 'error' ? ' text-danger-adw' : level === 'warn' ? ' text-warning-adw' : ''}`}>{x.title}</div>
        <div class={x.level === 'info' ? 'dim-label' : ''}>{x.explanation}</div>
        {x.fix ? <div>Tipp: {x.fix}</div> : null}
        {fix ? <div class="my-1"><Knopf onClick={() => fix[1]()}>{fix[0]}</Knopf></div> : null}
        <div class="font-monospace caption dim-label text-break">{e.text}</div>
      </>
    );
  } else if (e.kind === 'line') inhalt = <div class="font-monospace text-break log-zeile">{e.text}</div>;
  else inhalt = <div class={`text-break ${e.tone === 'error' ? 'text-danger-adw' : e.tone === 'warn' ? 'text-warning-adw' : 'dim-label'}`}>{e.kind === 'boot' ? <Icon name="power" class="me-1" /> : null}{e.text}</div>;
  return (
    <div class="list-group-item log-eintrag">
      <span class="caption dim-label numeric log-zeit">{stempel}</span>
      <div class="min-w-0 flex-grow-1">{inhalt}</div>
    </div>
  );
}

/** Akku-Messung abgleichen: nur mit einer Firmware zum Abgleichen. */
const kalib = new BatCalibration();
function AkkuGruppe({ info }: { info: BoxInfo }) {
  const [, neu] = useState(0);
  const [feld, setFeld] = useState('');
  const [problem, setProblem] = useState<string>();
  const geprueft = useRef<string | undefined>(undefined);
  useEffect(() => {
    const aus = logSession.onLine((line) => { if (kalib.feed(parseLogLine(line))) neu((n) => n + 1); });
    const t = setInterval(() => { if (kalib.tick(Date.now())) neu((n) => n + 1); }, 250);
    return () => { aus(); clearInterval(t); };
  }, []);
  const st = statusText(kalib.status), falsch = readingProblem(kalib.boxMillivolts, info);
  const hinweise = [falsch, problem, st?.text, kalib.status.kind === 'done' ? AFTER_CALIBRATION : '', 'Vorher die Wiedergabe anhalten.'].filter(Boolean);
  const sperre = kalib.status.kind === 'waiting' || !!falsch || kalib.boxMillivolts === undefined;
  const senden = async () => {
    const r = readMeter(feld);
    if (!r.ok) { setProblem(r.problem); return; }
    const gap = gapWarning(r.millivolts, kalib.boxMillivolts);
    if (gap && geprueft.current !== feld) { setProblem(gap); geprueft.current = feld; return; }
    setProblem(undefined);
    try { await logSession.send(kalib.send(r.millivolts, Date.now()), batNote(r.millivolts)); } catch (e) { kalib.status = { kind: 'idle' }; setProblem(fehlerText(e)); }
    neu((n) => n + 1);
  };
  return (
    <Group title="Akku-Messung abgleichen" desc="Spannung direkt am Akku mit einem Messgerät messen und hier eintragen.">
      <Row property title="Die Box misst gerade" subtitle={`${kalib.boxMillivolts !== undefined ? voltsText(kalib.boxMillivolts) : 'noch nichts'}${info.settings?.voltMeasCorrection !== undefined ? ` · Korrekturwert ${info.settings.voltMeasCorrection}` : ''}`} />
      <EntryRow title="Anzeige am Messgerät (Volt), z. B. 3,71" value={feld} onInput={setFeld} onEnter={senden} disabled={sperre} suffix={<Knopf art="flat" icon="check-lg" label="Übernehmen" disabled={sperre || !feld.trim()} onClick={senden} />} />
      <Row title={<span class="text-pre">{hinweise.join('\n')}</span>} titleClass="dim-label" />
    </Group>
  );
}

/** Steckbrief, Einstellungen, Auffälligkeiten, nachgemachter MP3-Player (zeichneSeite in bastler.ts). */
/** Was das Logbuch über den MP3-Chip verrät, mit der offenen SD-Karte verglichen. */
function chipHinweis(info: BoxInfo) {
  const c = card.value, scan = c?.status === 'ready' ? c.scan : undefined;
  const fund = playerFinding(info, scan && trackCounts(scan));
  return fund ? cloneAdvice(fund) : undefined;
}

function Seitenleiste({ info, issues, live }: { info: BoxInfo; issues: readonly LogIssue[]; live: boolean }) {
  const facts = boxFacts(info), boot = hasBootFacts(info), datei = logSession.source.kind === 'file';
  const sichtbar = live || boot || datei;
  const neuStarten = async () => { try { await logSession.restartBox(); } catch (e) { meldeFehler(`Neustart fehlgeschlagen: ${fehlerText(e)}`); } };
  const klon = chipHinweis(info);
  return (
    <div class="scroller">
      <div class="clamp log-leiste">
        <BoxVerbinden />
        {live && calibrationOffered(info) ? <AkkuGruppe info={info} /> : null}
        {sichtbar ? (
          <Group title="Steckbrief der Box" desc={boot ? undefined : `Noch nichts bekannt.${live ? ' Die Box meldet es beim Start.' : datei ? ' In dieser Logbuch-Datei steht dazu nichts.' : ' Box nicht verbunden.'}`} ohneListe={!boot}>
            {boot ? (
              <>
                {facts.box.map((f) => <Row key={f.id} property title={f.label} subtitle={f.value} suffix={f.tone ? <Icon name={f.tone === 'ok' ? 'check-circle-fill' : 'exclamation-triangle-fill'} class={f.tone === 'ok' ? 'text-success-adw' : f.tone === 'warn' ? 'text-warning-adw' : 'text-danger-adw'} /> : undefined} />)}
                {info.board && !datei ? <Row title="Firmware aufspielen" subtitle="Passend zu dieser Box" chevron onClick={firmwareAufspielen} /> : null}
              </>
            ) : live ? <Knopf icon="arrow-clockwise" onClick={neuStarten}>Box neu starten</Knopf> : null}
          </Group>
        ) : null}
        {boot && facts.settings.length ? (
          <Group title="Einstellungen">
            {facts.settings.map((f) => <Row key={f.id} property title={f.label} subtitle={f.value} chevron={!!f.link} onClick={f.link ? boxEinstellen : undefined} />)}
          </Group>
        ) : null}
        {sichtbar && (issues.length || !klon) ? (
          <Group title={issues.length ? `Auffälligkeiten (${issues.length})` : 'Auffälligkeiten'} desc={issues.length ? undefined : boot ? 'Keine.' : 'Noch keine.'} ohneListe={!issues.length}>
            {issues.map((i) => {
              const x = i.explanation, err = x.level === 'error';
              return <Row key={x.id} icon={err ? 'x-circle-fill' : 'exclamation-triangle-fill'} iconTone={err ? 'danger' : 'warning'} title={`${x.title}${i.count > 1 ? ` (${i.count}×)` : ''}`}
                subtitle={<span class="text-pre">{`${x.explanation}${x.fix ? `\nTipp: ${x.fix}` : ''}`}</span>} chevron={x.fixIn === 'settings'} onClick={x.fixIn === 'settings' ? boxEinstellen : undefined} />;
            })}
          </Group>
        ) : null}
        {klon ? (
          <Group title={klon.title} ohneListe>
            <Callout tone="warning">
              <p class="mb-2">{klon.text}</p>
              {klon.example ? <p class="mb-2">{klon.example}</p> : null}
              {klon.chip ? <p class="mb-2">Abhilfe: eine Firmware für diesen Chip. {klon.chip.look ? `${klon.chip.look} ` : ''}Zu finden unter Firmware aufspielen → Extras → „Mehr“. Die SD-Karte bleibt, wie sie ist.</p> : null}
              {klon.remedy ? <p class="mb-0">{klon.remedy}</p> : null}
            </Callout>
          </Group>
        ) : null}
        <Group>
          <Row title="Kartenleser testen" chevron onClick={kartenleser} />
        </Group>
      </div>
    </div>
  );
}

function LogbuchSeite() {
  const s = logSession;
  const book = s.book, link = s.link.value, load = s.loading.value;
  void s.revision.value;
  const [f, setF] = useState<LogFilter>(filter);
  const [pause, setPause] = useState<Pause | null>(null);
  const [leisteZu, setLeisteZu] = useState(true);
  const [folgen, setFolgen] = useState(true);
  const liste = useRef<HTMLDivElement>(null);
  const eng = schmal.value, eingeklappt = mittel.value;
  const p = pause && pause.book === book ? pause : null;
  const shown = p ? p.entries : book.entries;
  const rows = visibleEntries(shown, f);
  const live = link.kind === 'connected' || link.kind === 'connecting';
  const lines = shown.filter((e) => e.kind === 'line').length;

  // Jede Zeile wird nur einmal gebaut (die Einträge ändern sich nicht).
  const cache = useMemo(() => new Map<number, VNode>(), [book]);
  const zeile = (e: LogEntry) => { let v = cache.get(e.id); if (!v) { v = <Eintrag key={e.id} e={e} />; cache.set(e.id, v); } return v; };

  // Neue Zeilen: ans Ende rollen, solange man unten ist.
  const letzte = rows.length ? rows[rows.length - 1].id : -1;
  useEffect(() => { if (folgen && liste.current) liste.current.scrollTop = liste.current.scrollHeight; }, [letzte, f, folgen]);
  // Weg von der Seite: Verbindung frei für die Firmware. Die Zeilen bleiben.
  useEffect(() => () => { s.cancelLoad(); anschlussFreigeben(); }, []);

  const neuStarten = async () => { try { await s.restartBox(); } catch (e) { meldeFehler(`Neustart fehlgeschlagen: ${fehlerText(e)}`); } };
  const meta = () => ({ at: Date.now(), source: s.sourceText(), dropped: s.book.dropped });
  const sichern = async () => {
    const m = meta();
    try { if (await plat().files.save(logFileName(m.at), new Blob([exportText(s.book.entries, s.book.info, s.book.issues, m)], { type: 'text/plain' }))) meldung('Logbuch gespeichert'); }
    catch (e) { meldeFehler(`Speichern fehlgeschlagen: ${fehlerText(e)}`); }
  };
  const forum = () => kopiereText(forumText(s.book.entries, s.book.info, s.book.issues, meta())).then(() => meldung('Fürs Forum kopiert.'), (e) => meldeFehler(`Kopieren fehlgeschlagen: ${fehlerText(e)}`));
  const oeffnen = async () => {
    let file;
    try { [file] = await plat().pickFiles({ extensions: ['txt', 'log'], multiple: false }); } catch (e) { meldeFehler(`Dateiauswahl fehlgeschlagen: ${fehlerText(e)}`); return; }
    if (!file) return;
    const read = await readLogFile(file);
    if ('error' in read) { meldung(`Datei passt nicht: ${read.error}`); return; }
    const warLive = s.connected;
    if (!(await s.openFile(file.name, read.text))) return;
    setPause(null);
    if (warLive) meldung('Verbindung getrennt. Datei geöffnet.');
  };

  let zahl = !lines ? '' : f === 'important' ? `${rows.filter((e) => e.kind === 'line').length} wichtige von ${plural(lines, 'Zeile', 'Zeilen')}` : plural(lines, 'Zeile', 'Zeilen');
  if (book.dropped) zahl += ` · ${plural(book.dropped, 'ältere Zeile', 'ältere Zeilen')} nicht mehr in der Liste`;
  if (link.kind === 'connected') zahl += ' · Verbindung endet beim Verlassen des Logbuchs.';
  const status = s.source.kind === 'file' && !live ? `Datei: ${s.source.name}` : link.kind === 'connected' ? `Verbunden · ${link.port.label}` : link.kind === 'connecting' ? 'Verbinden …' : link.kind === 'lost' ? 'Verbindung weg' : '';
  const warten = p ? book.lastId - p.lastId : 0;
  const angehalten = !p ? '' : warten > 0 ? `Angehalten. ${plural(warten, 'neue Zeile wartet', 'neue Zeilen warten')}.` : live ? 'Angehalten. Neue Zeilen werden weiter gesammelt.' : 'Angehalten.';
  const leerText = emptyLogText({ shown, filter: f, paused: !!p, live, canConnect: plat().capabilities.serial });
  const leerTitel = !shown.length && !live && !p;
  const zeigeLeiste = !eingeklappt || !leisteZu;
  // Am Handy steht der Hinweis in der zugeklappten Leiste: dann sagt ihn eine Zeile über dem Logbuch.
  const klon = zeigeLeiste ? undefined : chipHinweis(book.info);

  const links = (
    <div class="split-content">
      {klon ? <Banner knopf={<Knopf onClick={() => setLeisteZu(false)}>Anzeigen</Knopf>}><span>{klon.title}</span></Banner> : null}
      {status || link.kind === 'connected' || p || lines ? (
        <div class="log-werkzeug">
          {lines ? <Umschalter label="Welche Zeilen" wert={f} optionen={[{ value: 'important', label: 'Nur Wichtiges' }, { value: 'all', label: 'Alles' }]} onWahl={(v) => { filter = v; setF(v); }} /> : null}
          <span class={`log-status text-truncate ${link.kind === 'connected' ? 'text-success-adw' : link.kind === 'lost' ? 'text-warning-adw' : 'dim-label'}`}>
            {link.kind === 'connected' ? <Icon name="circle-fill" class="me-1 small" /> : null}{status}
          </span>
          {link.kind === 'connected' ? <Knopf art="flat" icon="arrow-clockwise" label="Box neu starten" onClick={neuStarten} /> : null}
          {link.kind === 'connected' || p ? <Knopf art="flat" icon={p ? 'play-fill' : 'pause-fill'} label={p ? 'Weiter' : 'Anhalten'} aria-pressed={!!p} onClick={() => setPause(p ? null : { book, entries: [...book.entries], lastId: book.lastId })} /> : null}
          {link.kind === 'connected' ? <Knopf art="flat" onClick={() => void s.disconnect()}>Trennen</Knopf> : null}
        </div>
      ) : null}
      {load ? (
        <div class="log-werkzeug">
          <span class="flex-grow-1 text-truncate">„{load.name}“ wird gelesen … {Math.round(load.progress * 100)} %</span>
          <div style={{ width: 120 }}><Progress wert={load.progress} /></div>
          <Knopf art="flat" onClick={() => s.cancelLoad()}>Abbrechen</Knopf>
        </div>
      ) : null}
      {p ? <div class="px-3 pb-2 text-warning-adw">{angehalten}</div> : null}
      <div class="position-relative d-flex flex-column flex-grow-1 min-h-0">
        {rows.length ? (
          <div class="scroller" ref={liste} onScroll={(e) => { const t = e.currentTarget; const nah = t.scrollTop + t.clientHeight >= t.scrollHeight - 32; if (nah !== folgen) setFolgen(nah); }}>
            <div class="list-group boxed log-liste" role="log" aria-label="Meldungen der Box">{rows.map(zeile)}</div>
          </div>
        ) : (
          <div class="scroller d-flex flex-column"><StatusPage icon="terminal" title={leerTitel ? 'Noch keine Meldungen' : ''} desc={leerTitel ? (eingeklappt && !live ? 'Box nicht verbunden.' : undefined) : leerText} compact>
            {leerTitel && eingeklappt ? <Knopf art="suggested" pill icon="usb-symbol" onClick={() => setLeisteZu(false)}>Box verbinden</Knopf> : null}
          </StatusPage></div>
        )}
        {!folgen && rows.length ? <Knopf art="suggested" pill class="log-runter" onClick={() => setFolgen(true)}>Zu den neuesten Zeilen</Knopf> : null}
      </div>
      {zahl ? <div class="caption dim-label px-3 py-2">{zahl}</div> : null}
    </div>
  );

  return (
    <Page titel="Box-Logbuch" ohneScroll end={
      <>
        {eingeklappt ? <Knopf art="flat" icon="layout-sidebar-reverse" label="Box und Steckbrief" aria-pressed={!leisteZu} onClick={() => setLeisteZu(!leisteZu)} /> : null}
        <Menu icon="three-dots-vertical" label="Mehr" items={[
          { label: 'Logbuch speichern …', onClick: sichern, disabled: !lines },
          { label: 'Fürs Forum kopieren', onClick: forum, disabled: !lines },
          { label: 'Logbuch-Datei öffnen …', onClick: oeffnen, disabled: !!load },
          { divider: true },
          { label: 'Leeren', onClick: () => { setPause(null); s.clear(); }, disabled: !book.entries.length },
        ]} />
      </>
    }>
      <div class={`split${eingeklappt ? ' collapsed' : ''}${eng ? ' full-sidebar' : ''}`}>
        {links}
        {eingeklappt && !leisteZu ? <div class="split-dim" onClick={() => setLeisteZu(true)} /> : null}
        {zeigeLeiste ? (
          <aside class="split-sidebar" aria-label="Box und Steckbrief">
            {eingeklappt ? <div class="headerbar flat"><div class="spacer" /><span class="headerbar-title"><span class="window-title">Box und Steckbrief</span></span><Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => setLeisteZu(true)} /></div> : null}
            <Seitenleiste info={book.info} issues={book.issues} live={link.kind === 'connected'} />
          </aside>
        ) : null}
      </div>
    </Page>
  );
}

export function logbuch() {
  push('Box-Logbuch', () => <LogbuchSeite />, 'box-logbuch');
}

fotoModus('logbuch', () => { bastler(); logbuch(); });
