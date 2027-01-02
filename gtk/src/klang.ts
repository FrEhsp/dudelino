// Titel am Klang erkennen, ohne Anmeldung: Der Fingerabdruck der ersten Minute (core/audio/
// fingerprint.ts) wird hier auf dem Gerät mit Dudelinos Klangliste verglichen (core/library/soundlookup.ts). Geladen
// werden nur Stücke der Liste, verschickt wird nichts vom Titel.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import GLib from 'gi://GLib';
import { plat } from '../../src/app/state';
import { plural } from '../../src/app/format';
import { fingerprintOf, loadFingerprinter } from '../../src/core/audio/fingerprint';
import { recogniseSounds, SoundList, suggestionFor } from '../../src/core/library/soundlookup';
import { lookupAlbumTracks } from '../../src/core/library/tracklookup';
import { isAbortError } from '../../src/core/stickers/image';
import { coverFetch, dialog, fortschritt, text } from './fachdialoge';
import { holen } from './netz';
import type { SoundRun, SoundSuggestion } from '../../src/core/library/soundlookup';
import type { ByteSource } from '../../src/platform/types';

export const klangDa = () => typeof WebAssembly !== 'undefined';

/** Die Liste behält, was schon geladen ist: Der nächste Ordner geht schneller. TONUINO_KLANGLISTE: eine andere Adresse (Tests). */
let liste: SoundList | undefined;
export const klangliste = () => (liste ??= new SoundList({ fetchFn: holen as any, base: (__PROBEN__ ? GLib.getenv('TONUINO_KLANGLISTE') : null) || undefined }));

/**
 * Hört die Titel ab und zeigt, was in der Klangliste steht, als Liste mit Haken. Bei einem einzelnen Titel stehen dort die
 * besten Treffer zur Wahl. `uebernehmen` bekommt die angehakten Vorschläge; geschrieben wird hier nichts.
 */
export function klangDialog(fe, o: { titel: { file: string; durationSec?: number; quelle: () => ByteSource | Promise<ByteSource> }[]; entwurf: () => any; hinweis?: string; ohneKarte?: boolean; /** was vorher schon abgehört wurde */ lauf?: SoundRun; uebernehmen: (l: any[]) => void }) {
  const einer = o.titel.length === 1;
  const k = dialog(fe, 'Am Klang erkennen', 600, einer ? 420 : 600, o.ohneKarte);
  const ctl = new AbortController();
  k.d.connect('closed', () => ctl.abort());
  const oben = k.gruppe();
  if (o.hinweis) text(oben, o.hinweis, 'dim');
  const leiste = fortschritt(oben);
  const lauf = { zeige(t: string, n: number) { oben.visible = true; leiste.zeige(t, n); }, weg() { leiste.weg(); oben.visible = !!o.hinweis; } };
  const zu = k.knopf('Abbrechen', false, () => k.zu());
  const nochmal = k.knopf('Erneut versuchen'); nochmal.visible = false;
  const ok = k.knopf('Übernehmen', true); ok.visible = false;
  const zeile = (file: string) => o.entwurf().tracks.find((t) => t.file === file);
  let teil = null; // die Gruppe unter dem Fortschritt: das Ergebnis
  const neuerTeil = (opts = {}) => { if (teil) k.seite.remove(teil); return (teil = k.gruppe(opts)); };
  const ohneTeil = () => { if (teil) k.seite.remove(teil); teil = null; };

  const stand: SoundRun = o.lauf ?? { prints: [], found: [] }; // „Erneut versuchen“ macht hier weiter
  let vorschlaege: SoundSuggestion[] = [], ohne: string[] = [], unlesbar: string[] = [], stimmt = 0;
  const abhoeren = async () => {
    // Fehlt das Rechenwerk selbst, liegt es nicht am Titel.
    await loadFingerprinter().catch((e) => { printerr(`Chromaprint: ${e}`); throw new Error('Ein Teil von Dudelino ließ sich nicht laden.'); });
    const abdruck = async (i: number) => {
      const t = o.titel[i];
      const f = await (async () => {
        const pcm = await plat().audio.openPcm(await t.quelle(), { signal: ctl.signal });
        try { return await fingerprintOf(pcm, { signal: ctl.signal }); } finally { await pcm.close(); }
      })().catch((e) => { if (ctl.signal.aborted) throw e; printerr(`Fingerabdruck ${t.file}: ${e}`); return undefined; });
      return f && { ...f, durationSec: t.durationSec ?? f.durationSec };
    };
    const ganz = o.titel.length === o.entwurf().tracks.length;
    const antwort = await recogniseSounds(klangliste(), stand, o.titel.length, abdruck, {
      signal: ctl.signal,
      onFile: (i) => lauf.zeige(einer ? 'Der Klang wird verglichen …' : `Der Klang wird verglichen … ${i + 1} von ${o.titel.length}`, i / o.titel.length),
      // Kennt die Liste nur das Album, nennt die Albumsuche die Titel dazu.
      tracksOf: ganz ? async (a) => (await lookupAlbumTracks({ album: a.name, artist: a.artist, durations: o.titel.map((t, i) => t.durationSec ?? stand.prints[i]?.durationSec) }, { fetchFn: coverFetch, signal: ctl.signal }))?.tracks : undefined,
    });
    vorschlaege = []; ohne = []; unlesbar = []; stimmt = 0;
    o.titel.forEach((t, i) => {
      if (!stand.prints[i]) { unlesbar.push(t.file); return; }
      const h = antwort.hits[i];
      const wahl = einer ? antwort.choices[i] : h ? [h] : [];
      if (!wahl.length) { ohne.push(t.file); return; }
      const v = wahl.map((x) => suggestionFor(o.entwurf(), t.file, x, !einer || (!!h && x.id === h.id)));
      if (!v[0]) stimmt++; else for (const x of v) if (x && !vorschlaege.some((y) => y.file === x.file && y.title === x.title)) vorschlaege.push(x);
    });
  };

  const zeigeErgebnis = () => {
    lauf.weg();
    const name = (f: string) => { const z = zeile(f); return z?.title.value ? `„${z.title.value}“` : `Titel ${z?.number}`; };
    const liste = (l: string[]) => `${l.slice(0, 3).map(name).join(', ')}${l.length > 3 ? ` und ${l.length - 3} weitere` : ''}`;
    const rest = [
      stimmt && !einer ? `${plural(stimmt, 'Titel stimmt', 'Titel stimmen')} schon.` : '',
      ohne.length && !einer ? `Kein Treffer: ${liste(ohne)}.` : '',
      unlesbar.length ? `Nicht lesbar: ${liste(unlesbar)}.` : '',
    ].filter(Boolean).join(' ');
    if (!vorschlaege.length) {
      ok.visible = false; zu.label = 'Schließen';
      if (nochmal.visible) { ohneTeil(); return; }
      neuerTeil().add(new Adw.StatusPage({
        icon_name: stimmt ? 'object-select-symbolic' : 'audio-x-generic-symbolic', css_classes: ['compact'],
        title: stimmt ? (einer ? 'Der Titel stimmt schon' : 'Nichts zu ändern') : unlesbar.length && !ohne.length ? 'Nicht lesbar' : 'Kein Treffer',
        description: einer ? (ohne.length ? 'Diese Aufnahme steht nicht in der Klangliste.' : '') : stimmt ? rest : ohne.length ? 'Keine dieser Aufnahmen steht in der Klangliste.' : '',
      }));
      return;
    }
    const g = neuerTeil({ title: einer ? 'Treffer' : plural(vorschlaege.length, 'Vorschlag', 'Vorschläge'), description: rest });
    const haken = [];
    const zaehle = () => { const n = haken.filter((h) => h.c.active).length; ok.label = einer || !n ? 'Übernehmen' : `Übernehmen (${n})`; ok.sensitive = !!n; if (alle) alle.label = n === haken.length ? 'Keine auswählen' : 'Alle auswählen'; };
    let alle = null;
    if (!einer && vorschlaege.length > 2) {
      alle = new Gtk.Button({ css_classes: ['flat'], valign: Gtk.Align.CENTER });
      alle.connect('clicked', () => { const an = haken.some((h) => !h.c.active); for (const h of haken) h.c.active = an; });
      g.set_header_suffix(alle);
    }
    vorschlaege.forEach((v, i) => {
      const t = zeile(v.file);
      const jetzt = [t.title.value || 'ohne Namen', v.artist ? (t.artist ?? o.entwurf().artist).value : ''].filter(Boolean).join(' · ');
      const c = new Gtk.CheckButton({ active: v.sure && (!einer || i === 0), valign: Gtk.Align.CENTER, ...(einer && i ? { group: haken[0].c } : {}) });
      const r = new Adw.ActionRow({ use_markup: false, title: v.title, subtitle: [v.artist, `Jetzt: ${jetzt}`].filter(Boolean).join('\n'), title_lines: 0, subtitle_lines: 0, activatable_widget: c });
      r.add_prefix(c);
      if (!einer) r.add_suffix(new Gtk.Label({ label: String(t.number).padStart(3, '0'), css_classes: ['dim-label', 'numeric'] }));
      c.connect('toggled', zaehle);
      g.add(r); haken.push({ c, v });
    });
    ok._haken = haken;
    ok.visible = true; zu.label = 'Abbrechen'; zaehle();
  };
  ok.connect('clicked', () => { const l = (ok._haken ?? []).filter((h) => h.c.active).map((h) => h.v); k.zu(); if (l.length) o.uebernehmen(l); });

  const los = async () => {
    nochmal.visible = ok.visible = false; k.problem(null); ohneTeil();
    try { await abhoeren(); }
    catch (e) {
      if (ctl.signal.aborted || isAbortError(e)) return;
      k.problem(e.message); nochmal.visible = true;
    }
    if (!ctl.signal.aborted) zeigeErgebnis();
  };
  nochmal.connect('clicked', los);
  k.zeige();
  void los();
}
