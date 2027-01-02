// Titel am Klang erkennen, wie klang.ts der Linux-App, ohne Anmeldung: Der Fingerabdruck der
// ersten Minute (core/audio/fingerprint.ts) wird hier auf dem Gerät mit Dudelinos Klangliste verglichen (core/library/
// soundlookup.ts). Geladen werden nur Stücke der Liste. Geschrieben wird hier nichts: `uebernehmen` bekommt die Vorschläge.
import { useEffect, useRef, useState } from 'preact/hooks';
import { plat } from '../../../src/app/state';
import { plural } from '../../../src/app/format';
import { recogniseSounds, SoundList, suggestionFor, type SoundRun, type SoundSuggestion } from '../../../src/core/library/soundlookup';
import { lookupAlbumTracks } from '../../../src/core/library/tracklookup';
import type { TagDraft } from '../../../src/core/library/tagedit';
import { isAbortError } from '../../../src/core/stickers/image';
import type { ByteSource } from '../../../src/platform/types';
import { coverFetch } from '../../../src/features/box/CoverSearch';
import { dialog, fehlerText } from './fenster';
import { Callout, CheckRow, Dialog, Group, Knopf, Progress, StatusPage } from './ui';

export const klangDa = () => typeof WebAssembly !== 'undefined';

/** Die Liste behält, was schon geladen ist: Der nächste Ordner geht schneller. */
let liste: SoundList | undefined;
export const klangliste = () => (liste ??= new SoundList({ fetchFn: (u, i) => plat().fetch(u, i) }));

export interface KlangTitel { file: string; durationSec?: number; quelle: () => ByteSource | Promise<ByteSource> }
export interface KlangArgs {
  titel: KlangTitel[];
  /** Was die Titel jetzt heißen: ein Entwurf wie bei „Titel-Infos bearbeiten“. */
  entwurf: Pick<TagDraft, 'artist' | 'tracks'>;
  hinweis?: string;
  /** Was vorher schon abgehört wurde. */
  lauf?: SoundRun;
  uebernehmen: (l: SoundSuggestion[]) => void;
}

/** Hört die Titel ab und zeigt, was in der Klangliste steht, mit Haken; bei einem einzelnen Titel die besten Treffer zur Wahl. */
export const klangDialog = (o: KlangArgs) => void dialog((zu) => <KlangDialog {...o} zu={zu} />);

function KlangDialog({ titel, entwurf, hinweis, lauf: vorher, uebernehmen, zu }: KlangArgs & { zu: () => void }) {
  const einer = titel.length === 1;
  const [lauf, setLauf] = useState<number | null>(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [vorschlaege, setVorschlaege] = useState<SoundSuggestion[] | null>(null);
  const [an, setAn] = useState<boolean[]>([]);
  const ctl = useRef(new AbortController()).current;
  // „Erneut versuchen“ macht beim nächsten Titel weiter.
  const stand = useRef({ nr: 0, lauf: vorher ?? ({ prints: [], found: [] } as SoundRun), ohne: [] as string[], unlesbar: [] as string[], stimmt: 0 }).current;
  const d = entwurf as TagDraft;
  const zeile = (file: string) => d.tracks.find((t) => t.file === file);

  const abhoeren = async (): Promise<SoundSuggestion[]> => {
    const { fingerprintOf, loadFingerprinter } = await import('../../../src/core/audio/fingerprint');
    // Fehlt das Rechenwerk selbst, liegt es nicht am Titel.
    await loadFingerprinter().catch((e) => { console.warn('Chromaprint', e); throw new Error('Ein Teil von Dudelino ließ sich nicht laden.'); });
    const abdruck = async (i: number) => {
      const t = titel[i];
      const f = await (async () => {
        const pcm = await plat().audio.openPcm(await t.quelle(), { signal: ctl.signal });
        try { return await fingerprintOf(pcm, { signal: ctl.signal }); } finally { await pcm.close(); }
      })().catch((e) => { if (ctl.signal.aborted) throw e; console.warn('Fingerabdruck', t.file, e); return undefined; });
      return f && { ...f, durationSec: t.durationSec ?? f.durationSec };
    };
    const ganz = titel.length === d.tracks.length;
    const antwort = await recogniseSounds(klangliste(), stand.lauf, titel.length, abdruck, {
      signal: ctl.signal,
      onFile: (i) => { stand.nr = i; setLauf(i / titel.length); },
      // Kennt die Liste nur das Album, nennt die Albumsuche die Titel dazu.
      tracksOf: ganz ? async (a) => (await lookupAlbumTracks({ album: a.name, artist: a.artist, durations: titel.map((t, i) => t.durationSec ?? stand.lauf.prints[i]?.durationSec) }, { fetchFn: coverFetch, signal: ctl.signal }))?.tracks : undefined,
    });
    stand.ohne = []; stand.unlesbar = []; stand.stimmt = 0;
    const l: SoundSuggestion[] = [];
    titel.forEach((t, i) => {
      if (!stand.lauf.prints[i]) { stand.unlesbar.push(t.file); return; }
      const h = antwort.hits[i];
      const wahl = einer ? antwort.choices[i] : h ? [h] : [];
      if (!wahl.length) { stand.ohne.push(t.file); return; }
      const v = wahl.map((x) => suggestionFor(d, t.file, x, !einer || (!!h && x.id === h.id)));
      if (!v[0]) stand.stimmt++; else for (const x of v) if (x && !l.some((y) => y.file === x.file && y.title === x.title)) l.push(x);
    });
    return l;
  };
  const los = async () => {
    setProblem(null); setVorschlaege(null);
    let l: SoundSuggestion[] = [];
    try { l = await abhoeren(); }
    catch (e) { if (ctl.signal.aborted || isAbortError(e)) return; setProblem(fehlerText(e)); }
    if (ctl.signal.aborted) return;
    setLauf(null);
    setVorschlaege(l);
    setAn(l.map((v, i) => v.sure && (!einer || i === 0)));
  };
  useEffect(() => {
    void los();
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const name = (f: string) => { const z = zeile(f); return z?.title.value ? `„${z.title.value}“` : `Titel ${z?.number}`; };
  const namen = (l: string[]) => `${l.slice(0, 3).map(name).join(', ')}${l.length > 3 ? ` und ${l.length - 3} weitere` : ''}`;
  const { stimmt, ohne, unlesbar } = stand;
  const rest = [
    stimmt && !einer ? `${plural(stimmt, 'Titel stimmt', 'Titel stimmen')} schon.` : '',
    ohne.length && !einer ? `Kein Treffer: ${namen(ohne)}.` : '',
    unlesbar.length ? `Nicht lesbar: ${namen(unlesbar)}.` : '',
  ].filter(Boolean).join(' ');
  const n = an.filter(Boolean).length;
  const ok = () => { const l = (vorschlaege ?? []).filter((_, i) => an[i]); zu(); if (l.length) uebernehmen(l); };
  const wahl = !!vorschlaege?.length;
  return (
    <Dialog
      titel="Am Klang erkennen"
      zu={zu}
      enter={wahl && n ? ok : undefined}
      footer={<>
        <Knopf onClick={zu}>{vorschlaege && !wahl && !problem ? 'Schließen' : 'Abbrechen'}</Knopf>
        {problem ? <Knopf art={wahl ? undefined : 'suggested'} onClick={() => void los()}>Erneut versuchen</Knopf> : null}
        {wahl ? <Knopf art="suggested" disabled={!n} onClick={ok}>{einer || !n ? 'Übernehmen' : `Übernehmen (${n})`}</Knopf> : null}
      </>}
    >
      {problem ? <Callout tone="danger">{problem}</Callout> : null}
      {hinweis ? <p class="dim-label mb-3">{hinweis}</p> : null}
      {lauf !== null ? <div class="mb-3" role="status"><p class="mb-2">Der Klang wird verglichen …{einer ? '' : ` ${stand.nr + 1} von ${titel.length}`}</p><Progress wert={einer ? undefined : lauf} label="Klang vergleichen" /></div> : null}
      {wahl ? (
        <Group title={einer ? 'Treffer' : plural(vorschlaege!.length, 'Vorschlag', 'Vorschläge')} desc={rest || undefined} suffix={!einer && vorschlaege!.length > 2 ? <Knopf art="flat" onClick={() => setAn(an.map(() => n < an.length))}>{n === an.length ? 'Keine auswählen' : 'Alle auswählen'}</Knopf> : undefined}>
          {vorschlaege!.map((v, i) => {
            const t = zeile(v.file)!;
            const jetzt = [t.title.value || 'ohne Namen', v.artist ? (t.artist ?? d.artist).value : ''].filter(Boolean).join(' · ');
            return <CheckRow key={`${v.file} ${i}`} radio={einer && vorschlaege!.length > 1} name="klang-treffer" title={v.title} subtitle={<>{v.artist ? <>{v.artist}<br /></> : null}Jetzt: {jetzt}</>} checked={an[i]} onChange={(w) => setAn(an.map((x, k) => (k === i ? w : einer && w ? false : x)))} suffix={einer ? undefined : <span class="dim-label numeric">{String(t.number).padStart(3, '0')}</span>} />;
          })}
        </Group>
      ) : vorschlaege && !problem ? (
        <StatusPage compact icon={stimmt ? 'check-lg' : 'music-note-beamed'} title={stimmt ? (einer ? 'Der Titel stimmt schon' : 'Nichts zu ändern') : unlesbar.length && !ohne.length ? 'Nicht lesbar' : 'Kein Treffer'} desc={einer ? (ohne.length ? 'Diese Aufnahme steht nicht in der Klangliste.' : undefined) : stimmt ? rest : ohne.length ? 'Keine dieser Aufnahmen steht in der Klangliste.' : undefined} />
      ) : null}
    </Dialog>
  );
}
