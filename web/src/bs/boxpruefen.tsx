// Box testen: der geführte Test einer frisch gelöteten Box (boxpruefen.ts der Linux-App).
// Die Logik ist BoxTest. Statt der gezeichneten Box zeigt eine Liste jedes Teil grün oder rot.
import type { ComponentChildren } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { logSession } from '../../../src/features/workshop/logsession';
import { hasBootFacts } from '../../../src/features/workshop/boxfacts';
import { clockTime } from '../../../src/features/workshop/logbook';
import { eintragArt, folgeLog } from '../../../src/features/workshop/boxwatch';
import { stellenText, TEIL_NAMEN, type Befund, type TeilId } from '../../../src/features/workshop/boxbefund';
import { ausstattungAus, BoxTest, SCHRITT_NAMEN } from '../../../src/features/workshop/boxtest';
import { loetplanWahl, PLATINEN_NAMEN } from '../../../src/features/workshop/loetplan';
import { fehlerText, meldeFehler, push } from './fenster';
import { fotoModus } from './foto';
import { CheckRow, Group, Knopf, Menu, Page, Row } from './ui';
import { BoxVerbinden, Kopf, Knoepfe, anschlussFreigeben, kartenleser } from './leser';
import { bastler, logbuch } from './bastler';
import { teileTesten } from './teile';
import { loetplanSeite } from './loetplan';
import { USB_HELP_TITLE, usbHilfe } from './usbhilfe';

let test = new BoxTest(ausstattungAus(loetplanWahl.peek()));

const EXTRA_FRAGE: Record<string, [string, string]> = {
  ring: ['Leuchtet der LED-Ring?', 'Wartet die Box, pulsiert er grün. Spielt sie, läuft ein Regenbogen.'],
  knopf: ['Am Lautstärke-Knopf drehen.', 'Die Zahl unten muss sich mit jedem Dreh ändern. Die Box muss dabei spielen.'],
  akku: ['Der Akku', 'USB-Kabel nicht abziehen.'],
};
const STATUS: Record<string, [string, 'success' | 'danger' | undefined]> = { ok: ['check-circle-fill', 'success'], fehler: ['x-circle-fill', 'danger'], offen: ['circle', undefined] };

// Bausteine der Schritte. Sie lesen den Test aus `test` und zeichnen die Seite mit `neu()` neu.
let neu = () => {};
const tu = (fn: (t: BoxTest) => void) => () => { fn(test); neu(); };

const Sag = ({ main, sub }: { main: string; sub?: string }) => (
  <div aria-live="polite" id="bt-say"><div class="title-2">{main}</div>{sub ? <div class="dim-label mt-1">{sub}</div> : null}</div>
);
const Leiste = ({ children }: { children: ComponentChildren }) => <div class="d-flex flex-wrap gap-2 align-items-center mt-3">{children}</div>;
const Nav = ({ weiter = true, weiterText = 'Weiter', skip, skipText = 'Überspringen' }: { weiter?: boolean; weiterText?: string; skip?: (() => void) | null; skipText?: string }) => (
  <Leiste>
    {test.position().nr > 1 ? <Knopf pill onClick={tu((x) => x.zurueck())}>Zurück</Knopf> : null}
    <span class="flex-grow-1" />
    {skip ? <Knopf pill onClick={() => { skip(); neu(); }}>{skipText}</Knopf> : null}
    {weiter ? <Knopf art="suggested" pill onClick={tu((x) => x.weiter())}>{weiterText}</Knopf> : null}
  </Leiste>
);
const JaNein = ({ teil, ja, nein }: { teil: TeilId; ja: string; nein: string }) => {
  const t = test;
  const a = (t.antworten as Record<string, boolean | undefined>)[teil];
  return (
    <Leiste>
      <Knopf pill art={a === true ? 'suggested' : 'default'} aria-pressed={a === true} onClick={tu((x) => x.antwort(teil, true, Date.now()))}>{ja}</Knopf>
      <Knopf pill art={a === false ? 'destructive' : 'default'} aria-pressed={a === false} onClick={tu((x) => x.antwort(teil, false, Date.now()))}>{nein}</Knopf>
    </Leiste>
  );
};
const Lautstaerke = () => test.lautstaerke === undefined ? null : (
  <div class="d-flex align-items-center gap-2 mt-3">
    <span class="dim-label">Lautstärke</span>
    <div class="progress flex-grow-1" role="meter" aria-label="Lautstärke" aria-valuemin={0} aria-valuemax={30} aria-valuenow={test.lautstaerke}><div class="progress-bar" style={{ width: `${Math.min(30, test.lautstaerke) / 30 * 100}%` }} /></div>
    <span class="heading numeric">{test.lautstaerke}</span>
  </div>
);

const TeileGruppe = ({ ergebnis }: { ergebnis: boolean }) => {
  const t = test;
  const jetzt = ergebnis ? undefined : t.teilJetzt();
  return (
    <Group title={ergebnis ? undefined : 'Teile der Box'}>
      {t.teile().filter((x) => !(ergebnis && x.status === 'aus')).map((x) => {
        const { wort, hinweis } = t.teilWort(x.id);
        const [i, ton] = hinweis ? ['exclamation-triangle-fill', 'warning' as const] : (STATUS[x.status] ?? STATUS.offen);
        return <Row key={x.id} active={x.id === jetzt} title={TEIL_NAMEN[x.id] + (x.id === jetzt ? ' · jetzt' : '')} icon={i} iconTone={ton} suffix={<span class="dim-label">{wort}</span>} />;
      })}
    </Group>
  );
};
const Stellen = ({ list }: { list: Befund[] }) => {
  const platine = test.ausstattung.platine;
  return (
    <Group title="Zu prüfen">
      {list.map((b) => {
        const teile = [b.text];
        if (b.stellen.length) teile.push(`Zu prüfen: ${stellenText(b.stellen, platine)}${b.stellen.some((x) => x.startsWith('nano:')) ? ' (nach dem Aufdruck am Nano)' : ''}.`);
        return <Row key={b.id} title={b.titel + (b.anzahl > 1 ? ` (${b.anzahl}-mal)` : '')} subtitle={<span class="text-pre">{teile.join('\n')}</span>} icon={b.ton === 'fehler' ? 'x-circle-fill' : 'exclamation-triangle-fill'} iconTone={b.ton === 'fehler' ? 'danger' : 'warning'} />;
      })}
      {list.some((b) => b.stellen.length) ? <Row title="Lötplan öffnen" subtitle={PLATINEN_NAMEN[platine]} chevron onClick={() => loetplanSeite()} /> : null}
    </Group>
  );
};


function BoxTestSeite() {
  const [, setN] = useState(0);
  neu = () => setN((x) => x + 1);
  const neuStart = async () => { try { await logSession.restartBox(); } catch (e) { meldeFehler(`Neustart fehlgeschlagen: ${fehlerText(e)}`); } };
  const nochmal = () => {
    const t = new BoxTest(ausstattungAus(loetplanWahl.peek()));
    if (logSession.connected) { t.verbindet(Date.now()); if (hasBootFacts(logSession.book.info)) t.kennt(logSession.book.info); }
    test = t; neu();
  };

  // Was die Box über USB meldet, geht in den Test, solange die Seite offen ist.
  useEffect(() => {
    if (logSession.connected && !test.verbunden) { test.verbindet(Date.now()); if (hasBootFacts(logSession.book.info)) test.kennt(logSession.book.info); }
    const aus1 = folgeLog((e) => {
      if (logSession.source.kind !== 'live') return;
      const art = eintragArt(e), at = e.time ?? Date.now();
      if (art === 'verbunden') test.verbindet(at);
      else if (art === 'neustart') test.neustartAngestossen(at);
      else if (art === 'zeile') test.zeile(e.text, at);
      else return;
      neu();
    });
    let link = logSession.link.peek();
    const aus2 = logSession.link.subscribe((l) => {
      if (l.kind !== link.kind && (l.kind === 'lost' || l.kind === 'error' || l.kind === 'idle') && link.kind === 'connected') test.getrennt(Date.now(), l.kind !== 'idle');
      link = l; neu();
    });
    neu();
    return () => { aus1(); aus2(); anschlussFreigeben(); };
  }, []);

  const t = test, live = logSession.link.value.kind === 'connected';
  const fertig = t.schritt === 'ergebnis';
  const s = t.schritte(), { nr, von } = t.position();
  const problems = t.befunde.list();

  const schritt = () => {
    switch (t.schritt) {
      case 'verbinden':
        return (
          <>
            <Sag main={t.gestartet ? 'Box verbunden.' : 'Verbunden. Die Box startet …'}
              sub={t.gestartet ? `Sie hat sich gemeldet${t.board ? `: ${t.board === 'aio' || t.board === 'aioplus' ? PLATINEN_NAMEN[t.board] : 'Arduino Nano'}, ${t.ausstattung.tasten} Tasten` : ''}.` : 'Noch keine Meldung von der Box.'} />
            {!t.gestartet ? <Leiste><Knopf pill onClick={neuStart}>Box neu starten</Knopf></Leiste> : null}
            <Nav weiterText="Test starten" />
          </>
        );
      case 'tasten': {
        if (!t.liestTasten) return (
          <>
            <Sag main="Jede Taste nacheinander drücken." sub="Diese Firmware meldet Tasten nicht über USB. Reagiert die Box auf jede Taste?" />
            <JaNein teil="tasten" ja="Ja, jede Taste geht" nein="Eine Taste tut nichts" />
            <Nav />
          </>
        );
        const want = t.wantTaste();
        return (
          <>
            {want?.statt ? <div class="text-warning-adw mb-2">Gemeldet: „{want.statt}“. Noch einmal drücken.</div> : null}
            <Sag main={want ? `${want.name} kurz drücken.` : 'Alle Tasten geprüft.'} sub="Lang drücken auf Play/Pause schaltet die Box aus." />
            <Nav weiter={!want} skipText="Passiert nichts" skip={want ? () => test.passiertNichts(Date.now()) : null} />
          </>
        );
      }
      case 'karte':
        return (
          <>
            <Sag main="Eingerichtete Karte auflegen." sub="Flach über den Kartenleser legen und liegen lassen." />
            {!t.liestKarten ? <JaNein teil="leser" ja="Die Box spielt" nein="Es passiert nichts" /> : null}
            <Nav weiter={t.karteGelesen || t.teilStatus('leser') !== 'offen'} skipText="Passiert nichts" skip={t.teilStatus('leser') === 'offen' ? () => test.passiertNichts(Date.now()) : null} />
          </>
        );
      case 'ton':
        return (
          <>
            {t.titelGestartet ? <Sag main="Ton aus dem Lautsprecher?" sub={`Die Box spielt Titel ${t.titelGestartet}.`} />
              : <Sag main="Warten, bis die Box spielt." sub="Karte liegen lassen." />}
            <Lautstaerke />
            <JaNein teil="lautsprecher" ja="Ja, Ton ist da" nein="Nein, es bleibt still" />
            <Nav weiter={t.antworten.lautsprecher !== undefined} />
          </>
        );
      case 'kopfhoerer':
        return (
          <>
            <Sag main="Kopfhörer einstecken." sub="Ton im Kopfhörer? Danach wieder abziehen." />
            {t.kopfhoererGemeldet !== undefined ? <div class="mt-2">{t.kopfhoererGemeldet ? 'Kopfhörer erkannt.' : 'Kein Kopfhörer erkannt.'}</div> : null}
            <JaNein teil="kopfhoerer" ja="Ja, im Kopfhörer" nein="Nein, nichts im Kopfhörer" />
            <Nav weiter={t.antworten.kopfhoerer !== undefined} skip={t.antworten.kopfhoerer === undefined ? () => { test.ueberspringe('kopfhoerer'); test.weiter(); } : null} />
          </>
        );
      case 'extras': {
        const a = t.ausstattung, jetzt = t.extraJetzt();
        const [m, sub] = jetzt ? EXTRA_FRAGE[jetzt] : ['Weitere Teile der Box', ''];
        return (
          <>
            <Sag main={m} sub={sub} />
            <div class="list-group boxed mt-3">
              {([['ring', 'LED-Ring'], ['knopf', 'Lautstärke-Knopf'], ['akku', 'Akku']] as const).map(([id, name]) => (
                <CheckRow key={id} title={name} checked={!!a[id]} onChange={(v) => { test.setzeExtra(id, v); neu(); }} />
              ))}
            </div>
            {jetzt === 'ring' ? <JaNein teil="ring" ja="Ja, er leuchtet" nein="Nein, er bleibt dunkel" /> : null}
            {jetzt === 'knopf' ? <><Lautstaerke /><Leiste><Knopf pill onClick={tu((x) => x.antwort('knopf', false, Date.now()))}>Die Zahl ändert sich nicht</Knopf></Leiste></> : null}
            {jetzt === 'akku' ? <div class="mt-3">{t.akkuVolt !== undefined ? `Akku: ${t.akkuVolt.toFixed(2).replace('.', ',')} V` : 'Die fertigen Firmwares melden die Akkuspannung nicht über USB.'}</div> : null}
            <Nav weiter={!jetzt} skip={jetzt ? () => test.ueberspringe(jetzt) : null} />
          </>
        );
      }
      case 'wackeln': {
        const laeuft = t.wackelStart !== undefined && t.wackelEnde === undefined;
        if (!laeuft) return (
          <>
            <Sag main="Zum Schluss der Wackeltest." sub="Karte auflegen und abspielen lassen. Dann mit einem Holzstab (z. B. Kochlöffelstiel) sanft auf Platine, Kabel und Lötstellen klopfen." />
            <Leiste><Knopf pill onClick={tu((x) => x.zurueck())}>Zurück</Knopf><span class="flex-grow-1" /><Knopf art="suggested" pill onClick={tu((x) => x.starteWackeln(Date.now()))}>Wackeltest starten</Knopf></Leiste>
          </>
        );
        const log = [...t.wackelLog].reverse().slice(0, 30);
        return (
          <>
            <Sag main="Sanft überall klopfen." sub="Platine, Kabel, Lötstellen, Kartenleser, Lautsprecher, USB-Buchse. Die Wiedergabe soll weiterlaufen." />
            <Leiste><span class="flex-grow-1" /><Knopf art="suggested" pill onClick={tu((x) => x.beendeWackeln(Date.now()))}>Fertig geklopft</Knopf></Leiste>
            <div class="dim-label caption numeric mt-2">Meldungen der Box: {t.zeilen} Zeilen</div>
            {!log.length ? <div class="mt-1">Bisher nichts ausgefallen.</div> : (
              <div class="list-group boxed mt-2">
                {log.map((e, i) => <Row key={i} title={e.text} icon={e.ton === 'fehler' ? 'x-circle-fill' : e.ton === 'warn' ? 'exclamation-triangle-fill' : 'check-circle-fill'} iconTone={e.ton === 'fehler' ? 'danger' : e.ton === 'warn' ? 'warning' : 'success'} suffix={<span class="numeric dim-label">{clockTime(e.at)}</span>} />)}
              </div>
            )}
          </>
        );
      }
    }
    return null;
  };

  let haupt;
  if (fertig) {
    const e = t.ergebnis();
    haupt = (
      <>
        <Kopf titel={e.titel} text={e.text} ton={e.ton === 'fehler' ? 'error' : e.ton} />
        <TeileGruppe ergebnis />
        <Knoepfe><Knopf pill onClick={tu((x) => x.zurueck())}>Zurück</Knopf><Knopf art="suggested" pill onClick={nochmal}>Noch einmal testen</Knopf></Knoepfe>
        {problems.length ? <Stellen list={problems} /> : null}
      </>
    );
  } else if (!live && t.schritt === 'verbinden') {
    haupt = <BoxVerbinden ohneHilfe />;
  } else if (!live) {
    haupt = <><Kopf titel="Box nicht verbunden" ton="warn" /><BoxVerbinden ohneHilfe /></>;
  } else {
    haupt = (
      <>
        <Group title={`Schritt ${nr} von ${von}: ${SCHRITT_NAMEN[t.schritt]}`} ohneListe suffix={nr > 1 ? (
          <Menu icon="list-ol" label="Zu einem Schritt springen" items={s.map((x, i) => ({ label: `${i + 1}. ${SCHRITT_NAMEN[x]}`, disabled: !(i < nr - 1 || x === t.schritt), checked: x === t.schritt, onClick: () => { test.gehe(x); neu(); } }))} />
        ) : undefined}>
          <div class="card p-3">{schritt()}</div>
        </Group>
        <TeileGruppe ergebnis={false} />
      </>
    );
  }

  return (
    <Page titel="Box testen">
      {!fertig && problems.length ? (
        <Kopf titel={problems.length === 1 ? 'Die Box meldet ein Problem' : `Die Box meldet ${problems.length} Probleme`} ton={problems.some((b) => b.ton === 'fehler') ? 'error' : 'warn'}
          text={problems.map((b) => `• ${b.titel}${b.anzahl > 1 ? ` (${b.anzahl}-mal)` : ''}`).join('\n')} />
      ) : null}
      {haupt}
      <Group title="Einzelne Tests">
        <Row title="Tasten und Teile testen" chevron onClick={teileTesten} />
        <Row title="Kartenleser testen" chevron onClick={kartenleser} />
        <Row title="Box-Logbuch" chevron onClick={logbuch} />
        <Row title={USB_HELP_TITLE} chevron onClick={usbHilfe} />
      </Group>
    </Page>
  );
}

export function boxTesten() {
  push('Box testen', () => <BoxTestSeite />, 'box-test');
}

fotoModus('boxtest', () => { bastler(); boxTesten(); });
