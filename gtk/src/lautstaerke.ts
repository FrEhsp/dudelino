// „Lautstärke anpassen“ für mehrere gewählte Ordner: ein Lauf im Hintergrund, Ordner für Ordner gemessen, angepasst und
// geprüft wie im Dialog eines einzelnen Ordners (src/features/box/levelMany.ts). Oben in der Kopfleiste steht der Stand.
import type { Fenster } from './main';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { folderLabel, plural } from '../../src/app/format';
import { card, openCardKey, plat, settings, workOnCard } from '../../src/app/state';
import { writeGuard } from '../../src/app/writeguard';
import { folderName } from '../../src/core/tonuino/sd';
import { sdWords } from '../../src/core/tonuino/sdwords';
import { levelNote, levelOffsetOf } from '../../src/features/box/levelOffset';
import { isMp3 } from '../../src/features/box/tagWrite';
import { afterRewrite } from '../../src/features/box/trackEdit';
import type { LevelledFolder } from '../../src/features/box/levelMany';
import { aufgabe } from './hintergrund';

/** Höchstens ein Lauf: zwei auf derselben SD-Karte wären nur langsamer. */
let laeuft = false;

export async function vieleAngleichen(f: Fenster, nrn: number[]) {
  if (!nrn.length || f.wartet()) return;
  if (laeuft) { f.meldung('Die Lautstärke wird gerade angepasst.'); return; }
  const key = openCardKey();
  const titel = (n: number) => f.regalDaten.find((s) => s.number === n)?.title || `Ordner ${folderName(n)}`;
  const eintrag = (n: number) => card.peek()?.catalog?.folders[folderName(n)];
  const eigene = nrn.filter((n) => levelOffsetOf(eintrag(n)) !== 0);
  const text = [
    'Jeder Ordner wird gemessen und so laut wie die anderen. Lieder aus verschiedenen Alben werden einzeln angepasst, ein Album als Ganzes.',
    eigene.length ? `${eigene.slice(0, 3).map((n) => `„${titel(n)}“ bleibt ${levelNote(levelOffsetOf(eintrag(n)))}`).join(', ')}${eigene.length > 3 ? ` und ${eigene.length - 3} weitere` : ''}.` : '',
    settings.peek().boostQuietMp3 ? 'Sehr leise Titel werden neu umgewandelt, etwas Klangqualität geht verloren. Alle anderen ändern sich ohne Verlust.' : '',
  ].filter(Boolean).join('\n\n');
  if (!(await f.frage(`Lautstärke von ${plural(nrn.length, 'Ordner', 'Ordnern')} anpassen?`, text, 'Anpassen', Adw.ResponseAppearance.SUGGESTED))) return;
  if (laeuft || f.wartet()) return;
  laeuft = true;
  const ctl = new AbortController();
  let ruht: number | null = null, stand = '';
  const zeile = () => `${stand}${ctl.signal.aborted ? ' Wird noch fertig gemacht, dann ist Schluss.' : ''}`;
  let anteil = 0;
  const lauf = aufgabe('Lautstärke wird angepasst', { anhalten: () => { ctl.abort(); lauf.stand(anteil, zeile(), true); } });
  const ruhe = (n: number | null) => {
    if (ruht === n) return;
    const alt = ruht; ruht = n;
    if (alt !== null) f.ruhe([alt], false);
    if (n !== null) f.ruhe([n], true, 'angepasst');
  };
  let ergebnis: { folders: LevelledFolder[]; stopped: boolean } = { folders: [], stopped: true };
  try {
    const { levelFolders } = await import('../../src/features/box/levelMany');
    ergebnis = await levelFolders(nrn, {
      audio: plat().audio, boostQuietMp3: settings.peek().boostQuietMp3, bitrateKbps: settings.peek().bitrateKbps, signal: ctl.signal,
      folder: (n) => {
        const o = card.peek()?.scan?.folders.find((x) => x.number === n);
        return o && { name: o.name, files: o.tracks.map((t) => t.name).filter(isMp3), entry: eintrag(n) };
      },
      onCard: async (n, work) => {
        ruhe(n);
        try { await writeGuard.during('tracks', () => workOnCard(key, (root) => work(root))); }
        finally { ruhe(null); }
      },
      // Spielt gerade ein Titel daraus: anhalten, die Datei wird ersetzt.
      beforeWrite: (n) => f.stoppeWenn(f.imOrdner(n)),
      afterWrite: async (n, dir, run) => {
        const vorher = card.peek()?.scan?.folders.find((x) => x.number === n);
        if (vorher) await afterRewrite(dir, n, vorher, run.written, key);
      },
      onProgress: (p) => {
        anteil = (p.done + p.fraction) / p.total;
        stand = `Ordner ${folderLabel(p.folder)} wird ${p.step === 'measure' ? 'gemessen' : 'angepasst'}, ${p.done + 1} von ${p.total}.`;
        lauf.stand(anteil, zeile());
      },
    });
  } catch (e) {
    f.meldung(`Lautstärke anpassen hat nicht geklappt: ${sdWords(e?.message ?? String(e))}`, { fehler: true });
    return;
  } finally {
    ruhe(null); lauf.fertig(); laeuft = false;
  }
  melden(f, nrn, ergebnis, titel);
}

function melden(f: Fenster, nrn: number[], { folders, stopped }: { folders: LevelledFolder[]; stopped: boolean }, titel: (n: number) => string) {
  const zahl = (o: LevelledFolder['outcome']) => folders.filter((x) => x.outcome === o).length;
  const geaendert = zahl('changed'), passte = zahl('already'), fehler = folders.find((x) => x.error);
  const saetze: string[] = [];
  if (geaendert) saetze.push(`${plural(geaendert, 'Ordner', 'Ordner')} angepasst${passte ? `, ${passte} ${passte === 1 ? 'war' : 'waren'} schon richtig` : ''}.`);
  else if (passte) saetze.push(passte === nrn.length ? `Alle ${passte} Ordner waren schon richtig.` : `${plural(passte, 'Ordner war', 'Ordner waren')} schon richtig.`);
  const offen = nrn.length - folders.length;
  if (fehler) saetze.unshift(`Bei „${titel(fehler.number)}“ aufgehört: ${sdWords(fehler.error!).replace(/\.$/, '')}.`);
  else if (stopped) saetze.unshift('Angehalten.');
  if (offen) saetze.push(`${plural(offen, 'Ordner blieb', 'Ordner blieben')}, wie ${offen === 1 ? 'er war' : 'sie waren'}.`);
  const zeilen = folders.map((x) => ({ x, was: grund(f, x) })).filter((z) => z.was);
  if (zeilen.length && !fehler) saetze.push(`${plural(zeilen.length, 'Ordner', 'Ordner')} nicht ganz.`);
  if ((__PROBEN__ ? GLib.getenv('TONUINO_DEBUG') : null)) printerr(`LAUT ${JSON.stringify(folders.map((x) => [x.number, x.outcome, x.run.written.length, x.converted, x.unread.length]))}`);
  f.meldung(saetze.join(' ') || 'Nichts geändert.', { fehler: !!fehler || zeilen.length > 0, ...(zeilen.length ? { aktion: { label: 'Anzeigen', run: () => liste(f, zeilen, titel) } } : {}) });
}

/** Warum ein Ordner nicht (ganz) angepasst ist; leer, wenn alles gut ist. */
function grund(f: Fenster, x: LevelledFolder): string {
  const n = x.run.written.length, teile: string[] = [];
  const namen = (l: { file: string; reason?: string }[]) => l.slice(0, 5).map((t) => `${t.file}${t.reason ? ` (${t.reason.replace(/\.$/, '')})` : ''}`).join(', ') + (l.length > 5 ? ` und ${l.length - 5} weitere` : '');
  if (x.error) teile.push(`${n ? `Nur ${plural(n, 'Titel', 'Titel')} angepasst` : 'Nichts geändert'}: ${sdWords(x.error).replace(/\.$/, '')}.`);
  if (x.outcome === 'gone') teile.push('Nicht mehr auf der SD-Karte.');
  if (x.outcome === 'quiet') teile.push('Bleibt leiser: lauter geht nur mit „Leise MP3-Dateien lauter machen“ (Einstellungen).');
  if (x.outcome === 'silent' && !x.unread.length) teile.push('Keine MP3-Dateien darin.');
  if (x.unread.length) teile.push(`Nicht lesbar, unverändert: ${namen(x.unread.map((file) => ({ file })))}.`);
  if (x.run.left.length) teile.push(`Unverändert geblieben: ${namen(x.run.left)}.`);
  return teile.join('\n');
}

function liste(f: Fenster, zeilen: { x: LevelledFolder; was: string }[], titel: (n: number) => string) {
  const d = new Adw.PreferencesDialog({ title: 'Lautstärke anpassen', search_enabled: false, content_width: 560 });
  const s = new Adw.PreferencesPage(), g = new Adw.PreferencesGroup();
  for (const z of zeilen) {
    const r = new Adw.ActionRow({ use_markup: false, title: `Ordner ${folderLabel(z.x.number)}, ${titel(z.x.number)}`, subtitle: z.was, title_lines: 0, subtitle_lines: 0, activatable: z.x.outcome !== 'gone' });
    r.connect('activated', () => { d.force_close(); f.zeigeTitel(z.x.number, ''); });
    g.add(r);
  }
  s.add(g); d.add(s); d.present(f.win);
}
