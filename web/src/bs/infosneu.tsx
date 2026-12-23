// „Infos neu suchen …“ und der Interpret, der ein Liedtitel ist (wie fach.ts der GTK-App 0.4.39, Frank 14.11.2026).
import { card, openCardKey, updateCatalog } from '../app/state';
import { readTrackInfo, type TrackInfo } from '../core/library/tags';
import { checkedArtist, tidyName } from '../core/library/tidy';
import { discoverFolder } from '../features/box/discover';
import { emptyEntry } from '../features/box/shownRows';
import { darfAendern } from './fachdialoge';
import { dialog, fehlerText, meldeFehler, meldung } from './fenster';
import { Dialog, Knopf } from './ui';

type Wahl = 'nur' | 'ja';

/**
 * Name und Interpret noch einmal aus den Titel-Infos der Dateien vorschlagen (Frank: „wie kann ich das nochmal
 * automatisch suchen lassen“), wie beim Einlesen fremder Ordner; der Interpret nie aus einem Liedtitel.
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
  const neuName = ohneAlbum && e?.title?.trim() ? e.title : v.entry.title, neuWer = v.entry.artist;
  if (neuName === e?.title && (neuWer ?? '') === (e?.artist ?? '')) { meldung('Die Titel-Infos sagen dasselbe.'); return; }
  const wahl = await dialog<Wahl>((zu) => (
    <Dialog titel="Infos aus den Dateien" zu={() => zu()} groesse="sm"
      footer={<><Knopf onClick={() => zu()}>Abbrechen</Knopf><Knopf onClick={() => zu('nur')}>Nur Interpret</Knopf><Knopf art="suggested" onClick={() => zu('ja')}>Übernehmen</Knopf></>}>
      <p class="m-0">Name: {neuName || 'keiner'}<br />Interpret: {neuWer || 'keiner'}</p>
    </Dialog>
  ));
  if (!wahl) return;
  await updateCatalog((k) => {
    const x = k.folders[name] ?? (k.folders[name] = emptyEntry(nr));
    if (wahl === 'ja') x.title = neuName;
    x.artist = neuWer;
    x.updatedAt = Date.now();
  }, { touchFolders: e ? [] : [nr], key }).catch((err) => meldeFehler(`Speichern hat nicht geklappt: ${fehlerText(err)}`));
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
