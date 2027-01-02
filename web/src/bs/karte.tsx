// „Karte einrichten“ (karte.ts der Linux-App KarteScreen): eine Karte nach der anderen. Der Inhalt, wie die Karte
// spielt, und womit sie geschrieben wird: an der Box (Schritte), mit dem NFC-Leser am Computer, per QR-Code fürs Handy,
// per USB an die Box oder per WLAN an eine ESP32-Box. Dazu: viele Karten auf einmal (CardsPage), Karte am
// Leser lesen und löschen (ReadCardActions), freie Karte und Zahlen und Bytes (FreeCardDialog), Liste einfügen
// (PasteListDialog), wie die Karte eines Ordners spielt (FolderModeDialog) und weitere Karten für eine Nummer
// (FolderCardDialog). Die Logik steht in features/cards und core/tonuino.
import { playCue } from '../../../src/ui/sound';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { signal } from '@preact/signals';
import { createPortal } from 'preact/compat';
import { boxScan, card, cardCatalog, catalog, chooseCardMethod, firmwareIsKnown, plat, platform, profile, releaseDecision, settings, updateCatalog, updateSettings, selection, type CardMethod } from '../../../src/app/state';
import type { CardKey } from '../../../src/app/cardkey';
import { grundFuer, useKey } from './kartenwechsel';
import { systemSoundsPending } from '../../../src/app/pending';
import { ADMIN_MODE, cardToQrLine, decodeCard, qrGroups, type CardData } from '../../../src/core/tonuino/card';
import { buildShelf, type CatalogFolder, type FolderCard } from '../../../src/core/tonuino/catalog';
import { folderName, MAX_FOLDER } from '../../../src/core/tonuino/sd';
import { DANCE_PAUSES, describeCard, describeReadCard, foldersInRowAfter, modeByCode, modesFor, modifiersFor, QUIZ_VARIANTS, sleepMaxMinutes, sleepMinutesOf, TNG_SEPTEMBER_2026 } from '../../../src/core/tonuino/modes';
import { adminAccessFor, batchGuide, boxGuide, effectiveAccess, releaseMatters, type AdminAccess, type GuideStart, type TngRelease } from '../../../src/core/tonuino/boxguide';
import { phoneAppSteps, phoneAppStepsHere, readCrashNotice, splitForPhoneApp, unknownNotice } from '../../../src/core/tonuino/androidapp';
import { esp32CardProblem, esp32WriteRequest, normalizeBoxAddress, parseEsp32InfoPage, parseEsp32MainPage, type Esp32Box } from '../../../src/core/tonuino/esp32';
import { RAW_FIELDS, RAW_LABELS, cardBytesText, cardFromBytes, copyNote, emptyCardBytes, folderNumberOf, parseCardHex, rawCardProblems, rawValue, sleepMinutesProblem, storedCard, type FullCard } from '../../../src/core/tonuino/cardedit';
import { parsePastedCards, pastedLabel } from '../../../src/core/tonuino/cardlist';
import {
  addExtraCard, addExtraCards, applyFolderCard, canRemoveExtra, cardItems, cardTypeNote, extraLabel, extras, extraSelection, folderCardData, guideEntries, isFolderExtra, isSelected,
  keepsFolderCard, newCards, partialDuplicateNote, removeExtraCard, sameCard, selectAll, setSelected, trackChoices, trackCounts, trackNumbers, type CardItem,
} from '../../../src/features/cards/items';
import { cardLine, FRONT_MODES, modeName, nextFolder, singleItem, tracksPerCardText } from '../../../src/features/cards/single';
import { folderOfReadCard, loadWritten, withoutCard, writtenRecord } from '../../../src/features/cards/writtenStore';
import { canTakeMode, chapterAdvice, chapterHint, playInOrder, takeMode } from '../../../src/features/cards/chapters';
import { CHAPTERS_TEXT } from '../../../src/core/tonuino/chapters';
import { cardReaders, pickReader, rememberReader } from '../../../src/features/cards/readerPick';
import { newRunMemory, readCardNow, writeCards, type ReaderPort, type RunMemory } from '../../../src/features/cards/readerRun';
import { linesFor, qrSheetPdf } from '../../../src/features/cards/qrsheet';
import { asFormat20, format20, setFormat20 } from '../../../src/features/cards/format20';
import { boxTrouble, soundsNotice } from '../../../src/features/cards/boxcheck';
import { UsbCardWriter, problemText, type UsbStep } from '../../../src/features/cards/usbwrite';
import { knownKeys } from '../../../src/features/workshop/boxbuild';
import { logSession } from '../../../src/features/workshop/logsession';
import { folderSticker } from '../../../src/features/stickers/content';
import { design, logoImage, template } from '../../../src/features/stickers/design';
import { renderPreview } from '../../../src/features/stickers/pipeline';
import { SETTING_TEXTS, TNG_RELEASES } from '../../../src/features/settings/options';
import type { NfcAccess, NfcCardInfo } from '../../../src/platform/types';
import { abilitiesOf } from '../../../src/platform/web/abilities';
import { alleDialogeZu, brauchtKarte, dialog, fehlerText, klein, meldeFehler, meldung, minuten, mittel, nr2, push, schmal, stickerFuer, zeigeHilfe, zeigeWerkzeug, linkOeffnen } from './fenster';
import { fotoModus } from './foto';
import { Callout, CheckRow, ComboRow, Dialog, EntryRow, ExpanderRow, Group, Icon, Knopf, Menu, Page, Row, Spinner, SpinRow, SwitchRow, type MenuItem } from './ui';
import { regalVon } from './regal';
import { karteGemerkt } from './kartenstand';
import './karte.css';
import { BoxVerbinden, anschlussFreigeben } from './leser';
import { behalteOhneKarte, spezialkarteDialog, symbolVon } from './spezialkarten';
import { kopiereText } from './zwischenablage';

const F_DROID = 'https://f-droid.org/packages/de.mw136.tonuino/';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const gross = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** Eine Spezialkarte hat keinen Inhalt: dann sagt describeCard, was sie tut. */
const ohneName = (t: string) => gross(t.replace(/^[^:]+:\s*/, ''));
/** Was die Box mit der Karte macht, mit „Nr.“ statt „Ordner“. */
const beschreibe = (d: CardData, prof = profile.value) => describeCard(d, prof).replace(/Ordner (\d)/g, 'Nr. $1');
/** Dasselbe für eine gelesene Karte: sie kann von einer Box mit anderer Firmware sein. */
const beschreibeGelesen = (d: CardData) => describeReadCard(d, profile.value, firmwareIsKnown.value).replace(/Ordner (\d)/g, 'Nr. $1');
const zeileVon = (d: CardData) => (d.folder === 0 || (d.mode === 11 && d.folder === 0xff) ? ohneName(describeCard(d, profile.value)) : cardLine(d).replace(/^Ordner /, 'Nr. '));
/** Der Name eines Titels aus dem Katalog („001.mp3“ ist Titel 1). */
const katalogTitel = (nr: number, n: number) => catalog.value?.folders[folderName(nr)]?.tracks.find((t) => parseInt(t.file, 10) === n)?.title;
const kopieren = (text: string, gut: string) => kopiereText(text).then(() => meldung(gut), (e) => meldeFehler(`Kopieren ging nicht: ${fehlerText(e)}`));
/**
 * Eine Unterseite (Hilfe, Firmware, SD-Karte prüfen) aus „Karte einrichten“: erst gehen die Dialoge zu, sonst läge die
 * Seite gesperrt hinter dem Dialog, am Handy unsichtbar, und nach „Fertig“ stünde man in ihr.
 */
const ausDialog = (f: () => void) => () => { alleDialogeZu(); f(); };
const hilfe = (thema: string) => ausDialog(() => zeigeHilfe(thema));
/** Gerade geht eine Karte per USB oder WLAN an die Box: so lange schließen Escape und Zurück „Karte einrichten“ und „Viele Karten“ nicht. */
const schreibtGerade = signal(false);
function useSchreibt(an: boolean) {
  useEffect(() => { schreibtGerade.value = an; return () => { schreibtGerade.value = false; }; }, [an]);
}

/** Was auf einer gelesenen Karte steht, in einem Satz. */
export function kartenText(data: Uint8Array): string {
  const d = decodeCard(data);
  if (d.kind === 'empty') return 'Die Karte ist leer.';
  if (d.kind === 'foreign') return 'Keine TonUINO-Karte.';
  if (d.kind === 'bad-version') return `TonUINO-Karte mit unbekannter Version ${d.version}.`;
  const title = d.data.folder ? catalog.value?.folders[folderName(d.data.folder)]?.title : undefined;
  const text = beschreibeGelesen(d.data);
  return (title ? `${text.replace(/\.$/, '')} („${title}“).` : text) + (d.data.version === 1 ? ' Im Kartenformat für TonUINO 2.0.' : '');
}

// ====================================================================== die Wege

interface Weg { id: CardMethod; name: string; geht: boolean; warum?: string }
/** Alle Wege; die im Browser nicht gehen, stehen da, aber ausgegraut mit dem Grund (plat() sagt, was geht). */
function wege(): Weg[] {
  const p = plat(), caps = p.capabilities;
  return [
    { id: 'box', name: 'An der Box', geht: true },
    { id: 'reader', name: 'NFC-Leser am Computer', geht: caps.nfcReader && p.nfc.supported, warum: 'nur Desktop-App' },
    { id: 'qr', name: 'QR-Code fürs Handy', geht: !p.mobile, warum: 'nur am Computer' },
    { id: 'usb', name: 'USB an die Box', geht: caps.serial, warum: 'nur Chrome, Edge, Firefox' },
    { id: 'wifi', name: 'WLAN an die Box (ESP32)', geht: caps.wifiBox, warum: 'nur Desktop-App' },
  ];
}
function WomitZeile({ ws, weg }: { ws: Weg[]; weg: Weg }) {
  return <ComboRow title="Karte einrichten mit" value={weg.id} options={ws.map((w) => ({ value: w.id, label: w.geht ? w.name : `${w.name} (${w.warum})`, disabled: !w.geht }))} onChange={(v) => chooseCardMethod(v)} />;
}
const gewaehlterWeg = (ws: Weg[]) => ws.find((w) => w.id === settings.value.cardMethod && w.geht) ?? ws[0];

/** Wege, deren Hauptknopf unten fest steht: an der Box und mit dem Handy „Karte ist fertig“, der Leser, und USB, solange die Box noch nicht verbunden ist. */
const mitFuss = (w: CardMethod, items: CardItem[]) => ((w === 'box' || w === 'qr') && merkbar(items).length > 0) || w === 'reader' || (w === 'usb' && plat().capabilities.serial && logSession.link.value.kind !== 'connected');

/** Die Ordner dieser Karten, die sich merken lassen: nur mit SD-Karte, und nur die eigene Karte eines Ordners. */
const merkbar = (items: CardItem[]) => (catalog.value ? items.filter((i) => i.folder && !i.unsupported) : []);
/** Diese Nummer hat Titel auf der SD-Karte. */
const hatTitel = (n: number) => !!boxScan.value?.folders.some((f) => f.number === n && f.tracks.length);

/** Speichert zu den Ordnern der SD-Karte, wie ihre Karte spielt; was schon so gilt, bleibt unberührt. */
async function speichereArten(arten: { nr: number; wert: Required<FolderCard> }[], key: CardKey | undefined) {
  const neu = arten.filter(({ nr, wert }) => !keepsFolderCard(catalog.peek()?.folders[folderName(nr)], wert));
  if (!neu.length) return;
  await updateCatalog((c) => {
    const now = Date.now();
    for (const { nr, wert } of neu) {
      const name = folderName(nr);
      const x: CatalogFolder = c.folders[name] ?? (c.folders[name] = { title: `Ordner ${name}`, tracks: [], addedAt: now, updatedAt: now } as CatalogFolder);
      applyFolderCard(x, wert);
      x.updatedAt = now;
    }
  }, { touchFolders: neu.map((a) => a.nr).filter((nr) => !catalog.peek()?.folders[folderName(nr)]), key });
}

/**
 * Diese Karten sind eingerichtet: merken, dass ihr Ordner eine hat, und wie sie spielt. Ordner ohne Titel auf der
 * SD-Karte bekommen keinen Eintrag, und auf eine inzwischen andere SD-Karte kommt nichts.
 */
function kartenFertig(items: CardItem[], key: CardKey | undefined) {
  if (grundFuer(key)) return;
  const eigene = items.filter((i) => i.folder);
  karteGemerkt(...eigene.map((i) => i.folder));
  if (!cardCatalog.peek()) return;
  void speichereArten(eigene.filter((i) => hatTitel(i.folder!)).map((i) => ({ nr: i.folder!, wert: { mode: i.data.mode, special: i.data.special ?? 0, special2: i.data.special2 ?? 0 } })), key)
    .catch((e) => meldeFehler(`Nicht gespeichert, wie die Karte spielt: ${fehlerText(e)}`));
}

/**
 * "Nächste Karte" at the reader and at the box: `nr` says which number comes after the card just written (null: none), `item` makes
 * the card for that number and shows it in the dialog behind.
 */
interface Naechste { nr: (folder: number) => number | null; item: (nr: number) => CardItem }

/** `fuss`: wo der Hauptknopf eines Wegs hinkommt (unten im Dialog, immer sichtbar); sonst unter dem Weg. */
function WegPanel({ weg, items, naechste, fuss }: { weg: CardMethod; items: CardItem[]; naechste?: Naechste; fuss?: HTMLElement | null }) {
  if (weg === 'qr') return <QrWeg items={items} naechste={naechste} fuss={fuss} />;
  if (weg === 'reader') return <LeserWeg items={items} naechste={naechste} fuss={fuss} />;
  if (weg === 'usb') return <UsbWeg items={items} fuss={fuss} />;
  if (weg === 'wifi') return <WlanWeg items={items} />;
  return <BoxWeg items={items} naechste={naechste} fuss={fuss} />;
}

// ====================================================================== wie die Karte spielt

/** Die Standardwerte, wenn man auf eine Art wechselt. */
function vorgabe(mode: number, titel: number, erster = 1): Required<FolderCard> {
  switch (modeByCode(mode)?.params) {
    case 'track': return { mode, special: erster, special2: 0 };
    case 'range': return { mode, special: erster, special2: Math.max(1, titel) };
    case 'quiz': return { mode, special: 4, special2: 1 };
    default: return { mode, special: 0, special2: 0 };
  }
}
const BRAUCHT: Record<string, string> = {
  quiz: 'Braucht die Firmware „5 Tasten mit allen Extras“.',
  memory: 'Braucht die Firmware „5 Tasten mit allen Extras“.',
  teapot: 'Braucht eine selbst gebaute Firmware mit Teekesselchen.',
  bluetooth: 'Nur für Boxen mit Bluetooth-Modul und selbst gebauter Firmware.',
};
const nummern = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
// Each ModeWahl gets its own radio group name: a dialog on top (free number, bytes) must not take the check from the one below.
let spielartNr = 0;

/** „So soll sie spielen“: die vier Arten vorn, „Mehr Arten“ aufklappbar, darunter was die Art noch braucht. */
/** `feld`: als eine Zeile mit Auswahlfeld statt aller Arten untereinander (kleines Fenster). */
function ModeWahl({ wert, onWahl, ordner, titel, titelName, mitTiteln, unten, feld }: { feld?: boolean; wert: Required<FolderCard>; onWahl: (v: Required<FolderCard>) => void; ordner: number; titel: number; titelName?: (n: number) => string | undefined; mitTiteln?: ReadonlySet<number>; unten?: any }) {
  const prof = profile.value;
  const alle = modesFor(prof, { advanced: settings.value.advancedModes || !!modeByCode(wert.mode)?.advanced });
  const vorn = FRONT_MODES.filter((m) => alle.some((x) => x.code === m.mode));
  const andere = alle.filter((m) => !FRONT_MODES.some((x) => x.mode === m.code));
  // Die echten Nummern: fehlt 002 im Ordner, steht 2 nicht zur Wahl, 3 schon.
  const echte = trackNumbers(boxScan.value).get(ordner);
  const max = echte?.size ? Math.max(...echte) : Math.max(1, titel);
  // A card can name a track the folder does not have (free number): the choice still shows it.
  const params = modeByCode(wert.mode)?.params;
  const bis = Math.max(max, params === 'track' ? wert.special : params === 'range' ? Math.max(wert.special, wert.special2) : 0);
  const [radioName] = useState(() => `bs-spielart-${++spielartNr}`);
  const titelNummern = echte?.size ? trackChoices(echte, ...(params === 'track' ? [wert.special] : params === 'range' ? [wert.special, wert.special2] : [])) : nummern(1, bis);
  const setze = (code: number) => { if (code !== wert.mode) onWahl(vorgabe(code, max, echte?.size ? Math.min(...echte) : 1)); };
  const name = (n: number) => { const t = titelName?.(n); return t && t !== `Titel ${n}` ? `${n} · ${t}` : `Titel ${n}`; };
  const art = (code: number, t: string, sub: string) => <CheckRow key={code} radio name={radioName} checked={code === wert.mode} onChange={() => setze(code)} title={t} subtitle={sub} />;
  const info = modeByCode(wert.mode);
  const letzte = mitTiteln ? foldersInRowAfter(ordner, mitTiteln) : Math.min(20, 99 - ordner);
  const ueberraschung = (info?.params === 'folderRange' || info?.params === 'folderRangeTracks') && prof === 'tng' && letzte > 0;
  const besser = chapterAdvice(ordner, wert);
  const extra = [
    // Kapitel einer Geschichte, und die Karte spielt nur eins davon: eine Zeile, ein Knopf für die Art, die passt.
    besser ? <Row key="k" icon="exclamation-triangle" iconTone="warning" title={CHAPTERS_TEXT} suffix={<Knopf onClick={() => onWahl(besser)}>{takeMode(besser.mode)}</Knopf>} /> : null,
    info?.params === 'track' ? <ComboRow key="t" title="Welcher Titel?" value={wert.special} options={titelNummern.map((n) => ({ value: n, label: name(n) }))} onChange={(n) => onWahl({ ...wert, special: n })} /> : null,
    info?.params === 'range' ? <ComboRow key="v" title="Von Titel" value={wert.special} options={titelNummern.map((n) => ({ value: n, label: name(n) }))} onChange={(n) => onWahl({ ...wert, special: n, special2: Math.max(n, wert.special2) })} /> : null,
    info?.params === 'range' ? <ComboRow key="b" title="Bis Titel" value={wert.special2} options={titelNummern.filter((n) => n >= wert.special || n === wert.special2).map((n) => ({ value: n, label: name(n) }))} onChange={(n) => onWahl({ ...wert, special2: n })} /> : null,
    info?.params === 'folderRangeTracks' ? <ComboRow key="p" title="Titel pro Auflegen" value={wert.special + 1} options={nummern(1, 30).map((n) => ({ value: n, label: tracksPerCardText(n, catalog.value?.folders[folderName(ordner)]?.tracks ?? [], titel) }))} onChange={(n) => onWahl({ ...wert, special: n - 1 })} /> : null,
    ueberraschung ? <ComboRow key="u" title="Welche Ordner?" subtitle={wert.special2 ? 'Bei jedem Auflegen zufällig einer, ein angefangener zuerst' : undefined} value={wert.special2} options={[{ value: 0, label: 'Nur dieser' }, ...nummern(1, Math.max(letzte, wert.special2)).map((n) => ({ value: n, label: `Ordner ${nr2(ordner)} bis ${nr2(ordner + n)}` }))]} onChange={(n) => onWahl({ ...wert, special2: n })} /> : null,
    info?.params === 'quiz' ? <ComboRow key="q" title="Art des Quiz" value={Math.max(0, QUIZ_VARIANTS.findIndex((q) => q.special === wert.special && q.special2 === wert.special2))} options={QUIZ_VARIANTS.map((q, i) => ({ value: i, label: q.label }))} onChange={(i) => onWahl({ ...wert, special: QUIZ_VARIANTS[i].special, special2: QUIZ_VARIANTS[i].special2 })} /> : null,
    info?.requires ? <Row key="r" icon="exclamation-triangle" iconTone="warning" title={BRAUCHT[info.requires]} suffix={info.requires === 'quiz' || info.requires === 'memory' ? <Knopf art="flat" onClick={ausDialog(() => zeigeWerkzeug('firmware'))}>Firmware</Knopf> : undefined} /> : null,
  ].filter(Boolean);
  if (feld) {
    const text = (code: number) => FRONT_MODES.find((x) => x.mode === code)?.name ?? modeName(code);
    return (
      <Group>
        <ComboRow title="So soll sie spielen" subtitle={info?.tagline} value={wert.mode} options={[...vorn.map((m) => m.mode), ...andere.map((m) => m.code)].map((c) => ({ value: c, label: text(c) }))} onChange={setze} />
        {extra}{unten}
      </Group>
    );
  }
  return (
    <>
      <Group title="So soll sie spielen">
        {/* The same lines as under „Art“ in the folder. */}
        {vorn.map((m) => art(m.mode, m.name, modeByCode(m.mode)?.tagline ?? m.text))}
        {andere.length ? (
          <ExpanderRow title="Mehr Arten" subtitle={FRONT_MODES.some((x) => x.mode === wert.mode) ? 'Einzelne Titel, ein Teil, Spiele …' : modeName(wert.mode)} offen={!FRONT_MODES.some((x) => x.mode === wert.mode)}>
            {andere.map((m) => art(m.code, modeName(m.code), m.requires ? `${m.tagline} ${BRAUCHT[m.requires]}` : m.tagline))}
          </ExpanderRow>
        ) : null}
      </Group>
      {extra.length || unten ? <Group desc={wert.special2 && ueberraschung ? `Bei jedem Auflegen eine zufällige Nummer, eine angefangene erst zu Ende. Ab TNG ${TNG_SEPTEMBER_2026}.` : undefined}>{extra}{unten}</Group> : null}
    </>
  );
}

/** Warnungen zu einer Karte als Zeilen: passt nicht, braucht eine Firmware, passt nicht zur SD-Karte. */
function Warnungen({ it }: { it: CardItem }) {
  return (
    <>
      {it.unsupported ? <Row icon="exclamation-octagon" iconTone="danger" title={it.unsupported} /> : it.needs ? <Row icon="exclamation-triangle" iconTone="warning" title={it.needs} /> : null}
      {it.problems.map((p) => <Row key={p} icon="exclamation-triangle" iconTone="warning" title={p} />)}
    </>
  );
}

/** Der Sticker der Nummer, klein (renderPreview wie in karte.ts der Linux-App). */
function StickerVorschau({ nr, titel }: { nr: number; titel: string }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let lebt = true, obj: string | undefined;
    renderPreview(folderSticker(nr, titel), { design: design.value, template: template.value, bleedMm: 0, marginMm: 0, logo: logoImage.value, back: 'none' } as any, 4)
      .then(async (c: any) => {
        const u = 'toDataURL' in c ? c.toDataURL() : (obj = URL.createObjectURL(await c.convertToBlob()));
        if (lebt) setUrl(u);
      })
      .catch(() => undefined);
    return () => { lebt = false; if (obj) URL.revokeObjectURL(obj); };
  }, [nr, titel]);
  const eng = schmal.value || klein.value;
  return <span class="d-inline-flex align-items-center justify-content-center" style={{ width: eng ? 96 : 120, height: eng ? 62 : 76 }}>{url ? <img src={url} alt="" style={{ maxWidth: '100%', maxHeight: '100%', borderRadius: 4, boxShadow: '0 0 0 1px var(--bs-border-color)' }} /> : null}</span>;
}

// ====================================================================== an der Box

/**
 * „An der Box“ und mit dem Handy sieht das Programm die Karte nicht: der Knopf unten merkt sie („Ohne Karte“ auf
 * „Meine Box“). Danach geht es weiter: Sticker drucken oder die nächste Karte (wie wennFertig() der Linux-App).
 */
function BoxFertig({ items, naechste }: { items: CardItem[]; naechste?: Naechste }) {
  const [fertig, setFertig] = useState(false);
  const kasten = useRef<HTMLSpanElement>(null);
  useEffect(() => { if (fertig) kasten.current?.querySelector<HTMLElement>('.btn-primary')?.focus(); }, [fertig]);
  const key = useKey();
  const text = items.length === 1 ? 'Karte ist fertig' : 'Alle Karten sind fertig';
  if (!fertig) return <Knopf art="suggested" pill onClick={() => { kartenFertig(merkbar(items), key); setFertig(true); }}>{text}</Knopf>;
  const sticker = merkbar(items).map((i) => i.folder!).filter(hatTitel);
  const n = items.length === 1 && naechste ? naechste.nr(items[0].data.folder) : null;
  return (
    <span ref={kasten} class="d-flex flex-wrap align-items-center justify-content-center gap-3">
      <span class="d-inline-flex align-items-center gap-2" role="status"><Icon name="check-lg" class="text-success-adw" />{text}</span>
      {sticker.length ? <Knopf art={n ? 'default' : 'suggested'} pill onClick={ausDialog(() => stickerFuer(sticker))}>Sticker drucken</Knopf> : null}
      {n && naechste ? <Knopf art="suggested" pill onClick={() => naechste.item(n)}>Nächste Karte: Nr. {nr2(n)}</Knopf> : null}
    </span>
  );
}

function BoxWeg({ items, naechste, fuss }: { items: CardItem[]; naechste?: Naechste; fuss?: HTMLElement | null }) {
  const prof = profile.value;
  const [start, setStart] = useState<GuideStart>('blank');
  const [index, setIndex] = useState(0);
  const access = effectiveAccess(settings.value.adminAccess, prof);
  const counts = useMemo(() => trackCounts(boxScan.value), [boxScan.value]);
  const entries = guideEntries(items);
  const entry = entries[Math.min(index, entries.length - 1)];
  if (!entry) return null;
  const item = items[entry.first], last = items[entry.last], run = entry.last > entry.first;
  const modifier = item.data.folder === 0 && item.data.mode !== ADMIN_MODE;
  const adminMenue = run || start === 'reuse' || modifier;
  const trackCount = (n: number) => counts.get(n);
  const { release, detected } = releaseDecision.value;
  void logSession.revision.value;
  const buttons = knownKeys(logSession.source.kind === 'live' ? logSession.book.info : undefined);
  const result = run ? batchGuide(item.data.folder, item.data.special, last.data.special, prof, { access, trackCount, buttons }) : boxGuide(item.data, prof, { start, access, trackCount, release, buttons });
  // Hat die Box ihre Version schon gemeldet, wird nicht danach gefragt.
  const fragVersion = !detected && prof === 'tng' && items.some((i) => releaseMatters(i.data));
  const titelNr = catalog.value?.folders[folderName(item.data.folder)]?.title || `Nr. ${nr2(item.data.folder)}`;
  const ton = soundsNotice(card.value && ({ ...card.value, soundsPending: systemSoundsPending.value } as any));
  const zugang: Record<AdminAccess, string> = { buttons: 'Tasten', card: 'Admin-Karte', pin: 'PIN', calc: 'Rechenaufgabe' };
  let n = 0;
  return (
    <>
      <Group title="Jetzt an der Box"
        suffix={entries.length > 1 ? (
          <span class="d-flex align-items-center gap-1">
            <Knopf art="flat" icon="chevron-left" label="Vorherige Karte" disabled={index === 0} onClick={() => setIndex(index - 1)} />
            <span class="numeric dim-label">{index + 1}/{entries.length}</span>
            <Knopf art="flat" icon="chevron-right" label="Nächste Karte" disabled={index >= entries.length - 1} onClick={() => setIndex(index + 1)} />
          </span>
        ) : undefined}
        ohneListe>
        {entries.length > 1 || result.ok && (!run && !modifier || adminMenue) || fragVersion ? (
          <div class="list-group boxed mb-3">
            {entries.length > 1 ? <Row icon={item.folder === undefined && item.data.folder === 0 ? symbolVon(item.data) : 'credit-card-2-front'} title={run ? `Eine Karte pro Titel: ${titelNr}` : item.title} subtitle={run ? `Titel ${item.data.special} bis ${last.data.special}, ${entry.last - entry.first + 1} Karten in einem Durchgang` : item.summary} /> : null}
            {result.ok && !run && !modifier ? <ComboRow title="Die Karte ist" value={start} options={[{ value: 'blank', label: 'neu und leer' }, { value: 'reuse', label: 'schon benutzt' }]} onChange={setStart} /> : null}
            {result.ok && adminMenue ? <ComboRow title="Admin-Menü öffnen mit" value={access} options={adminAccessFor(prof).map((a) => ({ value: a, label: zugang[a] }))} onChange={(v) => updateSettings({ adminAccess: v })} /> : null}
            {fragVersion ? <ComboRow title={SETTING_TEXTS.tngRelease.label} value={release} options={TNG_RELEASES.map((r) => ({ value: r.value, label: r.label }))} onChange={(v: TngRelease) => updateSettings({ tngRelease: v })} /> : null}
          </div>
        ) : null}
        <div class="list-group boxed">
          {ton?.kind === 'pending' ? <Row icon="volume-mute" iconTone="warning" title={ton.text} /> : null}
          {ton?.kind === 'warning' ? <Row icon="volume-mute" iconTone="warning" title={ton.warning.text} chevron onClick={ausDialog(() => zeigeWerkzeug('pruefen'))} /> : null}
          {result.ok ? result.guide.steps.map((st, i) => (
            <Row key={i} prefix={<span class="title-3 text-accent numeric" style={{ width: '1.5em', textAlign: 'center' }}>{st.optional ? '?' : ++n}</span>}
              title={st.optional ? <><span class="caption-heading dim-label d-block">Nur falls die Box fragt</span>{st.text}</> : st.text}
              subtitle={st.hear ? `Die Box sagt: ${st.hear}` : undefined}
              suffix={st.optional && prof === 'tng' ? <Menu label="Fragt die Box das?" icon="question-circle" items={[{ label: 'Box fragt das', onClick: () => updateSettings({ tngRelease: 'newer' }) }, { label: 'Box fragt das nicht', onClick: () => updateSettings({ tngRelease: 'older' }) }]} /> : undefined} />
          )) : <Row icon="exclamation-triangle" iconTone="warning" title={result.reason} />}
          {result.ok ? result.guide.notes.map((t) => <Row key={t} icon="info-circle" title={t} titleClass="dim-label" />) : null}
        </div>
      </Group>
      {result.ok ? (
        <Group>
          <ExpanderRow icon="question-circle" title="Klappt es nicht?">
            <Row title="Verdrückt?" subtitle={prof === 'classic21' ? 'Zurück-Taste: eine Zahl zurück. Neu anfangen: im Menü Play/Pause lang drücken. Abbrechen, während die Box auf die Karte wartet: Vor oder Zurück kurz drücken.' : 'Zurück-Taste: eine Zahl zurück. Abbrechen: Play/Pause lang drücken.'} />
            {boxTrouble(prof).map((c) => <Row key={c.title} title={c.title} subtitle={c.text} chevron onClick={hilfe(c.link.href.replace(/^#\/hilfe\/?/, ''))} />)}
          </ExpanderRow>
        </Group>
      ) : null}
      {result.ok && fuss && merkbar(items).length ? createPortal(<BoxFertig key={items.map((i) => i.key).join('|')} items={items} naechste={naechste} />, fuss) : null}
    </>
  );
}

// ====================================================================== QR-Code fürs Handy

/** Am Android-Handy selbst: den eigenen Bildschirm kann es nicht scannen, die Liste kommt über die Zwischenablage. */
const amHandy = () => abilitiesOf(plat()).device === 'android';

function QrBild({ text, titel }: { text: string; titel: string }) {
  const [svg, setSvg] = useState<string | null>('');
  useEffect(() => {
    let lebt = true;
    import('qrcode').then((Q) => Q.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: 'M' })).then((s) => lebt && setSvg(s), () => lebt && setSvg(null));
    return () => { lebt = false; };
  }, [text]);
  if (svg === null) return <Callout tone="warning">Zu viel Text für einen QR-Code.</Callout>;
  return <img src={svg ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : undefined} alt={titel} width={220} height={220} style={{ background: '#fff', borderRadius: 8, display: 'block' }} />;
}

function QrWeg({ items, naechste, fuss }: { items: CardItem[]; naechste?: Naechste; fuss?: HTMLElement | null }) {
  const hier = amHandy();
  const [proCode, setProCode] = useState(4);
  const { readCrash, unknown } = splitForPhoneApp(items, (i) => i.data);
  const gruppen = qrGroups(items, (i) => cardToQrLine(i.data, i.title), proCode >= 99 ? Infinity : proCode);
  const pdf = async () => {
    try {
      const blob = await qrSheetPdf(gruppen, { boxName: catalog.value?.name, date: new Date() });
      if (await plat().files.save('TonUINO-Karten-QR.pdf', blob)) meldung('Gespeichert.');
    } catch (e) { meldeFehler(`PDF nicht erstellt: ${fehlerText(e)}`); }
  };
  const liste = () => kopieren(linesFor(items).join('\n'), 'Liste kopiert.');
  const schritt = (n: number, title: string, suffix?: any) => <Row key={n} prefix={<span class="title-3 text-accent numeric" style={{ width: '1.5em', textAlign: 'center' }}>{n}</span>} title={title} suffix={suffix} />;
  const proCodeZeile = items.length > 1 ? <ComboRow title="Karten pro Code" value={proCode} options={[1, 4, 8, 99].map((n) => ({ value: n, label: n === 99 ? 'alle' : String(n) }))} onChange={setProCode} /> : null;
  const codes = (
    <div class="d-flex flex-wrap gap-4 justify-content-center mb-3">
      {gruppen.map((g, i) => (
        <figure key={`${proCode}-${i}`} class="m-0 d-flex flex-column align-items-center gap-2" style={{ maxWidth: 240 }}>
          <QrBild text={linesFor(g).join('\n')} titel={`QR-Code mit ${g.length === 1 ? 'einer Karte' : `${g.length} Karten`}`} />
          {gruppen.length > 1 || items.length > 1 ? <figcaption class="caption dim-label text-center">{gruppen.length > 1 ? <b class="d-block">Code {i + 1} von {gruppen.length}</b> : null}{g.map((x) => x.title).join(' · ')}</figcaption> : null}
        </figure>
      ))}
    </div>
  );
  return (
    <>
      <Group title="Mit dem Handy einrichten" desc="Android-Handy mit NFC und der App „TonUINO NFC Tools“.">
        {readCrash.length ? <Row icon="exclamation-triangle" iconTone="warning" title={readCrashNotice(readCrash.map((i) => i.title))} /> : null}
        {unknown.length ? <Row icon="info-circle" title={unknownNotice(unknown.map((i) => i.title))} /> : null}
        {hier ? <>{schritt(1, items.length > 1 ? 'Alle Karten als Liste' : 'Karte als Liste', <Knopf art="suggested" onClick={liste}>Liste kopieren</Knopf>)}{phoneAppStepsHere().map((st, i) => schritt(i + 2, st))}</>
          : phoneAppSteps(gruppen.length > 1).map((st, i) => schritt(i + 1, st))}
        {hier ? null : proCodeZeile}
        <Row icon="android2" title="App bei F-Droid" extern onClick={() => linkOeffnen(F_DROID)} />
      </Group>
      {hier ? <Group><ExpanderRow icon="qr-code" title="Mit einem anderen Handy scannen">{proCodeZeile}<div class="list-group-item pt-3">{codes}</div></ExpanderRow></Group> : codes}
      <div class="d-flex flex-wrap gap-2 justify-content-center">
        {hier ? null : <Knopf pill icon="copy" onClick={liste}>Liste kopieren</Knopf>}
        <Knopf pill icon="file-earmark-pdf" onClick={pdf}>Als PDF speichern</Knopf>
      </div>
      {fuss && merkbar(items).length ? createPortal(<BoxFertig key={items.map((i) => i.key).join('|')} items={items} naechste={naechste} />, fuss) : null}
    </>
  );
}

// ====================================================================== NFC-Leser am Computer

interface Hinweis { text: string; command?: string }
const hinweiseVon = (e: any): Hinweis[] => (Array.isArray(e?.hints) ? e.hints : []);

function HinweisZeilen({ hints }: { hints: Hinweis[] }) {
  return <>{hints.map((h, i) => <Row key={i} icon="lightbulb" title={h.text} subtitle={h.command ? <code>{h.command}</code> : undefined} suffix={h.command ? <Knopf art="flat" icon="copy" label="Befehl kopieren" onClick={() => kopieren(h.command!, 'Befehl kopiert.')} /> : undefined} />)}</>;
}

/** Wie das Blatt beim Schreiben gerade steht. */
type Blatt =
  | { kind: 'hold' | 'writing'; index: number }
  | { kind: 'clash'; index: number; uid: string }
  | { kind: 'occupied'; index: number; uid: string; now: string }
  | { kind: 'written'; index: number; checked: boolean | null; typ?: string }
  | { kind: 'done' }
  | { kind: 'error'; index: number; message: string; hints: Hinweis[] };

/** Der Leser für writeCards. */
const leserPort = (nfc: NfcAccess, r: string, typ?: (t: string) => void): ReaderPort => ({
  waitForCard: async (signal) => { while (!signal.aborted) { const c = await nfc.waitForCard(r, 1500); if (c) return c; } return null; },
  waitForRemoval: async (uid, signal) => { while (!signal.aborted) { const c = await nfc.waitForCard(r, 250); if (!c || c.uid !== uid) return true; await sleep(350); } return false; },
  read: async () => { const x = await nfc.read(r); typ?.(x.type); return x; },
  write: (data, uid) => nfc.write(r, data, uid),
});

/** Das Blatt beim Schreiben: auflegen, schreiben, fertig (oder belegt, schon beschrieben, Fehler). */
function SchreibBlatt({ start, leser, memory, naechste, zu, onRev }: { start: CardItem[]; leser: string; memory: RunMemory; naechste?: Naechste; zu: () => void; onRev: () => void }) {
  const nfc = plat().nfc;
  const karte = useKey();
  const [items, setItems] = useState(start);
  const [b, setB] = useState<Blatt>({ kind: 'hold', index: 0 });
  const strg = useRef<AbortController | null>(null);
  const mehrere = items.length > 1;
  const los = async (liste: CardItem[], ab: number, ueber?: string) => {
    strg.current?.abort();
    const c = new AbortController();
    strg.current = c;
    let pruef: boolean | null = null;
    let typ: string | undefined;
    setB({ kind: 'hold', index: ab });
    try {
      const end = await writeCards(liste, ab, leserPort(nfc, leser, (t) => { typ = t; }), memory, {
        waiting: (i) => setB({ kind: 'hold', index: i }),
        clash: (uid) => setB((x) => ({ kind: 'clash', index: 'index' in x ? x.index : 0, uid })),
        occupied: (uid, raw) => setB((x) => ({ kind: 'occupied', index: 'index' in x ? x.index : 0, uid, now: kartenText(raw) })),
        writing: () => setB((x) => ({ kind: 'writing', index: 'index' in x ? x.index : 0 })),
        verified: (_k, ok, back) => void (pruef = back ? ok : null),
        written: (key) => { if (pruef !== false) kartenFertig(liste.filter((i) => i.key === key), karte); setB({ kind: 'written', index: liste.findIndex((i) => i.key === key), checked: pruef, typ }); pruef = null; onRev(); void playCue('cardWritten'); },
        remove: () => {},
      }, c.signal, ueber);
      if (c.signal.aborted) return;
      if (end.kind === 'failed') setB({ kind: 'error', index: Math.max(0, liste.findIndex((i) => i.key === end.key)), message: fehlerText(end.error), hints: hinweiseVon(end.error) });
      else if (end.kind === 'done' && liste.length > 1) setB({ kind: 'done' });
    } catch (e) {
      if (!c.signal.aborted) setB((x) => ({ kind: 'error', index: 'index' in x ? x.index : 0, message: fehlerText(e), hints: hinweiseVon(e) }));
    }
  };
  useEffect(() => { void los(items, 0); return () => strg.current?.abort(); }, []);
  const ende = () => { strg.current?.abort(); zu(); };
  const it = 'index' in b ? items[b.index] : undefined;
  // A folder without a name is already called "Nr. 10": then the line says the number once.
  const was = it ? (it.title === `Nr. ${nr2(it.data.folder)}` ? zeileVon(it.data) : `${it.title} · ${zeileVon(it.data)}`) : '';
  const zahl = mehrere && it ? `Karte ${b.kind === 'written' ? b.index + 1 : ('index' in b ? b.index : 0) + 1} von ${items.length}` : null;
  const nochmal = (ueber?: string) => {
    // Ein Eintrag, der schon geschrieben ist, bekommt eine neue Nummer: so geht dieselbe Karte noch einmal.
    const liste = items.map((x, i) => (i === ('index' in b ? b.index : 0) && memory.done.has(x.key) ? { ...x, key: `${x.key}+${Date.now()}` } : x));
    setItems(liste);
    void los(liste, 'index' in b ? b.index : 0, ueber);
  };
  let symbol: string | null = null, ton = '', titel = '', text = '';
  let knoepfe: [string, () => void, boolean?][] = [];
  switch (b.kind) {
    case 'hold': titel = 'Karte auf den Leser legen'; text = was; knoepfe = [['Abbrechen', ende]]; break;
    case 'writing': titel = 'Karte wird eingerichtet …'; text = `${was}. Karte liegen lassen.`; break;
    case 'clash': symbol = 'info-circle'; ton = 'dim-label'; titel = 'Diese Karte ist eben schon eingerichtet worden.'; text = `Andere Karte auflegen für ${was}.`; knoepfe = [['Trotzdem überschreiben', () => nochmal(b.uid)], ['Abbrechen', ende]]; break;
    case 'occupied': symbol = 'exclamation-triangle'; ton = 'text-warning-adw'; titel = 'Auf der Karte steht schon etwas.'; text = `Jetzt: ${b.now}\nNeu: ${it ? zeileVon(it.data) : ''}`; knoepfe = [['Überschreiben', () => nochmal(b.uid), true], ['Abbrechen', ende]]; break;
    case 'written': {
      const typHinweis = cardTypeNote(b.typ, profile.value), achtung = b.checked === false || !!typHinweis;
      symbol = achtung ? 'exclamation-triangle' : 'check-circle'; ton = achtung ? 'text-warning-adw' : 'text-success-adw';
      titel = mehrere ? `Fertig: ${it?.title}` : 'Fertig.';
      text = `Auf der Karte steht jetzt:\n${it ? zeileVon(it.data) : ''}\n\n${b.checked === true ? 'Nachgelesen: stimmt.' : b.checked === false ? 'Beim Nachlesen stand etwas anderes darauf.' : 'Nicht nachgelesen, die Karte war schon weg.'}${typHinweis ? `\n\n${typHinweis}` : ''}${mehrere && b.index < items.length - 1 ? '\n\nKarte wegnehmen, dann kommt die nächste.' : ''}`;
      // Counted from the card just written, not from the number the dialog had when the sheet opened.
      const nx = !mehrere && naechste && it && b.checked !== false ? naechste.nr(it.data.folder) : null;
      if (b.checked === false) knoepfe.push(['Noch einmal schreiben', () => nochmal(), true]);
      else if (nx && naechste) knoepfe.push([`Nächste Karte: Nr. ${nr2(nx)}`, () => { const n = naechste.item(nx); setItems([n]); void los([n], 0); }, true]);
      knoepfe.push([mehrere ? 'Anhalten' : 'Fertig', ende]);
      break;
    }
    case 'done': symbol = 'check-circle'; ton = 'text-success-adw'; titel = items.every((i) => memory.done.has(i.key)) ? 'Alle Karten sind eingerichtet.' : `${items.filter((i) => memory.done.has(i.key)).length} von ${items.length} Karten sind eingerichtet.`; knoepfe = [['Fertig', ende, true]]; break;
    case 'error': symbol = 'x-circle'; ton = 'text-danger-adw'; titel = 'Karte nicht eingerichtet.'; text = b.message; knoepfe = [['Noch einmal versuchen', () => void los(items, b.index), true], ['Abbrechen', ende]]; break;
  }
  return (
    <Dialog titel="Karte einrichten" zu={ende} groesse="sm"><div class="bs-karte">
      <div class="d-flex flex-column align-items-center text-center gap-2 py-2" aria-live="polite">
        {zahl ? <span class="caption-heading dim-label">{zahl}</span> : null}
        {symbol ? <Icon name={symbol} class={`blatt-symbol ${ton}`} /> : <Spinner gross />}
        <h2 class="title-2 mb-0">{titel}</h2>
        {text ? <p class="text-pre mb-0">{text}</p> : null}
        {b.kind === 'error' && b.hints.length ? <div class="list-group boxed w-100 text-start"><HinweisZeilen hints={b.hints} /></div> : null}
        {knoepfe.length ? <div class="d-grid gap-2 w-100 mt-3">{knoepfe.map(([l, f, h]) => <Knopf key={l} pill art={h ? 'suggested' : 'default'} onClick={f}>{l}</Knopf>)}</div> : null}
      </div>
    </div></Dialog>
  );
}

function LeserWeg({ items, naechste, fuss }: { items: CardItem[]; naechste?: Naechste; fuss?: HTMLElement | null }) {
  const nfc = plat().nfc;
  const [leser, setLeser] = useState<string | null | undefined>(undefined);
  const [alle, setAlle] = useState<string[]>([]);
  const [fehler, setFehler] = useState<{ text: string; hints: Hinweis[] } | null>(null);
  const [auf, setAuf] = useState<string | null>(null);
  const [, setRev] = useState(0);
  const schreibt = useRef(false);
  const memory = useRef(newRunMemory());
  const suchen = async () => {
    setFehler(null); setLeser(undefined);
    try {
      const l = await nfc.listReaders();
      setAlle(l);
      setLeser(pickReader(l));
      if (!l.length) setFehler({ text: 'NFC-Leser nicht gefunden.', hints: [] });
    } catch (e) { setLeser(null); setFehler({ text: fehlerText(e), hints: hinweiseVon(e) }); }
  };
  useEffect(() => { void suchen(); }, []);
  // Kein Leser da: alle paar Sekunden nachsehen, ein eben eingesteckter erscheint von selbst.
  useEffect(() => {
    if (leser !== null) return;
    const uhr = setInterval(() => void nfc.listReaders().then((l) => { if (l.length) { setFehler(null); setAlle(l); setLeser(pickReader(l)); } }).catch(() => undefined), 3000);
    return () => clearInterval(uhr);
  }, [leser]);
  // Solange nichts geschrieben wird: liegt eine Karte auf dem Leser, und was steht drauf?
  useEffect(() => {
    if (!leser) return;
    let an = true;
    // Eine gelesene Karte zählt für „Ohne Karte“, sobald sie wieder vom Leser ist: wird sie vorher beschrieben oder
    // gelöscht, gilt das Neue.
    let gelesen = 0;
    const merke = () => { if (gelesen) karteGemerkt(gelesen); gelesen = 0; };
    (async () => {
      let gezeigt: string | null = null;
      while (an) {
        if (schreibt.current) { gelesen = 0; gezeigt = null; await sleep(500); continue; }
        let c: NfcCardInfo | null = null;
        try { c = await nfc.waitForCard(leser, 1500); } catch {
          c = null;
          // Den Leser abgezogen? Dann nicht weiter „Keine Karte auf dem Leser“ sagen.
          const l = await nfc.listReaders().catch(() => [] as string[]);
          if (an && !l.includes(leser)) { setAuf(null); void suchen(); break; }
          await sleep(1000);
        }
        if (!an) break;
        if (!c) { merke(); if (gezeigt !== null) { gezeigt = null; setAuf(null); } continue; }
        if (c.uid !== gezeigt) {
          merke();
          try { const r = await nfc.read(leser); if (an && !schreibt.current) { setAuf(kartenText(r.data)); gelesen = folderOfReadCard(r.data, (n) => trackCounts(boxScan.peek()).get(n)) ?? 0; } } catch (e) { if ((e as { code?: string })?.code === 'no-card') { await sleep(400); continue; } if (an) setAuf(fehlerText(e)); }
          gezeigt = c.uid;
        }
        await sleep(400);
      }
      if (!schreibt.current) merke();
    })();
    return () => { an = false; };
  }, [leser]);
  const passt = items.filter((i) => !i.unsupported);
  const schreiben = () => {
    if (!leser) return;
    schreibt.current = true;
    // Eine einzelne Karte, die schon geschrieben ist, darf noch einmal: neue Nummer für den Lauf.
    const liste = passt.length === 1 && memory.current.done.has(passt[0].key) ? [{ ...passt[0], key: `${passt[0].key}+${Date.now()}` }] : passt;
    void dialog((zu) => <SchreibBlatt start={liste} leser={leser} memory={memory.current} naechste={naechste} zu={zu} onRev={() => setRev((n) => n + 1)} />).then(() => { schreibt.current = false; setAuf(null); });
  };
  const fertig = items.filter((i) => memory.current.done.has(i.key)).length;
  // A card wiped under "Karte löschen" is empty again: this run no longer counts it as written.
  const geloescht = (uid: string) => {
    const m = memory.current, key = m.writtenTo.get(uid);
    m.writtenTo.delete(uid); m.begun?.delete(uid);
    if (key !== undefined) m.done.delete(key);
    setRev((n) => n + 1);
  };
  const status = leser === undefined ? 'NFC-Leser wird gesucht …' : !leser ? (fehler?.text ?? 'NFC-Leser nicht gefunden.') : auf ? `Auf dem Leser liegt eine Karte. ${auf}` : 'Keine Karte auf dem Leser.';
  const menue: MenuItem[] = [
    { label: 'Karte lesen …', icon: 'upc-scan', disabled: !leser, onClick: () => leser && kartePruefen(leser, schreibt) },
    { label: 'Karte löschen …', icon: 'eraser', danger: true, disabled: !leser, onClick: () => leser && karteLoeschen(leser, schreibt, geloescht) },
  ];
  return (
    <>
      <Group title="Mit dem NFC-Leser einrichten" suffix={<Menu label="Mehr zum NFC-Leser" items={menue} />}>
        <Row icon={leser ? 'credit-card-2-front' : leser === null ? 'exclamation-triangle' : undefined} iconTone={leser === null ? 'warning' : undefined} prefix={leser === undefined ? <Spinner /> : undefined} title={<span aria-live="polite">{status}</span>} suffix={leser === null ? <Knopf art="flat" onClick={hilfe('kartenleser')}>Hilfe</Knopf> : undefined} />
        {leser && cardReaders(alle).length > 1 ? <ComboRow title="Leser" value={leser} options={cardReaders(alle).map((x) => ({ value: x, label: x }))} onChange={(x) => { rememberReader(x); setAuf(null); setLeser(x); }} /> : null}
        {leser === null ? <Row title="Geht auch ohne Leser" suffix={<Knopf onClick={() => chooseCardMethod('box')}>An der Box</Knopf>} /> : null}
        {fehler ? <HinweisZeilen hints={fehler.hints} /> : null}
        {items.length > 1 ? items.map((i) => <Row key={i.key} icon={memory.current.done.has(i.key) ? 'check-circle' : 'circle'} iconTone={memory.current.done.has(i.key) ? 'success' : undefined} title={i.title} subtitle={i.summary} />) : null}
      </Group>
      {fuss ? createPortal(<>{leser ? <Knopf art="suggested" pill disabled={!passt.length} onClick={schreiben}>{items.length === 1 ? 'Karte einrichten' : fertig ? 'Weiter einrichten' : `${passt.length} Karten einrichten`}</Knopf> : null}
        {leser === null ? <Knopf pill icon="arrow-clockwise" onClick={() => void suchen()}>Noch einmal suchen</Knopf> : null}</>, fuss) : <div class="d-flex flex-wrap gap-2 justify-content-center">{leser ? <Knopf art="suggested" pill disabled={!passt.length} onClick={schreiben}>{items.length === 1 ? 'Karte einrichten' : fertig ? 'Weiter einrichten' : `${passt.length} Karten einrichten`}</Knopf> : null}
        {leser === null ? <Knopf pill icon="arrow-clockwise" onClick={() => void suchen()}>Noch einmal suchen</Knopf> : null}</div>}
    </>
  );
}

/** „Karte lesen“: was auf der Karte steht, dazu Nachmachen, Ändern, Zahlen und Bytes. */
function kartePruefen(leser: string, schreibt: { current: boolean }) {
  schreibt.current = true;
  void dialog((zu) => <PruefDialog leser={leser} zu={zu} />).then(() => (schreibt.current = false));
}
/** Werkstatt: eine Karte am NFC-Leser lesen, nachmachen, ändern oder löschen, ohne einen Ordner einzurichten. */
export async function karteAmLeser() {
  let l: string[];
  try { l = await plat().nfc.listReaders(); } catch (e) { meldeFehler(fehlerText(e), { label: 'Hilfe', tun: hilfe('kartenleser') }); return; }
  const leser = pickReader(l);
  if (!leser) { meldeFehler('NFC-Leser nicht gefunden.', { label: 'Hilfe', tun: hilfe('kartenleser') }); return; }
  const schreibt = { current: false };
  void dialog((zu) => <PruefDialog leser={leser} zu={zu} loeschen={() => { zu(); karteLoeschen(leser, schreibt); }} />);
}
function PruefDialog({ leser, zu, loeschen }: { leser: string; zu: () => void; loeschen?: () => void }) {
  const nfc = plat().nfc;
  const [z, setZ] = useState<{ busy: boolean; data?: Uint8Array; uid?: string; fehler?: string }>({ busy: true });
  const lesen = async () => {
    setZ({ busy: true });
    try {
      const r = await readCardNow(nfc, leser);
      setZ(r ? { busy: false, data: r.data, uid: r.uid } : { busy: false, fehler: 'Keine Karte erkannt.' });
    } catch (e) { setZ({ busy: false, fehler: fehlerText(e) }); }
  };
  useEffect(() => { void lesen(); }, []);
  const k = z.data ? cardFromBytes(z.data) : undefined;
  const bekannt = k && (k.version === 1 || k.version === 2);
  return (
    <Dialog titel="Karte lesen" zu={zu} footer={<><Knopf onClick={() => void lesen()} disabled={z.busy}>Noch einmal lesen</Knopf><Knopf art="suggested" onClick={zu}>Fertig</Knopf></>}><div class="bs-karte">
      <div class="list-group boxed mb-3">
        {z.busy ? <Row prefix={<Spinner />} title="Karte wird gelesen …" /> : null}
        {z.fehler ? <Row icon="exclamation-triangle" iconTone="warning" title={z.fehler} /> : null}
        {z.data ? <Row icon="credit-card-2-front" title={kartenText(z.data)} subtitle={`Kennung der Karte ${z.uid}`} /> : null}
        {z.data && k ? (
          <>
            {bekannt ? <Row title="Nachmachen" subtitle="Gleiche Karte in die Liste" chevron onClick={async () => { await schreibeListe(k, copyNote(z.data!, firmwareIsKnown.value)); zu(); }} /> : null}
            <Row title="Ändern …" chevron onClick={() => { zu(); void freieKarte(false, k); }} />
            {loeschen ? <Row title="Löschen …" chevron onClick={loeschen} /> : null}
          </>
        ) : null}
        {z.data ? (
          <ExpanderRow title="Zahlen und Bytes">
            {k ? <Row title={<span class="font-monospace small">{RAW_FIELDS.map((f) => `${RAW_LABELS[f]} ${k[f]}`).join(' · ')}</span>} /> : null}
            <Row title={<span class="font-monospace small text-break">{[...z.data].map((x) => x.toString(16).padStart(2, '0')).join(' ')}</span>} />
          </ExpanderRow>
        ) : null}
      </div>
    </div></Dialog>
  );
}

/** „Karte löschen“: erst lesen und zeigen, dann sechzehn Nullen. */
function karteLoeschen(leser: string, schreibt: { current: boolean }, geloescht?: (uid: string) => void) {
  schreibt.current = true;
  void dialog((zu) => <LoeschDialog leser={leser} zu={zu} geloescht={geloescht} />).then(() => (schreibt.current = false));
}
function LoeschDialog({ leser, zu, geloescht }: { leser: string; zu: () => void; geloescht?: (uid: string) => void }) {
  const nfc = plat().nfc;
  type Z = { step: 'reading' } | { step: 'seen' | 'deleting'; uid: string; data: Uint8Array } | { step: 'done' } | { step: 'error'; message: string };
  const [z, setZ] = useState<Z>({ step: 'reading' });
  const lesen = async () => {
    setZ({ step: 'reading' });
    try { const r = await readCardNow(nfc, leser); setZ(r ? { step: 'seen', uid: r.uid, data: r.data } : { step: 'error', message: 'Keine Karte erkannt.' }); }
    catch (e) { setZ({ step: 'error', message: fehlerText(e) }); }
  };
  useEffect(() => { void lesen(); }, []);
  const loeschen = async () => {
    if (z.step !== 'seen') return;
    setZ({ ...z, step: 'deleting' });
    try {
      const jetzt = await nfc.read(leser);
      if (jetzt.uid !== z.uid) { setZ({ step: 'seen', uid: jetzt.uid, data: jetzt.data }); return; }
      await nfc.write(leser, emptyCardBytes(), jetzt.uid);
      geloescht?.(jetzt.uid);
      setZ({ step: 'done' });
    } catch (e) { setZ({ step: 'error', message: fehlerText(e) }); }
  };
  const gesehen = z.step === 'seen' || z.step === 'deleting' ? z : undefined;
  const leer = gesehen ? decodeCard(gesehen.data).kind === 'empty' : false;
  const fremd = gesehen ? decodeCard(gesehen.data).kind === 'foreign' : false;
  return (
    <Dialog titel="Karte löschen" zu={zu} fest={z.step === 'deleting'}
      footer={z.step === 'done' ? <Knopf art="suggested" onClick={zu}>Fertig</Knopf> : (
        <>
          <Knopf onClick={zu} disabled={z.step === 'deleting'}>Abbrechen</Knopf>
          {z.step === 'error' ? <Knopf onClick={() => void lesen()}>Noch einmal lesen</Knopf> : null}
          {gesehen && !leer ? <Knopf art="destructive" busy={z.step === 'deleting'} onClick={loeschen}>Karte löschen</Knopf> : null}
        </>
      )}><div class="bs-karte">
      {z.step === 'reading' ? <p class="d-flex gap-2 align-items-center"><Spinner /> Karte wird gelesen …</p> : null}
      {gesehen ? <p>{leer ? 'Die Karte ist schon leer.' : <><b>Auf der Karte steht:</b> {kartenText(gesehen.data)}</>} <span class="dim-label small">Kennung {gesehen.uid}.</span></p> : null}
      {gesehen && !leer ? <Callout tone="warning">Danach ist die Karte leer und wie neu.{fremd ? ' Nur die 16 Bytes von TonUINO werden gelöscht, der Rest bleibt.' : ''}</Callout> : null}
      {z.step === 'done' ? <Callout tone="success">Die Karte ist jetzt leer.</Callout> : null}
      {z.step === 'error' ? <Callout tone="warning">{z.message}</Callout> : null}
    </div></Dialog>
  );
}

// ====================================================================== USB an die Box

const VORSCHAU = 'Vorschau: braucht TonUINO TNG mit „Karten über die Box einrichten“.';

function UsbWeg({ items, fuss }: { items: CardItem[]; fuss?: HTMLElement | null }) {
  // Wer die Karte schließt, gibt die Box wieder frei (für den Firmware-Assistenten).
  useEffect(() => () => anschlussFreigeben(), []);
  const link = logSession.link.value;
  const kann = logSession.writeAbility.value;
  if (!plat().capabilities.serial) return <Group><Row icon="info-circle" title="USB nur in Chrome, Edge und Firefox ab 151 am Computer." /></Group>;
  if (link.kind !== 'connected') {
    return (
      <>
        <BoxVerbinden text="Die Box schreibt die Karte selbst." fuss={fuss} />
        <p class="dim-label small">{VORSCHAU}</p>
      </>
    );
  }
  const nochmal = <Knopf pill icon="arrow-clockwise" onClick={() => logSession.checkWriteAbility()}>Noch einmal fragen</Knopf>;
  if (kann === 'checking') return <Group><Row prefix={<Spinner />} title="Box startet …" /></Group>;
  if (kann === 'no') {
    return (
      <Group title="USB an die Box" ohneListe>
        <div class="list-group boxed mb-3"><Row icon="exclamation-triangle" iconTone="warning" title="Diese Box kann Karten nicht selbst schreiben." subtitle="Braucht Firmware mit „Karten über die Box einrichten“ (Extras)." chevron onClick={ausDialog(() => zeigeWerkzeug('firmware'))} /></div>
        {nochmal}
      </Group>
    );
  }
  if (kann !== 'yes') {
    return (
      <Group title="USB an die Box" ohneListe>
        <div class="list-group boxed mb-3"><Row icon="info-circle" title={kann === 'busy' ? 'Box spielt gerade oder ist im Menü.' : 'Noch unbekannt, ob die Box Karten selbst schreiben kann.'} /></div>
        {nochmal}
      </Group>
    );
  }
  return <UsbSchreiber items={items} key={items.map((i) => i.key).join('|')} />;
}

function UsbSchreiber({ items }: { items: CardItem[] }) {
  // Der Schreiber gehört zum Inhalt der Karten, nicht zum Feld: das entsteht bei jedem Zeichnen neu, und ein neuer
  // Schreiber bräche den ab, der gerade an der Box ist.
  const karten = useMemo(() => items.map((i) => ({ key: i.key, title: i.title, data: i.data })), [JSON.stringify(items.map((i) => [i.key, i.data]))]);
  const w = useMemo(() => new UsbCardWriter(karten, { send: (l) => logSession.send(l), onLine: (l) => logSession.onLine(l) }), [karten]);
  const [, setRev] = useState(0);
  useEffect(() => {
    const stop = w.onChange(() => setRev((n) => n + 1));
    const t = setInterval(() => w.tick(), 200);
    return () => { stop(); clearInterval(t); if (w.running) void w.cancel(); w.dispose(); };
  }, [w]);
  const st: UsbStep = w.step;
  useSchreibt(w.running);
  const key = useKey();
  const gemerkt = useRef(new Set<string>());
  useEffect(() => {
    const neu = items.filter((i) => { const o = w.outcomes.get(i.key); return (o === 'written' || o === 'checked') && !gemerkt.current.has(i.key); });
    if (!neu.length) return;
    for (const i of neu) gemerkt.current.add(i.key);
    kartenFertig(neu, key);
  });
  const nichtMoeglich = items.map((i) => ({ i, why: UsbCardWriter.problemOf(i.data) })).filter((x) => x.why);
  const schreibbar = items.length - nichtMoeglich.length;
  const erste = w.firstOpen();
  const it = 'index' in st ? items[st.index] : undefined;
  const geschrieben = items.filter((i) => { const o = w.outcomes.get(i.key); return o === 'written' || o === 'checked'; }).length;
  const sticker = merkbar(items).map((i) => i.folder!).filter(hatTitel);
  const zahl = items.length > 1 && 'index' in st ? <span class="caption-heading dim-label">Karte {st.index + 1} von {items.length}</span> : null;
  const was = it ? beschreibe(it.data) : '';
  const admin = it ? it.data.mode === ADMIN_MODE && it.data.folder === 0 : false;
  const pause = admin ? 'Box ist im Admin-Menü. Beenden: Play/Pause lang drücken.' : 'Box spielt die Karte.';
  const weiter = (haupt = true) => <Knopf pill art={haupt ? 'suggested' : 'default'} onClick={() => void w.next()}>{w.firstOpen() < 0 ? 'Fertig' : 'Nächste Karte'}</Knopf>;
  let buehne: any = null;
  if (st.kind === 'idle') buehne = <><p class="mb-2">{schreibbar === 1 ? 'Eine Karte.' : `${schreibbar} Karten, der Reihe nach.`}</p><Knopf art="suggested" pill icon="usb-symbol" disabled={!schreibbar || erste < 0} onClick={() => void w.start(erste)}>{geschrieben ? 'Weiter einrichten' : schreibbar === 1 ? 'Karte einrichten' : 'Karten einrichten'}</Knopf></>;
  else if (st.kind === 'starting' && it) buehne = <><Spinner /><p class="title-3 mb-0">„{it.title}“ geht an die Box …</p></>;
  else if (st.kind === 'place' && it) buehne = <><Spinner /><p class="title-3 mb-0">Karte für „{it.title}“ auf die Box legen.</p><p class="dim-label mb-0">Liegen lassen, bis die Box „OK“ sagt.</p></>;
  else if (st.kind === 'remove') buehne = <><Icon name="check-circle" class="text-success-adw fs-1" /><p class="title-3 mb-0">Geschrieben. Karte von der Box nehmen.</p></>;
  else if (st.kind === 'check' && it) {
    const o = w.outcomes.get(it.key);
    if (st.how === 'log' && !st.result) buehne = <><Spinner /><p class="title-3 mb-0">Geschrieben. Zum Prüfen Karte noch einmal auflegen.</p><Knopf art="flat" onClick={() => void w.next()}>Ohne Prüfen weiter</Knopf></>;
    else if (st.how === 'log' && st.result) {
      const ok = st.result.kind === 'match';
      buehne = <><Icon name={ok ? 'check-circle' : 'exclamation-triangle'} class={`fs-1 ${ok ? 'text-success-adw' : 'text-warning-adw'}`} /><p class="title-3 mb-0">{ok ? `Stimmt. Auf der Karte steht: ${was}` : 'Auf der Karte steht etwas anderes.'}</p>{st.result.kind === 'differs' ? <p class="dim-label mb-0">Gelesen: {st.result.read}. Erwartet: {st.result.want}.</p> : null}<p class="dim-label mb-0">{pause}</p><div class="d-flex gap-2 flex-wrap justify-content-center">{ok ? null : <Knopf art="suggested" pill onClick={() => void w.start(st.index)}>Noch einmal schreiben</Knopf>}{weiter(ok)}</div></>;
    } else if (o === 'checked' || o === 'wrong') {
      const ok = o === 'checked';
      buehne = <><Icon name={ok ? 'check-circle' : 'exclamation-triangle'} class={`fs-1 ${ok ? 'text-success-adw' : 'text-warning-adw'}`} /><p class="title-3 mb-0">{ok ? `Stimmt. Auf der Karte steht: ${was}` : 'Die Box spielt etwas anderes.'}</p><p class="dim-label mb-0">{pause}</p><div class="d-flex gap-2 flex-wrap justify-content-center">{ok ? null : <Knopf art="suggested" pill onClick={() => void w.start(st.index)}>Noch einmal schreiben</Knopf>}{weiter(ok)}</div></>;
    } else buehne = <><Icon name="check-circle" class="text-success-adw fs-1" /><p class="title-3 mb-0">Geschrieben. Zum Prüfen Karte noch einmal auflegen.</p><p class="mb-0">Spielt die Box das Richtige? Erwartet: {was}</p><div class="d-flex flex-wrap gap-2 justify-content-center"><Knopf art="suggested" pill onClick={() => w.confirmCheck(true)}>Ja, stimmt</Knopf><Knopf art="flat" onClick={() => w.confirmCheck(false)}>Nein</Knopf><Knopf art="flat" onClick={() => void w.next()}>Ohne Prüfen weiter</Knopf></div><p class="dim-label mb-0">{pause}</p></>;
  } else if (st.kind === 'problem') {
    const { title, text } = problemText(st.problem, st.detail);
    buehne = <><Icon name="exclamation-triangle" class="text-warning-adw fs-1" /><p class="title-3 mb-0">{title}</p><p class="mb-0">{text}</p><div class="d-flex gap-2 flex-wrap justify-content-center">{st.problem !== 'not-possible' ? <Knopf art="suggested" pill onClick={() => void w.start(st.index)}>Noch einmal versuchen</Knopf> : null}{st.index < w.cards.length - 1 ? <Knopf pill onClick={() => void w.next()}>Diese Karte überspringen</Knopf> : <Knopf pill onClick={() => w.reset()}>Zurück</Knopf>}</div></>;
  } else if (st.kind === 'done') buehne = <><Icon name="check-circle" class="text-success-adw fs-1" /><p class="title-3 mb-0">{geschrieben === items.length ? (items.length === 1 ? 'Die Karte ist eingerichtet.' : 'Alle Karten sind eingerichtet.') : `${geschrieben} von ${items.length} Karten sind eingerichtet.`}</p>{erste >= 0 && schreibbar > geschrieben ? <Knopf art="suggested" pill onClick={() => void w.start(erste)}>Fehlende Karten einrichten</Knopf> : sticker.length ? <Knopf art="suggested" pill onClick={ausDialog(() => stickerFuer(sticker))}>Sticker drucken</Knopf> : null}</>;
  return (
    <>
      <Group title="USB an die Box">
        <Row icon="usb-symbol" iconTone="success" title="Box an USB" subtitle="kann Karten selbst schreiben" />
        {nichtMoeglich.map(({ i, why }) => <Row key={i.key} icon="exclamation-triangle" iconTone="warning" title={i.title} subtitle={why} />)}
        {items.length > 1 ? items.map((i) => { const o = w.outcomes.get(i.key); const ok = o === 'written' || o === 'checked'; return <Row key={i.key} icon={ok ? 'check-circle' : o ? 'exclamation-triangle' : 'circle'} iconTone={ok ? 'success' : o ? 'warning' : undefined} title={i.title} subtitle={i.summary} />; }) : null}
      </Group>
      <div class="d-flex flex-column align-items-center text-center gap-2 mb-4" aria-live="polite">
        {zahl}{buehne}
        {w.running ? <Knopf art="flat" onClick={() => void w.cancel()}>Abbrechen</Knopf> : null}
      </div>
      <Group>
        <ExpanderRow title="So geht das" icon="info-circle">
          <Row title="Die Box schreibt die Karte und sagt „OK“. „Oh weh! Das hat leider nicht geklappt!“: Karte nicht eingerichtet." />
          <Row title="Nur ohne laufende Wiedergabe und ohne Karte auf der Box. Die Box überschreibt jede Karte ohne Frage. Spezialkarten gehen so nicht." />
          <Row title={VORSCHAU} titleClass="dim-label" />
        </ExpanderRow>
      </Group>
    </>
  );
}

// ====================================================================== WLAN an die Box

function WlanWeg({ items }: { items: CardItem[] }) {
  const p = plat();
  const [adresse, setAdresse] = useState(settings.value.boxAddress ?? '');
  const [zustand, setZustand] = useState<{ text: string; unter?: string; ok?: boolean } | null>(null);
  const [box, setBox] = useState<Esp32Box | null>(null);
  const [index, setIndex] = useState(0);
  const [gesendet, setGesendet] = useState(false);
  const [fertige, setFertige] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  useSchreibt(busy);
  const key = useKey();
  if (!p.capabilities.wifiBox) {
    return <Group title="WLAN an die Box"><Row icon="wifi-off" title="Im Browser nicht verfügbar" subtitle="Nur in der Desktop-App." /></Group>;
  }
  const it = items[Math.min(index, items.length - 1)];
  const req = it ? esp32WriteRequest(it.data) : null;
  const gesperrt = !req ? undefined : !req.ok ? req.reason : box ? esp32CardProblem(it.data, box) : undefined;
  const mitZeit = async <T,>(ms: number, run: (s: AbortSignal) => Promise<T>) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); try { return await run(c.signal); } finally { clearTimeout(t); } };
  const freundlich = (e: any) => (e?.name === 'AbortError' ? 'Box antwortet nicht.' : /fetch|network|netzwerk/i.test(fehlerText(e)) ? 'Box nicht erreichbar.' : fehlerText(e));
  const pruefen = async () => {
    const base = normalizeBoxAddress(adresse);
    if (!base) return;
    updateSettings({ boxAddress: adresse.trim() });
    setBusy(true); setZustand({ text: 'Verbindung wird geprüft …' }); setBox(null);
    try {
      const res = await mitZeit(6000, (signal) => p.fetch(`${base}/`, { signal }));
      const t = await res.text();
      if (!res.ok || !/tonuino/i.test(t)) throw new Error('Keine TonUINO-Box unter dieser Adresse.');
      let info = {};
      try { const r2 = await mitZeit(6000, (signal) => p.fetch(`${base}/info`, { signal })); if (r2.ok) info = parseEsp32InfoPage(await r2.text()); } catch { /* unbekannt */ }
      setBox({ modifiers: parseEsp32MainPage(t), ...info } as Esp32Box);
      setZustand({ text: 'Box gefunden.', ok: true });
    } catch (e) { setZustand({ text: freundlich(e) }); }
    setBusy(false);
  };
  useEffect(() => { if (adresse) void pruefen(); }, []);
  const senden = async () => {
    const base = normalizeBoxAddress(adresse);
    if (!base || !req?.ok || gesperrt) return;
    setBusy(true);
    try {
      const res = await mitZeit(8000, (signal) => p.fetch(`${base}${req.request.path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: req.request.body.toString(), signal }));
      if (!res.ok) throw new Error((await res.text()).trim() || `Box meldet Fehler ${res.status}.`);
      setZustand({ text: 'Auftrag gesendet. Karte auflegen, wenn die Box darum bittet, bei „OK“ abnehmen.', unter: 'Box sagt nichts? Dann hat sie den Auftrag überhört.', ok: true });
      setGesendet(true);
    } catch (e) { setZustand({ text: freundlich(e) }); }
    setBusy(false);
  };
  const fertig = () => {
    if (it) kartenFertig([it], key);
    const da = new Set(fertige).add(index);
    setFertige(da);
    if (index < items.length - 1) weiter();
    else { setZustand({ text: items.length === 1 ? 'Fertig. Die Karte ist eingerichtet.' : da.size === items.length ? 'Fertig. Alle Karten sind eingerichtet.' : `Fertig. ${da.size} von ${items.length} Karten sind eingerichtet.`, ok: true }); setGesendet(false); }
  };
  const weiter = () => { setIndex(index + 1); setGesendet(false); setZustand({ text: 'Nächste Karte.', ok: true }); };
  return (
    <>
      <Group title="Über WLAN an die Box" desc="Box mit ESP32 und TNG im selben WLAN. Ohne WLAN: Netz „TonUINO“, Adresse 192.168.4.1.">
        <EntryRow title="Adresse der Box" value={adresse} onInput={setAdresse} onEnter={() => void pruefen()} placeholder="192.168.4.1" suffix={<Knopf art="flat" busy={busy && !box} disabled={!normalizeBoxAddress(adresse)} onClick={() => void pruefen()}>Prüfen</Knopf>} />
        {items.length > 1 && it ? <Row title={`Karte ${index + 1} von ${items.length}: ${it.title}`} subtitle={it.summary} /> : null}
        {zustand ? <Row icon={zustand.ok ? 'check-circle' : 'info-circle'} iconTone={zustand.ok ? 'success' : undefined} title={zustand.text} subtitle={zustand.unter} suffix={!zustand.ok && !busy ? <Knopf art="flat" onClick={hilfe('wlan')}>Hilfe</Knopf> : undefined} /> : null}
        {box && gesperrt ? <Row icon="exclamation-triangle" iconTone="warning" title={gesperrt} suffix={index < items.length - 1 ? <Knopf onClick={weiter}>Nächste Karte</Knopf> : undefined} /> : null}
      </Group>
      {box && !gesperrt ? (
        <div class="d-flex flex-wrap gap-2 justify-content-center">
          <Knopf art={gesendet ? 'default' : 'suggested'} pill busy={busy} onClick={() => void senden()}>{gesendet ? 'Noch einmal senden' : 'An die Box senden'}</Knopf>
          {gesendet ? <Knopf art="suggested" pill onClick={fertig}>{index < items.length - 1 ? 'Karte ist fertig, nächste' : 'Karte ist fertig'}</Knopf> : null}
        </div>
      ) : null}
    </>
  );
}

// ====================================================================== in die Liste

/** Legt eine Karte in die Liste und wählt sie aus; eine, die schon drinsteht, wird nur ausgewählt (addToList). */
/** `hinweis`: was beim Nachmachen einer gelesenen Karte zu wissen ist (copyNote). */
async function schreibeListe(k: FullCard, hinweis?: string): Promise<{ data: CardData; label: string }> {
  const data = storedCard(k);
  const da = cardItems.value.find((i) => sameCard(i.data, data));
  if (da) { if (!isSelected(da)) setSelected(da, true); meldung(`Diese Karte steht schon in der Liste: „${da.title}“.`); return { data: da.data, label: da.title }; }
  const label = extraLabel(data, profile.value);
  await addExtraCard(data, label);
  meldung(`Die Karte steht jetzt in der Liste.${hinweis ? ` ${hinweis}` : ''}`);
  return { data, label };
}

// ====================================================================== freie Karte, Zahlen und Bytes

/** „Karte mit freier Nummer“ und „Karte ändern“: jede Nummer 1 bis 99, auch ohne SD-Karte. Liefert die Karte. */
export function freieKarte(bytes: boolean, start?: FullCard) {
  return dialog<{ data: CardData; label: string }>((zu) => <FreiDialog bytes={bytes} start={start} zu={zu} />);
}

function FreiDialog({ bytes, start, zu }: { bytes: boolean; start?: FullCard; zu: (w?: { data: CardData; label: string }) => void }) {
  const prof = profile.value;
  const neu = (art: 'folder' | 'special', version: number): FullCard => (art === 'folder' ? { version, folder: 1, mode: 5, special: 0, special2: 0 } : { version, folder: 0, mode: 1, special: 15, special2: 0 });
  const [k, setK] = useState<FullCard>(start ?? neu('folder', format20.peek() ? 1 : 2));
  const [nrText, setNrText] = useState(String(k.folder || 1));
  const [hex, setHex] = useState<string | null>(null);
  const [roh, setRoh] = useState<Partial<Record<string, string>>>({});
  const [busy, setBusy] = useState(false);
  const art = k.folder === 0 ? 'special' : 'folder';
  const scan = boxScan.value;
  const zaehler = trackCounts(scan);
  const titel = zaehler.get(k.folder);
  const name = catalog.value?.folders[folderName(k.folder)]?.title;
  // With an SD card the surprise number only offers numbers in a row that have titles, as in the dialog of a folder.
  const mitTiteln = useMemo(() => (scan ? new Set(scan.folders.filter((x) => x.tracks.length).map((x) => x.number)) : undefined), [scan]);
  const nrGut = art === 'special' || folderNumberOf(nrText) !== undefined;
  const mod = modifiersFor(prof).find((m) => k.folder === 0 && m.code === k.mode);
  const schlaf = mod?.params === 'sleep' ? sleepMinutesProblem(sleepMinutesOf(k, prof), prof) : undefined;
  const hexP = hex !== null ? parseCardHex(hex) : undefined;
  const rohFalsch = Object.values(roh).some((v) => v !== undefined);
  const gesperrt = !nrGut || !!schlaf || rohFalsch || (!!hexP && !hexP.ok);
  const probleme = rawCardProblems(k, prof);
  const tng = prof === 'tng';
  const amEnde = tng && (k.special & 0x80) !== 0;
  const specials = [...modifiersFor(prof).map((m) => ({ value: `m${m.code}`, label: m.name, build: (): FullCard => ({ version: k.version, folder: 0, mode: m.code, special: m.params === 'sleep' ? 15 : 0, special2: 0 }) })), { value: 'admin', label: 'Admin-Karte', build: (): FullCard => ({ version: k.version, folder: 0, mode: ADMIN_MODE, special: 0, special2: 0 }) }];
  const gewaehlt = k.mode === ADMIN_MODE ? 'admin' : `m${k.mode}`;
  const nrHinweis = !nrGut ? `Nur 1 bis ${MAX_FOLDER}.` : name ? `Auf der SD-Karte: „${name}“${titel !== undefined ? `, ${titel} Titel` : ''}.` : scan ? (titel === undefined ? 'Nicht auf der SD-Karte.' : `${titel} Titel auf der SD-Karte.`) : 'Ohne SD-Karte nicht geprüft.';
  const hinzu = async () => {
    setBusy(true);
    try { zu(await schreibeListe(k)); } catch (e) { meldeFehler(`Karte nicht hinzugefügt: ${fehlerText(e)}`); setBusy(false); }
  };
  return (
    <Dialog titel={start ? 'Karte ändern' : 'Karte mit freier Nummer'} zu={() => zu()} groesse="md"
      footer={<><Knopf onClick={() => zu()}>Abbrechen</Knopf><Knopf art="suggested" busy={busy} disabled={gesperrt} onClick={hinzu}>In die Liste</Knopf></>}><div class="bs-karte">
      <Group>
        <ComboRow title="Art der Karte" value={art} options={[{ value: 'folder', label: 'Für eine Nummer' }, { value: 'special', label: 'Spezialkarte' }]} onChange={(a) => { if (a !== art) { const n = neu(a, k.version); setK(n); setNrText('1'); } }} />
        {art === 'folder' ? (
          <EntryRow title={`Nummer · ${nrHinweis}`} type="number" value={nrText} onInput={(v) => { setNrText(v); const n = folderNumberOf(v); if (n !== undefined) setK({ ...k, folder: n }); }} />
        ) : (
          <>
            <ComboRow title="Welche Spezialkarte?" value={specials.some((s) => s.value === gewaehlt) ? gewaehlt : ''} options={[...(specials.some((s) => s.value === gewaehlt) ? [] : [{ value: '', label: `Spezialkarte ${k.mode} (unbekannt)` }]), ...specials]} onChange={(v) => { const s = specials.find((x) => x.value === v); if (s) setK(s.build()); }} />
            {mod?.params === 'sleep' ? <SpinRow title={tng ? 'Ausschalten nach' : 'Anhalten nach'} subtitle={schlaf ?? `Jede Zahl von 1 bis ${sleepMaxMinutes(prof)}.`} einheit="Min." value={sleepMinutesOf(k, prof)} min={1} max={sleepMaxMinutes(prof)} onChange={(m) => setK({ ...k, special: tng ? (m & 0x7f) | (amEnde ? 0x80 : 0) : m })} /> : null}
            {mod?.params === 'sleep' && tng ? <SwitchRow title="Erst am Ende des Titels ausschalten" checked={amEnde} onChange={(on) => setK({ ...k, special: (k.special & 0x7f) | (on ? 0x80 : 0) })} /> : null}
            {mod?.params === 'dancePause' && tng ? <ComboRow title="Pausenlänge" value={k.special} options={DANCE_PAUSES.map((p, i) => ({ value: i, label: p }))} onChange={(s) => setK({ ...k, special: s })} /> : null}
          </>
        )}
      </Group>
      {art === 'folder' && modeByCode(k.mode) ? <ModeWahl wert={{ mode: k.mode, special: k.special, special2: k.special2 }} onWahl={(v) => setK({ ...k, ...v })} ordner={k.folder} titel={titel ?? 255} mitTiteln={mitTiteln} /> : null}
      <Group>
        <Row icon="credit-card-2-front" title="So liest die Box die Karte" subtitle={gesperrt && !schlaf ? 'Eingabe stimmt noch nicht.' : `${start ? beschreibeGelesen(k) : beschreibe(k, prof)}${k.version === 1 ? ' Im Kartenformat für TonUINO 2.0.' : ''}`} />
        {probleme.map((p) => <Row key={p} icon="exclamation-triangle" iconTone="warning" title={p} />)}
        <ExpanderRow title="Zahlen und Bytes" offen={bytes}>
          {RAW_FIELDS.map((f) => (
            <EntryRow key={f} title={RAW_LABELS[f]} type="number" value={roh[f] ?? String(k[f])} onInput={(v) => {
              setHex(null);
              const n = rawValue(v);
              setRoh({ ...roh, [f]: n === undefined ? v : undefined });
              if (n !== undefined) { const nk = { ...k, [f]: n }; setK(nk); if (f === 'folder') setNrText(String(n)); }
            }} />
          ))}
          <EntryRow title={hexP && !hexP.ok ? `Bytes der Karte · ${hexP.message}` : 'Bytes der Karte (hex)'} value={hex ?? cardBytesText(k)}
            onInput={(v) => { setHex(v); setRoh({}); const r = parseCardHex(v); if (r.ok) { setK(r.card); if (r.card.folder) setNrText(String(r.card.folder)); } }}
            suffix={<Knopf art="flat" icon="copy" label="Bytes kopieren" onClick={() => kopieren(cardBytesText(k).replaceAll(' ', ''), 'Bytes kopiert.')} />} />
        </ExpanderRow>
      </Group>
    </div></Dialog>
  );
}

// ====================================================================== Liste einfügen

function listeEinfuegen() { void dialog((zu) => <ListeDialog zu={zu} />); }

function ListeDialog({ zu }: { zu: () => void }) {
  const prof = profile.value;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const titel = catalog.value?.folders;
  const scan = boxScan.value;
  const zeilen = useMemo(() => { const c = scan ? trackNumbers(scan) : undefined; return parsePastedCards(text, prof, (n) => titel?.[folderName(n)]?.title, c && ((n) => c.get(n))); }, [text, prof, titel, scan]);
  const gut = zeilen.filter((r) => r.card);
  // Lines whose card is in the list already only get selected: the button counts the new ones.
  const liste = cardItems.value;
  const schonDa = (r: (typeof zeilen)[number]) => !!r.card && liste.some((i) => sameCard(i.data, storedCard(r.card!)));
  const neuZahl = newCards(liste.map((i) => i.data), gut.map((r) => ({ data: storedCard(r.card!), title: r.title }))).length;
  const hinzu = async () => {
    setBusy(true);
    try {
      const items = cardItems.value;
      const karten = gut.map((r) => ({ data: storedCard(r.card!), title: r.title }));
      const da = new Set(karten.map((c) => items.find((i) => sameCard(i.data, c.data))).filter((i): i is CardItem => !!i));
      for (const i of da) if (!isSelected(i)) setSelected(i, true);
      const frisch = newCards(items.map((i) => i.data), karten);
      const label = (d: CardData, t: string) => (isFolderExtra(d) && t ? pastedLabel(t, d.folder, catalog.value?.folders[folderName(d.folder)]?.title) : '') || extraLabel(d, prof);
      if (frisch.length) await addExtraCards(frisch.map((c) => ({ data: c.data, label: label(c.data, c.title) })));
      meldung(frisch.length ? `${frisch.length === 1 ? 'Eine Karte steht' : `${frisch.length} Karten stehen`} jetzt in der Liste und ${frisch.length === 1 ? 'ist' : 'sind'} ausgewählt.` : 'Schon in der Liste, jetzt ausgewählt.');
      zu();
    } catch (e) { meldeFehler(`Karten nicht hinzugefügt: ${fehlerText(e)}`); setBusy(false); }
  };
  return (
    <Dialog titel="Liste einfügen" zu={zu} groesse="lg" footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" busy={busy} disabled={!gut.length} onClick={hinzu}>{neuZahl > 1 ? `${neuZahl} Karten in die Liste` : 'In die Liste'}</Knopf></>}><div class="bs-karte">
      <label for="bs-liste" class="heading d-block mb-2">Eine Karte pro Zeile: Bytes;Titel</label>
      <textarea id="bs-liste" class="form-control font-monospace mb-2" rows={6} spellcheck={false} autocomplete="off" placeholder={'1337b347020405000000;Die Olchis\n1337b3470200010f00;Schlummerkarte'} value={text} onInput={(e) => setText(e.currentTarget.value)} />
      {zeilen.length ? (
        <Group title={gut.length ? `${gut.length === 1 ? '1 Karte' : `${gut.length} Karten`} erkannt` : 'Noch keine Karte erkannt'} desc={zeilen.length > gut.length ? `${zeilen.length - gut.length === 1 ? '1 Zeile passt' : `${zeilen.length - gut.length} Zeilen passen`} nicht.` : undefined}>
          {zeilen.map((r) => <Row key={r.line} icon={r.card ? (r.warnings.length ? 'exclamation-triangle' : 'check-circle') : 'x-circle'} iconTone={r.card ? (r.warnings.length ? 'warning' : 'success') : 'danger'} title={`Zeile ${r.line}${r.title ? ` · ${r.title}` : ''}`} subtitle={[r.card ? r.says?.replace(/Ordner (\d)/g, 'Nr. $1') : r.problem, ...r.warnings, schonDa(r) ? 'Schon in der Liste.' : ''].filter(Boolean).join(' ')} />)}
        </Group>
      ) : null}
    </div></Dialog>
  );
}

// ====================================================================== wie die Karte einer Nummer spielt

function ordnerArt(nr: number) { void dialog((zu) => <OrdnerArtDialog nr={nr} zu={zu} />); }

function OrdnerArtDialog({ nr, zu }: { nr: number; zu: () => void }) {
  // Speichert in den Katalog der SD-Karte: ohne sie geht der Dialog zu.
  brauchtKarte();
  const name = folderName(nr);
  const scan = card.value?.scan;
  const cat = catalog.value;
  const e = cat?.folders[name];
  const f = scan?.folders.find((x) => x.number === nr);
  const mitTiteln = useMemo(() => new Set(scan ? buildShelf(scan, cat).filter((s) => s.folder && s.trackCount > 0).map((s) => s.number) : []), [scan, cat]);
  const [wert, setWert] = useState<Required<FolderCard>>(() => { const d = folderCardData(nr, e?.card, e?.kind); return { mode: d.mode, special: d.special, special2: d.special2 }; });
  const [busy, setBusy] = useState(false);
  const key = useKey();
  const speichern = async () => {
    if (keepsFolderCard(e, wert)) return zu();
    setBusy(true);
    try {
      await speichereArten([{ nr, wert }], key);
      zu();
    } catch (err) { meldeFehler(`Nicht gespeichert: ${fehlerText(err)}`); setBusy(false); }
  };
  const titelName = (n: number) => katalogTitel(nr, n);
  return (
    <Dialog titel="So spielt die Karte" zu={zu} footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" busy={busy} onClick={speichern}>Speichern</Knopf></>}><div class="bs-karte">
      <p class="mb-1 heading">{nr2(nr)}  {e?.title ?? `Nr. ${name}`}</p>
      <p class="dim-label">Gilt für neue Karten. Eingerichtete Karten bleiben, wie sie sind.</p>
      <ModeWahl wert={wert} onWahl={setWert} ordner={nr} titel={new Set(f?.tracks.map((t) => t.number) ?? []).size} titelName={titelName} mitTiteln={mitTiteln} />
    </div></Dialog>
  );
}

// ====================================================================== weitere Karten für eine Nummer

function weitereKarten() { void dialog((zu) => <WeitereDialog zu={zu} />); }

function WeitereDialog({ zu }: { zu: () => void }) {
  const prof = profile.value;
  const scan = boxScan.value, cat = catalog.value;
  const ordner = useMemo(() => (scan ? buildShelf(scan, cat).filter((s) => s.folder && s.trackCount > 0) : []), [scan, cat]);
  const mitTiteln = useMemo(() => new Set(ordner.map((f) => f.number)), [ordner]);
  const [nr, setNr] = useState(ordner[0]?.number ?? 0);
  const s = ordner.find((x) => x.number === nr);
  const titelNr = [...new Set((s?.folder?.tracks ?? []).map((t) => t.number))].sort((a, b) => a - b);
  const titelVon = (n: number) => katalogTitel(nr, n);
  const eigene = (x = s): Required<FolderCard> => { const d = folderCardData(x?.number ?? 1, x?.entry?.card, x?.entry?.kind); return { mode: d.mode, special: d.special, special2: d.special2 }; };
  const [art, setArt] = useState<'tracks' | 'one'>('tracks');
  const [von, setVon] = useState(titelNr[0] ?? 1);
  const [bis, setBis] = useState(titelNr[titelNr.length - 1] ?? 1);
  const [wert, setWert] = useState<Required<FolderCard>>(() => eigene());
  const [busy, setBusy] = useState(false);
  const waehle = (n: number) => { const x = ordner.find((f) => f.number === n); const t = [...new Set((x?.folder?.tracks ?? []).map((q) => q.number))].sort((a, b) => a - b); setNr(n); setVon(t[0] ?? 1); setBis(t[t.length - 1] ?? 1); setWert(eigene(x)); };
  const eine: CardData = { folder: nr, mode: wert.mode, special: wert.special, special2: wert.special2 };
  const karten: CardData[] = !s ? [] : art === 'tracks' ? titelNr.filter((n) => n >= von && n <= bis).map((n) => ({ folder: nr, mode: 4, special: n, special2: 0 })) : [eine];
  const frisch = newCards(extras.value, karten.map((data) => ({ data }))).map((c) => c.data);
  const schon = karten.length - frisch.length;
  const wieEigene = art === 'one' && s ? sameCard(eine, folderCardData(nr, s.entry?.card, s.entry?.kind)) : false;
  const hinzu = async () => {
    setBusy(true);
    try { await addExtraCards(frisch.map((data) => ({ data, label: extraLabel(data, prof, titelVon) }))); zu(); }
    catch (e) { meldeFehler(`Karten nicht hinzugefügt: ${fehlerText(e)}`); setBusy(false); }
  };
  const tOpt = (n: number) => ({ value: n, label: `${n} · ${titelVon(n) ?? `Titel ${n}`}` });
  return (
    <Dialog titel="Weitere Karten für eine Nummer" zu={zu} footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" busy={busy} disabled={!frisch.length} onClick={hinzu}>{frisch.length > 1 ? `${frisch.length} Karten hinzufügen` : 'Karte hinzufügen'}</Knopf></>}><div class="bs-karte">
      {!ordner.length ? <Callout tone="info">Keine Nummer mit Titeln auf der SD-Karte.</Callout> : (
        <>
          <Group>
            <ComboRow title="Nummer" value={nr} options={ordner.map((f) => ({ value: f.number, label: `${nr2(f.number)} · ${f.title}` }))} onChange={waehle} />
            <ComboRow title="Welche Karten?" value={art} options={[{ value: 'tracks', label: 'Eine Karte pro Titel' }, { value: 'one', label: 'Eine weitere Karte' }]} onChange={setArt} />
            {art === 'tracks' ? <ComboRow title="Von Titel" value={von} options={titelNr.map(tOpt)} onChange={(n) => { setVon(n); setBis(Math.max(n, bis)); }} /> : null}
            {art === 'tracks' ? <ComboRow title="Bis Titel" value={bis} options={titelNr.filter((n) => n >= von).map(tOpt)} onChange={setBis} /> : null}
          </Group>
          {art === 'one' ? <ModeWahl key={nr} wert={wert} onWahl={setWert} ordner={nr} titel={titelNr.length} titelName={titelVon} mitTiteln={mitTiteln} /> : null}
          {schon ? <Callout tone="warning">{!frisch.length ? (karten.length > 1 ? 'Diese Karten sind schon alle in der Liste.' : 'Diese Karte ist schon in der Liste.') : partialDuplicateNote(schon)}</Callout>
            : wieEigene ? <Callout tone="info">Gleich wie die eigene Karte der Nummer.</Callout> : null}
        </>
      )}
    </div></Dialog>
  );
}

// ====================================================================== eine Karte

/** „Andere Karte“: eine Nummer eintippen, eine Spezialkarte oder eine Nummer aus der Box. */
function AndereKarte({ zahlen, jetzt, fehlt, titelVon, nimm, spezial, zu }: { zahlen: number[]; jetzt?: number; /** steht nicht auf der offenen SD-Karte */ fehlt: (n: number) => boolean; titelVon: (n: number) => string; nimm: (n: number) => void; spezial: () => void; zu: () => void }) {
  const [text, setText] = useState(String(jetzt ?? 1));
  const n = folderNumberOf(text);
  const nehmen = () => { if (n !== undefined) { nimm(n); zu(); } };
  return (
    <Dialog titel="Andere Karte" zu={zu} groesse="sm"><div class="bs-karte">
      <Group>
        <label class="list-group-item row-item">
          <span class="row-text"><span class="row-title">Nummer</span>{n === undefined ? <span class="row-sub text-warning-adw">Nur 1 bis {MAX_FOLDER}.</span> : fehlt(n) ? <span class="row-sub text-warning-adw">Nr. {nr2(n)} gibt es auf der SD-Karte nicht.</span> : null}</span>
          <span class="row-suffix">
            <input class="form-control text-end numeric" style={{ width: '5em' }} type="number" min={1} max={MAX_FOLDER} value={text} onInput={(e) => setText(e.currentTarget.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nehmen(); } }} />
            <Knopf disabled={n === undefined} onClick={nehmen}>Übernehmen</Knopf>
          </span>
        </label>
        <Row icon="star" title="Spezialkarte" chevron onClick={() => { zu(); spezial(); }} />
      </Group>
      {zahlen.length ? (
        <Group title="Aus der Box">
          {zahlen.map((x) => <Row key={x} prefix={<span class="numeric heading text-nowrap" style={{ minWidth: '1.6em' }}>{nr2(x)}</span>} title={titelVon(x)} active={x === jetzt} onClick={() => { nimm(x); zu(); }} />)}
        </Group>
      ) : null}
    </div></Dialog>
  );
}

/** Die Nummer, die zuletzt offen war: „Karte einrichten“ öffnet wieder mit ihr. */
let merkOrdner: number | null = null;

function KarteDialog({ nr, fest: festStart, zu }: { nr?: number; fest?: { data: CardData; label: string }; zu: () => void }) {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen.
  brauchtKarte();
  const scan = boxScan.value, cat = catalog.value;
  const zahlen = useMemo(() => [...new Set([...(scan?.folders.map((x) => x.number) ?? []), ...Object.keys(cat?.folders ?? {}).map(Number)])].filter((n) => n >= 1 && n <= 99).sort((a, b) => a - b), [scan, cat]);
  const [fest, setFest] = useState(festStart);
  const [ordner, setOrdner] = useState(nr ?? fest?.data.folder ?? merkOrdner ?? zahlen[0] ?? 1);
  const [spiel, setSpiel] = useState<Required<FolderCard> | null>(null);
  const zaehler = useMemo(() => trackCounts(scan), [scan]);
  const nummernIm = useMemo(() => trackNumbers(scan), [scan]);
  const regal = useMemo(() => regalVon(card.value), [card.value?.scan, card.value?.catalog]);
  const prof = profile.value;
  useEffect(() => { if (!fest) merkOrdner = ordner; }, [ordner, fest]);

  const titelVon = (n: number) => cat?.folders[folderName(n)]?.title || regal.find((s) => s.number === n)?.title || `Nr. ${nr2(n)}`;
  const datenFuer = (n: number, sp: Required<FolderCard> | null): CardData => {
    if (fest) return { ...fest.data, special: fest.data.special ?? 0, special2: fest.data.special2 ?? 0 };
    const e = cat?.folders[folderName(n)];
    const own = folderCardData(n, e?.card, e?.kind);
    const p = sp ?? { mode: own.mode, special: own.special ?? 0, special2: own.special2 ?? 0 };
    return { folder: n, mode: p.mode, special: p.special, special2: p.special2 };
  };
  const itemFuer = (n: number, sp: Required<FolderCard> | null): CardItem => {
    const it = singleItem(datenFuer(n, sp), { title: fest ? fest.label : titelVon(n), trackCount: scan ? (x) => zaehler.get(x) : undefined, trackNumbers: (x) => nummernIm.get(x), profile: prof, release: releaseDecision.value.release, known: firmwareIsKnown.value });
    return format20.value ? asFormat20([it])[0] : it;
  };
  const d = datenFuer(ordner, spiel);
  const item = itemFuer(ordner, spiel);
  // Eine Spezialkarte oder weitere Karte ist nicht die eigene Karte des Ordners: ohne `folder`, wie in der Liste.
  const sache = fest ? { ...item, folder: undefined } : item;
  const titel = fest ? fest.label : titelVon(ordner);
  const s = regal.find((x) => x.number === ordner);
  // Ohne Namen ist der Titel schon „Nr. 01“: darunter dann die Art der Karte (wie GTK), nicht noch einmal die Nummer.
  const ohneName = !fest && titel === `Nr. ${nr2(ordner)}`;
  const unter = fest ? zeileVon(d)
    : [ohneName ? modeName(d.mode) : `Nr. ${nr2(ordner)}`, s && s.state !== 'missing' ? (s.trackCount === 1 ? '1 Titel' : `${s.trackCount} Titel`) : null, minuten(s?.durationSec)].filter(Boolean).join(' · ');
  const ws = wege();
  const weg = gewaehlterWeg(ws);
  const tracks = Math.max(1, zaehler.get(ordner) ?? 1);
  const mitTiteln = useMemo(() => new Set((scan?.folders ?? []).filter((x) => x.tracks.length).map((x) => x.number)), [scan]);
  const titelName = (n: number) => katalogTitel(ordner, n);
  // "Nächste Karte: Nr. …" at the reader: the next number with titles on the SD card (without one simply the next
  // number), as it plays by itself. A fixed card (special card, further card) has no next one.
  const naechste: Naechste | undefined = fest ? undefined : {
    nr: (n) => (scan ? [...mitTiteln].filter((x) => x > n).sort((a, b) => a - b)[0] ?? null : nextFolder(n)),
    item: (n) => { setOrdner(n); setSpiel(null); return { ...itemFuer(n, null), key: `n${n}-${Date.now()}` }; },
  };

  const spalte = __DESK__ ? 'col-6' : 'col-12 col-md-6';
  const [fuss, setFuss] = useState<HTMLElement | null>(null);
  const nimm = (n: number) => { setFest(undefined); setOrdner(n); setSpiel(null); };
  // „Andere Karte“ wie ordnerWahl() der Linux-App: jede Nummer, eine Spezialkarte oder eine aus der Box.
  const waehleOrdner = () => void dialog((z) => <AndereKarte zahlen={zahlen} jetzt={fest ? undefined : ordner} fehlt={(n) => !!scan && !scan.folders.some((x) => x.number === n)} titelVon={titelVon} zu={z} nimm={nimm}
    spezial={() => void spezialkarteDialog((k) => setFest(k))} />);
  const frei = async (bytes: boolean) => { const r = await freieKarte(bytes); if (r) { setFest(r.data.folder === 0 || !modeByCode(r.data.mode) ? r : undefined); if (r.data.folder && modeByCode(r.data.mode)) { setFest(undefined); setOrdner(r.data.folder); setSpiel({ mode: r.data.mode, special: r.data.special, special2: r.data.special2 }); } } };
  // The way of playing just chosen holds in „Viele Karten“ too: it is noted for the folder, as „So spielt die Karte“
  // in the folder does.
  const key = useKey();
  const viele = () => {
    const eigene = !fest && hatTitel(ordner) && (!!cardCatalog.value || !spiel);
    if (eigene) {
      if (!selection.value.has(ordner)) selection.value = new Set([...selection.value, ordner]);
      if (spiel) void speichereArten([{ nr: ordner, wert: spiel }], key).catch((err) => meldeFehler(`Nicht gespeichert: ${fehlerText(err)}`));
    // Eine Nummer ohne Ordner auf der SD-Karte steht nicht in der Liste: ihre Karte kommt als weitere dazu.
    } else if (!fest && (spiel || ordner !== (zahlen[0] ?? 1))) void schreibeListe({ version: format20.value ? 1 : 2, folder: d.folder, mode: d.mode, special: d.special ?? 0, special2: d.special2 ?? 0 }).catch((e) => meldeFehler(`Karte nicht hinzugefügt: ${fehlerText(e)}`));
    zu();
    vieleKarten();
  };
  const menue: MenuItem[] = [
    { label: 'Karte mit freier Nummer …', icon: '123', onClick: () => void frei(false) },
    { label: 'Zahlen und Bytes …', icon: 'braces', onClick: () => void frei(true) },
    { label: 'Liste einfügen …', icon: 'clipboard-plus', onClick: () => { zu(); listeEinfuegen(); vieleKarten(); } },
    { divider: true },
    { label: 'Kartenformat für TonUINO 2.0', icon: 'clock-history', checked: format20.value, onClick: () => setFormat20(!format20.value) },
  ];
  return (
    // Escape, Browser-Zurück und die Zurück-Geste schließen wie „Schließen“, nur nicht, solange eine Karte per USB oder WLAN
    // an die Box geht. Statt des X steht „Schließen“ da (ohneX).
    <Dialog titel="Karte einrichten" zu={zu} fest={schreibtGerade.value} ohneX groesse={schmal.value ? 'md' : 'xl'} footer={mitFuss(weg.id, [sache]) ? <div ref={setFuss} class="w-100 d-flex flex-wrap gap-2 justify-content-center" /> : undefined}
      start={<Menu label="Mehr zur Karte" end={false} items={menue} />}
      end={<span class="d-flex align-items-center gap-1 me-1">
        {festStart ? null : schmal.value ? <Knopf art="flat" icon="collection" label="Viele Karten auf einmal" onClick={viele} /> : <Knopf art="flat" onClick={viele}>Viele Karten</Knopf>}
        <Knopf art={((weg.id === 'qr' && !amHandy()) || weg.id === 'box') && !mitFuss(weg.id, [sache]) ? 'suggested' : 'default'} onClick={zu}>{__DESK__ ? 'Schließen' : 'Fertig'}</Knopf>
      </span>}><div class="bs-karte karte-haupt">
      {/* Like GTK: left what goes on the card, right how it gets there; one column below Bootstrap's md. */}
      {/* Am Desktop ist der Dialog auch im kleinsten Fenster breit genug für beide Spalten. */}
      <div class={`row ${__DESK__ && klein.value ? 'gx-4' : 'gx-5'}`}>
        <div class={spalte}>
          {/* Ohne SD-Karte gibt es keine Ordner zur Wahl: die Nummer steht gleich hier (Forum 15106, Beitrag 4). */}
          {!zahlen.length && !fest ? <Group>
            <SpinRow title="Ordnernummer" value={ordner} min={1} max={MAX_FOLDER} onChange={setOrdner} />
            <Row icon="star" title="Spezialkarte" chevron onClick={() => void spezialkarteDialog((x) => setFest(x))} />
          </Group> : <Group>
            <Row prefix={fest ? <span class="d-inline-flex align-items-center justify-content-center title-1 text-accent" style={{ width: 56, height: 56 }}><Icon name={symbolVon(d)} /></span> : <StickerVorschau nr={ordner} titel={titel} />}
              title={<span class="heading">{titel}</span>} subtitle={unter} />
            {festStart ? null : <Row icon="card-list" title="Andere Karte" chevron onClick={waehleOrdner} />}
          </Group>}
          {fest ? (item.unsupported || item.needs || item.problems.length ? <Group><Warnungen it={item} /></Group> : null) : (
            <ModeWahl feld={klein.value} wert={{ mode: d.mode, special: d.special ?? 0, special2: d.special2 ?? 0 }} onWahl={setSpiel} ordner={ordner} titel={tracks} titelName={titelName} mitTiteln={scan ? mitTiteln : undefined} unten={item.unsupported || item.needs || item.problems.length ? <Warnungen it={item} /> : undefined} />
          )}
        </div>
        <div class={spalte}>
          <Group><WomitZeile ws={ws} weg={weg} /></Group>
          <WegPanel key={`${weg.id}`} weg={weg.id} items={[sache]} naechste={naechste} fuss={fuss} />
        </div>
      </div>
    </div></Dialog>
  );
}

// ====================================================================== viele Karten auf einmal

/** „Viele Karten auf einmal“ (viele.ts der Linux-App, CardsPage); die Werkstatt ruft es auch auf. */
export function vieleKarten() {
  push('Viele Karten auf einmal', () => <VieleSeite />, 'karten');
}

function Abzeichen({ it }: { it: CardItem }) {
  if (it.unsupported) return <span class="badge text-bg-danger" title={it.unsupported}>passt nicht</span>;
  if (it.duplicate) return <span class="badge text-bg-warning" title="Steht weiter oben schon in der Liste.">doppelt</span>;
  if (it.problems.length || it.needs) return <span class="badge text-bg-warning" title={[...it.problems, it.needs ?? ''].join(' ').trim()}>prüfen</span>;
  return null;
}

function VieleSeite() {
  // SD-Karte gezogen oder eine andere geöffnet: die Ebene geht zu, statt alte Daten zu zeigen.
  brauchtKarte();
  useEffect(() => { behalteOhneKarte(); void loadWritten(); }, []);
  const s = card.value;
  const items = cardItems.value;
  const gewaehlt = items.filter(isSelected);
  const ordner = items.filter((i) => i.folder !== undefined);
  const weitere = items.filter((i) => i.extra && isFolderExtra(i.data));
  const spezial = items.filter((i) => i.extra && !isFolderExtra(i.data));
  const alle = items.length > 0 && gewaehlt.length === items.length;
  // „Ohne Karte“ wie der Filter in „Meine Box“: die Ordner, für die noch keine Karte gemerkt ist.
  const ohneKarte = withoutCard(writtenRecord.value, catalog.value?.id, ordner.map((i) => ({ folder: i.folder!, addedAt: catalog.value?.folders[folderName(i.folder!)]?.addedAt })));
  const ws = wege();
  const weg = gewaehlterWeg(ws);
  const alt = format20.value;
  const [fuss, setFuss] = useState<HTMLElement | null>(null);
  const unpassend = gewaehlt.filter((i) => i.unsupported);
  const kapitel = chapterHint(gewaehlt);
  const key = useKey();
  const zeile = (it: CardItem) => (
    <CheckRow key={it.key} checked={isSelected(it)} onChange={(on) => setSelected(it, on)}
      title={<span class="d-flex align-items-center gap-2">{it.folder !== undefined ? <span class="numeric dim-label text-nowrap">{nr2(it.folder)}</span> : it.data.folder === 0 ? <Icon name={symbolVon(it.data)} class="dim-label" /> : null}<span class="text-break">{it.title}</span></span>}
      subtitle={it.summary}
      suffix={
        <>
          <Abzeichen it={it} />
          {it.folder !== undefined && s ? <Knopf art="flat" icon="sliders" label={`Wie „${it.title}“ spielt, ändern`} onClick={() => ordnerArt(it.folder!)} /> : null}
          {it.extra && canRemoveExtra(it) ? <Knopf art="flat" icon="trash3" label={`„${it.title}“ entfernen`} onClick={() => removeExtraCard(it.extra!.id).catch((e) => meldeFehler(`Nicht entfernt: ${fehlerText(e)}`))} /> : null}
        </>
      } />
  );
  const menue: MenuItem[] = [
    { label: 'Spezialkarte hinzufügen …', icon: 'star', onClick: () => void spezialkarteDialog() },
    { label: 'Weitere Karten für eine Nummer …', icon: 'collection', disabled: !ordner.length, onClick: weitereKarten },
    { label: 'Karte mit freier Nummer …', icon: '123', onClick: () => void freieKarte(false) },
    { label: 'Zahlen und Bytes …', icon: 'braces', onClick: () => void freieKarte(true) },
    { label: 'Liste einfügen …', icon: 'clipboard-plus', onClick: listeEinfuegen },
    { divider: true },
    { label: 'Kartenformat für TonUINO 2.0', icon: 'clock-history', checked: alt, onClick: () => setFormat20(!alt) },
  ];
  const links = (
    <>
      {alt ? <Callout tone="info"><b>Kartenformat für TonUINO 2.0 ist an.</b> Nur für Boxen mit TonUINO 2.0. <button type="button" class="btn btn-link p-0 align-baseline" onClick={() => setFormat20(false)}>Ausschalten</button></Callout> : null}
      <Group title="Welche Karten?" desc={gewaehlt.length ? `${gewaehlt.length} ausgewählt` : 'Noch keine ausgewählt'}
        suffix={<span class="d-flex gap-1">{ohneKarte?.length ? <Knopf art="flat" onClick={() => { selectAll(items, false); selection.value = new Set(ohneKarte.map((x) => x.folder)); }}>Ohne Karte</Knopf> : null}{items.length > 1 ? <Knopf art="flat" onClick={() => selectAll(items, !alle)}>{alle ? 'Keine' : 'Alle'}</Knopf> : null}<Menu label="Mehr Karten" items={menue} /></span>}>
        {!items.length ? <Row icon="info-circle" title={s ? 'Keine Nummern auf der SD-Karte.' : 'Keine Karten in der Liste.'} /> : null}
        {/* Ohne SD-Karte ist die Liste erst leer: die zwei Wege hinein stehen da, statt nur im Menü. */}
        {!items.length && !s ? <><Row icon="123" title="Karte mit freier Nummer …" chevron onClick={() => void freieKarte(false)} /><Row icon="star" title="Spezialkarte hinzufügen …" chevron onClick={() => void spezialkarteDialog()} /></> : null}
        {ordner.map(zeile)}
      </Group>
      {weitere.length ? <Group title="Weitere Karten für Nummern">{weitere.map(zeile)}</Group> : null}
      {spezial.length ? <Group title="Spezialkarten">{spezial.map(zeile)}</Group> : null}
    </>
  );
  const rechts = (
    <>
      <Group>
        <WomitZeile ws={ws} weg={weg} />
        {unpassend.length ? <Row icon="exclamation-octagon" iconTone="danger" title={unpassend.length === 1 ? `„${unpassend[0].title}“: ${unpassend[0].unsupported}` : `${unpassend.length} Karten passen nicht zur Box: ${unpassend.map((i) => i.title).join(', ')}.`} suffix={<Knopf art="flat" onClick={() => unpassend.forEach((i) => setSelected(i, false))}>Abwählen</Knopf>} /> : null}
        {gewaehlt.filter((i) => i.problems.length || (i.needs && !i.unsupported)).map((i) => <Row key={i.key} icon="exclamation-triangle" iconTone="warning" title={i.title} subtitle={[...i.problems, i.needs ?? ''].join(' ').trim()} />)}
        {/* Kapitel einer Geschichte auf Karten, die nur eins davon spielen: eine Zeile für alle gewählten Nummern. */}
        {kapitel ? <Row icon="exclamation-triangle" iconTone="warning" title={kapitel.title} subtitle={kapitel.text} suffix={canTakeMode() ? <Knopf onClick={() => void playInOrder(kapitel.items, key).catch((e) => meldeFehler(`Nicht gespeichert: ${fehlerText(e)}`))}>{kapitel.button}</Knopf> : undefined} /> : null}
      </Group>
      {gewaehlt.length ? <WegPanel key={weg.id} weg={weg.id} items={gewaehlt} fuss={fuss} /> : <p class="dim-label">Keine Karte ausgewählt.</p>}
    </>
  );
  // Zwei Spalten erst, wenn beide Platz haben; die Breite kommt als Signal aus fenster.tsx und folgt dem Fenster.
  // Schmal steht „Karte einrichten mit“ über der langen Liste, nicht erst nach allen Karten.
  const breit = !mittel.value;
  return (
    <Page titel="Viele Karten auf einmal" fest={schreibtGerade.value} voll={breit} breit={!breit} unten={mitFuss(weg.id, gewaehlt) && gewaehlt.length ? <div ref={setFuss} class="d-flex flex-wrap gap-2 justify-content-center p-2 border-top fuss-sicher" /> : undefined}><div class="bs-karte">
      {breit ? (
        <div class="row g-5 mx-auto" style={{ maxWidth: 1400 }}>
          <div class="col-6">{links}</div>
          <div class="col-6">{rechts}</div>
        </div>
      ) : <>{rechts}{links}</>}
    </div></Page>
  );
}

// ====================================================================== Aufruf

/**
 * Karte einrichten. `nr`: für diese Nummer; `opts`: eine Spezialkarte oder weitere Karte (Daten und Name).
 * Without both (main menu): always the dialog for one card with the number from last time, with "Andere Karte" and
 * "Viele Karten", like GTK (main.ts:917). The selection does not count here: "Sticker drucken" sets it
 * and every card added to the list gets selected.
 */
export function karteEinrichten(nr?: number, _?: undefined, opts?: { data: CardData; label: string }) {
  void dialog((zu) => <KarteDialog nr={nr} fest={opts} zu={zu} />);
}

/** "Karten einrichten" for the further cards just selected (episodes in a folder): several in "Viele Karten", one in the dialog for it. */
export function karteFuerAuswahl() {
  const gewaehlt = cardItems.value.filter(isSelected);
  if (gewaehlt.length > 1) return vieleKarten();
  const it = gewaehlt[0];
  if (it && it.folder === undefined) karteEinrichten(undefined, undefined, { data: it.data, label: it.title });
  else karteEinrichten(it?.folder);
}

// ====================================================================== Fotos und Proben

/** Ein erfundener NFC-Leser im Speicher, nur für Fotos und Klick-Proben: window.__bsLeser legt Karten auf und nimmt sie weg. */
function probeLeser() {
  const p = platform.value;
  if (!p || (p.nfc as any).probe) return;
  let karte: { uid: string; data: Uint8Array } | null = null;
  let n = 0;
  const nfc: NfcAccess & { probe: true } = {
    probe: true, supported: true,
    listReaders: async () => ['Probe-Leser'],
    waitForCard: async (_r, ms) => { const bis = Date.now() + ms; while (Date.now() < bis) { if (karte) return { uid: karte.uid, type: 'mifare-classic-1k' }; await sleep(100); } return null; },
    read: async () => { if (!karte) throw Object.assign(new Error('Keine Karte auf dem Leser.'), { code: 'no-card' }); return { uid: karte.uid, type: 'mifare-classic-1k', data: karte.data }; },
    write: async (_r, data) => { if (!karte) throw new Error('Keine Karte auf dem Leser.'); karte.data = new Uint8Array(data); },
  };
  (window as any).__bsLeser = { auflegen: (hex?: string) => { karte = { uid: `04A1B2${(++n).toString(16).padStart(2, '0')}`, data: hex ? Uint8Array.from(hex.match(/../g)!.map((h) => parseInt(h, 16))) : new Uint8Array(16) }; }, weg: () => { karte = null; }, karte: () => karte && [...karte.data].map((b) => b.toString(16).padStart(2, '0')).join('') };
  platform.value = { ...p, nfc, capabilities: { ...p.capabilities, nfcReader: true } };
}

function fotoViele() { selection.value = new Set([1, 4, 7, 9]); extraSelection.value = new Set(); vieleKarten(); }
fotoModus('viele', fotoViele);
fotoModus('karte', (a) => {
  if (a === 'probeleser') { probeLeser(); chooseCardMethod('reader'); return karteEinrichten(5); }
  if (a === 'viele') return fotoViele();
  if (a === 'frei') return void freieKarte(false);
  if (a === 'liste') return listeEinfuegen();
  if (a === 'art') return ordnerArt(9);
  if (a === 'weitere') return weitereKarten();
  if (a && /^(box|reader|qr|wifi|usb)$/.test(a)) chooseCardMethod(a as CardMethod);
  karteEinrichten(Number(a) || 9);
});

