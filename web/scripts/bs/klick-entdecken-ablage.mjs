// Entdecken, Quelle mit „Laden über die Webseite“ (Audit-Runde 1, E5): Nach „Auf der Webseite öffnen“ steht das Feld
// „Heruntergeladene Datei“ mit „Datei auswählen …“ im Bild, auch bei einer langen Folgenliste.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-entdecken-ablage.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };

for (const [quelle, groesse] of [['rbb-dr-brumm', [1366, 768]], ['ard-hoerspielklassiker', [1366, 768]], ['ard-hoerspielklassiker', [390, 844]]]) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  await ctx.addInitScript(() => { window.__geoeffnet = []; window.open = (u) => { window.__geoeffnet.push(String(u)); return null; }; });
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.evaluate(() => window.__bsFoto.zeige('entdecken', ''));
  await p.waitForTimeout(1500);
  await p.evaluate((q) => window.__bsFoto.zeige('entdecken', `quelle=${q}`), quelle);
  await p.waitForTimeout(2000);
  const seite = p.locator('.nav-page').last();
  const knopf = seite.locator('.quelle-folge').first().getByRole('button', { name: /^(Auf der Webseite öffnen|Webseite)$/ });
  const was = `${quelle} ${groesse.join('x')}`;
  if (!ok(await knopf.count() === 1, `${was}: Knopf zur Webseite an der ersten Folge`)) { await ctx.close(); continue; }
  await knopf.click();
  await p.waitForTimeout(1200);
  ok((await p.evaluate(() => window.__geoeffnet.length)) === 1, `${was}: Webseite geöffnet`);
  const waehlen = seite.locator('.quelle-ablage').getByRole('button', { name: 'Datei auswählen …' });
  const b = await waehlen.boundingBox();
  const unten = await p.evaluate(() => Math.min(innerHeight, ...[...document.querySelectorAll('.nav-page .quelle-leiste, .nav-page .page-bottom')].map((e) => e.getBoundingClientRect().top).filter((y) => y > 0)));
  ok(b && b.y >= 0 && b.y + b.height <= unten, `${was}: „Datei auswählen …“ im Bild (y=${Math.round(b?.y ?? -1)}, Fenster bis ${Math.round(unten)})`);
  await ctx.close();
}
await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
