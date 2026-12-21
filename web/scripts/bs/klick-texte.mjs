// Klick-Test für die Texte der Web-Version (Audit-Runde 1, Texte):
// E8  Box testen: ein Weg zur USB-Hilfe, nicht drei.
// E10 SD-Karte prüfen: „Ansagen aufspielen“ öffnet gleich den Dialog zum Aufspielen.
// E11 „Alles reparieren“: Ergebnis nennt die Reparatur, ohne „✓“/„✗“ im Text.
// T19 Hilfe: „Eine Karte ist kaputt oder weg“ führt zu einer Antwort darauf.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-texte.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (w, was) => { console.log(`${w ? 'ok  ' : 'FEHL'} ${was}`); if (!w) fehler++; };
async function neu() {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const w = (p, ms = 400) => p.waitForTimeout(ms);
const seite = (p) => p.locator('.nav-page').last();

{ // E8
  const { p, ctx } = await neu();
  await zeige(p, 'boxtest'); await w(p, 800);
  const titel = (await seite(p).locator('.row-title').allTextContents()).map((t) => t.trim());
  const usb = titel.filter((t) => t === 'Box wird nicht erkannt?' || t === 'Computer findet die Box am USB-Kabel nicht');
  ok(usb.length === 1, `E8: ein Weg zur USB-Hilfe auf „Box testen“ (${usb.join(' | ') || 'keiner'})`);
  await ctx.close();
}

{ // E10
  const { p, ctx } = await neu();
  await zeige(p, 'pruefen'); await w(p, 800);
  const dlg = p.locator('.modal').last();
  const knopf = dlg.getByRole('button', { name: 'Ansagen aufspielen', exact: true });
  ok(await knopf.count() === 1, 'E10: Knopf „Ansagen aufspielen“ im Prüfdialog');
  if (await knopf.count()) {
    await knopf.click(); await w(p, 1000);
    const auf = await p.locator('.modal [role=dialog][aria-label="Systemansagen aufspielen"]').count();
    ok(auf === 1, 'E10: gleich der Dialog „Systemansagen aufspielen“');
    ok(await p.locator('.nav-page').filter({ hasText: 'Systemansagen' }).count() === 0, 'E10: nicht erst die Seite „Systemansagen“');
    ok(await p.getByRole('button', { name: 'Herunterladen und aufspielen' }).count() === 1, 'E10: dort „Herunterladen und aufspielen“');
    await p.keyboard.press('Escape'); await w(p, 600);
  }
  await ctx.close();
}

{ // E11
  const { p, ctx } = await neu();
  await zeige(p, 'pruefen'); await w(p, 800);
  const alle = p.locator('.modal').last().getByRole('button', { name: 'Alles reparieren' });
  ok(await alle.count() === 1, 'E11: Knopf „Alles reparieren“');
  if (await alle.count()) {
    await alle.click(); await w(p);
    await p.locator('.modal').last().getByRole('button', { name: 'Jetzt reparieren' }).click();
    await p.waitForFunction(() => [...document.querySelectorAll('.modal [role=dialog]')].some((t) => /repariert|geklappt|unterbrochen/.test(t.getAttribute('aria-label') ?? '')), null, { timeout: 30000 }).catch(() => undefined);
    await w(p, 500);
    const zeilen = (await p.locator('.modal').last().locator('.row-title').allTextContents()).map((t) => t.trim());
    console.log(`     Ergebnis: ${zeilen.join(' | ')}`);
    ok(zeilen.length > 0 && zeilen.every((z) => !/^[✓✗]/.test(z)), 'E11: kein „✓“ oder „✗“ im Text');
    ok(zeilen.some((z) => /Ordner \d\d.*: erledigt$/.test(z)), 'E11: Ergebniszeile nennt die Reparatur und „erledigt“');
    ok(zeilen.every((z) => !/Titelnummern fehlen/.test(z)), 'E11: Ergebnis nennt nicht mehr das Problem');
  }
  await ctx.close();
}

{ // T19
  const { p, ctx } = await neu();
  await zeige(p, 'hilfe'); await w(p, 600);
  await seite(p).getByText('Eine Karte ist kaputt oder weg', { exact: true }).click(); await w(p, 800);
  const text = await seite(p).textContent();
  ok(/Eine neue Karte für denselben Ordner einrichten/.test(text ?? ''), 'T19: Antwort zu einer kaputten oder verlorenen Karte');
  ok(!/Anlernen klappt nicht oder PIN vergessen/.test(await seite(p).locator('h1').textContent() ?? ''), 'T19: nicht die Seite zum Anlernen');
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
