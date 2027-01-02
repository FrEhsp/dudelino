// Karten über WLAN an eine ESP32-Box mit TNG, für eine Karte („Karte einrichten“)
// und für viele („Viele Karten auf einmal“). Die Regeln (Auftrag, Sperren) stehen in core/tonuino/esp32.
import type { Fenster } from './main';
import Gtk from 'gi://Gtk?version=4.0';
import Adw from 'gi://Adw?version=1';
import { esp32CardProblem, esp32WriteRequest, normalizeBoxAddress, parseEsp32InfoPage, parseEsp32MainPage } from '../../src/core/tonuino/esp32';
import { plat, settings, updateSettings } from '../../src/app/state';
import { ziffer } from './ziffer';
import { karteGemerkt } from './kartenstand';

const fehlerText = (e: any) => (e?.message ?? String(e));
const NACH_DEM_SENDEN = [
  ['Karte auflegen, wenn die Box darum bittet.', '„Bitte lege nun die Karte auf!“'],
  ['Karte liegen lassen, bis die Box fertig ist. Dann abnehmen.', '„OK. Ich habe die Karte konfiguriert.“'],
];

async function mitZeit<T>(ms: number, run: (s: AbortSignal) => Promise<T>): Promise<T> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try { return await run(c.signal); } finally { clearTimeout(t); }
}
const freundlich = (e) => (e?.name === 'AbortError' ? 'Die Box antwortet nicht' : /fetch|network|netzwerk/i.test(fehlerText(e)) ? 'Box nicht erreichbar' : fehlerText(e));


/**
 * Baut den WLAN-Weg in `gruppe` (Zeilen landen in `zeilen`, damit die Seite sie wieder entfernen kann) und
 * die Knöpfe in die feste Fußleiste `fuss`. `items`: die Karten, eine oder viele, der Reihe nach (`folder`: die Karte dieses Ordners, wird gemerkt).
 */
export function wlanWeg(f: Fenster, gruppe: Adw.PreferencesGroup, zeilen: any[], fuss: Gtk.Box, items: any[]) {
  const p = plat();
  const dazu = (w) => { gruppe.add(w); zeilen.push(w); return w; };
  gruppe.title = 'So geht’s';
  gruppe.description = 'Box und Computer im selben WLAN. Adresse im Router: Gerät „tonuino“. Ohne WLAN: Netz „TonUINO“, Adresse 192.168.4.1.';

  const adresse = dazu(new Adw.EntryRow({ title: 'Adresse der Box', text: settings.value.boxAddress ?? '' }));
  // „Verbindung prüfen“ steht als Knopf in der festen Fußleiste, nicht nur hinter Enter.
  const pruefKnopf = new Gtk.Button({ label: 'Verbindung prüfen', css_classes: ['pill', 'suggested-action'] });
  // Ohne Adresse springt der Knopf zum Eingabefeld (bei vielen Karten steht es unter der Liste).
  pruefKnopf.connect('clicked', () => { if (!normalizeBoxAddress(adresse.text)) adresse.grab_focus(); else void pruefen(); });
  const zustand = dazu(new Adw.ActionRow({ title: '', use_markup: false, title_lines: 0, subtitle_lines: 0, visible: false }));
  const zustandBild = new Gtk.Image({ icon_name: 'emblem-ok-symbolic' });
  zustand.add_prefix(zustandBild);
  const karteZeile = dazu(new Adw.ActionRow({ use_markup: false, title_lines: 0, subtitle_lines: 0, visible: false }));
  const schrittZeilen = NACH_DEM_SENDEN.map(([t, hoer], i) => { const z = dazu(new Adw.ActionRow({ title: t, subtitle: `Box sagt: ${hoer}`, use_markup: false, title_lines: 0, subtitle_lines: 0, visible: false })); z.add_prefix(ziffer(i + 1)); return z; });
  const vorher = dazu(new Adw.ActionRow({ title: 'Vor dem Senden: Wiedergabe anhalten, Karte abnehmen.', use_markup: false, title_lines: 0, visible: false }));
  const nichtsGehoert = dazu(new Adw.ActionRow({ title: 'Keine Ansage? Wiedergabe anhalten, Karte abnehmen, noch einmal senden.', use_markup: false, title_lines: 0, css_classes: ['dim-label'], visible: false }));

  let conn = 'idle', fehler = '', box = null, index = 0, senden = 'idle', sendFehler = '', fertig = false, laeuft = false;
  const fertige = new Set<number>(); // übersprungene Karten zählen am Ende nicht als beschrieben
  const item = () => items[Math.min(index, items.length - 1)];
  const req = () => (item() ? esp32WriteRequest(item().data) : null);
  const gesperrt = () => { const r = req(); return !r ? undefined : r.ok === false ? r.reason : box ? esp32CardProblem(item().data, box) : undefined; };
  const letzte = () => index >= items.length - 1;

  // Die Seite baut den Weg bei jeder Änderung neu (Art, Auswahl, anderer Weg). Eine Antwort, die danach noch kommt,
  // darf die Fußleiste nicht mehr anfassen: die gehört dann dem neuen Weg.
  const lebt = () => !!adresse.get_parent();
  const knopf = (label, fn, haupt = false) => { const b = new Gtk.Button({ label, css_classes: haupt ? ['pill', 'suggested-action'] : ['pill'] }); b.connect('clicked', fn); fuss.append(b); return b; };
  const zeige = () => {
    if (!lebt()) return;
    for (let c = fuss.get_first_child(); c; c = fuss.get_first_child()) fuss.remove(c);
    fuss.visible = true;
    pruefKnopf.sensitive = conn !== 'checking';
    pruefKnopf.label = conn === 'checking' ? 'Wird geprüft …' : 'Verbindung prüfen';
    zustand.visible = conn !== 'idle';
    zustand.title = conn === 'checking' ? 'Verbindung wird geprüft …' : conn === 'ok' ? 'Box gefunden' : fehler;
    zustandBild.icon_name = conn === 'ok' ? 'emblem-ok-symbolic' : conn === 'error' ? 'dialog-warning-symbolic' : 'network-wireless-symbolic';
    zustandBild.css_classes = conn === 'ok' ? ['success'] : conn === 'error' ? ['warning'] : ['dim-label'];
    const it = item(), ok = conn === 'ok' && !!it, sperre = ok ? gesperrt() : undefined;
    karteZeile.visible = ok;
    if (ok) {
      karteZeile.title = items.length > 1 ? `Karte ${index + 1} von ${items.length}: ${it.title}` : it.title;
      karteZeile.subtitle = fertig ? (items.length > 1 ? (fertige.size === items.length ? 'Fertig. Alle Karten sind beschrieben.' : `Fertig. ${fertige.size} von ${items.length} Karten sind beschrieben.`) : 'Fertig. Die Karte ist beschrieben.') : sperre ?? (senden === 'error' ? sendFehler : senden === 'sent' ? 'Auftrag ist bei der Box.' : it.summary ?? '');
      karteZeile.css_classes = sperre || senden === 'error' ? ['warning'] : [];
    }
    for (const z of schrittZeilen) z.visible = ok && !fertig && !sperre && senden === 'sent';
    nichtsGehoert.visible = ok && !fertig && !sperre && senden === 'sent';
    vorher.visible = ok && !fertig && !sperre && senden !== 'sent';
    if (!ok) { fuss.append(pruefKnopf); return; }
    if (fertig) { knopf(items.length > 1 ? 'Noch einmal von vorn' : 'Noch eine Karte so beschreiben', () => { index = 0; fertige.clear(); senden = 'idle'; fertig = false; zeige(); }); return; }
    if (sperre) { if (!letzte()) knopf('Nächste Karte', () => { index++; senden = 'idle'; zeige(); }, true); return; }
    if (senden === 'sent') {
      knopf('Noch einmal senden', () => void schicke());
      knopf(letzte() ? 'Karte ist fertig' : 'Karte ist fertig, weiter', () => { if (item().folder) karteGemerkt(item().folder); fertige.add(index); if (letzte()) fertig = true; else { index++; senden = 'idle'; } zeige(); }, true);
      return;
    }
    const s = knopf(senden === 'sending' ? 'Wird gesendet …' : 'An die Box senden', () => void schicke(), true);
    s.sensitive = senden !== 'sending';
  };

  const pruefen = async () => {
    const base = normalizeBoxAddress(adresse.text);
    if (!base || laeuft || !lebt()) return;
    laeuft = true;
    // Nur bei neuer Adresse speichern: „Viele Karten“ baut sich bei jeder Änderung der Einstellungen neu, und der
    // neue Weg prüft gleich wieder. Ohne diese Bedingung fragte die App die Box ohne Ende ab.
    if ((settings.value.boxAddress ?? '') !== adresse.text.trim()) updateSettings({ boxAddress: adresse.text.trim() });
    conn = 'checking'; box = null; if (senden !== 'sending') senden = 'idle';
    zeige();
    try {
      const res = await mitZeit(6000, (signal) => p.fetch(`${base}/`, { signal }));
      const t = await res.text();
      if (!res.ok || !/tonuino/i.test(t)) throw new Error('Unter dieser Adresse antwortet keine TonUINO-Box');
      let info = {};
      try { const r2 = await mitZeit(6000, (signal) => p.fetch(`${base}/info`, { signal })); if (r2.ok) info = parseEsp32InfoPage(await r2.text()); } catch { /* Die Box ist beschäftigt: dann ist über ihre Firmware nichts bekannt. */ }
      box = { modifiers: parseEsp32MainPage(t), ...info };
      conn = 'ok';
    } catch (e) { conn = 'error'; fehler = freundlich(e); }
    laeuft = false;
    zeige();
  };
  const schicke = async () => {
    const base = normalizeBoxAddress(adresse.text), r = req();
    if (!base || !r?.ok || gesperrt()) return;
    senden = 'sending'; zeige();
    try {
      const res = await mitZeit(8000, (signal) => p.fetch(`${base}${r.request.path}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: r.request.body.toString(), signal }));
      if (!res.ok) throw new Error((await res.text()).trim() || `Die Box meldet Fehler ${res.status}`);
      senden = 'sent';
    } catch (e) { senden = 'error'; sendFehler = freundlich(e); f.meldung(`Senden ging nicht: ${sendFehler}`, { fehler: true }); }
    zeige();
  };
  adresse.connect('entry-activated', () => void pruefen());
  adresse.connect('changed', () => { if (conn !== 'idle' && conn !== 'checking') { conn = 'idle'; } zeige(); });
  zeige();
  if (normalizeBoxAddress(adresse.text)) void pruefen();
}
