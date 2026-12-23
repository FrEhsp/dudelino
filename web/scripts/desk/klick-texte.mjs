// Kein Satz aus der Web-Version in der Desktop-App: öffnet jede Seite, jedes Werkzeug, jeden Dialog mit Foto-Modus und
// jedes Hilfe-Thema und sucht nach Wörtern, die nur im Browser stimmen. Auch nach Seitenfehlern und unbekannten Befehlen.
//   DIST=/tmp/desk-win node scripts/desk/klick-texte.mjs          (ZEIGE=1 druckt jeden Fund mit seiner Umgebung)
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { falschesTauri, pruefer, SYSTEME } from './falsches-tauri.mjs';

const ok = pruefer();
const browser = await chromium.launch();
/** Wörter, die verraten, dass ein Text für den Browser geschrieben ist. */
const VERRAET = /[^.!?\n]*\b(?:(?:Handy-|Dieser |Der |Im |Diesem )?Browser\w*|Firefox|Chrome|Safari|Web-App|Web-Version|Service Worker|Seite neu laden|Neu laden|[Hh]erunter(?:laden|geladen\w*)|Download\w*|Hochladen|Desktop-App|Paket (?:für|auf|herunter)|entpacken)\b[^.!?\n]*/g;
/** Was trotzdem stimmt. */
const ERLAUBT = (process.env.ERLAUBT ? [new RegExp(process.env.ERLAUBT)] : []).concat([
  /im Browser (?:öffnen|geöffnet)/i,
  // Andere Browser-Tabs können den USB-Anschluss belegen, das gilt auch hier; Quellen erlauben das Herunterladen.
  /andere Browser-Tabs/i,
  /erlaubt das Herunterladen/,
  /Desktop-App für (?:Windows|macOS|den Mac)/,
  // Treiber und Hördateien kommen wirklich aus dem Netz, über den Browser des Computers.
  /Treiber/, /^Datei dort herunterladen/, /Heruntergeladene Datei/, /MP3-Download|als Download|Ordner „Downloads“|Links\W* zu Apps, Downloads/, /APK-Datei/, /ZIP-Datei mit den Ansagen|1 herunterladen und mit „ZIP-Datei auswählen/,
  /englischen Seite von WCH/, /nicht frei herunterladen/, /CDs und Downloads ja/, /legal zum Herunterladen/, /oft bei Downloads|anderen Download-Formaten/, /Beim Herunterladen der Ansagen/,
  /Systemansagen .*herunter|herunter.*Systemansagen|Herunterladen und aufspielen/i,
]);
const TAFEL = [
  'regal', 'leer', 'leer:fremd', 'liste', 'suche', 'boxmenue', 'zutun', 'umbenennen', 'fach:3', 'fachextras:3', 'gemerkt', 'merken', 'neueversion', 'ohneansagen', 'schreibschutz', 'leerekarte',
  'menue', 'kuerzel', 'ueber', 'einstellungen', 'laufwerke', 'titelhinzu', 'karte:3', 'viele', 'wortkarte', 'spezial', 'tasten', 'tastenzettel', 'tastensticker', 'sichern', 'kopieren', 'pruefen', 'aufbauen', 'aufbauen:backup', 'aufbauen:rebuild', 'aufbauen:move', 'aufbauen:restore',
  'boxtest', 'einstellen', 'firmware', 'usb', 'leser', 'logbuch', 'teile', 'loetplan', 'inhaltsliste', 'ansagen', 'druckereinrichten', 'werkstatt', 'entdecken', 'entdecken:quelle', 'entdecken:quelle-ablage', 'entdecken:quelle-album', 'herkunft', 'coversuche', 'coversuchen', 'coverfueralle',
  'sticker', 'stickerneu', 'stickerpapier', 'stickerliste', 'look', 'papiernummer', 'eigenegroesse', 'anpassen', 'bogen', 'rueckseite', 'startcover',
  ...['nummer', 'infos', 'packen', 'lautstaerke', 'schnitt', 'name', 'loeschen', 'cover', 'aufnahme', 'teilen', 'zusammen'].map((d) => `dlg:${d}`),
];
const themen = [...readFileSync(new URL('../../src/features/help/topics.ts', import.meta.url), 'utf8').matchAll(/\bid: '([\w-]+)'/g)].map((m) => m[1]);
for (const os of SYSTEME) {
  const f = await falschesTauri({ os });
  const { p, ctx } = await f.seite(browser);
  const funde = new Map();
  const schau = async (wo) => {
    // Alles, was da steht, auch Zugeklapptes, Vorlesetexte und Tooltips.
    const t = await p.evaluate(() => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      const bl = new Map();
      for (let n = w.nextNode(); n; n = w.nextNode()) { const e = n.parentElement?.closest('p, li, button, .row-text, .row-title, .row-subtitle, h1, h2, h3, div, summary, label') ?? document.body; if (n.parentElement?.closest('script, style')) continue; bl.set(e, (bl.get(e) ?? '') + n.data); }
      return [...bl.values(), ...[...document.querySelectorAll('[aria-label], [title], [placeholder]')].map((e) => `${e.getAttribute('aria-label') ?? ''}\n${e.getAttribute('title') ?? ''}\n${e.getAttribute('placeholder') ?? ''}`)].join('\n');
    });
    for (const m of t.matchAll(VERRAET)) { const s = m[0].trim(); if (!ERLAUBT.some((r) => r.test(s)) && !funde.has(s)) funde.set(s, wo); }
  };
  for (const m of [...TAFEL, ...themen.map((t) => `hilfe:${t}`), 'hilfe']) {
    const i = m.indexOf(':');
    const [name, arg] = i < 0 ? [m, ''] : [m.slice(0, i), m.slice(i + 1)];
    p.fehler.length = 0;
    await p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [name, arg]).catch(() => undefined);
    await p.waitForTimeout(name === 'hilfe' ? 120 : 500);
    // Zugeklapptes, das erst beim Öffnen entsteht.
    await p.evaluate(() => { for (const b of [...document.querySelectorAll('[aria-expanded=false]')].slice(0, 12)) if (!b.closest('.headerbar, [inert]') && !b.getAttribute('aria-haspopup')) b.click(); }).catch(() => undefined);
    await p.waitForTimeout(80);
    await schau(m);
    if (p.fehler.length) ok(false, `${os} ${m}: Fehler in der Seite`, p.fehler.slice(0, 2));
    for (let k = 0; k < 4; k++) await p.keyboard.press('Escape');
    // Dialoge mit Rückfrage und alles, was offen blieb: neu anfangen.
    if (await p.locator('.modal').count()) { await p.reload(); await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 }); await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 }).catch(() => undefined); }
  }
  for (const [s, wo] of funde) ok(false, `${os} ${wo}: Satz aus dem Browser`, s);
  ok(!funde.size, `${os}: kein Satz aus dem Browser auf ${TAFEL.length} Seiten und in ${themen.length} Hilfe-Themen`);
  const uebel = await p.evaluate(() => window.__uebel);
  ok(!uebel.length && !p.fenster.length, `${os}: nichts, was das Fenster nicht kann`, uebel);
  console.log('     unbekannte Befehle:', [...f.unbekannt].join(', ') || 'keine');
  await ctx.close();
  await f.ende();
}
await browser.close();
process.exit(ok.schluss() ? 1 : 0);
