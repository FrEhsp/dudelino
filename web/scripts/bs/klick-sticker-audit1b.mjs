// Sticker drucken nach Audit-Schleife 1b: Handy (Wischen rollt, Halten hebt an, Zoom, Teil „Blatt“, kein X,
// „Sticker anpassen“ mit sichtbarem Sticker und Zeilen statt Symbolen), Rückseite zoomt mit, Zoom hält die Mitte,
// „Rückgängig“ legt den Sticker auf sein Feld zurück, Löschen in der Liste mit „Rückgängig“,
// „Dauer“ nur bei Kassette, „Sticker anpassen“ mit Optionen je Sticker und Ziehen, neuer Sticker im angeklickten Feld,
// Handy quer: Knöpfe nebeneinander.
//   LOETPLAN_GESAMT=off SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir /tmp/bs-sticker --emptyOutDir
//   DIST=/tmp/bs-sticker BENCH_CARD=mia node scripts/bs/klick-sticker-audit1b.mjs   (NUR=name,name: nur diese Teile)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? new Set(process.env.NUR.split(',')) : null;
const teil = async (name, f) => { if (nur && !nur.has(name)) return; console.log(`-- ${name}`); try { await f(); } catch (e) { fehler++; console.log(`FEHL ${name}: ${e.message.split('\n')[0]}`); } };
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);

/** Desktop with Mias Box; touch (phone browser: no SD card there) with own pictures. */
async function neu(groesse = [1366, 768], touch = false) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, serviceWorkers: 'block' });
  if (!touch) await ctx.addInitScript(PROBE);
  // The page's own file chooser (an <input>), so that Playwright can answer it.
  await ctx.addInitScript(() => { for (const o of [window, Window.prototype]) { delete o.showOpenFilePicker; delete o.showSaveFilePicker; } });
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (touch) {
    await p.goto(`${server.url}bootstrap.html`);
    await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
    await p.locator('.start-gross, .start-knoepfe .btn:has(.bi-printer)').first().tap();
    await p.waitForSelector('.sticker-fuss');
    await warte(p, 800);
    const farben = ['#c0392b', '#2e86c1', '#27ae60', '#8e44ad', '#d35400', '#16a085', '#2c3e50', '#f39c12', '#7f8c8d', '#e84393', '#00b894', '#6c5ce7'];
    const bilder = [];
    for (const [i, f] of farben.entries()) bilder.push(await bild(p, `Bild ${String(i + 1).padStart(2, '0')}.png`, f));
    const [wahl] = await Promise.all([p.waitForEvent('filechooser'), p.getByText('Eigene Bilder …').first().tap()]);
    await wahl.setFiles(bilder);
    if (groesse[0] <= 640) { await warte(p, 800); await p.locator('#sticker-teil-blatt').tap(); }
  } else {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
    await p.goto(`${server.url}bootstrap.html`);
    await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
    await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
    await p.locator('nav.view-switcher, nav.view-switcher-bar').first().getByText('Sticker').first().click();
  }
  await p.waitForSelector('.sticker-fuss');
  await p.waitForSelector('.sheet-hit:not(.empty)', { timeout: 30000 });
  await warte(p, 1200);
  return { p, ctx };
}

/** A small PNG made in the page, for the file chooser. */
async function bild(p, name, farbe) {
  const b64 = await p.evaluate((farbe) => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = farbe; x.fillRect(0, 0, 400, 300); x.fillStyle = '#fff'; x.fillRect(150, 100, 100, 100); return c.toDataURL('image/png').split(',')[1]; }, farbe);
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
}

/** Per label: title, '-' empty, 'X' gone. */
const belegung = (p) => p.evaluate(() => [...document.querySelectorAll('.sheet-preview .sheet-hit')].map((b) => (b.classList.contains('empty') ? (b.classList.contains('used') ? 'X' : '-') : b.getAttribute('aria-label').replace(/^Etikett \d+: /, '').replace(/\. Anpassen$/, ''))));
const blattBreite = (p) => p.evaluate(() => Math.round(document.querySelector('.blatt-platz .sheet-preview')?.getBoundingClientRect().width ?? 0));
const toastKnopf = (p, text) => p.locator('.toast-adw button', { hasText: text }).last();
const schalterAn = (p, bereich, titel) => p.locator(`${bereich} label.row-item`).filter({ has: p.locator('.row-title', { hasText: new RegExp(`^${titel}$`) }) }).locator('input[type=checkbox]');

/** Drags with the mouse from one label to another (labels by data-slot, on the sheet shown). */
async function ziehe(p, von, nach) {
  const a = await p.locator(`.sheet-hit[data-slot="${von}"]`).boundingBox();
  const b = await p.locator(`.sheet-hit[data-slot="${nach}"]`).boundingBox();
  await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await p.mouse.down();
  for (let i = 1; i <= 12; i++) { await p.mouse.move(a.x + a.width / 2 + ((b.x - a.x) * i) / 12, a.y + a.height / 2 + ((b.y - a.y) * i) / 12); await warte(p, 16); }
  await p.mouse.up();
  await warte(p, 500);
}

await teil('desktop', async () => {
  const { p, ctx } = await neu();
  // Kein „Dauer“ außerhalb von „Kassette“ (S13).
  await p.locator('#sticker-teil-aussehen').click(); await warte(p, 700);
  const titelZeilen = async () => (await p.locator('.sticker-leiste .row-title').allTextContents()).map((t) => t.trim());
  ok((await titelZeilen()).includes('Dauer'), '„Dauer“ bei „Kassette“');
  await p.locator('.look-wahl button', { hasText: 'Bildkarte' }).click(); await warte(p, 400);
  ok(!(await titelZeilen()).includes('Dauer'), '„Dauer“ nicht bei „Bildkarte“');
  await p.locator('.look-wahl button', { hasText: 'Klassisch' }).click(); await warte(p, 400);

  // „Sticker anpassen“ (GTK 0.4.22, Frank 14.11.): jede Option je Sticker mit „Wie die anderen“; Abbrechen nimmt
  // sie zurück, Übernehmen gilt nur für diesen Sticker. Das Bild zieht man in der Vorschau, −/+ ändern die Größe.
  const titel = schalterAn(p, '.sticker-leiste', 'Titel');
  if (await titel.isChecked()) { await titel.click({ force: true }); await warte(p, 600); }
  ok(!(await titel.isChecked()), 'Titel ausgeschaltet');
  const feld = (name) => p.locator('.modal').getByLabel(name, { exact: true });
  const gewaehlt = async (name) => (await feld(name).count()) ? feld(name).evaluate((s) => s.selectedOptions[0]?.textContent) : null;
  await p.locator('.sheet-hit[data-slot="0"]').click(); await warte(p, 900);
  ok(await gewaehlt('Titel') === 'Wie die anderen', `„Sticker anpassen“: Titel „Wie die anderen“ (${await gewaehlt('Titel')})`);
  const zeilen = (await p.locator('.modal .row-title').allTextContents()).map((t) => t.trim());
  ok(['Stil', 'Schrift', 'Format', 'Nummer', 'Logo'].every((z) => zeilen.includes(z)), `Zeilen Stil, Schrift, Format, Nummer, Logo (${zeilen.join(' | ')})`);
  ok(await p.locator('.modal input[type="range"]').count() === 3, 'Schieberegler Größe, Links ↔ rechts, Oben ↔ unten (zusätzlich zum Ziehen)');
  if (await feld('Titel').count()) {
    await feld('Titel').selectOption({ label: 'Zeigen' }); await warte(p, 300);
    await p.locator('.modal .modal-footer button', { hasText: 'Abbrechen' }).click(); await warte(p, 600);
    // Geändert: erst die Frage (22.12.2026).
    await p.locator('.alert-dialog button', { hasText: 'Verwerfen' }).click(); await warte(p, 400);
    await p.locator('.sheet-hit[data-slot="0"]').click(); await warte(p, 900);
    ok(await gewaehlt('Titel') === 'Wie die anderen', 'Nach „Abbrechen“ wieder „Wie die anderen“');
    await feld('Titel').selectOption({ label: 'Zeigen' }); await warte(p, 300);
    await feld('Stil').selectOption({ label: 'Vollbild' }); await warte(p, 300);
    // Größer machen, dann ziehen: das Bild in der Vorschau bewegt sich.
    const flaeche = p.locator('.modal .anpassen-flaeche.verschiebbar');
    ok(await flaeche.count() === 1, 'Vorschau zum Ziehen');
    for (let i = 0; i < 4; i++) await p.locator('.modal').getByRole('button', { name: 'Bild größer' }).click();
    await warte(p, 900);
    const bild = () => p.locator('.modal .anpassen-flaeche canvas').evaluate((c) => c.toDataURL());
    const vor = await bild();
    const b = await flaeche.boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down();
    await p.mouse.move(b.x + b.width / 2 + 60, b.y + b.height / 2 - 40, { steps: 6 }); await p.mouse.up(); await warte(p, 900);
    const nach = await bild();
    ok(vor !== nach, 'Ziehen verschiebt das Bild');
    await p.locator('.modal .modal-footer button', { hasText: 'Übernehmen' }).click(); await warte(p, 900);
    ok(!(await titel.isChecked()), 'Nach „Übernehmen“ bleibt der Titel für alle aus');
    await p.locator('.sheet-hit[data-slot="0"]').click(); await warte(p, 1500);
    ok(await gewaehlt('Titel') === 'Zeigen' && await gewaehlt('Stil') === 'Vollbild', `Der Sticker behält Titel und Stil (${await gewaehlt('Titel')}, ${await gewaehlt('Stil')})`);
    ok(await bild() === nach, 'Der Sticker behält den Ausschnitt');
    await p.locator('.modal .modal-footer button', { hasText: 'Abbrechen' }).click(); await warte(p, 600);
  } else { await p.keyboard.press('Escape'); await warte(p, 500); }

  // Leeres Feld → „Eigenes Bild …“: der Sticker liegt im angeklickten Feld (GTK6).
  await p.locator('.blatt-leiste [data-flip="1"]').click(); await warte(p, 900);
  const vorher = await belegung(p);
  const frei = vorher.findIndex((x) => x === '-');
  const ziel = vorher.findIndex((x, i) => x === '-' && i > frei + 1);
  // Scrolled first: a scroll closes the menu, and the click's own scrolling would come after it opened.
  await p.locator(`.sheet-hit[data-slot="${ziel}"]`).scrollIntoViewIfNeeded(); await warte(p, 400);
  await p.locator(`.sheet-hit[data-slot="${ziel}"]`).click(); await warte(p, 300);
  const [wahl] = await Promise.all([p.waitForEvent('filechooser'), p.locator('ul.dropdown-menu .dropdown-item', { hasText: 'Eigenes Bild' }).click()]);
  await wahl.setFiles(await bild(p, 'Feldbild.png', '#2e86c1')); await warte(p, 1500);
  const nachher = await belegung(p);
  ok(nachher[ziel] === 'Feldbild' && nachher[frei] === '-', `Bild im angeklickten Feld ${ziel + 1} (Feld ${frei + 1}: ${nachher[frei]}, Feld ${ziel + 1}: ${nachher[ziel]})`);

  // X und „Rückgängig“: das Bild kommt auf sein Feld zurück (S8). Moved there by hand if it is not there yet.
  const wo = nachher.indexOf('Feldbild');
  if (wo >= 0 && wo !== ziel) await ziehe(p, wo, ziel);
  await p.locator(`.sheet-hit[data-slot="${ziel}"]`).hover(); await warte(p, 200);
  await p.locator(`.sheet-hit[data-slot="${ziel}"] + .sheet-remove`).click(); await warte(p, 500);
  ok((await belegung(p)).every((x) => x !== 'Feldbild'), 'X löscht das Bild');
  await toastKnopf(p, 'Rückgängig').click(); await warte(p, 900);
  const zurueck = await belegung(p);
  ok(zurueck[ziel] === 'Feldbild', `„Rückgängig“ legt es auf Feld ${ziel + 1} zurück (${zurueck.indexOf('Feldbild') + 1})`);

  // Liste › Papierkorb am eigenen Bild: mit „Rückgängig“ (SG2).
  await p.locator('#sticker-teil-sticker').click(); await warte(p, 800);
  await p.locator('button[aria-label="„Feldbild“ entfernen"]').click(); await warte(p, 400);
  ok(await p.locator('.sticker-liste').getByText('Feldbild').count() === 0, 'Papierkorb in der Liste löscht das Bild');
  const rueck = await toastKnopf(p, 'Rückgängig').count();
  if (rueck) { await toastKnopf(p, 'Rückgängig').click(); await warte(p, 600); }
  ok(rueck > 0 && await p.locator('.sticker-liste').getByText('Feldbild').count() > 0, '„Rückgängig“ holt es zurück');
  // Rückseite zoomt mit, und die Vorderseite ist danach so groß wie die Rückseite (S5).
  await zeige(p, 'rueckseite', 'list'); await warte(p, 1500);
  const r0 = await blattBreite(p);
  await p.locator('.blatt-leiste button[aria-label="Größer"]').click(); await warte(p, 300);
  await p.locator('.blatt-leiste button[aria-label="Größer"]').click(); await warte(p, 800);
  const r2 = await blattBreite(p);
  ok(r2 > r0 * 1.4, `Rückseite wird größer (${r0} → ${r2} px)`);
  // Die Mitte bleibt in der Mitte: es ist nach rechts gerollt (S17).
  const links = await p.evaluate(() => document.querySelector('.blatt-platz').scrollLeft);
  ok(links > 0, `Zoom hält die Mitte (scrollLeft ${links})`);
  await p.locator('.blatt-zeile button', { hasText: 'Vorderseite zeigen' }).click(); await warte(p, 1200);
  const v2 = await blattBreite(p);
  ok(Math.abs(v2 - r2) <= 2, `Vorderseite so groß wie die Rückseite (${v2} / ${r2} px)`);
  await ctx.close();
});

await teil('handy', async () => {
  const { p, ctx } = await neu([390, 844], true);
  const sc = () => p.evaluate(() => Math.round(document.querySelector('.sticker-handy .scroller').scrollTop));
  // Zoom auch am Handy (S3).
  ok(await p.locator('.blatt-leiste button[aria-label="Größer"]').count() === 1 && await p.locator('.blatt-leiste button[aria-label="Kleiner"]').count() === 1, 'Zoom-Knöpfe am Handy');
  // Das ganze Blatt mit einem Tipp, ohne zu rollen, nichts darüber (S2).
  const lage = await p.evaluate(() => { const b = document.querySelector('.sheet-preview').getBoundingClientRect(), s = document.querySelector('.blatt-platz').getBoundingClientRect(); return { blatt: [b.top, b.bottom].map(Math.round), flaeche: [s.top, s.bottom].map(Math.round) }; });
  ok(lage.blatt[0] >= lage.flaeche[0] && lage.blatt[1] <= lage.flaeche[1] + 1, `Das ganze Blatt ist zu sehen (Blatt ${lage.blatt}, Fläche ${lage.flaeche})`);
  // Kein X auf den Stickern am Finger-Gerät (S12).
  ok(await p.evaluate(() => { const x = document.querySelector('.sheet-remove'); return !x || getComputedStyle(x).display === 'none'; }), 'Kein X auf den Stickern');
  // Wischen über einen Sticker rollt die Seite und verschiebt nichts (S1).
  const cdp = await ctx.newCDPSession(p);
  const finger = async (x, y, dx, dy, halte = 0) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    if (halte) await warte(p, halte);
    for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (dx * i) / 12, y: y + (dy * i) / 12 }] }); await warte(p, 20); }
    return { auf: () => cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) };
  };
  // Vergrößert, damit es etwas zu rollen gibt, und am unteren Ende.
  for (let i = 0; i < 3; i++) await p.locator('.blatt-leiste button[aria-label="Größer"]').tap();
  await warte(p, 700); await p.evaluate(() => document.querySelector('.blatt-platz').scrollTo(0, 1e6)); await warte(p, 500);
  const vor = await belegung(p);
  const s0 = await sc();
  const b = await p.locator('.sheet-hit[data-slot="6"]').boundingBox();
  // Downwards: the sheet is at its end, so it scrolls back up.
  const w = await finger(b.x + b.width / 2, b.y + b.height / 2, 0, 200);
  const angehoben = await p.evaluate(() => !!document.querySelector('.sheet-preview.is-moving, .sheet-ghost'));
  await w.auf(); await warte(p, 900);
  const s1 = await sc();
  ok(!angehoben && s1 < s0 - 50, `Wischen rollt (scrollTop ${s0} → ${s1}), kein Sticker am Finger`);
  ok(JSON.stringify(await belegung(p)) === JSON.stringify(vor), 'Wischen verschiebt nichts');
  // Halten hebt an, Loslassen auf einem anderen Sticker tauscht.
  await p.locator('.sheet-hit[data-slot="0"]').scrollIntoViewIfNeeded(); await warte(p, 400);
  const a = await p.locator('.sheet-hit[data-slot="0"]').boundingBox();
  const z = await p.locator('.sheet-hit[data-slot="1"]').boundingBox();
  const s2 = await sc();
  const h = await finger(a.x + a.width / 2, a.y + a.height / 2, z.x - a.x, z.y - a.y, 600);
  const getragen = await p.evaluate(() => !!document.querySelector('.sheet-preview.is-moving'));
  await h.auf(); await warte(p, 900);
  const nach = await belegung(p);
  ok(getragen && nach[0] === vor[1] && nach[1] === vor[0], `Halten hebt an, Ablegen tauscht (${nach.slice(0, 2).join(', ')})`);
  ok(Math.abs((await sc()) - s2) < 30, 'Beim Tragen rollt das Blatt nicht mit');
  for (let i = 0; i < 3; i++) await p.locator('.blatt-leiste button[aria-label="Kleiner"]').tap();
  await warte(p, 700);

  // „Sticker anpassen“: Zeilen statt Symbole (S14), der Sticker bleibt beim Schieben zu sehen (SG1).
  // Der erste Tipp wählt und zeigt ⋮, der zweite öffnet „Anpassen“.
  await p.locator('.sheet-hit[data-slot="2"]').tap(); await warte(p, 500);
  ok(await p.locator('.sheet-hit.picked').count() === 1 && await p.locator('.modal').count() === 0, 'Erster Tipp wählt den Sticker');
  await p.locator('.sheet-hit.picked + .sheet-remove + .sheet-more').tap(); await warte(p, 400);
  ok(/Bis hier abgezogen/.test(await p.locator('.kontext-menue').innerText()), '⋮ öffnet das Menü mit „Bis hier abgezogen“');
  await p.keyboard.press('Escape'); await warte(p, 300);
  if (!await p.locator('.sheet-hit.picked').count()) { await p.locator('.sheet-hit[data-slot="2"]').tap(); await warte(p, 400); }
  await p.locator('.sheet-hit[data-slot="2"]').tap(); await warte(p, 1500);
  ok(await p.locator('.modal .modal-header button[aria-label="Vom Blatt nehmen"]').count() === 0, 'Kein Symbol „Vom Blatt nehmen“ im Kopf');
  ok(await p.locator('.modal .row-title', { hasText: 'Vom Blatt nehmen' }).count() === 1, 'Zeile „Vom Blatt nehmen“');
  // Auch ganz unten in den Zeilen bleibt der Sticker zu sehen (SG1, GTK 0.4.22: Vorschau fest).
  const logo = p.locator('.modal .list-group-item', { hasText: 'Logo' }).last();
  if (await logo.count()) {
    await logo.scrollIntoViewIfNeeded(); await warte(p, 400);
    const sicht = await p.evaluate(() => {
      const body = document.querySelector('.modal .modal-body').getBoundingClientRect();
      const st = document.querySelector('.modal .anpassen-bild canvas').getBoundingClientRect();
      const r = [...document.querySelectorAll('.modal .list-group-item')].filter((e) => e.textContent.includes('Logo')).pop().getBoundingClientRect();
      return { sticker: [Math.round(st.top), Math.round(st.bottom)], body: [Math.round(body.top), Math.round(body.bottom)], zeile: [Math.round(r.top), Math.round(r.bottom)] };
    });
    ok(sicht.sticker[0] >= sicht.body[0] - 1 && sicht.sticker[1] <= sicht.body[1] + 1 && sicht.zeile[0] >= sicht.sticker[1] - 1 && sicht.zeile[1] <= sicht.body[1] + 1,
      `Sticker und „Logo“ zugleich zu sehen (Sticker ${sicht.sticker}, Zeile ${sicht.zeile}, Fläche ${sicht.body})`);
  } else ok(false, 'Keine Zeile „Logo“');
  await ctx.close();
});

await teil('quer', async () => {
  const { p, ctx } = await neu([844, 390], true);
  const k = await p.evaluate(() => [...document.querySelectorAll('.sticker-fuss > .btn')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().top)));
  ok(k.length >= 2 && new Set(k).size === 1, `Handy quer: Knöpfe nebeneinander (${k.join(', ')})`);
  const fuss = await p.evaluate(() => Math.round(document.querySelector('.sticker-fuss').getBoundingClientRect().height));
  ok(fuss <= 80, `Fuß nimmt wenig Höhe (${fuss} px)`);
  await ctx.close();
});

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
