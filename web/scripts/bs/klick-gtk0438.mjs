// Klick-Test für die Neuerungen aus GTK 0.4.38 (Frank 14.11.): Rechtsklick-Menü auf ein Album, Titel ziehen,
// Coversuche zeigt die Suche, „für TonUINO“ im Kopf, Leiste gleitet, („Schon abgezogen“ prüft tests/stickers/usedslots.test.ts).
//   LANG=C.UTF-8 DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-gtk0438.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };

async function neu(groesse = [1366, 768]) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, hasTouch: groesse[0] < 500 });
  await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  return { p, ctx };
}
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const kachel = (p, nr) => p.locator(`.shelf-card[aria-label^="${nr} "]`).first();
const fach = (p) => p.locator('.split-sidebar:not(.gleitet-aus)');
const titelNamen = (p) => fach(p).locator('.titel-zeile .row-title').allInnerTexts();

{
  const { p, ctx } = await neu([1440, 1000]);
  // Kopf und Fenstertitel
  ok((await p.locator('.fuer-tonuino').innerText().catch(() => '')) === 'für TonUINO', '„für TonUINO“ neben dem Schriftzug');
  ok((await p.title()) === 'Dudelino für TonUINO', `Fenstertitel: ${await p.title()}`);

  // Rechtsklick-Menü
  await kachel(p, '03').click({ button: 'right' }); await warte(p);
  const eintraege = await p.locator('.kontext-menue .dropdown-item').evaluateAll((l) => l.map((e) => (e.querySelector('.fui-MenuItem__content') ?? e).innerText.trim())); // am Windows ohne das Kürzel
  ok(eintraege.join('|') === 'Abspielen|Umbenennen|Interpret ändern|Cover ändern …|Infos neu suchen …|Karte einrichten …|Sticker drucken|Löschen …', `Menü: ${eintraege.join(', ')}`);
  await p.keyboard.press('Escape'); await warte(p);
  ok(!(await p.locator('.kontext-menue').count()), 'Escape schließt das Menü');
  await kachel(p, '03').click({ button: 'right' }); await warte(p);
  await p.locator('.kontext-menue .dropdown-item', { hasText: 'Umbenennen' }).click(); await warte(p, 700);
  const fokus = await p.evaluate(() => { const a = document.activeElement; const l = a?.id ? document.querySelector(`label[for="${a.id}"]`) : null; return l?.textContent ?? a?.tagName; });
  ok(fokus === 'Name', `Umbenennen: Leiste offen, Fokus im Feld „${fokus}“`);
  ok((await p.locator('.split.gleitet-ein, .split-sidebar.gleitet-aus').count()) === 0, 'nach dem Gleiten liegt die Leiste fest');

  // Leiste schließen: gleitet hinaus
  await fach(p).getByRole('button', { name: 'Schließen' }).first().click(); await warte(p, 60);
  const raus = await p.locator('.split-sidebar.gleitet-aus').count();
  await warte(p, 400);
  ok(raus === 1 && !(await p.locator('.split-sidebar').count()), `Leiste gleitet hinaus (${raus}) und ist dann weg`);

  // Titel ziehen
  await kachel(p, '01').click(); await warte(p, 60);
  ok((await p.locator('.split.gleitet-ein').count()) === 1, 'Leiste gleitet breit erst über das Regal');
  await warte(p, 500);
  const vorher = await titelNamen(p);
  const griff = fach(p).locator('.titel-zeile').nth(0).locator('.zieh-griff');
  const ziel = fach(p).locator('.titel-zeile').nth(2);
  const g = await griff.boundingBox(), z = await ziel.boundingBox();
  await p.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
  await p.mouse.down();
  await p.mouse.move(g.x + g.width / 2, z.y + z.height * 0.8, { steps: 8 });
  const linie = await fach(p).locator('.zieh-linie-oben').count();
  await p.mouse.up(); await warte(p);
  const nachher = await titelNamen(p);
  ok(linie === 1, 'beim Ziehen zeigt eine Linie, wo der Titel landet');
  ok(nachher[2] === vorher[0] && nachher[0] === vorher[1], `Titel 1 an Stelle 3 gezogen: ${nachher.slice(0, 3).join(' | ')}`);
  ok((await fach(p).getByRole('button', { name: 'Speichern' }).count()) > 0, 'neue Reihenfolge wartet aufs Speichern');
  await ctx.close();
}

{
  // Coversuche: Spinner in der Fläche und im Knopf, solange gesucht wird
  const { p, ctx } = await neu();
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), async (r) => { await new Promise((x) => setTimeout(x, 2500)); await r.abort(); });
  await kachel(p, '03').click({ button: 'right' }); await warte(p);
  await p.locator('.kontext-menue .dropdown-item', { hasText: 'Cover ändern' }).click(); await warte(p, 900);
  const knopf = await p.locator('.modal button[type="submit"]').innerText().catch(() => '');
  const flaeche = await p.locator('.modal [role="status"]', { hasText: /Suche läuft|Sucht weiter/ }).first().innerText().catch(() => '');
  ok(/Sucht/.test(knopf), `Knopf zeigt „${knopf.trim()}“`);
  ok(/Suche läuft/.test(flaeche), `Fläche zeigt „${flaeche.trim()}“`);
  await ctx.close();
}

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
