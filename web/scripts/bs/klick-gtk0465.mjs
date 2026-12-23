// Klick-Test für GTK 0.4.63/0.4.65 im Web (Fable 17.11.): nur die Schriften Rund, Detektiv und Buch; eine früher
// gemerkte andere Schrift wird Rund.
//   LANG=C.UTF-8 DIST=/tmp/bs-end node scripts/bs/klick-gtk0465.mjs
import { chromium } from 'playwright';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
const p = await ctx.newPage();
// Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
// Eine alte Wahl „Comic“ im gespeicherten Aussehen.
await p.evaluate(() => { for (const k of Object.keys(localStorage)) { const v = localStorage.getItem(k); if (v && v.includes('"font"')) localStorage.setItem(k, v.replace(/"font":"[a-z]+"/, '"font":"comic"')); } });
await p.reload();
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.locator('.start-gross, .start-knoepfe .btn:has(.bi-printer)').first().click();
await p.waitForSelector('.sticker-fuss');
await p.locator('#sticker-teil-aussehen').click();
await p.waitForTimeout(800);
const zeile = p.locator('.row-item, .list-group-item', { hasText: 'Schrift' }).locator('select').first();
const optionen = await zeile.evaluate((s) => [...s.options].map((o) => o.textContent.trim()));
ok(optionen.join('|') === 'Rund|Detektiv|Buch', `Schriften: ${optionen.join(', ')}`);
const gewaehlt = await zeile.evaluate((s) => s.options[s.selectedIndex]?.textContent.trim());
ok(gewaehlt === 'Rund', `gewählt: ${gewaehlt}`);
await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
