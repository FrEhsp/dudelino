// Was zu „Meine Box“ noch dazugehört, damit regal.tsx übersichtlich bleibt:
//   OhneKarte       Startseite ohne Karte: Zugriff erlauben, Laufwerke, gemerkte Boxen; im Handy-Browser eine eigene Seite
//   Einrichten      leere oder fremde Karte einrichten (mit den Systemansagen)
//   GemerktesRegal  eine gemerkte Box ohne Karte ansehen (nur ansehen)
//   Hinweise        Banner über dem Regal: Schreibschutz, unlesbare Dateien, Paket wartet, Karte geändert, …
//   MerkZeile       „Box auf diesem Gerät merken?“ als Zeile im Regal
//   useSuche        Suche und Listenansicht (Knöpfe neben dem Namen, Suchfeld über dem Regal), „noch N Ordner frei“
//   CoverSuche      „Suche Cover … 4 von 12“
//   NeueVersion     Banner „Neue Version da“ (für app.tsx)
import { signal } from '@preact/signals';
import type { VNode } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  boot, card, cardTrouble, chooseOtherCard, closeCard, isBuiltInDrive, startOverUnreadable, looksLikeCard, NEEDS_CARD, needsPermission, openVolume, platform, profile, rescan, settings, shownMemory, startingUp, transferredToCard, updateCatalog, volumes,
} from '../../../src/app/state';
import { canChangeCard, cardChangedElsewhere, cardNote, chooseCardFolder, makePackage, openSnapshot, packageState, plan, snapshotOfCard, startPackageDownload, systemSoundsPending, takeCardReading } from '../../../src/app/pending';
import { answerOffer, closeMemory, loadMemories, markOffered, memories, offerRemember, showMemory } from '../../../src/app/remembered';
import { formatBytes, formatDuration, plural } from '../../../src/app/format';
import { APP_VERSION } from '../../../src/app/version';
import { autoState, noticeWanted } from '../../../src/app/autoupdate';
import { checkForUpdate, dismissUpdate, pendingUpdate, updateCheck, updateCheckOffered } from '../../../src/app/updatecheck';
import { newVersionWaiting, reloadToNewest } from '../../../src/app/pwa';
import { buildShelf, trackRows, type ShelfItem } from '../../../src/core/tonuino/catalog';
import type { FirmwareProfile } from '../../../src/core/tonuino/card';
import { SOUND_SETS } from '../../../src/core/tonuino/soundsinstall';
import { isStale, rememberedDate } from '../../../src/core/tonuino/remember';
import { folderName, MAX_FOLDER, CATALOG_FILE } from '../../../src/core/tonuino/sd';
import { writeGuard } from '../../../src/app/writeguard';
import { autoCovers, searchLine } from '../../../src/features/covers/autoCoverState';
import { setShelfView, shelfView } from '../../../src/features/box/shelfView';
import { canFixOn, CHECK_HELP, FIX_LABEL, fixing, runFix, WRITE_HELP, WRITE_NOTICE_TITLE, writeNoticeKind, writeNoticeText } from '../../../src/features/box/writeAccess';
import { FixKnopf, gesundheit, hinzuStand, karteAufbauen, paket, paketWartet, zeileMitFix } from './kartenteil';
import { LOOKS_EMPTY_TEXT, fromText, pickedSubfolderText, problemText, waitingText } from '../../../src/features/box/packageTexts';
import { cardLabel, isCardFolderName, pickedSubfolder, snapshotFromFiles, type SnapshotItem } from '../../../src/platform/snapshot';
import { withPackage } from '../../../src/platform/web';
import { StartKarte } from './startcover';

const startkarteOeffnen = (id: string, folge?: string) => void import('./entdecken').then((m) => m.folgeOeffnen(id, folge));
import { beispielOffen, beispielZu, flach, dialog, dialoge, fehlerText, frage, laufend, meldung, minuten, nachladen, neuLaden, nr2, oeffnen, schmal, seiten, stickerFuer, tab, useAuswahlSchritt, zeigeHilfe, zeigeKarteEinrichten, zeigeWerkzeug, meldeFehler, linkOeffnen, schliesseVonHand } from './fenster';
import { aktualisieren, fragKannSelbst, kannSelbst } from './update';
import { fotoModus } from './foto';
import { kopieZeile } from './kopiezustand';
import { Banner, ComboRow, Dialog, EntryRow, Group, Icon, Knopf, Menu, Progress, Row, StatusPage } from './ui';
import { Fach, kantenFarbe, nameInLeiste, OrdnerNr, useOrdnerKontext, zuTun } from './regal';
import { regalBis, regalDazu, regalGewaehlt, regalKlick, RegalLeiste, regalWahl, useRegalTasten, regalWahlWeg } from './regalwahl';
import { hasCover } from '../../../src/app/state';
import { Coverbild } from './coverbild';
import { useKey } from './kartenwechsel';
import { anzeigen, artUndSpiel, OHNE, sortiere, SORTIERUNGEN, sortiereNach, sortierung, sucheTrifft, type Anzeigen, type Ohne } from './regalsuche';
import { loadPrinted, neverPrinted, printedRecord } from '../../../src/features/stickers/printedStore';
import { loadWritten, withoutCard, writtenRecord } from '../../../src/features/cards/writtenStore';
// Die Systemansagen erst bei Bedarf laden: ansagen.tsx zieht die Werkstatt-Werkzeuge mit.
const ansagenModul = () => import('./ansagen');
const ansagenDialog = () => nachladen(ansagenModul).then((m) => m?.ansagenDialog());

// ---------- Ändern nur, wenn es geht ----------

/** Etwas, das die Karte ändert: ohne Karte (gemerkte Box) NEEDS_CARD, solange ein Paket wartet erst das Paket. */
export function aendern(f: () => void) {
  if (!card.peek() && shownMemory.peek()) { meldung(NEEDS_CARD); return; }
  if (!canChangeCard()) { paketWartet(); return; }
  f();
}

// ---------- Hinweis zur letzten Einlesung (Firefox, Safari) ----------

/** Einlesen hat nicht geklappt, oder es wurde ein Ordner der Karte statt der Karte gewählt. */
export function KartenNotiz() {
  const n = cardNote.value;
  if (!n || n.kind === 'looks-empty') return null;
  const weg = <Knopf art="flat" circular icon="x-lg" label="Hinweis schließen" onClick={() => (cardNote.value = null)} />;
  if (n.kind === 'problem') {
    return (
      <Banner knopf={<><Knopf onClick={() => chooseCardFolder('card')}>Noch einmal einlesen</Knopf>{weg}</>}>
        <span>{problemText(n.problem, n.source)}</span>
      </Banner>
    );
  }
  return (
    <Banner knopf={<><Knopf onClick={() => chooseCardFolder('card')}>Noch einmal einlesen</Knopf><Knopf art="flat" onClick={() => void openSnapshot(n.result).catch((e) => meldeFehler(fehlerText(e)))}>Trotzdem so nehmen</Knopf>{weg}</>}>
      <span>{pickedSubfolderText(pickedSubfolder(n.result) ?? n.result.label)}</span>
    </Banner>
  );
}

// ---------- Banner über dem Regal ----------

/** Die App darf auf der Karte nichts ändern (writeAccess.ts): kurz im Banner, das Warum im Dialog. */
function Schreibschutz() {
  const s = card.value;
  if (!s) return null;
  const kind = writeNoticeKind(s, canFixOn(platform.value));
  if (!kind) return null;
  const warum = async () => {
    const hilfe = kind === 'read-only' ? null : kind === 'read-only-system' ? CHECK_HELP : WRITE_HELP;
    const ja = await frage({ titel: WRITE_NOTICE_TITLE, text: writeNoticeText(kind, !!s.info.foreignOwner), ja: hilfe ? 'Mehr dazu' : 'Verstanden', nein: hilfe ? 'Schließen' : undefined, art: 'default' });
    if (ja && hilfe) zeigeHilfe(hilfe.replace('#/hilfe/', ''));
  };
  return (
    <Banner knopf={kind === 'fix'
      ? <><Knopf art="flat" onClick={() => void warum()}>Warum?</Knopf><Knopf busy={fixing.value} icon="key" onClick={() => void runFix()}>{FIX_LABEL}</Knopf></>
      : <Knopf onClick={() => void warum()}>{kind === 'read-only' ? 'Was tun?' : 'Warum?'}</Knopf>}>
      <span><Icon name="lock" /> {WRITE_NOTICE_TITLE}</span>
    </Banner>
  );
}

/** SD-Karte (volume.id), die nach „Neu einlesen“ noch unlesbare Namen oder Cover hatte: dann gibt es „Neu anlegen …“. */
const neuGelesen = signal<string | null>(null);

/** Rückfrage vor „Neu anlegen“: Namen kommen aus der alten Datei, der Kopie oder den Titeln (rebuiltCatalog), Cover aus einer heilen Cover-Datei. */
function neuText(f: readonly string[]): string {
  const datei = f.length > 1 ? 'Die kaputten Dateien bleiben auf der SD-Karte, unter neuem Namen.' : 'Die kaputte Datei bleibt auf der SD-Karte, unter neuem Namen.';
  if (!f.includes(CATALOG_FILE)) return `${datei} Cover darin sind dann nicht mehr zu sehen.`;
  const namen = 'Namen kommen aus der alten Datei, dem gemerkten Stand oder den Titeln.';
  return f.length > 1 ? `${datei} Cover darin sind dann nicht mehr zu sehen. ${namen}` : `${datei} Ordner, Titel und Cover bleiben. ${namen}`;
}

/** Namen oder Cover auf der Karte ließen sich nicht lesen (unreadable.ts): daran ändert die App nichts, außer auf Wunsch neu anlegen. */
function Unlesbar() {
  const s = card.value;
  if (!s?.unreadable?.length || writeNoticeKind(s, canFixOn(platform.value))) return null;
  const f = s.unreadable;
  const was = f.includes(CATALOG_FILE) ? (f.length > 1 ? 'Namen und Cover' : 'Namen') : 'Cover';
  const einlesen = async () => { const id = s.volume.id; await openVolume(s.volume); neuGelesen.value = id; };
  const warum = async () => {
    if (await frage({ titel: `${was} nicht lesbar`, text: 'Bleibt unverändert, damit nichts verloren geht. Meist ist beim Schreiben die Verbindung zur SD-Karte abgebrochen.', ja: 'Neu einlesen', nein: 'Schließen', art: 'default' }))
      void einlesen();
  };
  // Wie GTK (main.ts, Banner): die kaputte Datei bleibt unter neuem Namen auf der SD-Karte (startOverUnreadable).
  const neuAnlegen = async () => {
    if (!(await frage({ titel: `${was} neu anlegen?`, text: neuText(f), ja: 'Neu anlegen', nein: 'Abbrechen', art: 'destructive' }))) return;
    try {
      const kept = await startOverUnreadable();
      meldung(kept.length ? `Gesichert als ${kept.join(', ')}` : 'Nichts zu tun');
    } catch (e) { meldeFehler(`Neu anlegen hat nicht geklappt: ${fehlerText(e)}`); }
  };
  return (
    <Banner knopf={<><Knopf art="flat" onClick={() => void warum()}>Warum?</Knopf><Knopf icon="arrow-clockwise" onClick={() => void einlesen()}>Neu einlesen</Knopf>{neuGelesen.value === s.volume.id ? <Knopf art="destructive" onClick={() => void neuAnlegen()}>Neu anlegen …</Knopf> : null}</>}>
      <span>{was} auf der SD-Karte nicht lesbar</span>
    </Banner>
  );
}

/** Firefox, Safari: Änderungen warten auf ein Paket, ein Paket wartet aufs Entpacken, oder die Karte hat sich geändert. */
function PaketHinweis() {
  const st = packageState.value;
  const p = plan.value;
  if (!snapshotOfCard.value || !p || st.kind === 'clean') return null;
  if (cardChangedElsewhere.value) {
    return <Banner knopf={<Knopf art="suggested" onClick={() => paket()}>Ansehen …</Knopf>}><span><Icon name="exclamation-triangle" /> SD-Karte geändert</span></Banner>;
  }
  if (st.kind === 'pending') {
    return <Banner knopf={<Knopf art="suggested" icon="download" onClick={() => paket('choose')}>Paket herunterladen</Knopf>}><span>{waitingText(p.count)}</span></Banner>;
  }
  return (
    <Banner knopf={<><Knopf icon="book" onClick={() => paket('guide')}>So geht’s</Knopf><Knopf art="suggested" icon="check-circle" onClick={() => paket('check')}>SD-Karte prüfen</Knopf></>}>
      <span>Das Paket {fromText(st.at)} wartet aufs Entpacken</span>
    </Banner>
  );
}

/** Einmal nach dem ersten Kopieren: „Box auf diesem Gerät merken?“ als Zeile im Regal (RememberOffer; GTK: merkFrage). */
export function MerkZeile() {
  const [busy, setBusy] = useState(false);
  const zeigen = offerRemember.value || busy;
  useEffect(() => { if (zeigen) markOffered(); }, [zeigen]);
  if (!zeigen) return null;
  const ja = async () => {
    setBusy(true);
    try { if (await answerOffer(true)) meldung('Box gemerkt.'); } catch (e) { meldeFehler(`Merken hat nicht geklappt: ${fehlerText(e)}`); } finally { setBusy(false); }
  };
  return (
    <Group class="mb-3">
      <Row class="merk-zeile" icon="bookmark-plus" title="Box auf diesem Gerät merken?" subtitle="Nummern, Namen und Cover dann auch ohne SD-Karte"
        suffix={<span class="d-flex gap-2 flex-none"><Knopf disabled={busy} onClick={() => void answerOffer(false)}>Nein</Knopf><Knopf busy={busy} onClick={() => void ja()}>Merken</Knopf></span>} />
    </Group>
  );
}

/** Fehlen die Systemansagen, bleibt die Box stumm: als Banner über dem Regal, nicht unter „Noch zu tun“ (wie ansagenZeigen in main.ts der Linux-App). */
export function ansagenFehlen(c: typeof card.value): boolean {
  return c?.status === 'ready' && !!c.report?.issues.some((i) => i.id === 'system-missing') && !systemSoundsPending.value && einrichtLauf.value?.volume !== c.volume.id;
}

/** Eine Übertragung in diese Ordner brach mittendrin ab (Tab geschlossen, Absturz): die Marke liegt noch auf der SD-Karte. Läuft gerade eine oder wartet ihr Rest, zählt sie nicht. */
function abgebrochen(c: typeof card.value): number[] {
  const da = c?.status === 'ready' && c.volume.access !== 'snapshot' ? (c.scan?.interruptedTransfers ?? []) : [];
  if (!da.length || writeGuard.running.value.length) return [];
  const st = hinzuStand();
  return da.filter((n) => !(st?.phase === 'done' && st.result?.rest.some((a) => a.target === n)));
}

/** Alles, was über dem Regal steht. Höchstens ein paar Zeilen, jede mit dem einen Knopf, der weiterhilft. */
/** Die Arbeitskopie auf dem Computer (arbeitskopie.tsx): was sie tut, und was auf die Karte wartet. */
function KopieHinweis() {
  const z = kopieZeile.value;
  if (!z) return null;
  return <Banner knopf={z.knopf ? <Knopf onClick={z.tun}>{z.knopf}</Knopf> : undefined}><span>{z.text}</span></Banner>;
}

export function Hinweise() {
  const s = card.value;
  const weg = abgebrochen(s);
  return (
    <>
      <KartenNotiz />
      <Schreibschutz />
      <Unlesbar />
      <PaketHinweis />
      <KopieHinweis />
      {s && einrichtLauf.value?.volume === s.volume.id ? <AnsagenLauf /> : null}
      {ansagenFehlen(s) ? <Banner knopf={<Knopf onClick={() => aendern(() => void ansagenDialog())}>Aufspielen …</Knopf>}><span>Systemansagen fehlen</span></Banner> : null}
      {weg.length ? <Banner knopf={<Knopf onClick={() => gesundheit()}>Aufräumen …</Knopf>}><span>Übertragung in {weg.length === 1 ? 'Ordner' : 'die Ordner'} {weg.map((n) => folderName(n)).join(', ')} abgebrochen</span></Banner> : null}
    </>
  );
}

/** Wartet etwas auf ein Paket? Dann ist „Titel hinzufügen“ nicht mehr der lila Knopf. */
export const paketWartetAufKarte = () => !!snapshotOfCard.value && !!plan.value && packageState.value.kind !== 'clean';

// ---------- Karte einrichten (leer oder mit fremden Dateien) ----------

type Lauf = { kind: 'download'; received: number; total?: number } | { kind: 'install'; done: number; total: number } | { kind: 'error'; message: string };
/** Die Systemansagen einer neuen Karte, während sie kommen. */
const einrichtLauf = signal<{ volume: string; fw: FirmwareProfile; phase: Lauf } | null>(null);
/** Kommen die Ansagen gerade auf diese Karte? Dann sagt „Noch zu tun“ nicht, dass sie fehlen. */
export const ansagenKommen = (volume: string) => einrichtLauf.value?.volume === volume && einrichtLauf.value.phase.kind !== 'error';

async function ansagenAufspielen(volume: string, fw: FirmwareProfile) {
  einrichtLauf.value = { volume, fw, phase: { kind: 'download', received: 0 } };
  try {
    const { ansagenInstallieren } = await ansagenModul();
    await ansagenInstallieren(fw, (phase) => (einrichtLauf.value = { volume, fw, phase }));
    einrichtLauf.value = null;
  } catch (e) {
    einrichtLauf.value = { volume, fw, phase: { kind: 'error', message: fehlerText(e) } };
  }
}

/** Die Zeile im Regal, solange die Ansagen kommen, oder was schiefging (SetupSoundsLine). */
function AnsagenLauf() {
  const run = einrichtLauf.value!;
  const ph = run.phase;
  if (ph.kind === 'error') {
    return (
      <Banner knopf={<><FixKnopf fehler={ph.message} fertig={() => void ansagenAufspielen(run.volume, run.fw)} /><Knopf onClick={() => void ansagenAufspielen(run.volume, run.fw)}>Noch einmal versuchen</Knopf><Knopf art="flat" onClick={() => { einrichtLauf.value = null; void ansagenDialog(); }}>Eigene Ansagen …</Knopf><Knopf art="flat" onClick={() => (einrichtLauf.value = null)}>Später</Knopf></>}>
        <span>Systemansagen nicht aufgespielt. {zeileMitFix(ph.message)}</span>
      </Banner>
    );
  }
  const paketWeg = card.value?.volume.access === 'snapshot';
  const text = ph.kind === 'download'
    ? `Systemansagen werden geladen … ${formatBytes(ph.received)}${ph.total ? ` von ${formatBytes(ph.total)}` : ''}`
    : paketWeg ? `Ansage ${ph.done} von ${ph.total} kommt ins Paket …` : `Ansage ${ph.done} von ${ph.total} wird auf die SD-Karte geschrieben. SD-Karte nicht herausziehen.`;
  const wert = ph.kind === 'download' ? (ph.total ? ph.received / ph.total : undefined) : ph.total ? ph.done / ph.total : 0;
  return (
    <div class="px-3 pt-2" role="status">
      <div class="caption dim-label mb-1">{text}</div>
      <Progress wert={wert} label="Systemansagen" />
    </div>
  );
}

/** Erster Kontakt mit einer leeren Karte oder einer mit anderen Dateien. */
export function Einrichten({ leer }: { leer: boolean }) {
  const s = card.value!;
  const key = useKey();
  const [name, setName] = useState(s.catalog?.name ?? 'Meine TonUINO-Box');
  const [busy, setBusy] = useState(false);
  const paketWeg = s.volume.access === 'snapshot';
  // Ohne Internet kommen die Systemansagen nicht: gleich ohne sie einrichten, statt danach mit einem Fehler.
  const [offline, setOffline] = useState(() => navigator.onLine === false);
  useEffect(() => {
    const f = () => setOffline(navigator.onLine === false);
    window.addEventListener('online', f); window.addEventListener('offline', f);
    return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f); };
  }, []);
  // Im Ordnerdialog des Browsers einen Ordner der SD-Karte gewählt statt des Laufwerks: sonst käme alles nach 01/01.
  const [trotzdem, setTrotzdem] = useState(false);
  const gewaehlt = cardLabel(s.volume.label);
  const ordner = !trotzdem && !paketWeg && !platform.value?.capabilities.sdAutoDetect && isCardFolderName(gewaehlt);
  const andere = async () => {
    await oeffnen();
    if (card.peek()?.volume.id !== s.volume.id) await platform.peek()?.volumes.forget?.(s.volume).catch(() => undefined);
  };
  // Zu welcher Firmware die Systemansagen passen sollen (Forum 15106, Beitrag 4).
  const [wahl, setWahl] = useState<FirmwareProfile | 'keine'>(profile.value);
  const start = (eigene = false) => aendern(async () => {
    setBusy(true);
    const fw = wahl === 'keine' || offline ? undefined : wahl; // ohne Internet steht keine Auswahl da
    try {
      await updateCatalog((c) => { c.name = name.trim() || 'Meine TonUINO-Box'; c.profile = fw ?? settings.value.profile; }, { key });
      // Im Browser gibt es die Ansagen für 2.1 nur als ZIP-Datei: dann der Dialog. Sonst war der Klick das Ja.
      const jetzt = !eigene && fw && canChangeCard() && (await ansagenModul()).ansagenLadbar(fw) ? fw : undefined;
      if (jetzt) einrichtLauf.value = { volume: s.volume.id, fw: jetzt, phase: { kind: 'download', received: 0 } };
      await rescan(key);
      if (jetzt) void ansagenAufspielen(s.volume.id, jetzt);
      else if (eigene || fw) void ansagenDialog();
    } catch (e) {
      meldeFehler(`SD-Karte lässt sich nicht einrichten: ${fehlerText(e)}`);
    } finally { setBusy(false); }
  });
  const haupt = () => start();
  const sieht = paketWeg && cardNote.value?.kind === 'looks-empty';
  return (
    <>
      <KartenNotiz />
      <Schreibschutz />
      {sieht ? <Banner knopf={<Knopf onClick={() => chooseCardFolder('card')}>Noch einmal einlesen</Knopf>}><span>{LOOKS_EMPTY_TEXT}</span></Banner> : null}
      <div class="scroller">
        {ordner ? (
          <StatusPage compact={schmal.value} icon="folder2" title="Ordner statt SD-Karte" desc={pickedSubfolderText(gewaehlt)}>
            <Knopf art="suggested" pill onClick={() => void andere()}>SD-Karte öffnen …</Knopf>
            <Knopf art="flat" onClick={() => setTrotzdem(true)}>Trotzdem so nehmen</Knopf>
          </StatusPage>
        ) : (
        <StatusPage compact={schmal.value} icon="sd-card" title={leer ? 'Leere SD-Karte' : 'SD-Karte mit anderen Dateien'}
          desc={leer
            ? offline ? 'Ohne Internet lassen sich die Systemansagen erst später aufspielen.' : undefined
            : 'Keine TonUINO-Ordner gefunden. Die anderen Dateien ignoriert die Box, sie belegen nur Platz.'}>
          {/* Der Name aus dem Ordnerdialog: Wer versehentlich „Musik“ gewählt hat, sieht es vor dem Einrichten. */}
          {gewaehlt !== 'SD-Karte' ? <p class="dim-label text-break mb-0">Gewählt: „{gewaehlt}“</p> : null}
          <div class="list-group boxed w-100 text-start">
            <EntryRow title="Name der Box" value={name} placeholder="z. B. Emmas TonUINO" onInput={setName} onEnter={haupt} />
            {offline ? null : <ComboRow title="Systemansagen" subtitle={paketWeg ? 'Kommen mit ins Paket' : 'Aus dem Internet, unter 10\u00a0MB'} value={wahl} onChange={setWahl}
              options={[{ value: 'tng' as const, label: SOUND_SETS.tng.label }, { value: 'classic21' as const, label: SOUND_SETS.classic21.label }, { value: 'keine' as const, label: 'Keine' }]} />}
          </div>
          <Knopf art="suggested" pill busy={busy} onClick={haupt}>{leer ? 'SD-Karte einrichten' : 'Trotzdem einrichten'}</Knopf>
          <div class="d-inline-flex flex-wrap justify-content-center gap-2">
            <Menu icon="chevron-down" text="Anders einrichten …" label="Anders einrichten …" end={false} items={[
              { label: 'Eigene Ansagen wählen …', disabled: busy, onClick: () => void start(true) },
              ...(leer && !paketWeg ? [{ label: 'Sicherung zurückspielen …', disabled: busy, onClick: () => karteAufbauen('restore') }] : []),
            ]} />
            <Knopf art="flat" disabled={busy} onClick={() => { if (paketWeg) chooseCardFolder('card'); else { schliesseVonHand(); void chooseOtherCard(); } }}>Andere SD-Karte …</Knopf>
          </div>
        </StatusPage>
        )}
      </div>
    </>
  );
}

/** Die Karte ist leer oder hat nur fremde Dateien: dann „Karte einrichten“ statt des leeren Regals. */
export function mussEingerichtetWerden(c: typeof card.value): 'leer' | 'fremd' | null {
  if (!c?.scan) return null;
  if (c.scan.kind === 'empty') return 'leer';
  if (c.scan.kind === 'foreign' && !c.catalogOnCard) return 'fremd';
  return null;
}

// ---------- Ohne Karte: Startseite ----------

const beispielAnsehen = () => void nachladen(() => import('./beispiel')).then((m) => m?.beispielOeffnen()).catch((e) => meldeFehler(`Beispiel lässt sich nicht öffnen: ${fehlerText(e)}`));

/**
 * Was auch ohne SD-Karte geht, das Wichtigste zuerst und größer: Sticker drucken als große Zeile, Lötplan und Entdecken als
 * gewöhnliche, der Rest hinter „Werkstatt“. `handy`: Sticker drucken ist dort schon der Hauptknopf, dafür steht das
 * Beispiel in der Liste.
 */
function OhneSd({ handy }: { handy?: boolean }) {
  return (
    <Group title={handy ? undefined : 'Ohne SD-Karte'}>
      {handy ? null : <Row class={__DESK__ ? undefined : 'start-gross'} icon="printer" iconTone={__DESK__ ? undefined : 'accent'} title="Sticker drucken" subtitle="Cover suchen oder eigene Bilder nehmen, als PDF oder auf den Drucker" chevron onClick={() => (tab.value = 'sticker')} />}
      <Row icon="credit-card-2-front" title="Karte zum Auflegen einrichten" subtitle="Die Ordnernummer genügt" chevron onClick={() => zeigeKarteEinrichten()} />
      <Row icon="diagram-3" title="Lötplan" subtitle="Die Box Schritt für Schritt verkabeln" chevron onClick={() => zeigeWerkzeug('loetplan')} />
      <Row icon={__DESK__ === 'win' ? 'compass' : __DESK__ ? 'bookshelf' : 'download'} title="Entdecken" subtitle="Kostenlose Hörspiele und Geschichten" chevron onClick={() => (tab.value = 'entdecken')} />
      {handy ? <Row icon="collection-play" title="Beispiel ansehen" subtitle="Eine erfundene Box zum Ausprobieren" chevron onClick={beispielAnsehen} /> : null}
      <Row class={__DESK__ ? undefined : 'start-klein'} icon={__DESK__ ? 'wrench' : undefined} title="Mehr in der Werkstatt" chevron onClick={() => (tab.value = 'werkstatt')} />
    </Group>
  );
}

const WAS_ES_IST = 'Dudelino bringt Hörspiele und Musik auf die SD-Karte der TonUINO-Musikbox und druckt die Sticker für die Karten.';

/**
 * Die Startseite ohne Karte (Welcome, PackageWelcome und RememberedBoxes): links die Startkarte, was Dudelino ist,
 * und die Hauptaktion, rechts (schmal darunter) was ohne SD-Karte geht.
 */
export function OhneKarte() {
  const p = platform.value;
  useEffect(() => void loadMemories(), []);
  // Gleich nach dem Start findet die App die Karte vielleicht noch: kein „Steck die SD-Karte …“ für einen Augenblick.
  if (startingUp.value && p?.capabilities.sd) return <div class="scroller" aria-busy="true" />;
  const caps = p?.capabilities;
  const auto = !!caps?.sdAutoDetect;
  const paketWeg = !!p && !caps?.sd && !!p.cardSnapshot;
  const laufwerke = auto ? volumes.value : [];
  const zugriff = needsPermission.value && !!p?.volumes.requestPermission;
  const waehlen = async () => {
    try { const v = await p!.volumes.pick(); if (v) await openVolume(v); } catch (e: any) { if (e?.name !== 'AbortError') meldeFehler(`SD-Karte lässt sich nicht öffnen: ${fehlerText(e)}`); }
  };
  const laufwerkZeilen = laufwerke.map((v) => (
    <Row key={v.id} icon={isBuiltInDrive(v) ? 'device-hdd' : 'sd-card'} title={v.label}
      subtitle={isBuiltInDrive(v) ? 'fest eingebaut' : !looksLikeCard(v) ? 'wohl keine SD-Karte' : v.info.totalBytes ? formatBytes(v.info.totalBytes) : undefined}
      chevron onClick={() => void openVolume(v)} />
  ));
  // Über starten.sh (helper.ts): Findet der Server keine SD-Karte, geht der Weg über das Paket trotzdem.
  const stoerung = cardTrouble.value;
  const einlesen = () => { boot(withPackage(p!)); chooseCardFolder('card'); };
  const gemerkt = memories.value ?? [];
  const gemerkteBoxen = gemerkt.length ? (
    <Group title="Gemerkte Boxen">
      {gemerkt.map((m) => (
        <Row key={m.id} icon="bookmark-check" title={m.name} subtitle={`${plural(m.folders, 'Ordner', 'Ordner')} · gemerkt am ${rememberedDate(m.at)}`} chevron
          onClick={() => void showMemory(m.id).catch((e) => meldeFehler(fehlerText(e)))} />
      ))}
    </Group>
  ) : null;
  // Weder Ordnerzugriff noch Einlesen (Handy-Browser, alte Browser): zuerst, was geht; dass die SD-Karte an den Computer
  // gehört, klein am Ende. Das Warum in der Hilfe.
  const ohneSd = !!p && !caps?.sd && !p.cardSnapshot;
  return (
    <>
      <KartenNotiz />
      <div class="scroller">
        <div class="startseite">
          <div class="start-links">
            <StartKarte oeffne={startkarteOeffnen} />
            <h1 class="title-1">{ohneSd ? 'Sticker drucken und Box bauen'
              : __DESK__ && laufwerke.length ? 'Welches Laufwerk ist die SD-Karte?'
              : auto ? stoerung === 'server' ? 'starten.sh läuft nicht mehr' : stoerung ? 'Kein Zugriff auf die SD-Karte' : laufwerke.length ? 'SD-Karte auswählen' : 'SD-Karte der Box einstecken'
                : zugriff ? 'Zugriff auf die SD-Karte erlauben' : 'SD-Karte der Box einstecken'}</h1>
            {__DESK__ ? (laufwerke.length ? <div class="list-group boxed start-laufwerke">{laufwerkZeilen}</div> : null) : <p class="start-satz">{!auto || !stoerung ? WAS_ES_IST : stoerung === 'server' ? 'starten.sh neu starten, dann geht es hier weiter.' : 'Dudelino über starten.sh öffnen.'}</p>}
            {/* Der Weg in den Worten der Knöpfe, die danach kommen; „zum Auflegen“: hier ist sonst nur von der SD-Karte die Rede. */}
            {ohneSd || (auto && stoerung) ? null : <ol class="dim-label text-start mt-2 mb-0 ps-3">{['Titel hinzufügen', 'Karte zum Auflegen einrichten', 'Sticker drucken'].map((x) => <li key={x}>{x}</li>)}</ol>}
            <div class="start-knoepfe">
              {ohneSd ? <Knopf art="suggested" pill icon="printer" onClick={() => (tab.value = 'sticker')}>Sticker drucken</Knopf> : null}
              {zugriff ? <Knopf art="suggested" pill icon="shield-check" onClick={() => void p!.volumes.requestPermission!().catch(() => false)}>Zugriff erlauben</Knopf> : null}
              {auto || ohneSd ? null : (
                <Knopf art={zugriff ? 'default' : 'suggested'} pill onClick={() => void oeffnen()}>{paketWeg ? 'SD-Karte einlesen …' : zugriff ? 'Andere SD-Karte …' : 'SD-Karte öffnen …'}</Knopf>
              )}
              {auto && __DESK__ ? <Knopf art={zugriff ? 'default' : 'suggested'} pill onClick={() => void waehlen()}>SD-Karte wählen …</Knopf> : null}
              {auto && !__DESK__ && !laufwerke.length ? <Knopf art="default" pill onClick={einlesen}>SD-Karte einlesen …</Knopf> : null}
              {ohneSd ? null : <Knopf art="default" pill onClick={beispielAnsehen}>Beispiel ansehen</Knopf>}
            </div>
            {paketWeg ? <p class="caption dim-label mb-0">{stoerung ? 'Direkt auf die SD-Karte geht es über starten.sh. Hier kommen Änderungen' : 'Änderungen kommen'} in ein Paket zum Entpacken auf die SD-Karte.</p> : null}
          </div>
          <div class="start-rechts">
            {laufwerke.length && !__DESK__ ? (
              <Group title="Welches Laufwerk ist die SD-Karte?" desc={laufwerke.some((v) => isBuiltInDrive(v) || !looksLikeCard(v)) ? 'Fest eingebaute Laufwerke und große Festplatten werden nicht von selbst geöffnet.' : undefined}>
                {laufwerkZeilen}
              </Group>
            ) : null}
            {gemerkteBoxen}
            <OhneSd handy={ohneSd} />
            {ohneSd ? (
              <p class="caption dim-label mb-0">
                {p!.handheld ? 'Die SD-Karte füllen geht nur am Computer.' : 'Dieser Browser kann keine SD-Karte lesen.'}{' '}
                <button type="button" class="btn btn-link caption p-0 align-baseline" onClick={() => zeigeHilfe('browser')}>Mehr dazu</button>
              </p>
            ) : null}
          </div>
        </div>
      </div>
    </>
  );
}

// ---------- Gemerkte Box: nur ansehen ----------

/** Ein Fach der gemerkten Box: seine Titel, zum Lesen (RememberedTracks). */
function GemerkteTitel({ s, zu }: { s: ShelfItem; zu: () => void }) {
  const rows = s.folder ? trackRows(s.folder, s.entry) : [];
  return (
    <Dialog titel={`${nr2(s.number)} ${s.title}`} zu={zu}
      footer={<><Knopf icon="printer" onClick={() => { zu(); stickerFuer(s.number); }}>Sticker drucken</Knopf><Knopf icon="credit-card-2-front" onClick={() => { zu(); zeigeKarteEinrichten(s.number); }}>Karte einrichten</Knopf><Knopf onClick={() => { zu(); meldung(NEEDS_CARD); }}>Ändern</Knopf></>}>
      {s.entry?.artist ? <p class="dim-label">{s.entry.artist}</p> : null}
      {rows.length ? (
        <div class="list-group boxed mb-3">
          {rows.map((r) => <Row key={r.file} prefix={<span class="numeric dim-label">{String(r.number).padStart(3, '0')}</span>} title={r.title} suffix={r.durationSec ? <span class="caption dim-label">{formatDuration(r.durationSec)}</span> : undefined} />)}
        </div>
      ) : <p>Keine Titel</p>}
      <p class="caption dim-label mb-0">Gemerkter Stand. Anhören und Ändern nur mit SD-Karte.</p>
    </Dialog>
  );
}

/** „Meine Box“ mit der gemerkten Box: ihr Regal wie zuletzt gesehen, nichts zu ändern (RememberedShelf). */
export function GemerktesRegal() {
  const view = shownMemory.value!;
  const eng = schmal.value;
  const regal = useMemo(() => buildShelf(view.scan, view.catalog), [view]);
  const tag = rememberedDate(view.memory.at);
  const zeige = (s: ShelfItem) => void dialog((zu) => <GemerkteTitel s={s} zu={() => zu()} />);
  const suche = useSuche(regal, null, zeige);
  const sachen = regal.filter((s) => s.state !== 'missing').length;
  return (
    <div class="d-flex flex-column flex-grow-1" style={{ minHeight: 0 }}>
      <Banner knopf={<Knopf onClick={closeMemory}>Schließen</Knopf>}>
        <span>Gemerkter Stand vom {tag}.{isStale(view.memory.at, Date.now()) ? ' Neuere Änderungen fehlen.' : ''}</span>
      </Banner>
      <div class="scroller">
        <div class="regal-kopf">
          <div class="d-flex align-items-center gap-3 flex-wrap">
            <div class="flex-grow-1 min-w-0">
              <div class="d-flex align-items-center gap-2">
                <h1 class={`title-1 ${__DESK__ ? 'text-truncate' : 'text-break'}`}>{view.catalog.name}</h1>
                {suche.knoepfe}
                {!eng ? suche.filter : null}
              </div>
              {/* Dass es der gemerkte Stand ist und von wann, sagt das Band oben; hier nur, was drauf ist, wie im Regal. */}
              <div class="dim-label d-flex flex-wrap column-gap-3 row-gap-1 align-items-center"><span>{sachen} Ordner</span>{eng ? suche.filter : null}</div>
            </div>
            {!eng ? <Knopf pill onClick={() => meldung(NEEDS_CARD)}>Titel hinzufügen</Knopf> : null}
            {!eng ? <Knopf art="suggested" pill icon="printer" onClick={() => (tab.value = 'sticker')}>Sticker drucken</Knopf> : null}
          </div>
          {suche.leiste}
        </div>
        <div class="regal-inhalt">
          {suche.inhalt}
        </div>
      </div>
      {suche.auswahl}
      {eng && !suche.auswahl ? <div class="px-3 pb-2 pt-1 fuss-sicher"><Knopf art="suggested" pill icon="printer" class="w-100" onClick={() => (tab.value = 'sticker')}>Sticker drucken</Knopf></div> : null}
    </div>
  );
}

// ---------- Suche und Listenansicht ----------

/** Ein Fach als Zeile der Liste. */
function Zeile({ s, aktiv, gewaehlt, halt, onClick }: { s: ShelfItem; aktiv: boolean; gewaehlt: ShelfItem[]; halt: boolean; onClick: (e: MouseEvent) => void }) {
  const kontext = useOrdnerKontext(s, gewaehlt);
  const art = schmal.value ? '' : artUndSpiel(s).join(' · ');
  const cover = !!s.entry?.cover && hasCover(s.number);
  const meta = s.state === 'missing' ? 'Fehlt auf der SD-Karte' : [s.entry?.artist, s.trackCount === 1 ? '1 Titel' : `${s.trackCount} Titel`, minuten(s.durationSec)].filter(Boolean).join(' · ');
  return (
    <Row active={aktiv} knopfAttrs={{ ...kontext, 'data-ordner': s.number, tabIndex: halt ? 0 : -1 }} onClick={onClick} title={s.title} subtitle={meta}
      prefix={<span class="d-flex align-items-center gap-2"><span class="zeilen-kante" style={{ background: kantenFarbe(s) }}><OrdnerNr nr={s.number} /></span>{cover ? <Coverbild nr={s.number} style={{ width: 40, height: 40, objectFit: 'cover', borderRadius: 6 }} /> : <span class="regal-zeile-leer"><Icon name="collection-play" /></span>}</span>}
      suffix={art || zuTun(s) ? <span class="d-flex align-items-center gap-3 flex-none">{art ? <span class="caption dim-label">{art}</span> : null}{zuTun(s) ? <Icon name="exclamation-triangle" class="text-warning-adw" label={zuTun(s)!} /> : null}</span> : undefined} />
  );
}

/**
 * Pfeiltasten im Regal wie in der Gtk.FlowBox der Linux-App: links und rechts zur nächsten Kachel, hoch und runter eine
 * Reihe weiter (die Spaltenzahl aus dem Raster), Pos1 und Ende zur ersten und letzten. In der Liste hoch und runter.
 */
const pfeileImRegal = (sichtbar: readonly ShelfItem[]) => (e: KeyboardEvent) => {
  // Strg+Leertaste nimmt die Kachel dazu oder weg; die Pfeile davor lassen die Auswahl stehen.
  if (e.key === ' ' && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
    const nr = Number((e.target as Element).closest<HTMLElement>('[data-ordner]')?.dataset.ordner ?? NaN);
    if (nr) { e.preventDefault(); if (!e.repeat) regalDazu(nr); }
    return;
  }
  if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
  const box = e.currentTarget as HTMLElement;
  const alle = [...box.querySelectorAll<HTMLElement>(':scope > [role="listitem"] > button')];
  const i = alle.indexOf(document.activeElement as HTMLElement);
  if (i < 0) return;
  const oben = alle.map((el) => Math.round(el.getBoundingClientRect().top));
  const spalten = Math.max(1, oben.filter((t) => t === oben[0]).length);
  const schritt = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -spalten, ArrowDown: spalten, Home: -alle.length, End: alle.length }[e.key]!;
  const n = Math.min(alle.length - 1, Math.max(0, i + schritt));
  e.preventDefault();
  alle[n].focus();
  alle[n].scrollIntoView({ block: 'nearest' });
  // Mit Umschalt wächst die Auswahl mit.
  if (e.shiftKey) regalBis(Number(alle[i].dataset.ordner), Number(alle[n].dataset.ordner), sichtbar);
};

/** Welche Ordner kein Cover, keinen Sticker, keine Karte haben (zeigenAuswahl in main.ts der Linux-App). Eine gemerkte Box kennt nur ihre Cover. */
function useOhne(regal: ShelfItem[]): Ohne {
  useEffect(() => { void loadPrinted(); void loadWritten(); }, []);
  const c = card.value;
  const id = c?.status === 'ready' ? c.catalog?.id : undefined;
  const gedruckt = printedRecord.value, geschrieben = writtenRecord.value;
  return useMemo(() => {
    const da = regal.filter((s) => s.state !== 'missing');
    const nrn = (l: { folder: number }[] | null) => (l ? new Set(l.map((x) => x.folder)) : null);
    return {
      cover: new Set(da.filter((s) => !s.entry?.cover || !hasCover(s.number)).map((s) => s.number)),
      sticker: id ? nrn(neverPrinted(gedruckt, id, da.map((s) => ({ folder: s.number, title: s.title })))) : null,
      karte: id ? nrn(withoutCard(geschrieben, id, da.map((s) => ({ folder: s.number, addedAt: s.entry?.addedAt })))) : null,
    };
  }, [regal, c?.covers, id, gedruckt, geschrieben]);
}

/**
 * Suche, Ansicht und Sortieren des Regals wie in der Linux-App: Knöpfe neben dem Namen der Box (`knoepfe`), der Filter mit
 * x (`filter`, nur wenn einer an ist), das Suchfeld über dem Regal (`leiste`), Strg+F öffnet es. `inhalt` ist das Regal
 * selbst (Kacheln oder Liste).
 */
export function useSuche(regal: ShelfItem[], aktiv: number | null, onOpen: (s: ShelfItem) => void): { knoepfe: VNode; filter: VNode | null; leiste: VNode | null; inhalt: VNode; auswahl: VNode | null } {
  const [frage, setFrage] = useState('');
  const [offen, setOffen] = useState(false);
  const feld = useRef<HTMLInputElement>(null);
  const q = offen ? frage.trim().toLocaleLowerCase('de') : '';
  const ohne = useOhne(regal);
  const wahl = OHNE.filter(([k]) => ohne[k]?.size);
  const zeigt = wahl.find(([k]) => k === anzeigen.value);
  // Der letzte ist erledigt: wieder alle zeigen.
  useEffect(() => { if (regal.length && anzeigen.peek() !== 'alle' && !zeigt) anzeigen.value = 'alle'; }, [regal, zeigt]);
  const treffer = useMemo(
    () => sortiere(regal, sortierung.value).filter((s) => (!zeigt || ohne[zeigt[0]]!.has(s.number)) && (!q || sucheTrifft(q, s))),
    [regal, sortierung.value, zeigt?.[0], ohne, q],
  );
  const gewaehlt = regalGewaehlt(treffer);
  useRegalTasten(treffer, nameInLeiste);
  // Zurück am Handy hebt zuerst die Auswahl auf.
  useAuswahlSchritt(regalWahl.value.modus, regalWahlWeg);
  const markiert = (s: ShelfItem) => (regalWahl.value.nrn.size ? regalWahl.value.nrn.has(s.number) : aktiv === s.number);
  // Ein Halt für Tab im ganzen Regal: die Kachel, die zuletzt den Fokus hatte, sonst die offene, sonst die erste.
  const [zuletzt, setZuletzt] = useState<number | null>(null);
  const halt = [zuletzt, aktiv].find((n) => n !== null && treffer.some((s) => s.number === n)) ?? treffer[0]?.number;
  const merkeHalt = (e: FocusEvent) => { const n = Number((e.target as Element).closest<HTMLElement>('[data-ordner]')?.dataset.ordner ?? NaN); if (n) setZuletzt(n); };
  const klick = (s: ShelfItem) => (e: MouseEvent) => regalKlick(e, s, treffer, onOpen);
  const auswahl = gewaehlt.length ? <RegalLeiste gewaehlt={gewaehlt} fest={!!shownMemory.value} /> : null;
  // Neue Reihenfolge oder anderer Filter: oben anfangen.
  const kopf = useRef<HTMLSpanElement>(null);
  const nachOben = () => kopf.current?.closest('.scroller')?.scrollTo({ top: 0 });
  const zeige = (k: Anzeigen) => { anzeigen.value = k; nachOben(); };
  const liste = shelfView.value === 'liste';
  const zu = () => { setOffen(false); setFrage(''); };
  // Strg+F öffnet das Suchfeld (vor dem Kürzel in app.tsx, das sonst nach „Entdecken“ ginge), solange nichts darüber liegt.
  useEffect(() => {
    const taste = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.key.toLowerCase() !== 'f') return;
      if (tab.peek() !== 'box' || seiten.peek().length || dialoge.peek().length) return;
      e.preventDefault();
      setOffen(true);
      setTimeout(() => { feld.current?.focus(); feld.current?.select(); }, 0);
    };
    window.addEventListener('keydown', taste, true);
    return () => window.removeEventListener('keydown', taste, true);
  }, []);
  useEffect(() => { if (offen) feld.current?.focus(); }, [offen]);
  const knoepfe = (
    <span class="d-inline-flex align-items-center flex-none" ref={kopf}>
      <Knopf art="flat" circular icon="search" label="Suchen" aria-pressed={offen} class={offen ? 'active' : undefined} onClick={() => (offen ? zu() : setOffen(true))} />
      <Knopf art="flat" circular icon={liste ? 'grid-3x2-gap' : 'list-ul'} label={liste ? 'Als Kacheln' : 'Als Liste'} onClick={() => setShelfView(liste ? 'sticker' : 'liste')} />
      {/* Anders sortiert als nach Nummer: dann steht am Knopf, wonach. */}
      <Menu icon="sort-down" label="Sortieren und anzeigen" circular={sortierung.value === 'nummer'}
        text={sortierung.value === 'nummer' ? undefined : SORTIERUNGEN.find(([k]) => k === sortierung.value)?.[1]}
        items={[
          { header: 'Sortieren' },
          ...SORTIERUNGEN.map(([k, t]) => ({ label: t, checked: sortierung.value === k, onClick: () => { sortiereNach(k); nachOben(); } })),
          ...(wahl.length ? [{ header: 'Anzeigen' }, { label: 'Alle', checked: !zeigt, onClick: () => zeige('alle') },
            ...wahl.map(([k, t]) => ({ label: `${t} (${ohne[k]!.size})`, checked: zeigt?.[0] === k, onClick: () => zeige(k) }))] : []),
        ]} />
    </span>
  );
  const filter = zeigt ? (
    <Knopf class="flex-none" title="Alle zeigen" aria-label={`${zeigt[1]}, alle zeigen`} onClick={() => zeige('alle')}>
      <span class="d-inline-flex align-items-center gap-2">{`${zeigt[1]}: ${ohne[zeigt[0]]!.size}`}<Icon name="x-lg" /></span>
    </Knopf>
  ) : null;
  const leiste = offen ? (
    <div class="search-entry mt-2" style={{ maxWidth: schmal.value ? undefined : 480 }}>
      <Icon name="search" />
      <input ref={feld} class="form-control" type="search" placeholder="Name, Nummer, Art oder Titel" aria-label="Im Regal suchen" value={frage}
        onInput={(e) => setFrage(e.currentTarget.value)}
        // Escape im leeren Feld schließt die Suche (mit Text leert der Browser erst das Feld). Enter öffnet den ersten
        // Treffer, wie die Suche der Hilfe.
        onKeyDown={(e) => {
          if (e.key === 'Escape' && !e.currentTarget.value) { e.preventDefault(); e.stopPropagation(); zu(); }
          else if (e.key === 'Enter' && q && treffer.length) { e.preventDefault(); onOpen(treffer[0]); }
        }} />
    </div>
  ) : null;
  const inhalt = q && !treffer.length ? (
    <StatusPage compact icon="search" title={`Nichts gefunden für „${frage.trim()}“`} />
  ) : liste ? (
    <div class="list-group boxed regal-liste" role="list" aria-label="Ordner" onFocusIn={merkeHalt} onKeyDown={pfeileImRegal(treffer)}>{treffer.map((s) => <div role="listitem" key={s.number}><Zeile s={s} aktiv={markiert(s)} gewaehlt={gewaehlt} halt={s.number === halt} onClick={klick(s)} /></div>)}</div>
  ) : (
    <div class="shelf" role="list" aria-label="Ordner" onFocusIn={merkeHalt} onKeyDown={pfeileImRegal(treffer)}>{treffer.map((s) => <div role="listitem" key={s.number} class="d-flex"><Fach s={s} aktiv={markiert(s)} gewaehlt={gewaehlt} halt={s.number === halt} onClick={klick(s)} /></div>)}</div>
  );
  return { knoepfe, filter, leiste, inhalt, auswahl };
}

/** „· noch 3 Ordner frei“ hinter der Zahl der Ordner, erst wenn es knapp wird (wie die Linux-App: ab 10). */
export function freiText(regal: ShelfItem[]): string {
  const frei = MAX_FOLDER - regal.filter((i) => i.state !== 'missing').length;
  if (frei > 10) return '';
  return frei > 0 ? ` · noch ${frei} Ordner frei` : ' · kein Ordner mehr frei';
}

// ---------- Coversuche ----------

/** „Suche Cover … 4 von 12“, klein unter dem Namen der Box, solange die Suche läuft (nicht im Paket-Weg). */
export function CoverSuche() {
  const zeile = !snapshotOfCard.value ? searchLine(autoCovers.value) : null;
  if (!zeile) return null;
  return <span class="d-inline-flex align-items-center gap-1 caption dim-label" role="status"><span class="spinner-border" style={{ width: 12, height: 12 }} aria-hidden="true" />{zeile}</span>;
}

// ---------- Beispiel ----------

/** Die Marke über allem, auf jedem Reiter, solange die erfundene Box offen ist (für app.tsx). Handy quer: BeispielMarke. */
export function BeispielZeile() {
  if (!beispielOffen.value || flach.value) return null;
  return (
    <div class="banner-adw beispiel-zeile" role="note">
      <span><strong>Beispiel.</strong> {schmal.value ? 'Nichts wird gespeichert.' : 'Erfundene Box mit stillen Titeln, nichts wird gespeichert.'}</span>
      {platform.value?.capabilities.sd ? <Knopf onClick={() => void oeffnen()}>SD-Karte öffnen …</Knopf> : null}
      <Knopf onClick={beispielZu}>{schmal.value ? 'Schließen' : 'Beispiel schließen'}</Knopf>
    </div>
  );
}
/** Handy quer: dasselbe als kleiner Knopf in der Kopfleiste, damit der Inhalt die Höhe bekommt. */
export function BeispielMarke() {
  if (!beispielOffen.value || !flach.value) return null;
  return <Knopf class="beispiel-marke" aria-label="Beispiel schließen" onClick={beispielZu}>Beispiel<Icon name="x-lg" /></Knopf>;
}

// ---------- Neue Version ----------

/**
 * Die Web-Version wechselt von selbst auf die neue Fassung, wenn dabei nichts
 * verloren geht: gleich nach dem Öffnen, oder später, solange ihr Tab nicht zu sehen ist, und nur auf der Startseite ohne
 * SD-Karte. Sonst bleibt der Hinweis. Höchstens einmal in zehn Minuten, damit ein Fehler nicht im Kreis neu lädt.
 */
const NEU_GELADEN = 'dudelino:neu-geladen';
function vielleichtNeuLaden() {
  const unberuehrt = navigator.userActivation?.hasBeenActive === false;
  if (!newVersionWaiting.peek() || (!unberuehrt && !document.hidden)) return;
  if (card.peek() || laufend.peek() || tab.peek() !== 'box' || seiten.peek().length || dialoge.peek().length || writeGuard.running.peek().length) return;
  try {
    if (Date.now() - Number(sessionStorage.getItem(NEU_GELADEN) ?? 0) < 600_000) return;
    sessionStorage.setItem(NEU_GELADEN, String(Date.now()));
  } catch { return; }
  void reloadToNewest();
}

/** „Neue Version da“ als Adw.Banner über allem. Nur, wenn die Einstellung es erlaubt. */
export function NeueVersion() {
  const p = platform.value;
  const angeboten = updateCheckOffered(p?.kind);
  const an = updateCheck.value.on;
  useEffect(() => {
    if (!angeboten || !an || !p) return;
    fragKannSelbst();
    const fragen = (start = false) => void checkForUpdate({ fetch: (u, i) => p.fetch(u, i), start });
    fragen(true);
    const t = setInterval(() => fragen(), 60 * 60 * 1000);
    return () => clearInterval(t);
  }, [angeboten, an, p]);
  const wartet = newVersionWaiting.value;
  useEffect(() => {
    if (!wartet) return;
    vielleichtNeuLaden();
    document.addEventListener('visibilitychange', vielleichtNeuLaden);
    return () => document.removeEventListener('visibilitychange', vielleichtNeuLaden);
  }, [wartet]);
  // Die Web-App hört es von ihrem Service Worker (pwa.ts): ein Neuladen bringt die neue Version.
  // Vor dem Neuladen: Getipptes im Fach speichern, eine ungespeicherte Reihenfolge erst erfragen.
  if (wartet) return <Banner knopf={<Knopf onClick={() => neuLaden(() => reloadToNewest())}>Neu laden</Knopf>}><span>Eine neue Version von Dudelino ist da.</span></Banner>;
  const next = pendingUpdate(updateCheck.value, APP_VERSION);
  // Solange sie von selbst kommt (update.tsx), ist nichts zu tun.
  if (!next || !noticeWanted(autoState.value, next.version)) return null;
  return (
    <Banner knopf={<>{kannSelbst.value ? <Knopf onClick={() => aktualisieren(next)}>Jetzt aktualisieren</Knopf> : <Knopf onClick={() => linkOeffnen(next.url)}>Ansehen</Knopf>}<Knopf art="flat" circular icon="x-lg" label="Hinweis schließen" onClick={() => dismissUpdate(next.version)} /></>}>
      <span>Dudelino {next.version} ist da.</span>
    </Banner>
  );
}

// ---------- Foto-Modi ----------

/** Für Fotos: die geöffnete Karte so zeigen, als wäre sie anders (nur im Speicher der Seite). */
function tueSo(patch: (c: NonNullable<typeof card.value>) => Partial<NonNullable<typeof card.value>>) {
  const c = card.peek();
  if (c) card.value = { ...c, ...patch(c) };
}
fotoModus('leer', (a) => tueSo((c) => ({ scan: { ...c.scan!, kind: a === 'fremd' ? 'foreign' : 'empty', folders: [] }, catalogOnCard: false, catalog: undefined })));
fotoModus('liste', () => setShelfView('liste'));
/** Eine SD-Karte ohne Systemansagen: Banner über dem Regal. */
fotoModus('ohneansagen', () => tueSo((c) => ({ report: { ...c.report!, issues: [{ id: 'system-missing', severity: 'error', title: 'Die Systemansagen fehlen (Ordner mp3 und advert)', detail: '', fix: { kind: 'install-system-sounds' } }, ...c.report!.issues.filter((i) => !i.id.startsWith('system-'))] } as any })));
fotoModus('suche', async (a) => {
  (document.querySelector('[aria-label="Suchen"]') as HTMLElement | null)?.click();
  await new Promise((r) => setTimeout(r, 100));
  const i = document.querySelector<HTMLInputElement>('input[aria-label="Im Regal suchen"]');
  if (i) { i.value = a || 'Geschichte'; i.dispatchEvent(new Event('input', { bubbles: true })); }
});
/** Wie im Handy-Browser: weder Ordnerzugriff noch Einlesen (mit ohne-karte:handybrowser). */
fotoModus('handybrowser', () => {
  const p = platform.peek();
  if (p) platform.value = { ...p, handheld: true, cardSnapshot: undefined, capabilities: { ...p.capabilities, sd: false } } as any;
});
fotoModus('schreibschutz', (a) => tueSo((c) => (a === 'unlesbar' ? { unreadable: [CATALOG_FILE] } : { info: { ...c.info, readOnly: true } })));
fotoModus('coversuche', async () => {
  // Die echte Suche startet 1,5 s nach dem Start und setzt ihren Stand selbst: erst danach den Stand fürs Foto.
  await new Promise((r) => setTimeout(r, 2500));
  autoCovers.value = { ...autoCovers.value, phase: 'running', done: 3, total: 12 };
});
fotoModus('neueversion', () => (updateCheck.value = { on: true, latest: { version: '0.8.0', url: 'https://example.org/' } }));
/** Es wird geschrieben („schreibt“), bis „schreibt:fertig“: für den Klick-Test des Updates. */
let probeSchreibt: (() => void) | null = null;
fotoModus('schreibt', (a) => { probeSchreibt?.(); probeSchreibt = a === 'fertig' ? null : writeGuard.hold('tracks'); });
/** Der Service Worker hat eine neue Version bereit. */
fotoModus('swneu', () => (newVersionWaiting.value = true));
fotoModus('merken', () => {
  // Die Frage kommt sonst nur einmal nach dem ersten Kopieren.
  transferredToCard.value = true;
});
fotoModus('gemerkt', async (a) => {
  // Erst merken (wie „Ja“ bei der Frage), dann die Karte schließen und die gemerkte Box zeigen.
  // „gemerkt:start“: nur die Startseite ohne Karte mit der gemerkten Box.
  await answerOffer(true);
  const id = card.peek()?.catalog?.id;
  schliesseVonHand();
  closeCard();
  await loadMemories();
  if (id && a !== 'start') await showMemory(id);
});
fotoModus('zugriff', () => (needsPermission.value = true));
fotoModus('laufwerke', async () => {
  const p = platform.peek();
  if (!p) return;
  platform.value = { ...p, capabilities: { ...p.capabilities, sdAutoDetect: true } } as any;
  const info = (x: object) => ({ writable: true, ...x }) as any;
  volumes.value = [
    { id: 'sd', label: 'BOX_SD', root: null as any, access: 'direct', canEject: true, info: info({ removable: true, fsType: 'vfat', totalBytes: 32e9 }) },
    { id: 'usb', label: 'Backup-Platte', root: null as any, access: 'direct', canEject: true, info: info({ removable: true, fsType: 'ntfs', totalBytes: 2e12 }) },
    { id: 'hd', label: 'Daten', root: null as any, access: 'direct', canEject: false, info: info({ removable: false, fsType: 'ext4' }) },
  ] as any;
  needsPermission.value = true;
});

/**
 * Paket-Weg wie in Firefox, ohne Ordnerauswahl: die erfundene Karte einlesen (snapshotFromFiles, wie die Ordnerauswahl
 * des Browsers). „paketweg:aenderung“: dazu eine Änderung, „paketweg:wartet“: das Paket heruntergeladen.
 */
fotoModus('paketweg', async (a) => {
  const wurzel = await (window as any).showDirectoryPicker();
  const items: SnapshotItem[] = [];
  const lies = async (d: any, pfad: string) => {
    for await (const [n, h] of d.entries()) {
      if (h.kind === 'directory') await lies(h, `${pfad}/${n}`);
      else { const f = await h.getFile(); items.push({ path: `${pfad}/${n}`, blob: f, modified: f.lastModified }); }
    }
  };
  await lies(wurzel, 'MIAS_BOX');
  // Die Plattform wie in Firefox: ohne Ordnerzugriff, mit Einlesen.
  delete (window as any).showDirectoryPicker;
  const [{ createWebPlatform }, { createBrowserAudioBackend }] = await Promise.all([import('../../../src/platform/web'), import('../../../src/core/audio/browserBackend')]);
  schliesseVonHand();
  closeCard();
  platform.value = createWebPlatform(createBrowserAudioBackend());
  await takeCardReading(snapshotFromFiles(items));
  for (let i = 0; i < 100 && card.peek()?.status !== 'ready'; i++) await new Promise((r) => setTimeout(r, 100));
  if (!a) return;
  await updateCatalog((c) => { c.name = 'Testbox'; c.folders['01'] && (c.folders['01'].title = 'Konzert im Garten (neu)'); });
  if (a !== 'wartet') return;
  const p = await makePackage('changes');
  startPackageDownload(p.blob, p.manifest);
});
