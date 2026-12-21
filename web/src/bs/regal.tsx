// „Meine Box“: Regal mit allen Fächern; rechts die Seitenleiste mit dem offenen Fach oder „Noch zu tun“.
// Wie baueRegal()/zeige() in main.ts der GTK-App 0.4.9: „Noch zu tun“ ist ein flacher Knopf über dem Regal,
// die Seitenleiste ist zu, bis ein Fach oder „Noch zu tun“ offen ist (auch im breiten Fenster).
import { effect } from '@preact/signals';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { VNode } from 'preact';
import { card, coverUrlFor, openVolume, platform, shownMemory, updateCatalog, type CardState } from '../app/state';
import { buildShelf, folderChanges, type ShelfItem } from '../core/tonuino/catalog';
import type { Issue } from '../core/tonuino/health';
import { CATALOG_FILE } from '../core/tonuino/sd';
import { formatBytes } from '../app/format';
import { autoCovers, openProposals } from '../features/covers/autoCoverState';
import { coverlessOnCard } from '../features/stickers/coverless';
import { canFixOn, writeNoticeKind } from '../features/box/writeAccess';
import { auswerfen, kannAuswerfen } from './app';
import { dialoge, frage, leisteOffen, meldung, minuten, mittel, nachladen, nr2, offenesFach, oeffnen, schmal, schreibe, seiten, seitenleiste, toasts, zeigeZuTun } from './fenster';
import { HeaderBar, Icon, Knopf, Menu, Spinner, StatusPage, EntryRow, Group, Row, useKontext, zeigeKontextMenue, type MenuItem } from './ui';
import { CoverSuche, Einrichten, ansagenKommen, GemerktesRegal, Hinweise, MerkZeile, OhneKarte, aendern, freiText, mussEingerichtetWerden, paketWartetAufKarte, useSuche, vonHand } from './regalextras';
import { snapshotOfCard } from '../app/pending';
import { timeOfDay } from '../features/box/packageTexts';
import { abStartSpielen, FachSeite, fachSchliessen, fachWechseln, fest, ordnerLoeschen } from './fach';
import { coverDialog, darfAendern } from './fachdialoge';
import { infosNeuSuchen } from './infosneu';
import { buildFolderQuery } from '../core/stickers/bulkcover';
import { stickerFuer, zeigeKarteEinrichten } from './fenster';
import { hinzufuegen } from './hinzufuegen';
import { session } from '../features/add/session';
import { gesundheit } from './gesundheit';
import { karteAufbauen } from './aufbauen';
import { chooseCardFolder } from '../app/pending';
import { paket } from './paket';
import { reihePacken } from './fachdialoge';
import { fotoModus } from './foto';
import { playDoneSound } from '../ui/sound';

export const FARBEN = ['#c0392b', '#2e86c1', '#d68910', '#239b56', '#7d3c98', '#ca6f1e', '#17a589', '#a93226'];
export const kantenFarbe = (s: ShelfItem) => s.entry?.color ?? FARBEN[s.number % FARBEN.length];

/** Was bei einer Sache noch zu tun ist, in einem kurzen Satz. Leer: nichts. Wie zuTun() in main.ts der GTK-App. */
export function zuTun(s: ShelfItem): string | null {
  // Ein Rest von „Titel hinzufügen“ wartet noch für diesen Ordner (SD-Karte beim Übertragen gezogen): wie
  // interruptedTransfers in der GTK-App, die Zeile führt zu „Rest übertragen“ (Audit 2, Nr. 19).
  if (s.folder && restWartet(s.number)) return 'Übertragung abgebrochen';
  // Namensliste nicht lesbar: dafür steht oben ein Banner, nicht jedes Fach einzeln (Audit 1, Nr. 52).
  if (s.state === 'unknown' && card.peek()?.unreadable?.includes(CATALOG_FILE)) return null;
  if (s.state === 'unknown') return 'Mit einem anderen Programm kopiert';
  if (s.state === 'missing') return 'Ordner fehlt auf der SD-Karte';
  if (s.state === 'changed' && s.folder && s.entry) {
    const c = folderChanges(s.folder, s.entry);
    if (c.missing.length === 1) return `Titel ${parseInt(c.missing[0].file)} fehlt`;
    if (c.missing.length) return `${c.missing.length} Titel fehlen`;
    if (c.added.length) return c.added.length === 1 ? '1 neuer Titel, noch ohne Namen' : `${c.added.length} neue Titel, noch ohne Namen`;
    return 'Titel wurden ausgetauscht';
  }
  return null;
}

/** Wartet ein Rest der letzten Übertragung für Ordner `nr`? */
export function restWartet(nr: number): boolean {
  const sess = session.peek();
  return sess.phase === 'done' && !!sess.result?.rest.some((a) => a.target === nr);
}

/** Das Regal zur Karte (für andere Seiten, z. B. Fach, Karte einrichten). */
export function regalVon(c: CardState | null): ShelfItem[] {
  return c?.scan ? buildShelf(c.scan, c.catalog ?? null) : [];
}

/** Ein Fach im Regal: Kante mit Nummer, Cover (sonst ein graues Feld mit Symbol), Name, Interpret, Länge. `onOpen`: was ein Klick tut (sonst das Fach rechts zeigen). */
/** Ein Feld in der Leiste des Ordners suchen, sobald sie da ist, und hineinspringen (Rechtsklick „Name ändern“). */
function feldInLeiste(titel: string, versuche = 30) {
  const label = [...document.querySelectorAll<HTMLLabelElement>('.split-sidebar .entry-row label')].find((l) => l.textContent === titel);
  const feld = label ? document.getElementById(label.htmlFor) as HTMLInputElement | null : null;
  if (feld) { feld.focus(); feld.select(); return; }
  if (versuche > 0) setTimeout(() => feldInLeiste(titel, versuche - 1), 50);
}

/** Rechtsklick (oder langes Drücken) auf ein Album: was in seiner Leiste geht (Frank 14.11., wie GTK 0.4.38). Die Leiste geht dabei auf. */
function albumMenue(s: ShelfItem, x: number, y: number, el: HTMLElement) {
  const nr = s.number;
  const auf = (tun: () => void) => () => { if (offenesFach.peek() !== nr) fachWechseln(nr); setTimeout(tun, 0); };
  const e = s.entry;
  const items: MenuItem[] = [
    { label: 'Abspielen', onClick: auf(() => (abStartSpielen.value = nr)) },
    { divider: true },
    { label: 'Name ändern', onClick: auf(() => feldInLeiste('Name')) },
    { label: 'Interpret ändern', onClick: auf(() => feldInLeiste('Interpret oder Autor')) },
    { label: 'Cover ändern …', onClick: auf(() => void coverDialog(nr, buildFolderQuery({ title: e?.title ?? s.title, artist: e?.artist, series: e?.series, episode: e?.episode }) || (e?.title?.trim() ? e.title : ''))) },
    { label: 'Infos neu suchen …', onClick: auf(() => { if (darfAendern()) void infosNeuSuchen(nr); }) },
    { divider: true },
    { label: 'Karte einrichten', onClick: auf(() => zeigeKarteEinrichten(nr)) },
    { label: 'Sticker drucken', onClick: auf(() => stickerFuer(nr)) },
    { divider: true },
    { label: 'Löschen …', danger: true, onClick: auf(() => void ordnerLoeschen(s)) },
  ];
  zeigeKontextMenue(x, y, items, el);
}

export function Fach({ s, aktiv, onOpen }: { s: ShelfItem; aktiv: boolean; onOpen?: (s: ShelfItem) => void }) {
  const cover = s.entry?.cover ? coverUrlFor(s.number) : undefined;
  // Nur auf der eingesteckten SD-Karte: eine gemerkte Box (ohne Karte) lässt sich nicht bearbeiten.
  const kontext = useKontext((x, y, el) => { if (card.peek()?.status === 'ready' && s.state !== 'missing') albumMenue(s, x, y, el); });
  const meta = s.state === 'missing' ? 'Fehlt auf der SD-Karte' : [s.trackCount === 1 ? '1 Titel' : `${s.trackCount} Titel`, minuten(s.durationSec)].filter(Boolean).map(fest).join(' · ');
  return (
    <button type="button" class={`card shelf-card${aktiv ? ' selected' : ''}`} aria-label={`${nr2(s.number)} ${s.title}`} aria-pressed={aktiv} {...kontext} onClick={() => (onOpen ? onOpen(s) : fachWechseln(s.number))}>
      <span class="edge caption-heading numeric" style={{ background: kantenFarbe(s) }}>{nr2(s.number)}</span>
      {cover ? <img class="cover" src={cover} alt="" loading="lazy" decoding="async" /> : <span class="cover leer" aria-hidden="true"><Icon name="collection-play" /></span>}
      <span class="text">
        <span class={`name${s.entry?.artist ? ' zwei' : ''}`}>{s.title}</span>
        {s.entry?.artist ? <span class="artist caption">{s.entry.artist}</span> : null}
        <span class="meta caption dim-label">{meta}</span>
      </span>
    </button>
  );
}

export async function boxUmbenennen() {
  const c = card.value;
  if (!c?.catalog) return;
  let name = c.catalog.name;
  const Feld = () => { const [v, setV] = useState(name); return <div class="list-group boxed"><EntryRow title="Name der Box" value={v} autoFocus onInput={(x) => { setV(x); name = x; }} /></div>; };
  if ((await frage({ titel: 'Box umbenennen', ja: 'Speichern', extra: () => <Feld /> }, { karte: true })) && name.trim() && card.peek()?.status === 'ready')
    await schreibe(() => updateCatalog((k) => { k.name = name.trim(); }));
}

/** Die Zeilen von „Noch zu tun“: was bei den Fächern fehlt, dazu die Fehler aus „SD-Karte prüfen“, soweit nicht schon ein Fach dasteht. */
function zuTunZeilen(regal: ShelfItem[], issues: Issue[]) {
  const offen = regal.map((s) => [s, zuTun(s)] as const).filter((x): x is readonly [ShelfItem, string] => !!x[1]);
  const schonDa = new Set(offen.map(([s]) => s.number));
  const fehler = issues.filter((i) => i.severity === 'error' && !(i.folder !== undefined && schonDa.has(i.folder)));
  return { offen, fehler };
}

function ZuTunListe({ regal, issues }: { regal: ShelfItem[]; issues: Issue[] }) {
  const { offen, fehler } = zuTunZeilen(regal, issues);
  return (
    <div class="scroller">
      <div class="clamp" style={{ paddingTop: 6 }}>
        <Group>
          {!offen.length && !fehler.length ? <Row title="Alles erledigt" icon="check-circle" iconTone="success" /> : null}
          {/* Auch ein fehlender Ordner geht auf: dort lässt er sich aus der Liste nehmen (Audit 1, Nr. 44). */}
          {offen.map(([s, t]) => <Row key={s.number} title={`${nr2(s.number)} ${s.title}`} subtitle={t} icon="exclamation-triangle" iconTone="warning" chevron onClick={() => (restWartet(s.number) ? hinzufuegen(session.peek().forFolder) : fachWechseln(s.number))} />)}
          {fehler.map((i, k) => {
            const s = i.folder !== undefined ? regal.find((x) => x.number === i.folder) : undefined;
            return <Row key={`f${k}`} title={s ? `${nr2(s.number)} ${s.title}` : i.title} subtitle={s ? i.title.replace(/^[^:]*:\s*/, '') : undefined} icon="exclamation-triangle" iconTone="warning" chevron onClick={() => gesundheit(i.fix ? i : undefined)} />;
          })}
        </Group>
      </div>
    </div>
  );
}

/** „N noch zu tun“ über dem Regal (GTK: zutunZeile). Tippen öffnet die Liste in der Seitenleiste, noch einmal tippen schließt sie. */
function ZuTunKnopf({ zahl }: { zahl: number }) {
  if (!zahl) return null;
  const offen = leisteOffen.value && seitenleiste.value === 'zutun';
  const tippen = () => {
    if (offen) { fachSchliessen(); return; }
    if (offenesFach.peek() !== null) fachSchliessen(() => zeigeZuTun());
    else zeigeZuTun();
  };
  return (
    <button type="button" class="btn btn-flat mb-3 px-2 d-inline-flex align-items-center gap-2" aria-expanded={offen} onClick={tippen}>
      <Icon name="exclamation-triangle" class="text-warning-adw" />
      <span class="heading">{zahl} noch zu tun</span>
      <Icon name="chevron-right" />
    </button>
  );
}

/** Neu einlesen; eine eingelesene Kopie (Firefox, Safari) wird von der Karte neu eingelesen, wie in 0.7.4. */
async function neuEinlesen(c: CardState) {
  if (c.volume.access !== 'snapshot') { void openVolume(c.volume); return; }
  if (await frage({ titel: 'SD-Karte neu einlesen?', text: 'Änderungen, die noch nicht als Paket auf der SD-Karte sind, gehen verloren.', ja: 'Neu einlesen' }))
    chooseCardFolder('card');
}

/** Fehlende Cover suchen (GTK: win.alle_cover). `nur`: nur diese Ordner. Der Dialog kommt mit „Sticker drucken“ erst bei Bedarf. */
function fehlendeCover(nur?: readonly number[]) {
  const ziele = coverlessOnCard(nur);
  if (!ziele.length) { meldung('Alle Ordner haben ein Cover.'); return; }
  void nachladen(() => import('./stickerdialoge')).then((m) => m?.coverFuerAlle(ziele));
}

/** Das Box-Menü ⋮ wie in main.ts der GTK-App 0.4.9 (3 Abschnitte); was die SD-Karte als Ganzes betrifft, steht in der Werkstatt. */
function BoxMenue({ c, regal }: { c: CardState; regal: ShelfItem[] }) {
  const paketWeg = c.volume.access === 'snapshot';
  const ordner = regal.filter((s) => s.folder && s.state !== 'missing').length;
  return (
    <Menu
      icon="three-dots-vertical"
      label="Mehr zur Box"
      circular
      end={false}
      items={[
        { label: 'Box umbenennen …', onClick: boxUmbenennen },
        { label: 'Neu einlesen', onClick: () => void neuEinlesen(c) },
        { divider: true },
        ...(!paketWeg ? [{ label: 'SD-Karte sichern …', onClick: () => karteAufbauen('backup') }] : []),
        { label: 'SD-Karte prüfen …', onClick: () => gesundheit() },
        { label: 'Fehlende Cover suchen …', onClick: () => fehlendeCover() },
        ...(ordner > 1 ? [{ label: 'Reihe in einen Ordner packen …', onClick: () => aendern(() => reihePacken(regalVon(card.peek()), { nr: offenesFach.peek() ?? undefined })) }] : []),
        { divider: true },
        ...(paketWeg ? [{ label: 'Paket für die SD-Karte …', onClick: () => paket() }] : []),
        { label: 'Andere SD-Karte …', onClick: oeffnen },
        ...(kannAuswerfen(c) ? [{ label: 'SD-Karte auswerfen', onClick: auswerfen }] : []),
      ]}
    />
  );
}

/**
 * Wann zuletzt ein Fach oder „Noch zu tun“ auf- oder zuging. Das Regal rückt dabei zusammen (4 auf 3 Spalten) oder das
 * Fach liegt am Handy über allem: Der zweite Klick eines Doppelklicks träfe sonst eine andere Kachel oder „Titel
 * hinzufügen“ im Fach. Er tut in den ersten 700 ms nichts, wie in Dialogen (Audit 2, Nr. 8).
 */
let leisteGeaendert = 0;
// Only real changes count, not the first run while the app loads: else the first click on a folder right after the
// start was lost (Audit 1b K15).
let ersterLauf = true;
effect(() => {
  offenesFach.value; seitenleiste.value; leisteOffen.value;
  if (ersterLauf) { ersterLauf = false; return; }
  leisteGeaendert = Date.now();
});
/** Die letzten zwei Drücke eines Zeigers auf das Regal: wann, wo, ob mit Maus. */
type Druck = { at: number; x: number; y: number; maus: boolean };
let gedrueckt: Druck = { at: 0, x: -99, y: -99, maus: false };
let vorher: Druck = gedrueckt;
const zeigerRunter = (e: PointerEvent) => { vorher = gedrueckt; gedrueckt = { at: Date.now(), x: e.clientX, y: e.clientY, maus: e.pointerType === 'mouse' }; };
const doppelklickWeg = (e: MouseEvent) => {
  const seit = Date.now() - leisteGeaendert;
  if (e.detail === 0) return;
  // Mit der Maus: weg ist der zweite Klick eines Doppelklicks (vom Browser gezählt, oder an derselben Stelle wie der
  // Klick, der eben auf- oder zumachte) und ein Klick, dessen Druck vor dem Umrücken kam (er zielte auf das alte Regal).
  // Ein neuer Klick an anderer Stelle öffnet die Kachel, auch gleich nach dem Schließen (P8). Tasten (detail 0) zielen
  // nicht. Am Finger zählt das Tippen nicht sicher: dort 300 ms.
  const nochmal = vorher.at <= leisteGeaendert && Math.abs(vorher.x - gedrueckt.x) < 8 && Math.abs(vorher.y - gedrueckt.y) < 8;
  const zuFrueh = gedrueckt.maus ? gedrueckt.at <= leisteGeaendert || nochmal : true;
  if ((e.detail > 1 && seit < 700) || (zuFrueh && seit < 300)) { e.preventDefault(); e.stopPropagation(); }
};

/** Doppelklick auf eine Kachel: der erste Klick hat das Fach geöffnet, das spielt den Ordner ab dem ersten Titel (Frank 14.11.). */
const ordnerSpielen = (e: MouseEvent) => {
  if (!(e.target as Element | null)?.closest?.('.shelf-card')) return;
  const n = offenesFach.peek();
  if (n !== null && n !== undefined) abStartSpielen.value = n;
};

/** Bewegung reduziert (Einstellung des Geräts): die Leiste erscheint und geht ohne Gleiten. */
const ruhig = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const GLEITEN_MS = 200;

/**
 * Die Leiste gleitet weich ein und aus (Frank 14.11.: „sehr ruppig“, wie GTK 0.4.38). Breit gleitet sie erst über das
 * Regal und liegt dann daneben: so bricht das Regal einmal um statt in jedem Bild. Beim Schließen gleitet der letzte
 * Inhalt hinaus. Gibt die Klasse für .split und was beim Schließen noch zu zeigen ist.
 */
function useGleiten(offen: boolean) {
  const vorher = useRef(offen);
  const letzte = useRef<VNode | null>(null);
  const uhr = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [ein, setEin] = useState(false);
  const [aus, setAus] = useState<VNode | null>(null);
  useLayoutEffect(() => {
    if (offen === vorher.current) return;
    vorher.current = offen;
    clearTimeout(uhr.current);
    if (ruhig()) { setEin(false); setAus(null); return; }
    if (offen) { setAus(null); setEin(true); uhr.current = setTimeout(() => setEin(false), GLEITEN_MS); }
    else if (letzte.current) { setEin(false); setAus(letzte.current); uhr.current = setTimeout(() => setAus(null), GLEITEN_MS); }
  }, [offen]);
  useLayoutEffect(() => () => clearTimeout(uhr.current), []);
  // Only an open sidebar is kept: on the render that closes it, the last one is what slides out.
  return { ein, aus, merke: (v: VNode | null) => { if (v) letzte.current = v; } };
}

export function RegalSeite() {
  const c = card.value;
  const eng = schmal.value;
  const eingeklappt = mittel.value;
  const regal = useMemo(() => regalVon(c), [c?.scan, c?.catalog, c?.unreadable]);
  const gleiten = useGleiten(leisteOffen.value && !!c && c.status === 'ready');
  const suche = useSuche(regal, offenesFach.value, (s) => fachWechseln(s.number));

  // Ohne Karte: die gemerkte Box, wenn eine offen ist, sonst die Startseite.
  if (!c) return shownMemory.value ? <GemerktesRegal /> : <OhneKarte />;
  if (c.status === 'scanning') {
    return (
      <StatusPage title="SD-Karte wird gelesen …">
        <Spinner gross />
        <span class="dim-label">{c.progress ? `${c.progress.done} von ${c.progress.total} Ordnern` : ''}</span>
      </StatusPage>
    );
  }
  if (c.status === 'error') {
    return (
      <StatusPage icon="exclamation-triangle" title="SD-Karte nicht lesbar" desc={c.error ?? ''}>
        {c.volume.access === 'snapshot'
          ? <Knopf pill onClick={() => chooseCardFolder('card')}>Neu einlesen</Knopf>
          : <Knopf pill onClick={() => openVolume(c.volume)}>Noch einmal versuchen</Knopf>}
        <Knopf pill onClick={oeffnen}>Andere SD-Karte …</Knopf>
      </StatusPage>
    );
  }

  const einrichten = mussEingerichtetWerden(c);
  // Beim Einrichten gibt es noch nichts zu tun und kein Fach: ohne Seitenleiste.
  if (einrichten) return <div class="d-flex flex-column flex-grow-1" style={{ minHeight: 0 }}><Einrichten key={c.volume.id} leer={einrichten === 'leer'} /></div>;

  const name = c.catalog?.name || c.volume.label;
  const sachen = regal.filter((s) => s.state !== 'missing');
  // Kommen die Systemansagen gerade (Karte einrichten), steht ihr Fortschritt oben, nicht „fehlen“ in „Noch zu tun“.
  const issues = (c.report?.issues ?? []).filter((i) => !(ansagenKommen(c.volume.id) && (i.id.startsWith('system-') || i.fix?.kind === 'install-system-sounds')));
  const { offen, fehler } = zuTunZeilen(regal, issues);
  const offenZahl = offen.length + fehler.length;
  const fach = offenesFach.value !== null ? regal.find((s) => s.number === offenesFach.value) : undefined;
  const leiste = leisteOffen.value;
  const paketWeg = c.volume.access === 'snapshot';
  const eingelesen = snapshotOfCard.value;
  // Darf die App nichts schreiben (Schreibschutz, keine Rechte), ist „Titel hinzufügen“ gesperrt und nicht lila (Nr. 66).
  const gesperrt = !!writeNoticeKind(c, canFixOn(platform.value));
  // Wartet etwas aufs Paket, ist dessen Knopf der lila (wie 0.7.4).
  const titelArt = gesperrt || paketWartetAufKarte() ? 'default' : 'suggested';
  const titelDazu = () => aendern(() => hinzufuegen());
  const frei = !paketWeg && c.info.freeBytes !== undefined ? ` · ${formatBytes(c.info.freeBytes)} frei` : '';
  // An empty card says so once, in the middle („SD-Karte leer“), not again under the name (audit 1, E13).
  const zahl = sachen.length ? (sachen.length === 1 ? '1 Sache drauf' : `${sachen.length} Sachen drauf`) : '';

  const inhalt = (
    <>
      <Hinweise />
      <div class="scroller">
        <div style={{ padding: eng ? '14px 12px 20px' : '18px 24px 24px' }}>
          <div class="d-flex align-items-center gap-3 mb-3">
            <div class="flex-grow-1 min-w-0">
              <div class="d-flex align-items-center gap-1">
                <h1 class="title-1 text-break">{name}</h1>
                <BoxMenue c={c} regal={regal} />
                {sachen.length ? suche.knoepfe : null}
              </div>
              <div class="dim-label d-flex flex-wrap column-gap-2 align-items-center">
                <span>{`${zahl}${freiText(regal)}${frei}${eingelesen ? ` · eingelesen um ${timeOfDay(eingelesen.takenAt)}` : ''}`.replace(/^ · /, '')}</span>
                <CoverSuche />
              </div>
            </div>
            {!eng && sachen.length ? <Knopf art={titelArt} pill disabled={gesperrt} onClick={titelDazu}>Titel hinzufügen</Knopf> : null}
          </div>
          <ZuTunKnopf zahl={offenZahl} />
          <MerkZeile />
          {sachen.length ? (
            <>
              {suche.leiste}
              {suche.inhalt}
            </>
          ) : (
            <StatusPage compact={eng} icon="collection-play" title="SD-Karte leer">
              <Knopf art={titelArt} pill disabled={gesperrt} onClick={titelDazu}>Titel hinzufügen</Knopf>
              {!paketWeg ? <Knopf art="flat" onClick={() => karteAufbauen('restore')}>Sicherung zurückspielen …</Knopf> : null}
            </StatusPage>
          )}
        </div>
      </div>
      {/* Liegt das Fach darüber, wäre der Knopf zu sehen, aber nicht bedienbar (inert): dann weg. */}
      {eng && sachen.length && !leiste ? <div class="px-3 pb-2 pt-1 fuss-sicher"><Knopf art={titelArt} pill disabled={gesperrt} class="w-100" onClick={titelDazu}>Titel hinzufügen</Knopf></div> : null}
    </>
  );

  // Liegt die Seitenleiste über dem Regal (schmal), ist das Regal darunter nicht bedienbar (Tab, Vorlesen).
  const verdeckt = eingeklappt && leiste;
  const seite = leiste ? (
    seitenleiste.value === 'fach' && fach ? (
      <FachSeite key={fach.number} s={fach} />
    ) : (
      <>
        <HeaderBar flat title="Noch zu tun" end={<Knopf art="flat" icon="x-lg" label="Schließen" onClick={() => fachSchliessen()} />} />
        <ZuTunListe regal={regal} issues={issues} />
      </>
    )
  ) : null;
  gleiten.merke(seite);
  return (
    <div class={`split${eingeklappt ? ' collapsed' : ''}${eng ? ' full-sidebar' : ''}${gleiten.ein ? ' gleitet-ein' : ''}`} onPointerDownCapture={zeigerRunter} onClickCapture={doppelklickWeg} onDblClick={ordnerSpielen}>
      <div class="split-content" inert={verdeckt} aria-hidden={verdeckt || undefined}>{inhalt}</div>
      {verdeckt ? <div class="split-dim" onClick={() => fachSchliessen()} /> : null}
      {leiste ? (
        <aside class="split-sidebar" aria-label={seitenleiste.value === 'fach' && fach ? `Nr. ${fach.name}` : 'Noch zu tun'}>{seite}</aside>
      ) : gleiten.aus ? (
        <aside class="split-sidebar gleitet-aus" aria-hidden="true" inert>{gleiten.aus}</aside>
      ) : null}
    </div>
  );
}

// ---------- Was im Hintergrund passiert ----------

// Der Ton kommt nur, wenn eine SD-Karte eingesteckt und gelesen ist (Frank 14.11., wie GTK 0.4.38), nicht bei jedem Erfolg
// und nicht beim Start der App (dann liest sie die Karte von selbst). Nicht für ein eingelesenes Paket oder eine gemerkte Box.
{
  const gestartet = Date.now();
  let zuletzt: string | null = null;
  effect(() => {
    const c = card.value;
    const id = c?.status === 'ready' && c.volume.access !== 'snapshot' ? c.volume.id : null;
    if (id && id !== zuletzt && Date.now() - gestartet > 5000) void playDoneSound('card');
    if (!c || id) zuletzt = id;
  });
}

// SD-Karte im Leerlauf weg (gezogen, ausgeworfen): sagen, statt still zur Startseite zu springen (Audit 1, Nr. 79).
// Schließt die App sie selbst (Andere SD-Karte), kommt nichts; ist ein Dialog offen, meldet fenster.tsx oder er selbst.
{
  let vorher: string | null = null;
  effect(() => {
    const c = card.value;
    const jetzt = c?.status === 'ready' ? c.volume.id : c ? vorher : null;
    // Bei offenem Dialog oder offener Seite meldet es fenster.tsx (auch wenn nichts zuging), ebenso nimmt es die Meldung
    // wieder weg, wenn die SD-Karte wieder eingelesen ist (Audit 2, Nr. 17 und 18).
    if (!c && vorher && Date.now() > vonHand.bis && !dialoge.peek().length && !seiten.peek().length) {
      // Auswerfen meldet sich gleich danach selbst: nicht doppelt.
      setTimeout(() => { if (!card.peek() && !toasts.peek().some((t) => /ausgeworfen|Auswerfen/.test(t.text))) meldung('SD-Karte nicht mehr da.'); }, 0);
    }
    vorher = jetzt;
  });
}

// Cover-Suche im Hintergrund (Einstellung „Fehlende Cover selbst suchen“): Treffer, die sie nicht selbst speichert, bietet
// eine Meldung an wie in der GTK-App (Audit 1, Nr. 13). Antwortet kein Dienst, steht das einmal da.
{
  let gemeldet = 0;
  let ohneNetz = false;
  effect(() => {
    const st = autoCovers.value;
    const n = openProposals(st, (f) => !!coverUrlFor(f)).length;
    // Offer nothing while a dialog is open: the toast would lie over it, and „Ansehen“ opened a second one (Audit 1b C7,
    // CG5). Once it closes, the toast comes with the number of then.
    if (dialoge.value.length) {
      if (toasts.peek().some((t) => t.art === 'cover')) toasts.value = toasts.peek().filter((t) => t.art !== 'cover');
      gemeldet = Math.min(gemeldet, n);
      return;
    }
    if (n > gemeldet && !snapshotOfCard.peek()) {
      // Eine neue Zahl ersetzt die alte Meldung (art 'cover'), statt drei übereinander (Audit 2, Nr. 21).
      meldung(n === 1 ? 'Ein Cover gefunden' : `${n} Cover gefunden`, { label: 'Ansehen', tun: () => { if (!dialoge.peek().length) fehlendeCover(openProposals(autoCovers.peek(), (f) => !!coverUrlFor(f)).map((p) => p.folder)); } }, 10, 'cover');
    }
    gemeldet = n;
    if (st.unreachable && !ohneNetz) meldung('Cover-Suche: keine Verbindung zum Internet.', undefined, 8);
    ohneNetz = st.unreachable;
  });
}

// ---------- Foto-Modi ----------

/** Für Fotos und Klick-Tests: Cover-Treffer der Hintergrundsuche, als hätte sie welche gefunden. */
fotoModus('covertreffer', () => {
  const ziele = coverlessOnCard().slice(0, 3);
  const proposals = new Map(ziele.map((t) => [t.folder, { folder: t.folder, title: t.title, candidates: [{ id: `x${t.folder}`, title: t.title, artist: '', thumbUrl: '', source: 'itunes' } as any] }]));
  autoCovers.value = { ...autoCovers.value, proposals };
});
fotoModus('ohnenetz', () => (autoCovers.value = { ...autoCovers.value, unreachable: true }));
/** Eine SD-Karte ohne Ordner, aber eingerichtet (Nr. 12). */
fotoModus('leerekarte', () => {
  const c = card.peek();
  if (c?.scan && c.catalog) card.value = { ...c, scan: { ...c.scan, folders: [] }, catalog: { ...c.catalog, folders: {} }, report: undefined };
});
