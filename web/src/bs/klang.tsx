// Titel am Klang erkennen (Frank 20.12. und 24.12.2026), wie klang.ts der GTK-App: Fingerabdruck der ersten zwei Minuten
// (core/audio/fingerprint.ts), AcoustID nennt dazu Titel und Interpret (core/library/soundlookup.ts). Verschickt werden
// nur Fingerabdruck und Länge. Geschrieben wird hier nichts: `uebernehmen` bekommt die angehakten Vorschläge.
import { useEffect, useRef, useState } from 'preact/hooks';
import { plat } from '../app/state';
import { plural } from '../app/format';
import { sleepMs } from '../core/covers/net';
import { ACOUSTID_APP_KEY, lookupSound, rankSound, requestSoundLink, SoundLinkNeededError, soundLinkState, suggestionFor, type SoundLink, type SoundOptions, type SoundSuggestion } from '../core/library/soundlookup';
import type { TagDraft } from '../core/library/tagedit';
import { isAbortError } from '../core/stickers/image';
import { kv } from '../platform/web/idb';
import type { ByteSource } from '../platform/types';
import { dialog, fehlerText } from './fenster';
import { Callout, CheckRow, Dialog, Group, Knopf, Progress, Row, Spinner, StatusPage } from './ui';

/** Der eigene Schlüssel der Person bei AcoustID (ab 2027 nötig), nach einmaliger Anmeldung. */
const PERSON = 'acoustid-person';

export const klangDa = () => !!ACOUSTID_APP_KEY && typeof WebAssembly !== 'undefined';

export interface KlangTitel { file: string; durationSec?: number; quelle: () => ByteSource | Promise<ByteSource> }
export interface KlangArgs {
  titel: KlangTitel[];
  /** Was die Titel jetzt heißen: ein Entwurf wie bei „Titel-Infos bearbeiten“. */
  entwurf: Pick<TagDraft, 'artist' | 'tracks'>;
  hinweis?: string;
  uebernehmen: (l: SoundSuggestion[]) => void;
}

/** Hört die Titel ab und zeigt, was AcoustID kennt, mit Haken; bei einem einzelnen Titel die besten Treffer zur Wahl. */
export const klangDialog = (o: KlangArgs) => void dialog((zu) => <KlangDialog {...o} zu={zu} />);

function KlangDialog({ titel, entwurf, hinweis, uebernehmen, zu }: KlangArgs & { zu: () => void }) {
  const einer = titel.length === 1;
  const [lauf, setLauf] = useState<number | null>(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [anmeldung, setAnmeldung] = useState<SoundLink | 'laedt' | null>(null);
  const [liste, setListe] = useState<SoundSuggestion[] | null>(null);
  const [an, setAn] = useState<boolean[]>([]);
  const ctl = useRef(new AbortController()).current;
  // „Erneut versuchen“ macht beim nächsten Titel weiter.
  const stand = useRef({ naechster: 0, person: undefined as string | undefined, vorschlaege: [] as SoundSuggestion[], ohne: [] as string[], unlesbar: [] as string[], stimmt: 0 }).current;
  const d = entwurf as TagDraft;
  const zeile = (file: string) => d.tracks.find((t) => t.file === file);
  const opts = (): SoundOptions => ({ keys: { app: ACOUSTID_APP_KEY, user: stand.person }, fetchFn: (u, i) => plat().fetch(u, i), signal: ctl.signal });

  /** Einmalige Anmeldung im Browser; kommt zurück, sobald sie dort erlaubt ist. Läuft der Code ab, gibt es einen neuen. */
  const anmelden = async () => {
    setLauf(null);
    for (;;) {
      setAnmeldung('laedt');
      const link = await requestSoundLink(opts());
      // Gleich merken, wie AcoustID es verlangt: der Schlüssel gilt, sobald er im Browser erlaubt ist.
      await kv.set(PERSON, link.userKey).catch(() => undefined);
      setAnmeldung(link);
      let s = 'pending';
      while (s === 'pending' && Date.now() < link.expires) {
        await sleepMs(4000, ctl.signal);
        s = await soundLinkState(link.userKey, opts());
      }
      if (s === 'approved') { stand.person = link.userKey; setAnmeldung(null); return; }
      if (s === 'gone' && Date.now() < link.expires - 5000) { setAnmeldung(null); throw new Error('Die Anmeldung wurde abgelehnt.'); }
    }
  };

  const abhoeren = async () => {
    for (; stand.naechster < titel.length; stand.naechster++) {
      const t = titel[stand.naechster];
      setLauf(stand.naechster / titel.length);
      const { fingerprintOf, loadFingerprinter } = await import('../core/audio/fingerprint');
      // Fehlt das Rechenwerk selbst, liegt es nicht am Titel.
      await loadFingerprinter().catch((e) => { console.warn('Chromaprint', e); throw new Error('Ein Teil von Dudelino ließ sich nicht laden.'); });
      const f = await (async () => {
        const pcm = await plat().audio.openPcm(await t.quelle(), { signal: ctl.signal });
        try { return await fingerprintOf(pcm, { signal: ctl.signal }); } finally { await pcm.close(); }
      })().catch((e) => { if (ctl.signal.aborted) throw e; console.warn('Fingerabdruck', t.file, e); return undefined; });
      if (!f) { stand.unlesbar.push(t.file); continue; }
      const durationSec = t.durationSec ?? f.durationSec;
      let treffer;
      for (;;) {
        try { treffer = await lookupSound({ fingerprint: f.fingerprint, durationSec }, opts()); break; }
        catch (e) {
          if (!(e instanceof SoundLinkNeededError)) throw e;
          // Ein Schlüssel, der nicht (mehr) gilt: erst ohne ihn fragen, bis Ende 2026 geht das noch.
          if (stand.person) stand.person = undefined; else { await anmelden(); setLauf(stand.naechster / titel.length); }
        }
      }
      const beste = rankSound(treffer, { title: zeile(t.file)?.title.value, durationSec });
      if (!beste.length) { stand.ohne.push(t.file); continue; }
      const erster = suggestionFor(d, t.file, beste[0]);
      if (!erster) { stand.stimmt++; continue; }
      stand.vorschlaege.push(erster);
      if (einer) for (const h of beste.slice(1, 5)) { const s = suggestionFor(d, t.file, h); if (s) stand.vorschlaege.push(s); }
    }
  };
  const los = async () => {
    setProblem(null); setListe(null);
    try { await abhoeren(); }
    catch (e) { if (ctl.signal.aborted || isAbortError(e)) return; setAnmeldung(null); setProblem(fehlerText(e)); }
    if (ctl.signal.aborted) return;
    setLauf(null);
    setListe([...stand.vorschlaege]);
    setAn(stand.vorschlaege.map((v, i) => (einer ? i === 0 : v.sure)));
  };
  useEffect(() => {
    void kv.get<string>(PERSON).then((s) => { stand.person = typeof s === 'string' ? s : undefined; return los(); });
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
  const ok = () => { const l = (liste ?? []).filter((_, i) => an[i]); zu(); if (l.length) uebernehmen(l); };
  const wahl = !!liste?.length;
  return (
    <Dialog
      titel="Am Klang erkennen"
      zu={zu}
      enter={wahl && n ? ok : undefined}
      footer={<>
        <Knopf onClick={zu}>{liste && !wahl && !problem ? 'Schließen' : 'Abbrechen'}</Knopf>
        {problem ? <Knopf art={wahl ? undefined : 'suggested'} onClick={() => void los()}>Erneut versuchen</Knopf> : null}
        {wahl ? <Knopf art="suggested" disabled={!n} onClick={ok}>{einer || !n ? 'Übernehmen' : `Übernehmen (${n})`}</Knopf> : null}
      </>}
    >
      {problem ? <Callout tone="danger">{problem}</Callout> : null}
      {hinweis ? <p class="dim-label mb-3">{hinweis}</p> : null}
      {lauf !== null ? <div class="mb-3" role="status"><p class="mb-2">Der Klang wird verglichen …{einer ? '' : ` ${Math.min(stand.naechster + 1, titel.length)} von ${titel.length}`}</p><Progress wert={einer ? undefined : lauf} label="Klang vergleichen" /></div> : null}
      {anmeldung ? (
        <Group title="Einmal bei AcoustID anmelden" desc="AcoustID vergleicht den Klang und verlangt eine kostenlose Anmeldung.">
          {anmeldung === 'laedt' ? <Row title="Anmeldung im Browser" suffix={<Spinner />} /> : (
            // Ein echter Link: ein Fenster, das erst nach der Antwort von AcoustID aufgeht, sperren die Browser.
            <Row title="Anmeldung im Browser" subtitle={`Auf der Seite anmelden und den Zugriff erlauben. Code: ${anmeldung.code}`} suffix={<a class="btn btn-primary" href={anmeldung.url} target="_blank" rel="noopener">Öffnen</a>} />
          )}
        </Group>
      ) : null}
      {wahl ? (
        <Group title={einer ? 'Treffer' : plural(liste!.length, 'Vorschlag', 'Vorschläge')} desc={rest || undefined} suffix={!einer && liste!.length > 2 ? <Knopf art="flat" onClick={() => setAn(an.map(() => n < an.length))}>{n === an.length ? 'Keine auswählen' : 'Alle auswählen'}</Knopf> : undefined}>
          {liste!.map((v, i) => {
            const t = zeile(v.file)!;
            const jetzt = [t.title.value || 'ohne Namen', v.artist ? (t.artist ?? d.artist).value : ''].filter(Boolean).join(' · ');
            return <CheckRow key={`${v.file} ${i}`} radio={einer && liste!.length > 1} name="klang-treffer" title={v.title} subtitle={<>{v.artist ? <>{v.artist}<br /></> : null}Jetzt: {jetzt}</>} checked={an[i]} onChange={(w) => setAn(an.map((x, k) => (k === i ? w : einer && w ? false : x)))} suffix={einer ? undefined : <span class="dim-label numeric">{String(t.number).padStart(3, '0')}</span>} />;
          })}
        </Group>
      ) : liste && !problem ? (
        <StatusPage compact icon={stimmt ? 'check-lg' : 'music-note-beamed'} title={stimmt ? (einer ? 'Der Titel stimmt schon' : 'Nichts zu ändern') : unlesbar.length && !ohne.length ? 'Nicht lesbar' : 'Kein Treffer'} desc={einer ? (ohne.length ? 'AcoustID kennt diese Aufnahme nicht.' : undefined) : stimmt ? rest : ohne.length ? 'AcoustID kennt keine dieser Aufnahmen.' : undefined} />
      ) : null}
    </Dialog>
  );
}
