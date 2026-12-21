// Klick-Test für das Gerüst (fenster.tsx, app.tsx, ui.tsx): Zurück im Browser, Escape, Tab unter Dialogen,
// Fehlergrenze und SD-Karte gezogen, alte Adressen, Meldungen. DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-geruest.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const fokus = (p) => p.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}.${a.className} ${a.getAttribute('aria-label') ?? ''}` : '-'; });

async function neu(hash = '', groesse = [1366, 768], mitKarte = true) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1 });
  if (mitKarte) await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (mitKarte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html${hash}`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (mitKarte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const innerHeightOf = (g) => g[1];
const zahl = (p, sel) => p.locator(sel).count();
const warte = (p, ms = 300) => p.waitForTimeout(ms);

{
  const { p, ctx } = await neu();
  const url0 = p.url();
  if (process.env.DBG) { p.on('console', (m) => console.log('   konsole', m.text().slice(0, 200))); await p.evaluate(() => { window.addEventListener('keydown', (e) => console.log('KEY-cap', e.key, e.defaultPrevented), true); window.addEventListener('keydown', (e) => console.log('KEY-bub', e.key, e.defaultPrevented)); }); }
  // Reiter
  await p.getByRole('button', { name: 'Werkstatt' }).click();
  await warte(p);
  ok(p.url().endsWith('#/werkstatt'), `Reiter Werkstatt: Adresse ${p.url().slice(-14)}`);
  ok(await p.getByText('Bauen und testen').count() === 1, 'Werkstatt zeigt Gruppe „Bauen und testen“');
  await p.goBack(); await warte(p);
  ok(await p.locator('nav.view-switcher .active').innerText() === 'Meine Box', 'Zurück vom Reiter: Meine Box');
  ok(p.url().startsWith(server.url), 'App nicht verlassen');
  // Fach: Escape und Zurück
  await zeige(p, 'fach', '3'); await warte(p, 500);
  ok(await zahl(p, '.split-sidebar') === 1, 'Fach offen');
  ok(await p.evaluate(() => !!document.activeElement?.closest('.split-sidebar')), 'Fach hat den Fokus');
  await p.keyboard.press('Escape'); await warte(p);
  ok(await p.evaluate(() => !document.querySelector('.split-sidebar [class*=fach], .split-sidebar h1') || !document.querySelector('.split.collapsed')), 'Escape schließt Fach (eingeklappt) oder lässt Leiste breit');
  await zeige(p, 'fach', '3'); await warte(p, 500);
  await p.goBack(); await warte(p, 500);
  ok(await p.evaluate(() => !document.activeElement?.closest('.split-sidebar')) && p.url().startsWith(server.url), 'Zurück schließt Fach');
  // Unterseite (Hilfe) über das Hauptmenü
  await p.getByRole('button', { name: 'Hauptmenü' }).first().click();
  const eintraege = await p.locator('.dropdown-menu .dropdown-item').allInnerTexts();
  ok(eintraege.join('|') === 'Karte einrichten|Einstellungen|Tastenkürzel|Hilfe|Über Dudelino', `Hauptmenü: ${eintraege.join(', ')}`);
  await p.keyboard.press('Escape'); await warte(p, 200);
  ok(await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Hauptmenü'), `Escape im Menü: Fokus zurück am Knopf (${await fokus(p)})`);
  await p.keyboard.press('F1'); await warte(p, 800);
  ok(await zahl(p, '.nav-page') === 1, 'F1 öffnet Hilfe');
  ok(await p.evaluate(() => !!document.activeElement?.closest('.nav-page')), 'Fokus in der Unterseite');
  ok(await zahl(p, '.nav-page [aria-label="Hauptmenü"]') === 1, 'Hauptmenü auf der Unterseite');
  for (let i = 0; i < 25; i++) await p.keyboard.press('Tab');
  ok(await p.evaluate(() => !document.activeElement?.closest('.app-body, .app-window > .d-contents')), 'Tab bleibt in der Unterseite');
  const vorEsc = await fokus(p);
  await p.keyboard.press('Escape'); await warte(p);
  ok(await zahl(p, '.nav-page') === 0, `Escape schließt Unterseite (Fokus war ${vorEsc})`);
  await p.keyboard.press('F1'); await warte(p, 500);
  await p.goBack(); await warte(p);
  ok(await zahl(p, '.nav-page') === 0 && p.url().startsWith(server.url), 'Zurück schließt Unterseite');
  // Dialog: Klick daneben, Escape, Zurück, Tab
  await zeige(p, 'kuerzel'); await warte(p);
  ok(await zahl(p, '.modal.d-block') === 1, 'Tastenkürzel offen');
  await p.mouse.click(10, 300); await warte(p);
  ok(await zahl(p, '.modal.d-block') === 1, 'Klick daneben schließt nicht');
  for (let i = 0; i < 10; i++) await p.keyboard.press('Tab');
  ok(await p.evaluate(() => !document.activeElement || !!document.activeElement.closest('.modal') || document.activeElement === document.body), 'Tab bleibt im Dialog');
  await p.keyboard.press('Escape'); await warte(p);
  ok(await zahl(p, '.modal.d-block') === 0, 'Escape schließt Dialog');
  await p.keyboard.press('F1'); await warte(p, 500);
  await zeige(p, 'kuerzel'); await warte(p);
  await p.goBack(); await warte(p);
  ok(await zahl(p, '.modal.d-block') === 0 && await zahl(p, '.nav-page') === 1, 'Zurück schließt nur den Dialog über der Unterseite');
  await p.goBack(); await warte(p);
  ok(await zahl(p, '.nav-page') === 0, 'noch einmal Zurück: Unterseite zu');
  await ctx.close();
}

{
  // Fehlergrenze und SD-Karte gezogen
  const { p, ctx } = await neu();
  await zeige(p, 'probe-fehler'); await warte(p);
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  const t = await p.locator('.modal.d-block').allInnerTexts();
  ok(t.some((x) => x.includes('SD-Karte nicht mehr da.')), `Fehlergrenze: ${t.join(' / ').replace(/\s+/g, ' ').slice(0, 80)}`);
  await p.locator('.modal.d-block .modal-footer .btn').click(); await warte(p);
  ok(await zahl(p, '.modal.d-block') === 0, 'Schließen nach Fehler geht');
  ok(await zahl(p, '#app > .app-window') === 1, 'Fenster nur einmal da');
  await ctx.close();
}
{
  const { p, ctx } = await neu();
  await zeige(p, 'probe-karte'); await warte(p);
  await zeige(p, 'fach', '2'); await warte(p);
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  ok(await zahl(p, '.modal.d-block') === 0, 'brauchtKarte(): Dialog zu');
  ok((await p.locator('.toast-adw').allInnerTexts()).some((x) => x.includes('SD-Karte nicht mehr da.')), 'Meldung „SD-Karte nicht mehr da.“');
  await ctx.close();
}
{
  // Sichern und umziehen › Kopieren, dann Karte weg
  const { p, ctx } = await neu();
  await p.getByRole('button', { name: 'Werkstatt' }).click(); await warte(p, 800);
  await p.getByRole('button', { name: 'Sichern und umziehen' }).click(); await warte(p);
  await p.getByRole('button', { name: /Auf eine andere SD-Karte kopieren/ }).click(); await warte(p, 800);
  const vor = await zahl(p, '.modal.d-block');
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 800);
  const texte = (await p.locator('.modal.d-block').allInnerTexts()).join(' / ').replace(/\s+/g, ' ');
  console.log(`     Kopieren-Dialog offen: ${vor}, nach Karte weg: ${texte.slice(0, 120) || '(zu)'}`);
  const x = p.locator('.modal.d-block [aria-label="Schließen"], .modal.d-block .modal-footer .btn').first();
  if (await x.count()) { await x.click(); await warte(p); }
  ok(await zahl(p, '.modal.d-block') === 0, 'Kopieren-Dialog lässt sich schließen');
  await ctx.close();
}
{
  // Alte Adressen
  for (const [hash, pruefe, was] of [
    ['#/sticker', (p) => p.locator('nav .active').innerText().then((t) => t.includes('Sticker')), '#/sticker → Sticker drucken'],
    ['#/hilfe/paket', (p) => zahl(p, '.nav-page').then((n) => n === 1), '#/hilfe/paket → Hilfe'],
    ['#/ordner/05', (p) => p.evaluate(() => !!document.querySelector('.split-sidebar')), '#/ordner/05 → Fach'],
    ['#/werkstatt', (p) => p.getByText('Bauen und testen').count().then((n) => n === 1), '#/werkstatt → Werkstatt'],
  ]) {
    const { p, ctx } = await neu(hash);
    await warte(p, 1500);
    ok(await pruefe(p), was);
    await p.goBack(); await warte(p, 500);
    ok(p.url().startsWith(server.url), `${hash}: Zurück bleibt in der App (${p.url().replace(server.url, '')})`);
    await ctx.close();
  }
}
{
  // Meldungen: Fehler bleiben stehen, Hinweise gehen nach 5 s; bei offenem Dialog nicht über seinem Kopf (Audit 1b C7, K3, S11)
  const { p, ctx } = await neu();
  await zeige(p, 'probe-meldung', 'Hat nicht geklappt: Probe');
  await zeige(p, 'probe-meldung', 'Gespeichert.');
  await warte(p, 6000);
  const t = await p.locator('.toast-adw').allInnerTexts();
  ok(t.some((x) => x.includes('Probe')) && !t.some((x) => x.includes('Gespeichert')), `Fehler bleibt, Hinweis geht (${t.length})`);
  await zeige(p, 'kuerzel'); await warte(p);
  ok(await p.evaluate(() => {
    const t = document.querySelector('.toast-stack .toast-adw')?.getBoundingClientRect();
    const k = [...document.querySelectorAll('.modal .modal-header')].at(-1)?.getBoundingClientRect();
    return !!t && !!k && t.top >= k.bottom;
  }), 'Meldung bei offenem Dialog nicht über seinem Kopf');
  await ctx.close();
}
{
  // Menüs unten im Fenster klappen nach oben oder rollen (Nr. 18)
  for (const g of [[1366, 768], [390, 844]]) {
    const { p, ctx } = await neu('', g);
    await zeige(p, 'fach', '1'); await warte(p, 800);
    const knoepfe = p.locator('.split-sidebar [aria-haspopup=menu]');
    const n = await knoepfe.count();
    let schlecht = 0;
    for (let i = 0; i < n; i++) {
      const k = knoepfe.nth(i);
      await k.scrollIntoViewIfNeeded();
      await k.click(); await warte(p, 200);
      const r = await p.evaluate(() => { const m = document.querySelector('.dropdown-menu.show'); if (!m) return null; const b = m.getBoundingClientRect(); return { oben: b.top, unten: b.bottom, rollt: m.scrollHeight > m.clientHeight }; });
      if (r && (r.unten > innerHeightOf(g) + 1 || r.oben < -1)) schlecht++;
      await p.keyboard.press('Escape'); await warte(p, 100);
    }
    ok(n > 0 && schlecht === 0, `${g[0]}: ${n} Menüs im Fach ganz im Fenster`);
    await ctx.close();
  }
}
{
  // Bild mit Zoom (Lötplan): Strg+Mausrad, Doppelklick, Knöpfe, Tasten
  const { p, ctx } = await neu('', [1366, 768], false);
  await zeige(p, 'loetplan'); await warte(p, 1500);
  const flaeche = p.locator('.zoom-flaeche');
  const prozent = () => p.locator('.zoom-leiste .numeric').innerText();
  ok(await p.locator('.zoom-leiste [aria-label=Kleiner]').isDisabled(), '100 %: „Kleiner“ gesperrt');
  const b = await flaeche.boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await p.keyboard.down('Control'); await p.mouse.wheel(0, -200); await p.keyboard.up('Control'); await warte(p);
  const nachRad = await prozent();
  ok(/%/.test(nachRad), `Strg+Mausrad zoomt (${nachRad})`);
  await p.locator('.zoom-leiste [aria-label="Ganz zeigen"]').click(); await warte(p);
  ok((await prozent()) === '', 'Ganz zeigen: zurück auf 100 %');
  await flaeche.dblclick({ position: { x: 200, y: 150 } }); await warte(p);
  ok((await prozent()) === '250 %', `Doppelklick: ${await prozent()}`);
  const vor = await flaeche.evaluate((e) => [e.scrollLeft, e.scrollTop]);
  await p.mouse.move(b.x + 300, b.y + 300); await p.mouse.down(); await p.mouse.move(b.x + 200, b.y + 250, { steps: 4 }); await p.mouse.up();
  const nach = await flaeche.evaluate((e) => [e.scrollLeft, e.scrollTop]);
  ok(nach[0] > vor[0] && nach[1] > vor[1], `Ziehen schiebt (${vor} → ${nach})`);
  await p.locator('.zoom-leiste [aria-label=Kleiner]').click(); await warte(p);
  ok((await prozent()) === '200 %', `Kleiner: ${await prozent()}`);
  await flaeche.focus(); await p.keyboard.press('0'); await warte(p);
  ok((await prozent()) === '', 'Taste 0: ganz');
  await ctx.close();
}
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
