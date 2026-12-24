// Titel am Klang erkennen (Frank 20.12.2026): `fpcalc` (Paket libchromaprint-tools) rechnet aus den ersten zwei Minuten
// einer Datei einen Fingerabdruck, AcoustID nennt dazu Titel und Interpret (src/core/library/soundlookup.ts).
// Verschickt werden nur Fingerabdruck und Länge. Ohne App-Schlüssel oder ohne fpcalc gibt es die Knöpfe nicht.
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import { plural } from '../../src/app/format';
import { sleepMs } from '../../src/core/covers/net';
import { ACOUSTID_APP_KEY, lookupSound, rankSound, requestSoundLink, SoundLinkNeededError, soundLinkState, suggestionFor } from '../../src/core/library/soundlookup';
import { isAbortError } from '../../src/core/stickers/image';
import { kv } from '../../src/platform/web/idb';
import { dialog, fortschritt, text } from './fachdialoge';
import { linkOeffnen } from './links';
import { holen } from './netz';
import type { SoundOptions } from '../../src/core/library/soundlookup';

/** Der Schlüssel der App steht in soundlookup.ts (ACOUSTID_APP_KEY); TONUINO_ACOUSTID ersetzt ihn zum Testen. */
const appSchluessel = () => GLib.getenv('TONUINO_ACOUSTID') || ACOUSTID_APP_KEY;
/** Der eigene Schlüssel der Person bei AcoustID (ab 2027 nötig), nach einmaliger Anmeldung. */
const PERSON = 'acoustid-person';
const FPCALC_ZEIT_SEK = 40;

export const klangDa = () => !!appSchluessel() && !!GLib.find_program_in_path('fpcalc');

/** Laufende Unterprozesse festhalten, bis sie fertig sind (Speicherbereinigung). */
const laufend = new Set<any>();

/** Fingerabdruck einer Datei; null, wenn fpcalc sie nicht lesen kann oder zu lange braucht. */
function fingerabdruck(pfad: string, signal: AbortSignal): Promise<{ fingerprint: string; durationSec: number } | null> {
  return new Promise((fertig, nein) => {
    if (signal.aborted) { nein(new DOMException('Abgebrochen', 'AbortError')); return; }
    let p;
    try { p = Gio.Subprocess.new(['fpcalc', '-json', '-length', '120', pfad], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE); }
    catch (e) { printerr(`fpcalc: ${e}`); fertig(null); return; }
    laufend.add(p);
    const beenden = () => p.force_exit();
    const uhr = setTimeout(beenden, FPCALC_ZEIT_SEK * 1000);
    signal.addEventListener('abort', beenden, { once: true });
    p.communicate_utf8_async(null, null, (_p, r) => {
      clearTimeout(uhr); signal.removeEventListener('abort', beenden); laufend.delete(p);
      if (signal.aborted) { nein(new DOMException('Abgebrochen', 'AbortError')); return; }
      try {
        const [, aus] = p.communicate_utf8_finish(r);
        const j = JSON.parse(aus);
        fertig(j.fingerprint && j.duration > 0 ? { fingerprint: j.fingerprint, durationSec: j.duration } : null);
      } catch { fertig(null); }
    });
  });
}

/**
 * Hört die Titel ab und zeigt, was AcoustID kennt, als Liste mit Haken. Bei einem einzelnen Titel stehen dort die
 * besten Treffer zur Wahl. `uebernehmen` bekommt die angehakten Vorschläge; geschrieben wird hier nichts.
 */
export function klangDialog(fe, o: { titel: { file: string; durationSec?: number; pfad: string }[]; entwurf: () => any; hinweis?: string; ohneKarte?: boolean; uebernehmen: (l: any[]) => void }) {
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
  let teil = null; // die Gruppe unter dem Fortschritt: Anmeldung oder Ergebnis
  const neuerTeil = (opts = {}) => { if (teil) k.seite.remove(teil); return (teil = k.gruppe(opts)); };
  const ohneTeil = () => { if (teil) k.seite.remove(teil); teil = null; };

  const person = { schluessel: undefined };
  const opts = (): SoundOptions => ({ keys: { app: appSchluessel(), user: person.schluessel }, fetchFn: holen as any, signal: ctl.signal, ...(GLib.getenv('TONUINO_ACOUSTID_ADRESSE') ? { api: GLib.getenv('TONUINO_ACOUSTID_ADRESSE') } : {}) });

  /** Einmalige Anmeldung bei AcoustID im Browser; kommt zurück, sobald sie dort bestätigt ist. */
  const anmelden = () => new Promise<void>((fertig, nein) => {
    lauf.weg();
    const g = neuerTeil({ title: 'Einmal bei AcoustID anmelden', description: 'AcoustID vergleicht den Klang und verlangt eine kostenlose Anmeldung.' });
    const r = new Adw.ActionRow({ title: 'Anmeldung im Browser', subtitle: 'Auf der Seite anmelden und den Zugriff erlauben', subtitle_lines: 0 });
    const dreh = new Gtk.Spinner({ visible: false });
    const b = new Gtk.Button({ label: 'Öffnen', valign: Gtk.Align.CENTER, css_classes: ['suggested-action'] });
    r.add_suffix(dreh); r.add_suffix(b); g.add(r);
    b.grab_focus();
    ctl.signal.addEventListener('abort', () => nein(new DOMException('Abgebrochen', 'AbortError')), { once: true });
    b.connect('clicked', async () => {
      k.problem(null); b.sensitive = false; dreh.visible = dreh.spinning = true;
      try {
        const link = await requestSoundLink(opts());
        // Gleich merken, wie AcoustID es verlangt: der Schlüssel gilt, sobald er im Browser erlaubt ist.
        await kv.set(PERSON, link.userKey);
        r.subtitle = `Wartet auf den Browser. Öffnet er sich nicht: auf acoustid.org/link den Code ${link.code} eingeben.`;
        linkOeffnen(fe, link.url);
        while (Date.now() < link.expires) {
          await sleepMs(4000, ctl.signal);
          const stand = await soundLinkState(link.userKey, opts());
          if (stand === 'approved') { person.schluessel = link.userKey; ohneTeil(); fertig(); return; }
          if (stand === 'gone') break;
        }
        k.problem('Die Anmeldung ist abgelaufen oder wurde abgelehnt.');
      } catch (e) { if (ctl.signal.aborted || isAbortError(e)) return; k.problem(e.message); }
      r.subtitle = 'Auf der Seite anmelden und den Zugriff erlauben';
      dreh.visible = dreh.spinning = false; b.sensitive = true;
    });
  });

  let naechster = 0; // „Erneut versuchen“ macht hier weiter
  const vorschlaege = [], ohne = [], unlesbar = [];
  let stimmt = 0;
  const abhoeren = async () => {
    for (; naechster < o.titel.length; naechster++) {
      const t = o.titel[naechster];
      lauf.zeige(einer ? 'Der Klang wird verglichen …' : `Der Klang wird verglichen … ${naechster + 1} von ${o.titel.length}`, naechster / o.titel.length);
      const f = await fingerabdruck(t.pfad, ctl.signal);
      if (!f) { unlesbar.push(t.file); continue; }
      const laenge = t.durationSec ?? f.durationSec;
      let treffer;
      for (;;) {
        try { treffer = await lookupSound({ fingerprint: f.fingerprint, durationSec: laenge }, opts()); break; }
        catch (e) {
          if (!(e instanceof SoundLinkNeededError)) throw e;
          // Ein Schlüssel, der nicht (mehr) gilt: erst ohne ihn fragen, bis Ende 2026 geht das noch.
          if (person.schluessel) person.schluessel = undefined; else await anmelden();
        }
      }
      const beste = rankSound(treffer, { title: zeile(t.file)?.title.value, durationSec: laenge });
      if (!beste.length) { ohne.push(t.file); continue; }
      const erster = suggestionFor(o.entwurf(), t.file, beste[0]);
      if (!erster) { stimmt++; continue; }
      vorschlaege.push(erster);
      if (einer) for (const h of beste.slice(1, 5)) { const s = suggestionFor(o.entwurf(), t.file, h); if (s) vorschlaege.push(s); }
    }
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
        description: einer ? (ohne.length ? 'AcoustID kennt diese Aufnahme nicht.' : '') : stimmt ? rest : ohne.length ? 'AcoustID kennt keine dieser Aufnahmen.' : '',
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
      const c = new Gtk.CheckButton({ active: einer ? i === 0 : v.sure, valign: Gtk.Align.CENTER, ...(einer && i ? { group: haken[0].c } : {}) });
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
  kv.get(PERSON).then((s) => { person.schluessel = typeof s === 'string' ? s : undefined; return los(); }).catch((e) => k.problem(String(e?.message ?? e)));
}
