// „Infos neu suchen …“ und der Interpret, der ein Liedtitel ist.
import { signal } from '@preact/signals';
import { card, openCardKey, updateCatalog } from '../../../src/app/state';
import { readTrackInfo, type TrackInfo } from '../../../src/core/library/tags';
import { checkedArtist, tidyName } from '../../../src/core/library/tidy';
import { discoverFolder, nameFromTags, type Discovered } from '../../../src/features/box/discover';
import { folderName } from '../../../src/core/tonuino/sd';
import { emptyEntry } from '../../../src/features/box/shownRows';
import { darfAendern } from './fachdialoge';
import { dialog, fehlerText, meldeFehler, meldung } from './fenster';
import { grundFuer } from './kartenwechsel';
import { klangDa, klangDialog } from './klang';
import { soundIntoFolder } from '../../../src/features/box/soundFolder';
import { rowsWithTags } from '../../../src/features/cards/trackTitles';
import { plural } from '../../../src/app/format';
import { laufDialog, type Lauf } from './papierkorb';
import { aendereMitRueckgaengig } from './ruecknahme';
import { Dialog, Group, Knopf, Row } from './ui';

type Wahl = 'nur' | 'ja';

/**
 * Name und Interpret noch einmal aus den Titel-Infos der Dateien vorschlagen, wie beim Einlesen fremder Ordner; der Interpret nie aus einem Liedtitel.
 */
export async function infosNeuSuchen(nr: number) {
  const c = card.peek();
  if (!c?.scan || c.status !== 'ready' || !darfAendern()) return;
  const key = openCardKey();
  let v;
  try { v = await discoverFolder(c.volume.root, c.scan, nr); }
  catch (e) { meldeFehler(`Die Titel-Infos ließen sich nicht lesen: ${fehlerText(e)}`); return; }
  if (!v) { meldung('In diesem Ordner sind keine Titel.'); return; }
  const name = c.scan.folders.find((f) => f.number === nr)?.name;
  if (!name) return;
  const e = card.peek()?.catalog?.folders[name];
  // Ohne Album in den Titel-Infos hieße er nur „Ordner 03“: dann bleibt der Name, wie er ist.
  const ohneAlbum = v.entry.title === `Ordner ${name}`;
  const neuName = ohneAlbum && e?.title?.trim() ? e.title : v.entry.title, alterName = e?.title || `Ordner ${name}`;
  // Nichts Gefundenes löscht nichts: der eingetragene Interpret bleibt.
  const alterWer = e?.artist, neuWer = v.entry.artist || alterWer;
  const andererName = neuName !== alterName, andererWer = (neuWer ?? '') !== (alterWer ?? '');
  // Die Dateien wissen nichts Neues: dann am Klang.
  if (!andererName && !andererWer) { if (!ordnerAmKlang(nr, name, 'In den Titel-Infos der Dateien steht nichts Neues.')) meldung('Die Titel-Infos sagen dasselbe.'); return; }
  const wahl = await dialog<Wahl>((zu) => (
    <Dialog titel="Infos aus den Dateien" zu={() => zu()} groesse="sm"
      footer={<><Knopf onClick={() => zu()}>Abbrechen</Knopf>{andererName && andererWer ? <Knopf onClick={() => zu('nur')}>Nur Interpret</Knopf> : null}<Knopf art="suggested" onClick={() => zu('ja')}>Übernehmen</Knopf></>}>
      <Group>
        {andererName ? <Row title={neuName} subtitle={`Name, bisher „${alterName}“`} /> : null}
        {andererWer ? <Row title={neuWer!} subtitle={alterWer ? `Interpret, bisher „${alterWer}“` : 'Interpret, bisher keiner'} /> : null}
      </Group>
      {v.entry.artist ? null : <p class="caption dim-label m-0">Die Titel-Infos nennen keinen Interpreten.</p>}
    </Dialog>
  ));
  if (!wahl) return;
  await aendereMitRueckgaengig([nr], (k) => {
    const x = k.folders[name] ?? (k.folders[name] = emptyEntry(nr));
    if (wahl === 'ja') x.title = neuName;
    x.artist = neuWer;
    x.updatedAt = Date.now();
  }, { touchFolders: e ? [] : [nr], key }).then((rueck) => { if (rueck) meldung(wahl === 'ja' && andererName ? `Der Ordner heißt jetzt „${neuName}“` : 'Interpret übernommen', rueck, 10); }, (err) => meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(err)}`));
}

/** Die Titel des Ordners am Klang erkennen; was angehakt ist, kommt in die Übersicht, an den Dateien ändert sich nichts. */
function ordnerAmKlang(nr: number, name: string, hinweis: string): boolean {
  const c = card.peek(), f = c?.scan?.folders.find((x) => x.number === nr), e = c?.catalog?.folders[name];
  const key = openCardKey(), rows = f ? rowsWithTags(f, e, new Map()) : [];
  if (!c || !klangDa() || !rows.length) return false;
  klangDialog({
    hinweis,
    titel: rows.map((r) => ({ file: r.file, durationSec: r.durationSec, quelle: async () => (await c.volume.root.dir(name)).source(r.file) })),
    entwurf: { artist: { value: e?.artist ?? '' }, tracks: rows.map((r) => ({ file: r.file, number: r.number, writable: true, guessed: !!r.titleAuto, title: { value: r.untitled ? '' : r.title }, track: { value: '' }, artist: null, album: null })) },
    uebernehmen: (l) => void aendereMitRueckgaengig([nr], (k) => {
      const x = k.folders[name] ?? (k.folders[name] = emptyEntry(nr));
      soundIntoFolder(x, l, rows);
      x.updatedAt = Date.now();
    }, { touchFolders: e ? [] : [nr], key }).then((rueck) => { if (rueck) meldung(`${plural(l.length, 'Titelname', 'Titelnamen')} am Klang erkannt`, rueck, 10); }, (err) => meldeFehler(`Die Namen ließen sich nicht speichern: ${fehlerText(err)}`)),
  });
  return true;
}

/**
 * „Alle benennen“ in „Noch zu tun“: Ordner ohne Namen (mit einem anderen Programm kopiert) bekommen Name, Interpret und
 * Titelnamen aus den Titel-Infos ihrer Dateien. Was schon eingetragen ist, bleibt. An den Dateien ändert sich nichts.
 */
export async function ordnerBenennen(nummern: readonly number[]) {
  const c = card.peek();
  if (!c?.scan || c.status !== 'ready' || !darfAendern()) return;
  const key = openCardKey(), stop = new AbortController();
  const stand = signal<Lauf | null>(null), ende = laufDialog('Ordner benennen', stand);
  const gefunden: Discovered[] = [];
  try {
    for (const [i, nr] of nummern.entries()) {
      stand.value = { text: `Titel-Infos lesen … Ordner ${i + 1} von ${nummern.length}`, wert: i / nummern.length, anhalten: () => stop.abort() };
      const v = await discoverFolder(c.volume.root, c.scan, nr, stop.signal);
      if (v && v.entry.title !== `Ordner ${folderName(nr)}`) gefunden.push(v);
    }
    stop.signal.throwIfAborted();
    const grund = grundFuer(key);
    if (grund) throw new Error(grund);
    ende();
    if (!gefunden.length) { meldung('In den Titel-Infos stehen keine Namen'); return; }
    let n = 0;
    const rueck = await aendereMitRueckgaengig(gefunden.map((v) => v.folder), (k) => { n = gefunden.filter((v) => nameFromTags(k, folderName(v.folder), v.entry)).length; }, { touchFolders: gefunden.map((v) => v.folder), key });
    const rest = nummern.length - n;
    meldung(`${n} Ordner benannt${rest ? `, bei ${rest} ${rest === 1 ? 'steht' : 'stehen'} kein Name in den Titel-Infos` : ''}`, rueck ?? undefined, rueck ? 10 : undefined);
  } catch (e) {
    ende();
    if (stop.signal.aborted) meldung('Angehalten, nichts geändert');
    else meldeFehler(`Benennen hat nicht geklappt: ${fehlerText(e)}`);
  }
}

const geprueft = new Set<string>();

/**
 * Steht als Interpret ein Liedtitel des Ordners da (alte Versionen nahmen den von Titel 1: „Rolltreppenmax“ statt
 * Bummelkasten), wird er durch den aus allen Titel-Infos ersetzt, oder leer. Ein von Hand getippter bleibt.
 * Einmal je Karte, Ordner und Interpret; nur auf der eingesteckten SD-Karte.
 */
export async function interpretPruefen(nr: number) {
  const c = card.peek();
  if (!c?.scan || c.status !== 'ready' || c.volume.access === 'snapshot') return;
  const f = c.scan.folders.find((x) => x.number === nr);
  const e = f ? c.catalog?.folders[f.name] : undefined;
  const alt = tidyName(e?.artist);
  if (!f || !e || !alt || f.tracks.length < 2) return;
  const k = `${c.volume.id}|${f.name}|${alt}`;
  if (geprueft.has(k)) return;
  geprueft.add(k);
  const key = openCardKey();
  const gleich = (a?: string) => !!a && a.trim().toLocaleLowerCase('de') === alt.toLocaleLowerCase('de');
  // Nur lesen, wenn ein Titel so heißt: sonst bleibt alles, wie es ist.
  const titel = new Map(e.tracks.map((t) => [t.file.toLowerCase(), t.title]));
  if (!f.tracks.some((t) => gleich(titel.get(t.name.toLowerCase())))) return;
  let infos: TrackInfo[];
  try {
    const dir = await c.volume.root.dir(f.name);
    infos = [];
    for (const t of f.tracks) {
      try { infos.push(await readTrackInfo(await dir.source(t.name), { cover: false })); }
      catch { infos.push({ title: titel.get(t.name.toLowerCase()) } as TrackInfo); }
    }
  } catch { return; }
  const jetzt = card.peek();
  if (jetzt?.volume.id !== c.volume.id || jetzt.status !== 'ready') return;
  const neu = checkedArtist(alt, infos.map((i, n) => ({ title: i.title ?? titel.get(f.tracks[n].name.toLowerCase()), artist: i.artist, albumArtist: i.albumArtist })));
  if (neu === alt) return;
  await updateCatalog((kat) => {
    const x = kat.folders[f.name];
    if (x && tidyName(x.artist) === alt) { x.artist = neu; x.updatedAt = Date.now(); }
  }, { key }).catch(() => undefined);
}
