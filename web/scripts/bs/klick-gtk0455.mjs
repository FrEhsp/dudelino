// Klick-Test für GTK 0.4.55 im Web (Frank 15.11.): „SD-Karte sichern …“ im Box-Menü und in „Sichern und umziehen“
// (nur sichern: Schritte Größe, Sichern), Suchfeld in „Welche Sticker?“.
//   LANG=C.UTF-8 DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-gtk0455.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (p, ms = 300) => p.waitForTimeout(ms);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await ctx.addInitScript(PROBE);
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
await warte(p, 600);

// Box-Menü ⋮
await p.getByRole('button', { name: 'Mehr zur Box' }).first().click(); await warte(p);
const eintraege = await p.locator('.dropdown-menu.show .dropdown-item').allInnerTexts();
ok(eintraege.includes('SD-Karte sichern …'), `Box-Menü: ${eintraege.join(', ')}`);
await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'SD-Karte sichern' }).click(); await warte(p, 1500);
const dlg = p.locator('.modal', { hasText: 'SD-Karte sichern' });
ok(await dlg.count() === 1, 'Dialog „SD-Karte sichern“');
const schritte = (await dlg.locator('.aufbau-schritte li').allInnerTexts()).map((t) => t.trim());
ok(schritte.join('|') === 'Größe|Sichern', `Schritte: ${schritte.join(', ')}`);
const text = await dlg.locator('.modal-body').innerText();
ok(!/formatieren|Zurückspielen/i.test(text), `kein Text vom Neu-Aufbauen (${text.replace(/\n/g, ' / ').slice(0, 160)})`);
await dlg.locator('.modal-footer button', { hasText: 'Weiter' }).click(); await warte(p, 500);
ok(await dlg.locator('.modal-footer button', { hasText: 'Ordner auswählen und sichern' }).count() === 1, 'Schritt 2: „Ordner auswählen und sichern“');
await dlg.locator('.modal-footer button', { hasText: 'Zurück' }).click(); await warte(p, 300);
await dlg.locator('.modal-footer button', { hasText: 'Abbrechen' }).click(); await warte(p, 500);

// Werkstatt › Sichern und umziehen
await p.locator('nav.view-switcher, nav.view-switcher-bar').first().getByText('Werkstatt').first().click(); await warte(p, 800);
await p.locator('.row-title', { hasText: 'Sichern und umziehen' }).first().click(); await warte(p, 1200);
const zeilen = (await p.locator('.row-title:visible').allInnerTexts()).map((t) => t.trim());
if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });
ok(zeilen.indexOf('SD-Karte sichern') >= 0 && zeilen.indexOf('SD-Karte sichern') < zeilen.indexOf('SD-Karte neu aufbauen'), `Sichern und umziehen: ${zeilen.slice(0, 4).join(', ')}`);

await p.locator('.row-title:visible', { hasText: 'SD-Karte sichern' }).click(); await warte(p, 1500);
ok(await p.locator('.modal', { hasText: 'SD-Karte sichern' }).count() === 1, 'Werkstatt-Zeile öffnet „SD-Karte sichern“');
await p.locator('.modal .modal-footer button', { hasText: 'Abbrechen' }).click(); await warte(p, 500);
await p.keyboard.press('Escape'); await warte(p, 500);
// Sticker › Welche Sticker? › Suchen
await p.evaluate(() => window.__bsFoto.zeige('stickerliste', '')); await warte(p, 1500);
const zeilenZahl = () => p.locator('.modal .auswahl-zeile').count();
const vorher = await zeilenZahl();
const suche = p.locator('.modal').getByLabel('Sticker suchen');
ok(await suche.count() === 1, 'Suchfeld in „Welche Sticker?“');
const erster = (await p.locator('.modal .auswahl-zeile .row-title').first().innerText()).replace(/^\d+\s+/, '').trim().split(/\s+/)[0];
await suche.fill(erster); await warte(p, 400);
const nachher = await zeilenZahl();
ok(nachher >= 1 && nachher < vorher, `„${erster}“: ${nachher} von ${vorher} Zeilen`);
await suche.fill('xyzqq'); await warte(p, 300);
ok(await zeilenZahl() === 0 && await p.locator('.modal').getByText('Nichts gefunden.').count() === 1, 'kein Treffer: „Nichts gefunden.“');
await suche.fill(''); await warte(p, 300);
ok(await zeilenZahl() === vorher, 'leeres Feld: wieder alle');

await ctx.close();
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
