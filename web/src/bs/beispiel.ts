// „Beispiel ansehen“ auf der Startseite: eine erfundene Box im Arbeitsspeicher zum Ausprobieren, ohne SD-Karte.
// Sie ist eine gewöhnliche offene SD-Karte (openVolume) über MemDir (platform/memory.ts), alles darin geht wie sonst.
// Nichts davon bleibt: solange sie offen ist, schreibt die App auch in keinen Speicher des Browsers (IndexedDB über
// keepInMemoryOnly(), localStorage über FluechtigerSpeicher). Zurück zum Start geht es mit einem Neuladen: so ist auch
// alles weg, was die App sich gemerkt hat (Blatt, Aussehen, Einstellungen).
// Titel und Namen sind erfunden, die Cover sind die eigenen Motive der App (core/stickers/motifs.ts), die Titel sind
// still und entstehen hier (alle teilen sich ein Stück von 240 kB): zu laden ist nur dieser Teil der App.
import { holdMemories } from '../../../src/app/remembered';
import { openVolume } from '../../../src/app/state';
import { toCss } from '../../../src/core/stickers/color';
import type { MotifId } from '../../../src/core/stickers/motifs';
import { newCatalog, serializeCatalog, type CatalogFolder, type ContentKind } from '../../../src/core/tonuino/catalog';
import type { CoverMap } from '../../../src/core/tonuino/covers';
import { TNG_SYSTEM_SOUNDS } from '../../../src/core/tonuino/systemsounds';
import { drawMotif, motifGround, motifInk } from '../../../src/features/stickers/bildkarte';
import { memDir, type MemTree } from '../../../src/platform/memory';
import { keepInMemoryOnly } from '../../../src/platform/web/idb';
import { beispielOffen } from './fenster';

interface Ordner { titel: string; von: string; art: ContentKind; mode: number; motiv: MotifId; titelNamen: string[] }
const kapitel = (n: number) => Array.from({ length: n }, (_, i) => `Kapitel ${i + 1}`);
/** Erfundene Ordner. `mode`: die Abspielart der Karte (core/tonuino/modes.ts), 5 = der Reihe nach mit Merken, 2 = Album, 3 = Party. */
const ORDNER: Ordner[] = [
  { titel: 'Kater Moritzel angelt', von: 'Beispiel-Hörspiel', art: 'hoerspiel', mode: 5, motiv: 'cat', titelNamen: ['Der rostige Haken', 'Ein Stiefel beißt an', 'Regen am Steg'] },
  { titel: 'Lieder für die Wanne', von: 'Die Quietschenten', art: 'lieder', mode: 2, motiv: 'fish', titelNamen: ['Schaum bis zum Kinn', 'Wasserhahn-Walzer', 'Der Stöpsel ist weg', 'Handtuchlied'] },
  { titel: 'Die Laterne vom Mondhügel', von: 'Beispiel-Hörbuch', art: 'hoerbuch', mode: 5, motiv: 'moon', titelNamen: kapitel(8) },
  { titel: 'Hund Knäuel im Schnee', von: 'Beispiel-Hörspiel', art: 'hoerspiel', mode: 5, motiv: 'dog', titelNamen: ['Spuren im Garten', 'Der eingefrorene Ball', 'Wärmflasche für alle'] },
  { titel: 'Mitsingen am Morgen', von: 'Die Zahnputzbande', art: 'lieder', mode: 3, motiv: 'sing', titelNamen: ['Socken suchen', 'Müsli im Takt', 'Jacke an, Tür auf', 'Pfützen zählen', 'Winken'] },
  { titel: 'Rosinchen sucht den Regen', von: 'Beispiel-Hörbuch', art: 'hoerbuch', mode: 5, motiv: 'pig', titelNamen: kapitel(6) },
  { titel: 'Vögel vor dem Fenster', von: 'Gartengeräusche', art: 'wissen', mode: 2, motiv: 'bird', titelNamen: ['Früh um fünf', 'Am Futterhaus', 'Streit in der Hecke'] },
  { titel: 'Oma erzählt von früher', von: 'Selbst aufgenommen', art: 'sonstiges', mode: 5, motiv: 'mic', titelNamen: ['Der Weg zur Schule', 'Kirschen klauen', 'Das erste Fahrrad'] },
];

/** Still, 1 kB je Sekunde (MPEG-2.5 Layer III, 8 kbit/s, 8 kHz, mono): Rahmen zu 72 Byte und 72 ms ohne Inhalt. */
const RAHMEN = 72;
function stille(sekunden: number): Uint8Array {
  const rahmen = Math.ceil((sekunden * 1000) / RAHMEN);
  const out = new Uint8Array(rahmen * RAHMEN);
  for (let i = 0; i < rahmen; i++) out.set([0xff, 0xe3, 0x18, 0xc0], i * RAHMEN);
  return out;
}

const PX = 480;
/** Ein Cover: ein Motiv der App auf seiner Farbe, wie auf der Bildkarte. */
async function cover(motiv: MotifId): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  const g = c.getContext('2d')!;
  const grund = motifGround(motiv);
  g.fillStyle = toCss(grund);
  g.fillRect(0, 0, PX, PX);
  const gleich = (x: number) => x;
  drawMotif(g, motiv, PX * 0.17, PX * 0.17, PX * 0.66, motifInk(grund), gleich, gleich, 1, grund);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.85));
  return new Uint8Array(await blob!.arrayBuffer());
}

/** localStorage, solange die Beispiel-Box offen ist: liest, was da ist, und behält Änderungen für sich. */
class FluechtigerSpeicher implements Storage {
  private m = new Map<string, string>();
  constructor(von: Storage) { for (let i = 0; i < von.length; i++) { const k = von.key(i)!; this.m.set(k, von.getItem(k)!); } }
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

/** Öffnet die Beispiel-Box. */
export async function beispielOeffnen(): Promise<void> {
  if (beispielOffen.peek()) return;
  const lang = stille(240);
  const kurz = lang.subarray(0, RAHMEN * 14);
  const nr = (n: number, stellen: number) => String(n).padStart(stellen, '0');
  const tree: Record<string, MemTree> = {};
  const covers: CoverMap = new Map();
  const catalog = newCatalog('Beispiel-Box', 'tng');
  catalog.id = 'beispiel';
  const jetzt = Date.now();
  await Promise.all(ORDNER.map(async (o, i) => {
    const name = nr(i + 1, 2);
    const dateien: Record<string, Uint8Array> = {};
    const tracks: CatalogFolder['tracks'] = o.titelNamen.map((title, t) => {
      const file = `${nr(t + 1, 3)}.mp3`;
      // Zwischen gut einer und vier Minuten, immer dieselbe Länge für denselben Titel.
      const rahmen = Math.round(((75 + ((i * 53 + t * 37) % 165)) * 1000) / RAHMEN);
      dateien[file] = lang.subarray(0, rahmen * RAHMEN);
      return { file, title, durationSec: (rahmen * RAHMEN) / 1000, size: rahmen * RAHMEN };
    });
    tree[name] = dateien;
    covers.set(`${name}.jpg`, await cover(o.motiv));
    catalog.folders[name] = { title: o.titel, artist: o.von, kind: o.art, card: { mode: o.mode }, tracks, cover: `${name}.jpg`, addedAt: jetzt, updatedAt: jetzt };
  }));
  const sortiert: MemTree = {};
  for (const k of Object.keys(tree).sort()) sortiert[k] = tree[k];
  // Die Systemansagen wie auf jeder fertigen SD-Karte: sonst fehlten sie in „Noch zu tun“.
  for (const d of ['mp3', 'advert'] as const) sortiert[d] = Object.fromEntries(TNG_SYSTEM_SOUNDS[d].map((n) => [`${nr(n, 4)}.mp3`, kurz]));
  const root = memDir(sortiert, 'BEISPIEL');
  await root.write('tonuino-studio.json', new TextEncoder().encode(serializeCatalog(catalog)));
  // Ab hier bleibt nichts mehr hängen.
  keepInMemoryOnly();
  holdMemories();
  try { Object.defineProperty(window, 'localStorage', { configurable: true, value: new FluechtigerSpeicher(window.localStorage) }); } catch { /* gesperrt: dann ist auch nichts zu schreiben */ }
  await openVolume({ id: 'beispiel', label: 'Beispiel-Box', root, canEject: false, example: true, exampleCovers: covers, info: { fsType: 'vfat', totalBytes: 16e9, freeBytes: 15.4e9, removable: true } });
}
