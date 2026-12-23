// Klick-Test für die Werkstatt und den Lötplan (werkstatt.tsx, loetplan.tsx, bastler.tsx, boxpruefen.tsx):
// Handy mit Auswahl unter dem Plan, Schalter, Banner „Zeigen“, Schritte als Text, Alle Drähte, PDF, Fritzing-Datei, Strg+P,
// Zeile „Box testen“ und USB-Hilfe, Werkstatt ohne SD-Karte, Tasten beschriften, Zurück in die Werkstatt.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-werkstatt.mjs   (Bilder nach OUT, Vorgabe /tmp/bs-klick-werkstatt)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';
const OUT = process.env.OUT ?? '/tmp/bs-klick-werkstatt';
mkdirSync(OUT, { recursive: true });
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } }); // UTF-8, sonst nennt Chromium Dateien mit Umlaut „download“
let fehler = 0;
const ok = (w, was) => { console.log(`${w ? 'ok  ' : 'FEHL'} ${was}`); if (!w) fehler++; };
async function neu(groesse = [1366, 768], mitKarte = true) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, acceptDownloads: true });
  if (mitKarte) await ctx.addInitScript(PROBE);
  await ctx.addInitScript(() => { for (const o of [window, Window.prototype]) delete o.showSaveFilePicker; window.__gedruckt = 0; window.print = () => { window.__gedruckt++; window.dispatchEvent(new Event('afterprint')); }; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (mitKarte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (mitKarte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const w = (p, ms = 400) => p.waitForTimeout(ms);
{ // Handy hochkant: Plan oben, Auswahl darunter; Schritt für Schritt hat die ganze Höhe
  const { p, ctx } = await neu([390, 844]);
  await zeige(p, 'loetplan', 'classic-3-platine|drehgeber'); await w(p, 800);
  const box = await p.locator('.zoom-flaeche').boundingBox();
  ok(box && box.y < 200 && box.height > 180, `Handy: Plan oben (y=${box?.y}, h=${box?.height})`);
  const links = await p.locator('.lp-links').boundingBox();
  ok(links && links.y >= box.y + box.height && links.height > 200, `Handy: Auswahl unter dem Plan (y=${links?.y}, h=${links?.height})`);
  await p.screenshot({ path: `${OUT}/handy-auswahl.png` });
  await p.locator('.lp-links').getByText('LED-Ring', { exact: true }).click(); await w(p, 600);
  ok((await p.locator('.lp-plan').getAttribute('data-bild')).includes('drehgeber-ring'), 'Schalter LED-Ring wechselt den Plan');
  await p.getByRole('radio', { name: /^Schritt(e| für Schritt)$/ }).click(); await w(p);
  ok(await p.locator('.lp-links').count() === 0 && (await p.locator('.zoom-flaeche').boundingBox()).height > 300, 'Schritt für Schritt: ohne Auswahl, das Bild hat die Höhe');
  await ctx.close();
}
{ // Banner Zeigen, Schritte als Text, Mehr
  const { p, ctx } = await neu([1366, 768]);
  await zeige(p, 'loetplan', 'aioplus-5-keine|ring'); await w(p, 800);
  const banner = await p.locator('.banner-adw').first().innerText().catch(() => '');
  ok(/nicht sicher belegt/.test(banner), `Banner: ${banner.replace(/\n/g, ' ')}`);
  ok(await p.getByText('Vor dem Löten nachsehen', { exact: true }).count() === 1, 'Gruppe „Vor dem Löten nachsehen“');
  await p.screenshot({ path: `${OUT}/aioplus-ring-1366.png` });
  await zeige(p, 'loetplan', 'classic-3-platine|'); await w(p, 800);
  await p.getByRole('radio', { name: /^Schritt(e| für Schritt)$/ }).click(); await w(p);
  ok(await p.locator('.lp-kasten').isVisible(), 'Grundplan: Schritte als Text neben dem Plan');
  await p.getByRole('button', { name: 'Nächster Schritt' }).click(); await w(p);
  await p.screenshot({ path: `${OUT}/classic-schritte-1366.png` });
  await p.locator('.lp-links').getByText('Alle Drähte', { exact: false }).click(); await w(p);
  ok(await p.locator('.lp-links .lp-punkt').count() > 5, 'Alle Drähte mit Farbe');
  await zeige(p, 'loetplan', 'classic-3-platine|ring'); await w(p, 800);
  await p.locator('.lp-links').getByRole('button', { name: /^LED-Ring/ }).first().click(); await w(p);
  await p.screenshot({ path: `${OUT}/classic-ring-teile-1366.png` });
  // PDF
  await p.getByRole('button', { name: 'Mehr', exact: true }).click();
  const dl = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await p.getByText('Als PDF speichern …').click();
  const d = await dl;
  const pfad = d && await d.path(); const kopf = pfad ? (await import('node:fs')).readFileSync(pfad).subarray(0, 5).toString() : ''; ok(kopf === '%PDF-', `PDF: ${kopf} ${pfad ? (await import('node:fs')).statSync(pfad).size : 0} Bytes`);
  // Fritzing
  await p.getByRole('button', { name: 'Mehr', exact: true }).click();
  const dl2 = p.waitForEvent('download', { timeout: 15000 }).catch(() => null);
  await p.getByText('Fritzing-Datei speichern …').click();
  const d2 = await dl2;
  ok(!!d2 && /\.fzz$/.test(d2.suggestedFilename()), `Fritzing: ${d2?.suggestedFilename()}`);
  // Drucken (Strg+P)
  await w(p, 500);
  await p.keyboard.press('Control+p'); await w(p, 2500);
  const dlg = await p.locator('.modal').count();
  ok(await p.evaluate(() => window.__gedruckt) === 1 || dlg > 0, `Strg+P druckt (print ${await p.evaluate(() => window.__gedruckt)}, Dialoge ${dlg})`);
  // Box testen-Zeile
  await p.locator('.lp-links').getByText('Box testen', { exact: true }).click(); await w(p);
  ok(await p.locator('.headerbar-title').last().innerText() === 'Box testen', 'Zeile „Box testen“');
  ok(await p.getByText('Computer findet die Box am USB-Kabel nicht').count() === 1, 'USB-Hilfe unter Einzelne Tests');
  await p.getByText('Computer findet die Box am USB-Kabel nicht').click(); await w(p);
  ok((await p.locator('.headerbar-title').last().innerText()).includes('USB'), 'USB-Hilfe öffnet');
  await ctx.close();
}
{ // Werkstatt ohne Karte, bastler() leitet um
  const { p, ctx } = await neu([1366, 768], false);
  await zeige(p, 'werkstatt'); await w(p);
  const zeile = p.locator('.werkstatt .row-item', { hasText: 'SD-Karte prüfen' });
  ok(await zeile.evaluate((e) => e.disabled || e.classList.contains('disabled') || e.getAttribute('aria-disabled') === 'true'), 'Ohne SD-Karte: „SD-Karte prüfen“ ausgegraut');
  await p.locator('.werkstatt').getByText('Tasten beschriften').click(); await w(p);
  ok(await p.getByText('Tastenzettel').count() === 1 && await p.getByText('Tasten-Sticker').count() === 1, 'Tasten beschriften: Auswahlseite');
  // Beide Zeilen öffnen ihre Seite (Frank 11-10: „tun nichts“).
  await p.getByText('Tastenzettel', { exact: true }).click(); await w(p, 1200);
  ok(await p.getByRole('button', { name: 'Als PDF speichern' }).count() > 0, 'Tasten beschriften: „Tastenzettel“ öffnet den Zettel');
  await p.goBack(); await w(p, 800);
  await p.getByText('Tasten-Sticker', { exact: true }).click(); await w(p, 1200);
  ok(await p.getByRole('button', { name: 'Als PDF speichern' }).count() > 0, 'Tasten beschriften: „Tasten-Sticker“ öffnet die Sticker');
  await p.screenshot({ path: `${OUT}/tastensticker.png` });
  await p.keyboard.press('Escape'); await w(p); await p.keyboard.press('Escape'); await w(p);
  await p.locator('.werkstatt').getByText('Lötplan').click(); await w(p, 800);
  ok(await p.locator('.zoom-flaeche img').count() === 1, 'Lötplan aus der Werkstatt');
  await p.evaluate(() => window.__bsFoto.zeige('boxtest'));  await w(p);
  await p.goBack(); await w(p);
  ok(await p.locator('.werkstatt').count() === 1, 'Zurück aus Box testen: Werkstatt');
  await ctx.close();
}
await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
