// Klick-Test nach Audit 2 für Karte einrichten, Lötplan, Sticker, Entdecken, Einstellungen und Kartenleser:
// Nr. 2 (Lötplan druckt breite Pläne quer), Nr. 9 (Zurück schließt „Karte einrichten“), Nr. 10 (Hilfe aus dem Dialog
// liegt oben, nicht dahinter), Nr. 11 (Hauptmenü öffnet nach „Sticker drucken“ den Dialog für eine Karte), Nr. 14
// (Sticker-Menü ohne Werkstatt-Einträge), Nr. 16 (Entdecken: Folgen vor der Ablage, keine Anleitung davor), Nr. 28
// (Einstellungen nur einmal), Nr. 35 (Escape schließt erst die Auswahl im Lötplan), Nr. 36/37 (Lötplan ohne Netz, Antwort ohne JSON), Nr. 53 (Kartenleser: „Box
// verbinden“ nicht dreimal), Nr. 17 (SD-Karte weg schließt Karte einrichten, Viele Karten, Sticker-Dialoge).
//   DIST=/tmp/bs3-karte BENCH_CARD=mia node scripts/bs/klick-karte-audit2.mjs   (nur einige: NUR=2,9)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const teil = (n) => !nur || nur.includes(n);

async function neu(groesse = [1366, 768]) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1 });
  await ctx.addInitScript(PROBE);
  // Der Druckdialog des Browsers: festhalten, welches Blatt und welche Bilder er bekäme.
  await ctx.addInitScript(() => {
    window.__drucke = [];
    window.print = () => {
      const st = document.getElementById('sticker-print-style')?.textContent ?? '';
      const imgs = [...document.querySelectorAll('#sticker-print-root img')].map((i) => [i.naturalWidth, i.naturalHeight]);
      window.__drucke.push({ size: /@page \{ size: ([^;]+);/.exec(st)?.[1] ?? '', imgs });
      window.dispatchEvent(new Event('afterprint'));
    };
  });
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
const dialoge = (p) => p.locator('.modal.d-block').count();
const oben = (p) => p.locator('.headerbar-title').last().innerText().catch(() => '');
const kartenDialog = (p) => p.locator('.modal.d-block .modal-header', { hasText: 'Karte einrichten' }).count();

if (teil('2')) { // Lötplan: Querplan quer drucken, Hochplan hoch
  const { p, ctx } = await neu();
  for (const [arg, soll, was] of [['classic-3-platine', '297mm 210mm', 'Classic (breit)'], ['aio-3', '210mm 297mm', 'All-in-One (hoch)'], ['classic-3-platine|drehgeber', '297mm 210mm', 'Classic mit Drehgeber (Gesamtplan)']]) {
    await zeige(p, 'loetplan', arg); await w(p, 1200);
    await p.evaluate(() => (window.__drucke = []));
    await p.getByRole('button', { name: 'Mehr', exact: true }).click();
    await p.getByText('Drucken …').click();
    await p.waitForFunction(() => window.__drucke.length > 0, null, { timeout: 15000 }).catch(() => {});
    const d = await p.evaluate(() => window.__drucke[0]);
    const [bw, bh] = d?.imgs?.[0] ?? [0, 0];
    const quer = soll.startsWith('297');
    ok(d?.size === soll, `Nr. 2: ${was}: Blatt ${d?.size} (soll ${soll})`);
    ok(quer ? bw > bh : bh > bw, `Nr. 2: ${was}: Bild auf dem Blatt ${bw}x${bh} passt zum Blatt`);
    // Bild und Blatt im gleichen Verhältnis: nichts wird abgeschnitten (object-fit: cover)
    const [sw, sh] = d.size.split(' ').map(parseFloat);
    ok(Math.abs(bw / bh - sw / sh) < 0.01, `Nr. 2: ${was}: Verhältnis Bild ${(bw / bh).toFixed(3)} = Blatt ${(sw / sh).toFixed(3)}`);
    await p.keyboard.press('Escape'); await w(p);
  }
  // Strg+P geht denselben Weg
  await zeige(p, 'loetplan', 'classic-5-buchse'); await w(p, 1200);
  await p.evaluate(() => (window.__drucke = []));
  await p.keyboard.press('Control+p');
  await p.waitForFunction(() => window.__drucke.length > 0, null, { timeout: 15000 }).catch(() => {});
  ok((await p.evaluate(() => window.__drucke[0]?.size)) === '297mm 210mm', 'Nr. 2: Strg+P druckt den breiten Plan quer');
  await ctx.close();
}

if (teil('35')) { // Lötplan am Handy: Escape schließt erst die Auswahl
  const { p, ctx } = await neu([390, 844]);
  await zeige(p, 'loetplan', 'classic-3-platine'); await w(p, 800);
  await p.getByRole('button', { name: 'Auswahl zeigen' }).click(); await w(p);
  ok(await p.locator('.lp-links').isVisible(), 'Nr. 35: Auswahl offen');
  await p.keyboard.press('Escape'); await w(p);
  ok(await p.locator('.lp-links').count() === 0, 'Nr. 35: Escape schließt die Auswahl');
  ok(await oben(p) === 'Lötplan', `Nr. 35: Lötplan bleibt offen (${await oben(p)})`);
  if (await oben(p) !== 'Lötplan') await zeige(p, 'loetplan', 'classic-3-platine');
  await p.getByRole('button', { name: 'Auswahl zeigen' }).click(); await w(p);
  await p.goBack(); await w(p, 600);
  ok(await p.locator('.lp-links').count() === 0 && await oben(p) === 'Lötplan', `Nr. 35: Zurück schließt die Auswahl, Lötplan bleibt (${await oben(p)})`);
  await p.keyboard.press('Escape'); await w(p);
  ok(await oben(p) !== 'Lötplan', 'Nr. 35: zweites Escape schließt den Lötplan');
  await ctx.close();
}

if (teil('36')) { // Lötplan ohne Netz: ein Satz, Extras mit Plan grau statt weg
  const { p, ctx } = await neu();
  // Der Teil „Lötplan“ ist schon geladen (wie mit Service Worker), die Gesamtpläne noch nicht.
  await ctx.route('**/gesamtplaene.json', (r) => r.abort());
  await zeige(p, 'loetplan', 'classic-3-platine'); await w(p, 1200);
  await p.keyboard.press('Escape'); await w(p);
  await ctx.unroute('**/gesamtplaene.json');
  await ctx.setOffline(true);
  await zeige(p, 'loetplan', 'classic-3-platine'); await w(p, 1500);
  const band = await p.locator('.banner-adw').allInnerTexts();
  ok(band.some((t) => t.includes('Keine Verbindung zum Internet. Pläne mit Extras fehlen.')), `Nr. 36: Band „Keine Verbindung zum Internet. Pläne mit Extras fehlen.“ (${band.join(' | ').replace(/\n/g, ' ')})`);
  const ring = p.locator('.lp-links .row-item', { hasText: 'LED-Ring' });
  ok(await ring.count() === 1 && await ring.locator('input').isDisabled(), 'Nr. 36: „LED-Ring“ steht grau da');
  const t = await p.locator('.lp-bild').innerText();
  ok((t.match(/Keine Verbindung zum Internet/g) ?? []).length <= 1, 'Nr. 36: „Keine Verbindung zum Internet“ höchstens einmal');
  await ctx.close();
}

if (teil('37')) { // Lötplan: Server antwortet mit einer HTML-Seite
  const { p, ctx } = await neu();
  await ctx.route('**/gesamtplaene.json', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>Bitte anmelden</html>' }));
  await zeige(p, 'loetplan', 'classic-3-platine'); await w(p, 1500);
  ok(await p.locator('.lp-plan .spinner-border').count() === 0, 'Nr. 37: kein Kreisel für immer');
  const band = (await p.locator('.banner-adw').allInnerTexts()).join(' ');
  ok(/Pläne mit Extras nicht geladen/.test(band) && await p.getByRole('button', { name: 'Neu laden' }).count() === 1, `Nr. 37: Band mit „Neu laden“ (${band.replace(/\n/g, ' ')})`);
  await ctx.unroute('**/gesamtplaene.json');
  await p.getByRole('button', { name: 'Neu laden' }).click(); await w(p, 1500);
  ok(!/nicht geladen/.test((await p.locator('.banner-adw').allInnerTexts()).join(' ')), 'Nr. 37: „Neu laden“ holt die Pläne');
  await ctx.close();
}

if (teil('9')) { // Karte einrichten: Zurück, Escape, kein X
  for (const g of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu(g);
    await zeige(p, 'karte', 'box'); await w(p, 1200);
    ok(await kartenDialog(p) === 1, `Nr. 9 ${g[0]}: Karte einrichten offen`);
    ok(await p.locator('.modal.d-block .modal-header [aria-label="Schließen"]').isVisible().catch(() => false) === false, `Nr. 9 ${g[0]}: kein X neben „Fertig“`);
    await p.goBack(); await w(p, 600);
    ok(await kartenDialog(p) === 0, `Nr. 9 ${g[0]}: Browser-Zurück schließt den Dialog`);
    await zeige(p, 'karte', 'box'); await w(p, 1000);
    await p.keyboard.press('Escape'); await w(p);
    ok(await kartenDialog(p) === 0, `Nr. 9 ${g[0]}: Escape schließt den Dialog`);
    await zeige(p, 'karte', 'box'); await w(p, 1000);
    await p.locator('.modal.d-block').last().getByRole('button', { name: 'Fertig' }).first().click(); await w(p);
    ok(await kartenDialog(p) === 0, `Nr. 9 ${g[0]}: „Fertig“ schließt`);
    await ctx.close();
  }
}

if (teil('10')) { // Hilfe aus „Karte einrichten“ liegt oben
  for (const g of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu(g);
    await zeige(p, 'karte', 'box'); await w(p, 1200);
    await p.locator('.modal.d-block').getByText('Klappt es nicht?').click(); await w(p);
    const zeile = p.locator('.modal.d-block .list-group-item-action').filter({ hasText: /./ }).last();
    const titel = (await zeile.innerText()).split('\n')[0];
    await zeile.click(); await w(p, 1500);
    ok(await dialoge(p) === 0, `Nr. 10 ${g[0]}: nach „${titel}“ ist der Dialog zu`);
    ok(await oben(p) === 'Hilfe' || (await p.locator('.nav-page').last().innerText()).length > 0, `Nr. 10 ${g[0]}: Hilfe oben (${await oben(p)})`);
    const hilfe = await p.locator('.nav-page').last().boundingBox();
    ok(!!hilfe && hilfe.width > 300, `Nr. 10 ${g[0]}: Hilfeseite zu sehen`);
    await ctx.close();
  }
}

if (teil('11')) { // Hauptmenü nach „Sticker drucken“: Dialog für eine Karte
  const { p, ctx } = await neu();
  await p.getByRole('tab', { name: /Sticker/ }).first().click().catch(async () => { await p.getByText('Sticker drucken', { exact: true }).first().click(); });
  await w(p, 2500);
  await p.getByRole('button', { name: 'Hauptmenü' }).click(); await w(p, 300);
  await p.getByText('Karte einrichten', { exact: true }).last().click(); await w(p, 1500);
  ok(await kartenDialog(p) === 1, `Nr. 11: Hauptmenü öffnet den Dialog „Karte einrichten“ (Seite oben: ${await oben(p)})`);
  ok(!(await p.getByText('Viele Karten auf einmal', { exact: true }).locator('visible=true').count() && (await oben(p)) === 'Viele Karten auf einmal'), 'Nr. 11: nicht „Viele Karten auf einmal“');
  await ctx.close();
}

if (teil('14')) { // Sticker-Menü ohne Werkstatt-Einträge
  const { p, ctx } = await neu([390, 844]);
  await zeige(p, 'stickermehr'); await w(p, 1500);
  const eintraege = await p.locator('.dropdown-menu.show .dropdown-item').allInnerTexts();
  ok(eintraege.length > 0 && eintraege.length <= 9, `Nr. 14: ${eintraege.length} Einträge: ${eintraege.join(' | ')}`);
  for (const weg of ['Tastenzettel', 'Tasten-Sticker', 'Drucker einrichten']) ok(!eintraege.some((t) => t.startsWith(weg)), `Nr. 14: kein „${weg}“ im Menü`);
  await ctx.close();
}

if (teil('16')) { // Entdecken: Folgen zuerst
  for (const g of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu(g);
    await zeige(p, 'entdecken', 'quelle-ablage'); await w(p, 2500);
    const seite = p.locator('.nav-page').last();
    ok(await seite.getByText(/So kommt (die|das|der) .* auf die Box/).count() === 0, `Nr. 16 ${g[0]}: keine Anleitung „So kommt … auf die Box“`);
    const ablage = await seite.locator('.quelle-ablage').boundingBox();
    const erste = await seite.locator('.quelle-treffer, .list-group').first().boundingBox();
    ok(!!ablage && !!erste && erste.y < ablage.y, `Nr. 16 ${g[0]}: Folgen (y=${erste?.y | 0}) vor der Ablage (y=${ablage?.y | 0})`);
    ok(await seite.getByText('So geht’s', { exact: true }).count() === 1, `Nr. 16 ${g[0]}: eine Zeile „So geht’s“`);
    if (g[0] === 390) ok(!!erste && erste.y < 844, `Nr. 16 390: erste Folge im ersten Schirm (y=${erste?.y | 0})`);
    await seite.getByText('So geht’s', { exact: true }).click({ timeout: 3000 }).catch(() => {}); await w(p, 1500);
    ok(await oben(p) !== 'Entdecken' || (await p.locator('.nav-page').last().innerText()).includes('Webseite'), `Nr. 16 ${g[0]}: „So geht’s“ öffnet die Hilfe (${await oben(p)})`);
    await ctx.close();
  }
}

if (teil('28')) { // Einstellungen nur einmal
  const { p, ctx } = await neu();
  for (let i = 0; i < 3; i++) { await p.keyboard.press('Control+Comma'); await w(p, 600); }
  await zeige(p, 'einstellungen'); await w(p, 500);
  const n = await p.locator('.nav-page').filter({ has: p.locator('.headerbar-title', { hasText: 'Einstellungen' }) }).count();
  ok(n === 1, `Nr. 28: Einstellungen ${n}-mal offen`);
  await p.keyboard.press('Escape'); await w(p);
  ok(await oben(p) !== 'Einstellungen', 'Nr. 28: ein Escape schließt sie');
  await ctx.close();
}

if (teil('53')) { // Kartenleser testen: „Box verbinden“ nicht dreimal
  const { p, ctx } = await neu();
  await zeige(p, 'leser'); await w(p, 1200);
  const seite = p.locator('.nav-page').last();
  const n = await seite.getByText(/^Box verbinden/).count();
  ok(n <= 1, `Nr. 53: „Box verbinden“ ${n}-mal außer im Schritt (nur der Knopf)`);
  ok(await seite.getByText('Schritt 1 von 4: Box verbinden').count() === 1, 'Nr. 53: Schritt 1 von 4: Box verbinden');
  await ctx.close();
}

if (teil('17')) { // SD-Karte weg: Karte einrichten, Viele Karten, Spezialkarten und die Sticker-Dialoge gehen zu
  for (const [modus, arg, was] of [['karte', 'box', 'Karte einrichten'], ['viele', '', 'Viele Karten auf einmal'], ['stickerliste', '', 'Welche Sticker?'], ['anpassen', '1', 'Sticker anpassen']]) {
    const { p, ctx } = await neu();
    await zeige(p, modus, arg); await w(p, 1500);
    const vorher = (await dialoge(p)) + (await p.locator('.nav-page').count());
    await p.evaluate(() => window.__bsFoto.karteWeg()); await w(p, 900);
    const nachher = (await dialoge(p)) + (await p.locator('.nav-page').count());
    const t = await p.locator('body').innerText();
    ok(vorher > 0 && nachher < vorher && /SD-Karte nicht mehr da\./.test(t), `Nr. 17: ${was} geht zu, wenn die SD-Karte weg ist (${vorher} → ${nachher})`);
    await ctx.close();
  }
}

await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
