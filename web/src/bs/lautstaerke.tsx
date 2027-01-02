// „Lautstärke anpassen“ für mehrere gewählte Ordner wie lautstaerke.ts der Linux-App: Ordner für Ordner gemessen, angepasst und
// geprüft wie im Dialog eines einzelnen Ordners (features/box/levelMany.ts). Im Browser steht der Stand im Dialog.
import { useEffect, useRef, useState } from 'preact/hooks';
import { folderLabel, plural } from '../../../src/app/format';
import { card, openCardKey, plat, settings, workOnCard } from '../../../src/app/state';
import { writeGuard } from '../../../src/app/writeguard';
import type { ShelfItem } from '../../../src/core/tonuino/catalog';
import { sdWords } from '../../../src/core/tonuino/sdwords';
import type { LevelledFolder } from '../../../src/features/box/levelMany';
import { levelNote, levelOffsetOf } from '../../../src/features/box/levelOffset';
import { isMp3 } from '../../../src/features/box/tagWrite';
import { afterRewrite } from '../../../src/features/box/trackEdit';
import { AnhaltenKnopf, darfAendern, Fortschritt, imOrdner, stoppeWenn } from './fachdialoge';
import { dialog, fehlerText, meldung, nachladen, popZu, tab } from './fenster';
import { fachWechseln } from './kartenteil';
import { Callout, Dialog, Group, Knopf, Row } from './ui';

const name = (s?: ShelfItem) => (s ? s.title || `Ordner ${s.name}` : '');

export function vieleAngleichen(ordner: readonly ShelfItem[]) {
  if (!ordner.length || !darfAendern()) return;
  void dialog((zu) => <LautDialog ordner={ordner} zu={() => zu()} />, { karte: true });
}

type Stand = { k: 'frage' } | { k: 'laeuft'; text: string; wert: number; halt: boolean } | { k: 'fertig'; text: string; zeilen: { x: LevelledFolder; was: string }[]; fehler: boolean };

function LautDialog({ ordner, zu }: { ordner: readonly ShelfItem[]; zu: () => void }) {
  const [st, setSt] = useState<Stand>({ k: 'frage' });
  const ab = useRef<AbortController | null>(null);
  useEffect(() => () => ab.current?.abort(), []);
  const von = (n: number) => ordner.find((s) => s.number === n);
  const eigene = ordner.filter((s) => levelOffsetOf(s.entry) !== 0);
  const paket = card.peek()?.volume.access === 'snapshot';

  const los = async () => {
    const ctl = (ab.current = new AbortController()), key = openCardKey();
    setSt({ k: 'laeuft', text: 'Ordner werden gemessen …', wert: 0, halt: false });
    const mod = await nachladen(() => import('../../../src/features/box/levelMany'));
    if (!mod) { setSt({ k: 'frage' }); return; }
    const eintrag = (n: number) => card.peek()?.catalog?.folders[folderLabel(n)];
    let r: { folders: LevelledFolder[]; stopped: boolean };
    try {
      r = await mod.levelFolders(ordner.map((s) => s.number), {
        audio: plat().audio, boostQuietMp3: settings.peek().boostQuietMp3, bitrateKbps: settings.peek().bitrateKbps, signal: ctl.signal,
        folder: (n) => {
          const o = card.peek()?.scan?.folders.find((x) => x.number === n);
          return o && { name: o.name, files: o.tracks.map((t) => t.name).filter(isMp3), entry: eintrag(n) };
        },
        onCard: (_n, work) => writeGuard.during('tracks', () => workOnCard(key, (root) => work(root))),
        // Spielt gerade ein Titel daraus: anhalten, die Datei wird ersetzt.
        beforeWrite: (n) => stoppeWenn(imOrdner(n)),
        afterWrite: async (n, dir, run) => {
          const vorher = card.peek()?.scan?.folders.find((x) => x.number === n);
          if (vorher) await afterRewrite(dir, n, vorher, run.written, key);
        },
        onProgress: (p) => setSt({ k: 'laeuft', text: `Ordner ${folderLabel(p.folder)} wird ${p.step === 'measure' ? 'gemessen' : 'angepasst'}, ${p.done + 1} von ${p.total}.`, wert: (p.done + p.fraction) / p.total, halt: ctl.signal.aborted }),
      });
    } catch (e) {
      setSt({ k: 'fertig', text: `Lautstärke anpassen hat nicht geklappt: ${fehlerText(e)}`, zeilen: [], fehler: true });
      return;
    }
    const { text, fehler } = urteil(r, ordner.length, (n) => name(von(n)));
    const zeilen = r.folders.map((x) => ({ x, was: grund(x) })).filter((z) => z.was);
    if (!fehler && !zeilen.length) { meldung(`${text}${paket && r.folders.some((x) => x.run.written.length) ? ' Kommt mit dem nächsten Paket auf die SD-Karte.' : ''}`); zu(); return; }
    setSt({ k: 'fertig', text, zeilen, fehler });
  };

  if (st.k === 'laeuft') {
    return (
      <Dialog titel="Lautstärke anpassen" zu={() => undefined} fest groesse="md" footer={<AnhaltenKnopf disabled={st.halt} onClick={() => { ab.current?.abort(); setSt({ ...st, halt: true }); }} />}>
        <Fortschritt text={`${st.text}${st.halt ? ' Der angefangene Ordner wird noch fertig.' : ''}`} wert={st.wert} />
        <Callout tone="warning">SD-Karte nicht herausziehen und Dudelino nicht schließen, bis alles fertig ist.</Callout>
      </Dialog>
    );
  }
  if (st.k === 'fertig') {
    return (
      <Dialog titel="Lautstärke anpassen" zu={zu} groesse="md" footer={<Knopf art="suggested" onClick={zu}>Schließen</Knopf>}>
        <Callout tone={st.fehler ? 'danger' : 'warning'}>{st.text}</Callout>
        {st.zeilen.length ? (
          <Group title="Nicht oder nicht ganz angepasst">
            {st.zeilen.map(({ x, was }) => (
              <Row key={x.number} title={`${folderLabel(x.number)} ${name(von(x.number))}`} subtitle={was} chevron={x.outcome !== 'gone'}
                onClick={x.outcome === 'gone' ? undefined : () => { zu(); popZu(); tab.value = 'box'; fachWechseln(x.number); }} />
            ))}
          </Group>
        ) : null}
      </Dialog>
    );
  }
  return (
    <Dialog titel={`Lautstärke von ${plural(ordner.length, 'Ordner', 'Ordnern')} anpassen?`} zu={zu} groesse="md"
      footer={<><Knopf onClick={zu}>Abbrechen</Knopf><Knopf art="suggested" onClick={() => void los()}>Lautstärke anpassen</Knopf></>}>
      <p>Jeder Ordner wird gemessen und so laut wie die anderen. Lieder aus verschiedenen Alben werden einzeln angepasst, ein Album als Ganzes.</p>
      {eigene.length ? <p>{eigene.slice(0, 3).map((s) => `„${name(s)}“ bleibt ${levelNote(levelOffsetOf(s.entry))}`).join(', ')}{eigene.length > 3 ? ` und ${eigene.length - 3} weitere` : ''}.</p> : null}
      {settings.value.boostQuietMp3 ? <p class="dim-label mb-0">Sehr leise Titel werden neu umgewandelt, etwas Klangqualität geht verloren. Alle anderen ändern sich ohne Verlust.</p> : null}
    </Dialog>
  );
}

function urteil({ folders, stopped }: { folders: LevelledFolder[]; stopped: boolean }, alle: number, titel: (n: number) => string): { text: string; fehler: boolean } {
  const zahl = (o: LevelledFolder['outcome']) => folders.filter((x) => x.outcome === o).length;
  const geaendert = zahl('changed'), passte = zahl('already'), fehler = folders.find((x) => x.error), offen = alle - folders.length;
  const saetze: string[] = [];
  if (fehler) saetze.push(`Bei „${titel(fehler.number)}“ aufgehört: ${sdWords(fehler.error!).replace(/\.$/, '')}.`);
  else if (stopped) saetze.push('Angehalten.');
  if (geaendert) saetze.push(`${plural(geaendert, 'Ordner', 'Ordner')} angepasst${passte ? `, ${passte} ${passte === 1 ? 'war' : 'waren'} schon richtig` : ''}.`);
  else if (passte) saetze.push(passte === alle ? `Alle ${passte} Ordner waren schon richtig.` : `${plural(passte, 'Ordner war', 'Ordner waren')} schon richtig.`);
  if (offen) saetze.push(`${plural(offen, 'Ordner blieb', 'Ordner blieben')}, wie ${offen === 1 ? 'er war' : 'sie waren'}.`);
  return { text: saetze.join(' ') || 'Nichts geändert.', fehler: !!fehler };
}

/** Warum ein Ordner nicht (ganz) angepasst ist; leer, wenn alles gut ist. */
function grund(x: LevelledFolder): string {
  const n = x.run.written.length, teile: string[] = [];
  const namen = (l: { file: string; reason?: string }[]) => l.slice(0, 5).map((t) => `${t.file}${t.reason ? ` (${t.reason.replace(/\.$/, '')})` : ''}`).join(', ') + (l.length > 5 ? ` und ${l.length - 5} weitere` : '');
  if (x.error) teile.push(`${n ? `Nur ${plural(n, 'Titel', 'Titel')} angepasst` : 'Nichts geändert'}.`);
  if (x.outcome === 'gone') teile.push('Nicht mehr auf der SD-Karte.');
  if (x.outcome === 'quiet') teile.push('Bleibt leiser: lauter geht nur mit „Leise MP3s lauter machen“ in den Einstellungen.');
  if (x.outcome === 'silent' && !x.unread.length) teile.push('Keine MP3-Dateien darin.');
  if (x.unread.length) teile.push(`Nicht lesbar, unverändert: ${namen(x.unread.map((file) => ({ file })))}.`);
  if (x.run.left.length) teile.push(`Unverändert geblieben: ${namen(x.run.left)}.`);
  return teile.join(' ');
}
