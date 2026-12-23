// Klick-Test für „Meine Box“ (regal, fach, Dialoge): SD-Karte weg bei offenem Dialog, Leerlauf, Noch zu tun,
// Fach wechseln mit ungespeicherter Reihenfolge, Strg+F, Box-Menü, Cover-Treffer.
// DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-meinebox.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };

async function neu(groesse = [1366, 768]) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1 });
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
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const meldungen = (p) => p.locator('.toast, [role=status].toast-adw, .toasts .toast-text').allInnerTexts().catch(() => []);
const text = (p) => p.evaluate(() => document.body.innerText);

// SD-Karte weg bei offenem Dialog: Dialog zu, Meldung, keine Fehlergrenze.
for (const dlg of ['nummer', 'packen', 'lautstaerke', 'name', 'cover']) {
  const { p, ctx } = await neu();
  await zeige(p, 'dlg', dlg); await warte(p, 900);
  const vorher = await p.locator('.modal').count();
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  const t = await text(p);
  ok(vorher >= 1 && await p.locator('.modal').count() === 0 && t.includes('SD-Karte nicht mehr da') && !t.includes('Hat nicht geklappt'), `dlg:${dlg}: SD-Karte weg schließt den Dialog mit Meldung`);
  await ctx.close();
}
// Titel-Infos und Zuschneiden bleiben offen, damit nichts verloren geht; nur „Speichern“ ist zu, mit dem Grund.
for (const dlg of ['infos', 'schnitt']) {
  const { p, ctx } = await neu();
  await zeige(p, 'dlg', dlg); await warte(p, 900);
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  const m = p.locator('.modal').last(), t = (await p.locator('.modal').count()) ? await m.innerText() : 'zu';
  ok(/SD-Karte/.test(t) && await m.getByRole('button', { name: 'Speichern' }).isDisabled(), `dlg:${dlg}: SD-Karte weg sperrt „Speichern“ mit dem Grund (${t.replace(/\s+/g, ' ').slice(0, 120)})`);
  await ctx.close();
}
// „Titel hinzufügen“ bleibt offen wie in GTK und sagt, warum es nicht weitergeht (Schlussprüfung 23.12.2026, Nr. 2).
{
  const { p, ctx } = await neu();
  await zeige(p, 'titelhinzu', ''); await warte(p, 1200);
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  const m = p.locator('.modal'), t = (await m.count()) === 1 ? (await m.innerText()).replace(/\s+/g, ' ') : 'zu';
  ok(/SD-Karte nicht mehr da/.test(t) && await m.getByRole('button', { name: /übertragen|Dateien auswählen/ }).count() === 0, `titelhinzu: SD-Karte weg, der Dialog bleibt und sagt es (${t.slice(0, 160)})`);
  await ctx.close();
}
for (const [modus, arg] of [['kopieren', ''], ['pruefen', ''], ['inhaltsliste', ''], ['umbenennen', '']]) {
  const { p, ctx } = await neu();
  await zeige(p, modus, arg); await warte(p, 1200);
  const vorher = await p.locator('.modal').count();
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  const t = await text(p);
  ok(vorher >= 1 && await p.locator('.modal').count() === 0 && t.includes('SD-Karte nicht mehr da'), `${modus}: SD-Karte weg schließt den Dialog mit Meldung`);
  await ctx.close();
}
{
  // Leerlauf: Meldung statt stummem Sprung.
  const { p, ctx } = await neu();
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 600);
  const t = await text(p);
  ok(t.includes('SD-Karte nicht mehr da') && t.includes('SD-Karte der Box einstecken'), 'Leerlauf: SD-Karte weg mit Meldung');
  await ctx.close();
}
{
  const { p, ctx } = await neu();
  // Noch zu tun: Knopf öffnet, zweiter Klick schließt
  await p.getByRole('button', { name: /noch zu tun/ }).click(); await warte(p);
  ok(await p.locator('.split-sidebar').count() === 1 && (await p.locator('.split-sidebar').innerText()).includes('Noch zu tun'), 'Noch zu tun öffnet die Seitenleiste');
  await p.getByRole('button', { name: /noch zu tun/ }).click(); await warte(p);
  ok(await p.locator('.split-sidebar').count() === 0, 'Noch zu tun: zweiter Klick schließt');
  // Box-Menü: Einträge
  await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(p, 200);
  const e = await p.locator('.dropdown-menu.show .dropdown-item').allInnerTexts();
  ok(e.join('|') === 'Box umbenennen …|Neu einlesen|SD-Karte sichern …|SD-Karte prüfen …|Fehlende Cover suchen …|Reihe in einen Ordner packen …|Andere SD-Karte …', `Box-Menü: ${e.join(', ')}`);
  await p.keyboard.press('Escape'); await warte(p, 200);
  // Strg+F öffnet die Suche im Regal
  await p.keyboard.press('Control+f'); await warte(p, 300);
  const f = await p.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  ok(f === 'Im Regal suchen', `Strg+F: Suchfeld im Regal (${f})`);
  await p.keyboard.type('Hobbit'); await warte(p, 200);
  ok(await p.locator('.shelf-card').count() === 1, 'Suche findet „Hobbit“');
  await p.keyboard.press('Control+a'); await p.keyboard.press('Backspace'); await p.keyboard.type('Lied Nummer 3'); await warte(p, 200);
  ok(await p.locator('.shelf-card').count() >= 1, 'Suche findet Titelnamen');
  await p.keyboard.press('Control+a'); await p.keyboard.press('Backspace'); await p.keyboard.press('Escape'); await warte(p, 200);
  ok(await p.locator('input[aria-label="Im Regal suchen"]').count() === 0, 'Escape im leeren Suchfeld schließt die Suche');
  ok((await p.locator('nav.view-switcher .active').innerText()) === 'Meine Box', 'Strg+F bleibt in Meine Box');
  // Fach: zwei graue Knöpfe, kein Lila im Fach
  await zeige(p, 'fach', '9'); await warte(p, 500);
  const lilaFach = await p.locator('.split-sidebar .btn-primary').count();
  ok(lilaFach === 0, `kein lila Knopf im Fach (${lilaFach})`);
  ok(await p.locator('.split-sidebar .fach-knoepfe .btn').allInnerTexts().then((x) => x.join('|')) === 'Karte einrichten|Sticker drucken', 'Fach: Karte einrichten | Sticker drucken');
  // Ungespeicherte Reihenfolge, dann anderes Fach: Frage
  await p.locator('.split-sidebar [aria-label^="Mehr zu „"]').first().click(); await warte(p, 200);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Nach unten' }).click(); await warte(p, 200);
  ok((await p.locator('.split-sidebar').innerText()).includes('Neue Reihenfolge noch nicht gespeichert'), 'Reihenfolge geändert');
  await p.locator('.shelf-card').first().click(); await warte(p, 300);
  ok(await p.locator('.modal', { hasText: 'Nicht gespeichert' }).count() === 1, 'Fachwechsel fragt erst');
  await p.locator('.modal .btn', { hasText: 'Zurück' }).click(); await warte(p, 300);
  ok((await p.locator('.split-sidebar').getAttribute('aria-label')) === 'Nr. 09', 'Zurück: Fach 09 bleibt');
  await p.locator('.split-sidebar [aria-label="Schließen"]').click(); await warte(p, 300);
  await p.locator('.modal .btn', { hasText: 'Verwerfen' }).click(); await warte(p, 400);
  ok(await p.locator('.split-sidebar').count() === 0, 'Verwerfen schließt das Fach');
  // Reihe packen aus dem Box-Menü mit offenem Fach: das Fach ist angekreuzt
  await zeige(p, 'fach', '13'); await warte(p, 500);
  await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await warte(p, 200);
  await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Reihe in einen Ordner' }).click(); await warte(p, 500);
  const an = await p.locator('.modal input[type=checkbox]:checked').count();
  ok(an >= 1, `Reihe packen: ${an} angekreuzt (Fach 13)`);
  await p.keyboard.press('Escape'); await warte(p, 300);
  // Cover-Treffer: Meldung mit „Ansehen“ öffnet „Fehlende Cover suchen“
  await zeige(p, 'covertreffer'); await warte(p, 400);
  const t = await text(p);
  ok(/Cover-Vorschläge für \d+ Ordner gefunden|Cover-Vorschlag gefunden/.test(t), 'Meldung „Cover-Vorschläge für N Ordner gefunden“');
  await p.locator('button', { hasText: 'Ansehen' }).first().click(); await warte(p, 1500);
  ok(await p.locator('.modal').count() === 1, 'Ansehen öffnet den Cover-Dialog');
  await ctx.close();
}
{
  // Schmal: Seitenleiste über dem Regal, Regal darunter inert
  const { p, ctx } = await neu([390, 844]);
  await zeige(p, 'fach', '9'); await warte(p, 500);
  ok(await p.evaluate(() => document.querySelector('.split-content')?.inert === true), 'Handy: Regal unter dem Fach ist inert');
  await ctx.close();
}
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
