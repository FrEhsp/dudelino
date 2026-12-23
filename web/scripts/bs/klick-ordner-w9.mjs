// Klick-Test „Ordner“ der Runde vom 22.12.2026 (Bewertung Nr. 1–4, 16, 18; Messung Nr. 4, 6, 9, 12): Verschieben mit
// ungespeicherter Reihenfolge, Rechtsklick auf Titel, Strg+Z im Ordner, Kontrast der Nummern, Titelzeilen, große
// Bildschirme, Nachfrage beim Neuladen, Rollen der Menüs, ein Tab-Halt im Regal.
//   DIST=/tmp/bs-x node scripts/bs/klick-ordner-w9.mjs   (NUR=zurueck,rollen; AXE=/pfad/axe.min.js prüft auch mit axe)
import { existsSync, readFileSync } from 'node:fs';
import { chromium, firefox } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

process.env.BENCH_CARD ??= 'mia';
const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR?.split(',');
const teil = (n) => !nur || nur.includes(n);
const warte = (p, ms = 300) => p.waitForTimeout(ms);
async function neu({ w = 1440, h = 900, farbe = 'light', b = browser } = {}) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, colorScheme: farbe, serviceWorkers: 'block' });
  await ctx.addInitScript(PROBE);
  await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
  const p = await ctx.newPage();
  // Playwrights serviceWorkers: 'block' stolpert im abgeschotteten Rahmen der Cover-Suche; das ist kein Fehler der Seite.
  p.on('pageerror', (e) => { if (/'serviceWorker' property/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto?.bereit?.(), null, { timeout: 60000 });
  await warte(p, 500);
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const kachel = (p, nr) => p.locator(`[data-ordner="${nr}"]`);
const fach = (p) => p.locator('.split-sidebar:not(.gleitet-aus)');
const zeile = (p, i) => fach(p).locator('.titel-zeile').nth(i);
const namen = (p) => fach(p).locator('.titel-zeile .row-title').allInnerTexts();
const auf = async (p, nr) => { await kachel(p, nr).click(); await warte(p, 700); };
const menue = (p) => p.locator('.kontext-menue');
const punkt = async (p, t) => { await menue(p).locator('.dropdown-item', { hasText: t }).first().click(); await warte(p); };
const rechts = async (p, i) => { await zeile(p, i).click({ button: 'right' }); await warte(p, 150); };
const modal = (p) => p.locator('.modal.d-block').last();
const knopf = async (p, name) => { await modal(p).getByRole('button', { name, exact: true }).click(); await warte(p, 400); };
const ruhe = (p) => p.waitForFunction(() => !document.querySelector('.fach-leiste[aria-label="Speichern"]'), null, { timeout: 60000 });

if (teil('verschieben')) {
  const { p, ctx } = await neu();
  await auf(p, 2);
  const vorher = await namen(p);
  await rechts(p, 0); await punkt(p, 'Nach unten');
  ok((await namen(p))[1] === vorher[0], 'Rechtsklick, „Nach unten“: Titel 1 steht an Stelle 2');
  await zeile(p, 0).click(); await zeile(p, 1).click({ modifiers: ['Control'] });
  const knopfW = fach(p).locator('.auswahl-leiste').getByRole('button', { name: 'In anderen Ordner …' });
  ok(await knopfW.isEnabled(), 'Nr. 1: „In anderen Ordner …“ geht auch mit ungespeicherter Reihenfolge');
  await knopfW.click(); await warte(p, 400);
  ok((await modal(p).innerText()).includes('Neue Reihenfolge noch nicht gespeichert'), 'Nr. 1: erst die Frage nach der Reihenfolge');
  await knopf(p, 'Speichern'); await ruhe(p); await warte(p, 800);
  ok((await modal(p).innerText()).includes('Neuer Ordner'), 'Nr. 1: danach die Wahl des Ordners');
  ok((await namen(p))[1] === vorher[0], 'Nr. 1: die Reihenfolge ist gespeichert');
  await modal(p).getByText('Libatiba').first().click(); await warte(p, 200);
  await modal(p).locator('.modal-footer .btn-primary').click(); await warte(p, 2500);
  const da = await namen(p);
  ok(da.length === vorher.length - 2 && !da.includes(vorher[0]) && !da.includes(vorher[1]) && da[0] === vorher[2], `Nr. 1: genau die zwei gewählten Titel sind weg (${da.length})`);
  await auf(p, 4);
  const dort = await namen(p);
  ok(dort.includes(vorher[0]) && dort.includes(vorher[1]), 'Nr. 1: sie stehen im anderen Ordner');
  await ctx.close();
}

if (teil('rechtsklick')) {
  const { p, ctx } = await neu();
  await auf(p, 2);
  await rechts(p, 2);
  const eins = await menue(p).locator('.dropdown-item').allInnerTexts();
  await p.keyboard.press('Escape'); await warte(p, 150);
  await zeile(p, 2).getByRole('button', { name: /^Mehr zu/ }).click(); await warte(p, 150);
  const drei = await p.locator('.titel-zeile .dropdown-menu.show .dropdown-item').allInnerTexts();
  ok(eins.length > 5 && eins.join() === drei.join(), `Nr. 2: Rechtsklick zeigt dasselbe Menü wie ⋮ (${eins.length} Punkte)`);
  await p.keyboard.press('Escape');
  ok(await zeile(p, 2).evaluate((e) => e.classList.contains('titel-gewaehlt')), 'Nr. 2: der angeklickte Titel ist gewählt');
  await zeile(p, 1).click(); await zeile(p, 3).click({ modifiers: ['Shift'] });
  const v = await namen(p);
  await rechts(p, 2);
  ok((await menue(p).innerText()).includes('3 Titel löschen'), 'Nr. 2: bei drei gewählten gilt das Menü für alle');
  await punkt(p, 'Nach oben');
  ok((await namen(p)).slice(0, 4).join() === [v[1], v[2], v[3], v[0]].join(), 'Nr. 2: „Nach oben“ schiebt alle drei');
  await rechts(p, 0); await punkt(p, '3 Titel löschen');
  ok((await namen(p)).length === v.length - 3, 'Nr. 2: „3 Titel löschen“ merkt alle drei vor');
  await zeile(p, 0).click(); await p.keyboard.press('Shift+F10'); await warte(p, 200);
  ok(await menue(p).count() === 1, 'Nr. 2: Umschalt+F10 öffnet das Menü mit der Tastatur');
  await ctx.close();
}

if (teil('zurueck')) {
  const { p, ctx } = await neu();
  await auf(p, 2);
  const start = await namen(p);
  await zeile(p, 0).click();
  // Ziehen am Griff: Titel 4 nach oben.
  const g = await zeile(p, 3).locator('.zieh-griff').boundingBox(), ziel = await zeile(p, 0).boundingBox();
  await p.mouse.move(g.x + 8, g.y + 8); await p.mouse.down(); await p.mouse.move(g.x + 8, ziel.y + 4, { steps: 6 }); await p.mouse.up(); await warte(p);
  const gezogen = await namen(p);
  ok(gezogen[0] === start[3], 'Nr. 3: Titel 4 nach oben gezogen');
  await zeile(p, 1).click(); await p.keyboard.press('Delete'); await warte(p);
  ok((await namen(p)).length === start.length - 1, 'Nr. 3: ein Titel entfernt');
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await namen(p)).join() === gezogen.join(), 'Nr. 3: Strg+Z holt den entfernten Titel an seine Stelle zurück');
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await namen(p)).join() === start.join() && await fach(p).locator('.fach-leiste').count() === 0, 'Nr. 3: noch einmal: die alte Reihenfolge, nichts mehr zu speichern');
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await namen(p)).join() === start.join(), 'Nr. 3: ohne Schritt passiert nichts');
  await p.keyboard.press('Control+Shift+Z'); await warte(p);
  ok((await namen(p)).join() === gezogen.join(), 'Nr. 3: Strg+Umschalt+Z stellt die Reihenfolge wieder her');
  await fach(p).getByRole('button', { name: /^Rückgängig/ }).click(); await warte(p);
  ok((await namen(p)).join() === start.join(), 'Nr. 3: der Knopf in der Leiste tut dasselbe');
  // Verwerfen lässt sich auch zurücknehmen.
  await p.keyboard.press('Control+Shift+Z'); await warte(p);
  await fach(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(p);
  await p.keyboard.press('Control+z'); await warte(p);
  ok((await namen(p)).join() === gezogen.join(), 'Nr. 3: auch „Verwerfen“ lässt sich zurücknehmen');
  await p.keyboard.press('Control+z'); await warte(p);
  // Umbenennen.
  await rechts(p, 1); await punkt(p, 'Umbenennen');
  await modal(p).locator('input').fill('Neuer Name'); await knopf(p, 'Speichern'); await warte(p, 400);
  ok((await namen(p))[1] === 'Neuer Name', 'Nr. 3: Titel umbenannt');
  await zeile(p, 1).click(); await p.keyboard.press('Control+z'); await warte(p, 700);
  ok((await namen(p))[1] === start[1], 'Nr. 3: Strg+Z nimmt den Titelnamen zurück');
  await p.keyboard.press('Control+Shift+Z'); await warte(p, 700);
  ok((await namen(p))[1] === 'Neuer Name', 'Nr. 3: Strg+Umschalt+Z bringt ihn wieder');
  const feld = fach(p).getByLabel('Name', { exact: true });
  await feld.fill('Anderer Ordner'); await p.keyboard.press('Enter'); await warte(p, 700);
  await zeile(p, 0).click(); await p.keyboard.press('Control+z'); await warte(p, 700);
  ok(await feld.inputValue() === 'Unter meinem Bett 8', `Nr. 3: Strg+Z nimmt den Ordnernamen zurück (${await feld.inputValue()})`);
  // Nach dem Speichern heißen die Dateien anders: kein Schritt mehr.
  await rechts(p, 0); await punkt(p, 'Nach unten');
  await p.keyboard.press('Control+s'); await ruhe(p); await warte(p, 1200);
  const gespeichert = await namen(p);
  ok(gespeichert[1] === start[0] && await fach(p).locator('.fach-leiste').count() === 0, 'Nr. 3: Reihenfolge gespeichert');
  await zeile(p, 0).click(); await p.keyboard.press('Control+z'); await warte(p);
  ok((await namen(p)).join() === gespeichert.join() && await fach(p).locator('.fach-leiste').count() === 0, 'Nr. 3: nach dem Speichern nimmt Strg+Z nichts zurück');
  await ctx.close();
}

/** Kontrast der Schrift eines Elements gegen den Grund, über alle Lagen gemischt. */
const kontrast = (p, sel) => p.evaluate((sel) => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const farbe = (f, unter) => { cv.fillStyle = `rgb(${unter})`; cv.fillRect(0, 0, 1, 1); cv.fillStyle = f; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const hell = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  return Math.min(...[...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => {
    const lagen = []; for (let x = e; x; x = x.parentElement) lagen.unshift(getComputedStyle(x).backgroundColor);
    let grund = [255, 255, 255]; for (const l of lagen) grund = farbe(l, grund);
    const a = hell(farbe(getComputedStyle(e).color, grund)), b = hell(grund);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  }));
}, sel);
if (teil('kontrast')) {
  for (const farbe of ['light', 'dark']) {
    const { p, ctx } = await neu({ farbe });
    const soll = async (sel, was) => { const k = await kontrast(p, sel); ok(k >= 4.5 && k < 22, `Nr. 4 ${farbe}: ${was} ${k.toFixed(1)}:1`); };
    await soll('.shelf-card .ordner-nr', 'Nummern im Regal');
    await auf(p, 7); await soll('.card.selected .meta', 'Angaben auf der gewählten Kachel'); await soll('.fach-cover .leer', '„Cover hinzufügen“ auf der Ordnerfarbe');
    await zeile(p, 1).click(); await soll('.titel-gewaehlt .row-sub', 'Angaben am gewählten Titel');
    await zeige(p, 'liste'); await warte(p); await soll('.regal-liste .ordner-nr', 'Nummern in der Liste'); await soll('.regal-liste .active .row-sub', 'Angaben der gewählten Zeile');
    await zeige(p, 'sticker'); await warte(p, 1500); await soll('.sticker-liste .ordner-nr', 'Nummern in der Sticker-Liste');
    await zeige(p, 'stickerteil', 'aussehen'); await warte(p, 700); await soll('.look-wahl .btn[aria-checked="true"] .caption', 'gewählte Sticker-Art');
    await ctx.close();
  }
}

if (teil('zeilen')) {
  for (const [w, h, spalten] of [[1024, 768, 3], [1366, 768, 4], [1440, 900, 4], [2000, 1250, 4]]) {
    const { p, ctx } = await neu({ w, h });
    const sp = () => p.evaluate(() => { const t = [...document.querySelectorAll('.shelf-card')].map((e) => Math.round(e.getBoundingClientRect().top)); return t.filter((x) => x === t[0]).length; });
    const n = await sp();
    ok(n === spalten, `Nr. 18 ${w}: ${n} Kacheln nebeneinander`);
    const dauer = async () => p.evaluate(() => [...document.querySelectorAll('.shelf-card')].filter((k) => { const a = k.querySelector('.artist'); return a && a.scrollWidth > a.clientWidth + 1; }).length);
    ok(await dauer() === 0, `${w}: jeder Interpret ganz zu lesen`);
    await auf(p, 2);
    // Seit w10 steht der Ordner mit der Maus auch bei 1024 px neben dem Regal (vorher darüber).
    const neben = w > 1100 ? 3 : 2;
    ok(await sp() === neben && await dauer() === 0 && await p.locator('.split.collapsed, .split-dim').count() === 0, `${w}: neben dem Ordner ${neben} Kacheln, Interpreten ganz`);
    const zweiZeilig = await p.evaluate(() => [...document.querySelectorAll('.shelf-card .meta')].filter((m) => m.getBoundingClientRect().height > 24).length);
    ok(zweiZeilig === 0, `${w}: Zahl und Dauer auf jeder Kachel in einer Zeile`);
    const hoch = await fach(p).locator('.titel-zeile').evaluateAll((z) => Math.max(...z.map((e) => Math.round(e.getBoundingClientRect().height))));
    ok(hoch <= 66, `Rest 10 ${w}: Titelzeilen höchstens zwei Zeilen hoch (${hoch} px)`);
    const m = await zeile(p, 0).evaluate((e) => ({ h: getComputedStyle(e.querySelector('.row-title')).hyphens, pfeile: e.querySelectorAll('.zeilen-pfeile button').length, griff: !!e.querySelector('.zieh-griff'), breit: Math.round(e.querySelector('.row-text').getBoundingClientRect().width) }));
    ok(m.h === 'manual' && m.pfeile === 0 && m.griff && m.breit >= 220, `Nr. 16 ${w}: Name ohne Trennstrich, ohne Pfeile, ${m.breit} px breit`);
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${w}: kein Querrollen`);
    await ctx.close();
  }
}

// Rest 3: mit der Maus gezogen, dann Neuladen, andere Adresse, Tab schließen; „Bleiben“ lässt alles stehen, nach
// „Verwerfen“ fragt nichts mehr. In Chromium und Firefox (PLAYWRIGHT_BROWSERS_PATH, wenn Firefox woanders liegt).
if (teil('gehen')) for (const art of [chromium, firefox]) {
  const b = art === chromium ? browser : await firefox.launch().catch((e) => { ok(false, `Firefox startet nicht: ${e.message.split('\n')[0]}`); return null; });
  if (!b) continue;
  const { p, ctx } = await neu({ b });
  await auf(p, 2);
  const vorher = await namen(p);
  const griff = await zeile(p, 3).locator('.zieh-griff').boundingBox(), oben = await zeile(p, 0).boundingBox();
  await p.mouse.move(griff.x + griff.width / 2, griff.y + griff.height / 2); await p.mouse.down();
  await p.mouse.move(griff.x, oben.y + 30, { steps: 8 }); await p.mouse.move(griff.x, oben.y + 4, { steps: 4 }); await p.mouse.up(); await warte(p);
  ok((await namen(p))[0] === vorher[3], `Rest 3 ${art.name()}: Titel 4 nach oben gezogen`);
  const wege = [['Neuladen', () => p.reload({ timeout: 3000 })], ['andere Adresse', () => p.goto('about:blank', { timeout: 3000 })], ['Tab schließen', () => p.close({ runBeforeUnload: true })]];
  const fragen = async (tun) => { let n = 0; const f = (d) => { if (d.type() === 'beforeunload') n++; void d.dismiss(); }; p.on('dialog', f); await tun().catch(() => undefined); await warte(p, 700); p.off('dialog', f); return n; };
  for (const [was, tun] of wege) ok(await fragen(tun) === 1 && await fach(p).locator('.fach-leiste').count() === 1, `Rest 3 ${art.name()}: ${was} fragt, nach „Bleiben“ ist alles noch da`);
  await fach(p).getByRole('button', { name: 'Verwerfen' }).click(); await warte(p);
  ok(await fragen(wege[0][1]) === 0, `Rest 3 ${art.name()}: ohne Ungespeichertes keine Frage`);
  await ctx.close();
  if (b !== browser) await b.close();
}

if (teil('neuladen')) {
  const { p, ctx } = await neu();
  const fragt = async () => {
    let gefragt = false;
    const f = (d) => { gefragt = d.type() === 'beforeunload'; void d.dismiss(); };
    p.once('dialog', f);
    await p.evaluate(() => setTimeout(() => location.reload(), 0)).catch(() => undefined);
    await warte(p, 1200);
    p.off('dialog', f);
    return gefragt;
  };
  await auf(p, 2);
  await rechts(p, 0); await punkt(p, 'Nach unten');
  ok(await fragt(), 'M4: Neuladen mit ungespeicherter Reihenfolge fragt nach');
  ok(await fach(p).locator('.fach-leiste').count() === 1, 'M4: nach „Abbrechen“ steht die Reihenfolge noch da');
  await p.goBack(); await warte(p, 500);
  ok((await modal(p).innerText()).includes('Nicht gespeichert'), 'M4: die Zurück-Taste fragt auch');
  await knopf(p, 'Verwerfen');
  await zeige(p, 'anpassen', '2'); await warte(p, 1500);
  const text = modal(p).getByLabel('Text auf dem Sticker');
  await p.goBack(); await warte(p, 500);
  ok(await p.locator('.modal.d-block').count() === 0, 'M4: „Sticker anpassen“ ohne Änderung geht ohne Frage zu');
  await zeige(p, 'anpassen', '2'); await warte(p, 1000);
  await text.fill('Anders'); await warte(p, 200);
  ok(await fragt(), 'M4: Neuladen mit geändertem Sticker fragt nach');
  await p.goBack(); await warte(p, 500);
  ok((await modal(p).innerText()).includes('Änderungen verwerfen?'), 'M4: Zurück fragt bei „Sticker anpassen“');
  await knopf(p, 'Weiter bearbeiten');
  ok(await text.inputValue() === 'Anders', 'M4: „Weiter bearbeiten“ behält die Eingabe');
  await p.keyboard.press('Escape'); await warte(p, 400); await knopf(p, 'Verwerfen');
  ok(await p.locator('.modal.d-block').count() === 0, 'M4: Escape fragt, „Verwerfen“ schließt');
  await zeige(p, 'anpassen', '2'); await warte(p, 1000);
  await modal(p).getByLabel('Eigene Farbe').focus(); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
  ok(await p.evaluate(() => { const e = document.querySelector('.farbe-eigene'); return e.contains(document.activeElement) && getComputedStyle(e).outlineStyle === 'solid'; }), 'M12: „Eigene Farbe“ zeigt den Fokus');
  await ctx.close();
}

if (teil('rollen')) {
  const { p, ctx } = await neu();
  const AXE = process.env.AXE;
  const pruefe = async (was, wo) => {
    if (!AXE || !existsSync(AXE)) return;
    if (!(await p.evaluate(() => !!window.axe))) await p.evaluate(readFileSync(AXE, 'utf8'));
    const v = await p.evaluate(async (wo) => (await window.axe.run(wo, { runOnly: ['wcag2a', 'wcag2aa', 'best-practice'] })).violations.map((x) => `${x.id}: ${x.nodes[0].html.slice(0, 120)}`), wo);
    ok(!v.length, `axe ${was}${v.length ? `\n     ${v.join('\n     ')}` : ''}`);
  };
  const kinder = (sel) => p.evaluate((s) => [...document.querySelectorAll(`${s} li`)].every((l) => l.getAttribute('role') === 'none' || l.getAttribute('role') === 'group'), sel);
  await pruefe('Regal', '.regal-split');
  await p.locator('.regal-kopf [aria-label="Sortieren und anzeigen"]').click(); await warte(p, 150);
  ok(await kinder('.dropdown-menu') && await p.locator('.dropdown-menu [role="group"][aria-label="Sortieren"] [role="menuitemradio"]').count() > 1, 'M9: Menü mit Abschnitten richtig ausgezeichnet');
  await pruefe('Menü „Sortieren“', '.dropdown-menu');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('Escape');
  await kachel(p, 3).click({ button: 'right' }); await warte(p, 150);
  ok(await kinder('.kontext-menue'), 'M9: Rechtsklick-Menü richtig ausgezeichnet'); await pruefe('Rechtsklick-Menü', '.kontext-menue');
  await p.keyboard.press('Escape');
  ok(await kachel(p, 2).getAttribute('aria-label').then((l) => /^02 Unter meinem Bett 8, Diverse Interpreten, 18.Titel/.test(l)), 'M9: der Name der Kachel nennt Interpret und Dauer');
  // Ein Tab-Halt, Pfeile, Strg+Leertaste.
  const halte = () => p.locator('.regal-inhalt [data-ordner][tabindex="0"]').count();
  ok(await halte() === 1, 'M12: das Regal ist ein Tab-Halt');
  await kachel(p, 1).focus(); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await warte(p, 100);
  ok(await halte() === 1 && await kachel(p, 3).getAttribute('tabindex') === '0', 'M12: er wandert mit den Pfeilen');
  await p.keyboard.press('Control+Space'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Control+Space'); await warte(p, 200);
  const gew = await p.locator('.shelf-card.selected').evaluateAll((l) => l.map((x) => x.dataset.ordner).join());
  ok(gew === '3,5' && await fach(p).count() === 0, `M12: Strg+Leertaste wählt einzelne Ordner (${gew})`);
  await p.keyboard.press('Control+Space'); await warte(p, 150);
  ok(await p.locator('.shelf-card.selected').count() === 1, 'M12: noch einmal nimmt ihn wieder weg');
  await p.keyboard.press('Escape');
  await zeige(p, 'liste'); await warte(p);
  ok(await p.locator('.regal-liste > [role="listitem"] > button').count() === 15 && await halte() === 1, 'M9: die Liste besteht aus Listenpunkten');
  await pruefe('Liste', '.regal-split');
  await kachel(p, 1).focus(); await p.keyboard.press('ArrowDown');
  ok(await p.evaluate(() => document.activeElement?.dataset.ordner) === '2', 'M12: Pfeile gehen auch in der Liste');
  for (const [t, n] of [['sticker', 'Sticker drucken'], ['werkstatt', 'Werkstatt'], ['entdecken', 'Entdecken']]) {
    await zeige(p, t); await warte(p, 900);
    ok((await p.locator('h1').evaluateAll((l) => l.filter((x) => x.getClientRects().length).map((x) => x.textContent))).includes(n), `M12: Hauptüberschrift „${n}“`);
  }
  await zeige(p, 'stickerteil', 'aussehen'); await warte(p, 600);
  ok(await p.locator('.look-wahl [aria-pressed]').count() === 0, 'M9: Sticker-Arten nur als Auswahl ausgezeichnet');
  await ctx.close();
}

await browser.close(); await server.close();
console.log(fehler ? `${fehler} FEHLER` : 'alles ok');
process.exit(fehler ? 1 : 0);
