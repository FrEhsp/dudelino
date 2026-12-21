// Klick-Test (Frank 14.11.): „Firmware aufspielen“ beginnt mit einem fertigen Standard, die Auswahlen liegen hinter
// „Anpassen“; was im Lötplan gewählt ist, ist vorgewählt. Entdecken: eine Sendung öffnet oben, die Tipp-Folge ist nur markiert.
//   LANG=C.UTF-8 DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-firmware-standard.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };

async function neu() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  return { p, ctx };
}
const gruppen = (p) => p.locator('.page-content h6, .page-content .group-title, h2.group-title, .pref-group-title').allInnerTexts();
const titel = async (p) => (await p.locator('body').innerText());

{
  const { p, ctx } = await neu();
  await p.evaluate(() => window.__bsFoto.zeige('firmware', 'classic-3-source')); await p.waitForFunction(() => !/Extras werden geladen/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => undefined); await p.waitForTimeout(800);
  const t = await titel(p);
  ok(/Anpassen/.test(t), '„Anpassen“ da');
  ok(!/Knopf für die Lautstärke/.test(t) && !/Wie geht die Box aus\?/.test(t) && !(await p.locator('.form-switch input, input[role="switch"]').count()), 'Knopf, Zusatzteile, Ausschalten erst hinter „Anpassen“');
  ok(/Ausschalten\s*Schalter oder Powerbank/.test(t), 'Standard: Schalter oder Powerbank');
  ok(/Licht\s*keins/.test(t), 'Standard: kein Licht');
  await p.screenshot({ path: process.env.FOTO ?? '/dev/null' }).catch(() => undefined);
  const weiter = p.getByRole('button', { name: 'Weiter: Verhalten' });
  ok(await weiter.isEnabled(), '„Weiter: Verhalten“ geht gleich');
  await p.getByText('Anpassen', { exact: true }).click(); await p.waitForTimeout(400);
  const t2 = await titel(p);
  ok(/Zusatzteile/.test(t2) && /Wie geht die Box aus\?/.test(t2), 'nach „Anpassen“: alle Auswahlen');
  await p.screenshot({ path: process.env.FOTO ?? '/dev/null' }).catch(() => undefined);
  await ctx.close();
}

{
  // Im Lötplan einen Leuchtring gewählt: die Firmware beginnt mit Leuchtring
  const { p, ctx } = await neu();
  await p.evaluate(() => window.__bsFoto.zeige('loetplan', 'classic-3-platine|ring')); await p.waitForTimeout(1500);
  await p.evaluate(() => window.__bsFoto.zeige('firmware', 'classic-3-source')); await p.waitForFunction(() => !/Extras werden geladen/.test(document.body.innerText), null, { timeout: 30000 }).catch(() => undefined); await p.waitForTimeout(800);
  const t = await titel(p);
  ok(/Licht\s*Leuchtring/.test(t), `Vorwahl aus dem Lötplan: ${(t.match(/Licht\s*[^\n]*/) ?? [''])[0]}`);
  await ctx.close();
}

{
  // Entdecken: über den Tipp oben eine Sendung öffnen, die Seite beginnt oben
  const { p, ctx } = await neu();
  await p.evaluate(() => window.__bsFoto.zeige('entdecken', ''));
  await p.waitForSelector('.quelle-tipp button', { timeout: 20000 }).catch(() => undefined);
  const tipp = p.locator('.quelle-tipp button').first();
  if (await tipp.count()) {
    await tipp.click(); await p.waitForTimeout(1200);
    const oben = await p.evaluate(() => Math.max(...[...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 5).map((e) => e.scrollTop), window.scrollY));
    ok(oben === 0, `Sendung beginnt oben (scrollTop ${oben})`);
    const markiert = await p.locator('.quelle-markiert').count();
    const tippAnFolge = await p.locator('.quelle-markiert').allInnerTexts();
    console.log(`  markiert: ${markiert}, ${tippAnFolge.map((x) => x.split('\n').pop()).join(' / ')}`);
  } else ok(false, 'kein Tipp auf der Entdecken-Seite');
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
