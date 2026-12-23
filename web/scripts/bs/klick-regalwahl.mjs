// Mehrere Ordner im Regal auswählen (22.12.2026, wie die GTK-App): Strg- und Umschalt-Klick, Strg+A, Esc, Leiste mit
// „Sticker drucken“ und „Löschen“ mit „Rückgängig“, Entf, F2, Liste; am Handy lange drücken und tippen.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-regalwahl.mjs   (BILD=ordner schreibt Bilder)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
const BILD = process.env.BILD;
if (BILD) mkdirSync(BILD, { recursive: true });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const foto = (p, n) => (BILD ? p.screenshot({ path: join(BILD, `${n}.png`) }) : null);
async function neu(w, h, { touch = false, farbe = 'light' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: farbe, serviceWorkers: 'block' });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  // Erst nach dem Start: mit hasTouch hält sich die Web-Version für einen Handy-Browser ohne Weg zur SD-Karte.
  if (touch) await (await ctx.newCDPSession(p)).send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  await p.waitForTimeout(500);
  return { p, ctx };
}
/** Kurzer Tipp mit dem Finger. */
const tipp = async (p, cdp, i) => { const b = await kachel(p, i).boundingBox(); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 60, y: b.y + 40 }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await p.waitForTimeout(250); };
const kachel = (p, i) => p.locator('.regal-inhalt [data-ordner]').nth(i);
const markiert = (p) => p.locator('.regal-inhalt [data-ordner]').evaluateAll((l) => l.filter((x) => x.classList.contains('selected') || x.classList.contains('active')).map((x) => Number(x.dataset.ordner)));
const alle = (p) => p.locator('.regal-inhalt [data-ordner]').evaluateAll((l) => l.map((x) => Number(x.dataset.ordner)));
const leiste = async (p) => ((await p.locator('.regal-leiste').count()) ? (await p.locator('.regal-leiste .heading').innerText()) : '');
const gleich = (a, b) => JSON.stringify(a) === JSON.stringify(b);

{
  const { p, ctx } = await neu(1440, 900);
  const nrn = await alle(p);
  await kachel(p, 0).click({ modifiers: ['Control'] });
  ok(gleich(await markiert(p), [nrn[0]]) && !(await leiste(p)), 'Strg+Klick markiert, Leiste erst ab zwei');
  await kachel(p, 2).click({ modifiers: ['Control'] });
  ok(gleich(await markiert(p), [nrn[0], nrn[2]]) && (await leiste(p)) === '2 Ordner gewählt', `Strg+Klick dazu: ${await leiste(p)}`);
  await foto(p, 'regalwahl-1440x900-hell');
  await kachel(p, 5).click({ modifiers: ['Shift'] });
  ok(gleich(await markiert(p), nrn.slice(2, 6)), `Umschalt+Klick: Bereich ${await markiert(p)}`);
  await p.keyboard.press('Escape');
  ok(!(await markiert(p)).length && !(await leiste(p)), 'Esc hebt die Auswahl auf');
  await kachel(p, 1).click(); await p.waitForTimeout(500);
  await kachel(p, 3).click({ modifiers: ['Control'] });
  ok(gleich(await markiert(p), [nrn[1], nrn[3]]), 'Der offene Ordner zählt mit');
  await p.keyboard.press('Escape');
  ok(gleich(await markiert(p), [nrn[1]]) && (await p.locator('.split-sidebar').count()) === 1, 'Esc: erst die Auswahl, der Ordner bleibt offen');
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  await kachel(p, 0).focus(); await p.keyboard.press('Control+a');
  ok((await markiert(p)).length === nrn.length, `Strg+A: ${await leiste(p)}`);
  await p.getByRole('button', { name: 'Auswahl aufheben' }).click();
  await kachel(p, 0).focus(); await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('Shift+ArrowRight');
  ok(gleich(await markiert(p), nrn.slice(0, 3)), 'Umschalt+Pfeil erweitert');
  await p.locator('.regal-leiste').getByRole('button', { name: 'Sticker drucken' }).click();
  await p.waitForSelector('.sticker-fuss'); await p.waitForTimeout(800);
  ok(/^3 Sticker drucken|PDF/.test(await p.locator('.sticker-fuss .btn-primary').innerText()), `Sticker drucken: ${await p.locator('.sticker-fuss .btn-primary').innerText()}`);
  await p.locator('.view-switcher').getByText('Meine Box').click(); await p.waitForTimeout(400);
  await kachel(p, 0).focus(); await p.keyboard.press('Delete');
  const anzahl = (n) => p.waitForFunction((n) => document.querySelectorAll('.regal-inhalt [data-ordner]').length === n, n, { timeout: 20000 }).catch(() => undefined);
  await anzahl(nrn.length - 3); await p.waitForTimeout(500);
  await foto(p, 'regalwahl-loeschen-1440x900-hell');
  ok(!(await p.locator('.modal').count()), 'Entf löscht ohne Frage, es lässt sich zurückholen');
  await p.locator('.toast-stack').getByRole('button', { name: 'Rückgängig' }).click();
  await anzahl(nrn.length);
  ok(gleich(await alle(p), nrn), '„Rückgängig“ holt alle drei zurück');
  await p.waitForTimeout(500);
  await kachel(p, 0).focus(); await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('Shift+ArrowRight');
  await p.locator('.regal-leiste').getByRole('button', { name: 'Löschen' }).click();
  await anzahl(nrn.length - 3);
  await p.locator('.toast-stack').getByText('3 Ordner gelöscht').waitFor({ timeout: 20000 }).catch(() => undefined);
  ok(gleich(await alle(p), nrn.slice(3)) && !(await leiste(p)), 'Löschen: genau die drei sind weg');
  ok((await p.locator('.toast-stack').innerText()).includes('3 Ordner gelöscht'), 'Meldung „3 Ordner gelöscht“');
  await kachel(p, 0).focus(); await p.keyboard.press('F2'); await p.waitForTimeout(700);
  ok(await p.evaluate(() => document.activeElement?.matches('.split-sidebar .entry-row input')), 'F2: Umbenennen in der Leiste');
  await ctx.close();
}
{
  const { p, ctx } = await neu(1440, 900, { farbe: 'dark' });
  await p.getByRole('button', { name: 'Als Liste' }).click();
  await kachel(p, 1).click({ modifiers: ['Control'] }); await kachel(p, 3).click({ modifiers: ['Control'] });
  ok((await markiert(p)).length === 2, 'Als Liste: Strg+Klick');
  await foto(p, 'regalwahl-liste-1440x900-dunkel');
  await kachel(p, 5).click({ button: 'right' }); await p.waitForTimeout(200);
  ok((await p.locator('.kontext-menue').count()) === 1 && !(await leiste(p)), 'Rechtsklick in der Liste: Menü des einen Ordners');
  await ctx.close();
}
for (const [w, h] of [[390, 844], [844, 390]]) {
  const { p, ctx } = await neu(w, h, { touch: true });
  const nrn = await alle(p);
  const cdp = await ctx.newCDPSession(p);
  const lang = async (i) => {
    const b = await kachel(p, i).boundingBox(), punkt = { x: Math.round(b.x + 60), y: Math.round(b.y + 40) };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [punkt] });
    await p.waitForTimeout(800);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await p.waitForTimeout(900);
  };
  await lang(0);
  ok((await leiste(p)) === '1 Ordner gewählt' && !(await p.locator('.kontext-menue').count()), `${w}x${h}: lange drücken wählt (${await leiste(p)})`);
  await tipp(p, cdp, 1); await p.waitForTimeout(200);
  ok(gleich(await markiert(p), nrn.slice(0, 2)) && !(await p.locator('.split-sidebar').count()), `${w}x${h}: tippen wählt dazu`);
  await foto(p, `regalwahl-${w}x${h}-hell`);
  await tipp(p, cdp, 1); await tipp(p, cdp, 0); await p.waitForTimeout(200);
  ok(!(await leiste(p)), `${w}x${h}: der letzte weg beendet das Auswählen`);
  await tipp(p, cdp, 0); await p.waitForTimeout(500);
  ok((await p.locator('.split-sidebar').count()) === 1, `${w}x${h}: tippen öffnet wieder`);
  await ctx.close();
}
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'Alles gut');
process.exit(fehler ? 1 : 0);
