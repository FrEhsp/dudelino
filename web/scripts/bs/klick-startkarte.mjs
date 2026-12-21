// Startkarte ohne SD-Karte: zeigt ein Entdecken-Cover, ein Klick öffnet die Empfehlung (Folge oder Sendung).
//   LANG=C.UTF-8 DIST=/tmp/bs-end node scripts/bs/klick-startkarte.mjs
import { chromium } from 'playwright';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (b, t) => { console.log(`${b ? 'ok  ' : 'FEHL'} ${t}`); if (!b) fehler++; };
const titel = [];
for (let i = 0; i < 3; i++) {
  const p = await (await browser.newContext({ viewport: { width: 1200, height: 760 } })).newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`FEHLER ${e.message}`); });
  await p.goto(`${server.url}bootstrap.html`);
  const knopf = p.locator('.startkarte-knopf');
  await knopf.waitFor({ timeout: 30000 }).catch(() => undefined);
  const da = await knopf.count();
  ok(da === 1, `Startkarte mit Cover da (${i + 1})`);
  if (!da) continue;
  const t = (await p.locator('.startkarte-titel').textContent())?.trim();
  titel.push(t);
  ok(!!t, `Titel unter der Karte: ${t}`);
  ok((await p.locator('.dudelo-coverlogo image').count()) === 1, 'Kopf zeigt dasselbe Cover');
  ok((await p.locator('.dudelo-coverlogo image').getAttribute('href')) === (await p.locator('.startkarte image').getAttribute('href')), 'Kopf und Startkarte gleiches Bild');
  await p.waitForTimeout(300);
  const tab = await p.evaluate(() => [...document.querySelectorAll('link[rel~="icon"]')].map((l) => l.getAttribute('href') ?? ''));
  ok(tab.length === 1 && tab[0].startsWith('data:image/png'), `Tab-Bild ist das Cover (${tab.map((h) => h.slice(0, 22)).join(', ')})`);
  if (i === 0) {
    const bild = await p.evaluate(() => document.querySelector('link[rel~="icon"]')?.getAttribute('href'));
    if (bild && process.env.TABBILD) (await import('node:fs')).writeFileSync(process.env.TABBILD, Buffer.from(bild.split(',')[1], 'base64'));
  }
  await knopf.click();
  await p.waitForTimeout(1500);
  ok(/#\/entdecken\//.test(p.url()), `Klick öffnet Entdecken: ${decodeURIComponent(p.url().split('#')[1] ?? '')}`);
  await p.close();
}
console.log(`Titel: ${titel.join(' | ')}`);
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
