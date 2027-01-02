// „Von einer CD“ (nur Desktop-App): zeigt, was im Laufwerk liegt, und liest die gewählten Titel ein. Was dabei passiert,
// steht in features/add/cdImport.ts und läuft weiter, wenn der Dialog zu ist.
import { effect } from '@preact/signals';
import { formatDuration } from '../../../src/app/format';
import { albumLabel, ask, cd, cdBlocked, cdFolder, chooseAlbum, chooseDrive, chosenText, closeCd, discardCd, emptyText, openCd, readCd, readingText, setAlbum, setAllRows, setArtist, setRow, stopCd, takeCd, takenText, type CdShown } from '../../../src/features/add/cdImport';
import { dialog, fehlerText, frage, meldung, zeigeHilfe } from './fenster';
import { Callout, CheckRow, ComboRow, Dialog, EntryRow, Group, Knopf, Progress, Spinner, StatusPage } from './ui';
import { hinzufuegen } from './hinzufuegen';

/** Öffnet den Dialog; `nr`: die Titel kommen in diesen Ordner. `zurueck`: wohin es ohne CD wieder geht. */
export function cdDialog(nr?: number, zurueck?: () => void) {
  if (cd.peek().open) return;
  openCd(nr);
  void dialog<boolean>((zu) => <CdDialog zu={zu} />).then((weiter) => { closeCd(); if (!weiter && !cd.peek().reading) zurueck?.(); });
}

// Fertig, während der Dialog zu war: sagen, statt still zu warten.
{
  let las = false;
  effect(() => {
    const s = cd.value;
    const fertig = las && !s.reading;
    las = !!s.reading;
    if (!fertig || s.open) return;
    const ansehen = { label: 'Ansehen', tun: () => cdDialog() };
    if (s.problem) meldung(s.problem, ansehen, 0, 'cd');
    else if (s.taken.length) meldung(`${takenText(s.taken)}.`, ansehen, 0, 'cd');
  });
}

function CdDialog({ zu }: { /** true: es geht woanders weiter */ zu: (weiter?: boolean) => void }) {
  const s = cd.value;
  const d = s.disc;
  const schliessen = async () => {
    if (s.adding) return;
    if (s.reading) {
      meldung('Die CD wird weiter eingelesen.', { label: 'Ansehen', tun: () => cdDialog() }, 8, 'cd');
      return zu();
    }
    if (s.taken.length) {
      if (!(await frage({ titel: 'Eingelesene Titel verwerfen?', text: 'Sie sind noch nicht auf der SD-Karte.', ja: 'Verwerfen', nein: 'Behalten', art: 'destructive' }))) return;
      discardCd();
    }
    zu();
  };
  const weiter = async () => {
    if (cdBlocked.peek()) return;
    const nr = cdFolder.peek();
    try {
      const r = takeCd();
      zu(true);
      hinzufuegen(nr);
      const e = await r;
      if (e?.cancelled) meldung('Die Titel von der CD wurden nicht übernommen.', undefined, 0);
    } catch (e) { meldung(fehlerText(e), { label: 'Ansehen', tun: () => cdDialog() }, 0, 'cd'); }
  };
  const sperre = s.taken.length && !s.reading ? cdBlocked.value : null;
  const weiterKnopf = (art?: 'suggested') => <Knopf art={art} disabled={!!sperre || s.adding} onClick={() => void weiter()}>{art ? 'Weiter' : 'Ohne diese CD weiter'}</Knopf>;
  const text = emptyText(s);
  return (
    <Dialog
      titel="Von einer CD"
      groesse="lg"
      zu={() => void schliessen()}
      enter={d && !s.reading && d.rows.some((r) => r.on) ? () => void readCd() : undefined}
      footer={s.reading ? <Knopf onClick={stopCd}>Anhalten</Knopf>
        : d ? <>{s.taken.length ? weiterKnopf() : null}<Knopf art="suggested" disabled={!d.rows.some((r) => r.on)} onClick={() => void readCd()}>CD einlesen</Knopf></>
        : s.taken.length ? weiterKnopf('suggested') : null}
    >
      {s.problem ? <Callout tone="danger">{s.problem}</Callout> : null}
      {sperre ? <Callout tone="warning">{sperre}</Callout> : null}
      {s.reading ? (
        <StatusPage compact icon="cd" title={s.reading.title} desc={readingText(s.reading)}>
          <div style={{ width: 'min(360px, 80vw)' }}><Progress wert={s.reading.fraction} label="CD einlesen" /></div>
        </StatusPage>
      ) : d ? <Scheibe d={d} /> : (
        <StatusPage compact icon="cd" title={text.title} desc={text.text}>
          {text.busy ? <Spinner /> : null}
          {!s.taken.length && !text.busy ? <Knopf art="flat" onClick={() => { zu(true); zeigeHilfe('cd-und-streaming'); }}>Hilfe zu CDs</Knopf> : null}
        </StatusPage>
      )}
      {!s.reading ? <Fehlstellen /> : null}
    </Dialog>
  );
}

/** Was auf den eingelesenen CDs fehlt. */
function Fehlstellen() {
  const alle = cd.value.taken.flatMap((t) => t.faults);
  if (!alle.length) return null;
  return <Callout tone="warning">{alle.slice(0, 8).map((f) => <div key={f}>{f}</div>)}{alle.length > 8 ? <div>Und {alle.length - 8} weitere.</div> : null}</Callout>;
}

function Scheibe({ d }: { d: CdShown }) {
  const s = cd.value;
  const mehrere = s.drives.filter((x) => x.disc && !s.taken.some((t) => t.toc === x.disc!.toc));
  const alle = d.rows.every((r) => r.on);
  return (
    <>
      {s.taken.length ? <p class="dim-label mb-2">{takenText(s.taken)}</p> : null}
      <Group>
        {mehrere.length > 1 ? <ComboRow title="Laufwerk" value={d.drive} options={mehrere.map((x) => ({ value: x.id, label: x.name }))} onChange={chooseDrive} /> : null}
        {d.albums.length > 1 || d.albums.some((a) => !a.sure) ? (
          <ComboRow title="Welche CD ist es?" value={d.pick} options={[...d.albums.map((a, i) => ({ value: i, label: albumLabel(a) })), { value: -1, label: 'Nichts davon' }]} onChange={chooseAlbum} />
        ) : null}
        <EntryRow title="Album" value={d.album} onInput={setAlbum} />
        <EntryRow title="Interpret" value={d.artist} onInput={setArtist} />
      </Group>
      <Suche d={d} />
      <Group title="Titel" suffix={<Knopf art="flat" onClick={() => setAllRows(!alle)}>{alle ? 'Alle abwählen' : 'Alle auswählen'}</Knopf>} desc={chosenText(d.rows)}>
        {d.rows.map((r) => <CheckRow key={r.no} title={r.title} subtitle={r.artist} checked={r.on} onChange={(an) => setRow(r.no, an)} suffix={<span class="numeric dim-label">{formatDuration(r.sec)}</span>} />)}
      </Group>
    </>
  );
}

/** Wie die Suche nach den Titeln steht. Gefunden: dann sagen es die Namen selbst. */
function Suche({ d }: { d: CdShown }) {
  if (d.lookup === 'done' && d.albums.length) return null;
  return (
    <div class="d-flex align-items-center gap-2 mb-3" role="status">
      {d.lookup === 'busy' ? <><Spinner /><span class="dim-label">Titel werden bei MusicBrainz gesucht …</span></>
        : d.lookup === 'done' ? <span class="dim-label">MusicBrainz kennt diese CD nicht.</span>
        : d.lookup === 'failed' ? <><span class="dim-label">MusicBrainz antwortet nicht.</span><Knopf art="flat" onClick={() => void ask(true)}>Noch einmal suchen</Knopf></>
        : <Knopf onClick={() => void ask(true)}>Titel bei MusicBrainz suchen</Knopf>}
    </div>
  );
}
