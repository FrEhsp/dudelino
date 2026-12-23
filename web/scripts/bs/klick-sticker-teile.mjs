// Sticker drucken mit drei Teilen (22.12.2026, sticker-entwurf.md): Sticker | Aussehen | Papier, am Handy dazu „Blatt“.
// Geprüft: je Größe und Farbe eine einzige Rollfläche, Hauptknopf ohne Rollen zu sehen, nichts verdeckt; „Neu“ und die
// Vorwahl neuer Ordner in laufender Sitzung; Suche, „Alle“, „Keine“, Umschalt+Klick, Tasten; „Angefangenes Blatt“ und
// „Bis hier abgezogen“; leeres Blatt; „Anzahl“; der Weg aus einem Ordner und nach dem Hinzufügen; Handy mit eigenen Bildern.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-sticker-teile.mjs   (NUR=groessen,neu …; BILD=ordner schreibt Bilder)
// Firefox kennt keine SD-Karte im Browser: dort nur die Teile mit eigenen Bildern.
//   BROWSER=firefox PLAYWRIGHT_BROWSERS_PATH=/tmp/pw-ff … NUR=eigene
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, firefox } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const ff = process.env.BROWSER === 'firefox';
const browser = await (ff ? firefox : chromium).launch();
const BILD = process.env.BILD;
if (BILD) mkdirSync(BILD, { recursive: true });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const nur = process.env.NUR ? process.env.NUR.split(',') : ff ? ['eigene'] : null;
const teil = async (n, f) => { if (nur && !nur.includes(n)) return; console.log(`-- ${n}`); try { await f(); } catch (e) { fehler++; console.log(`FEHL ${n}: ${e.message.split('\n').slice(0, 3).join(' ')}`); } };
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const foto = (p, name) => (BILD ? p.screenshot({ path: join(BILD, `${name}.png`) }) : null);

async function neu(groesse, { karte = true, farbe = 'light', touch = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, colorScheme: farbe, hasTouch: touch, serviceWorkers: 'block', acceptDownloads: true });
  if (karte) await ctx.addInitScript(PROBE);
  // Der Dateidialog der Seite selbst (<input>), damit Playwright antworten kann; Speichern lädt herunter.
  await ctx.addInitScript(() => { for (const o of [window, Window.prototype]) { delete o.showOpenFilePicker; delete o.showSaveFilePicker; } });
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (karte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await warte(p, 500);
  return { p, ctx };
}
const zumSticker = async (p) => { await p.locator('nav.view-switcher, nav.view-switcher-bar').first().getByText('Sticker').first().click(); await p.waitForSelector('.sticker-fuss'); await warte(p, 1200); };
const reiter = (p, id) => p.locator(`#sticker-teil-${id}`);
const knopf = (p, name) => p.locator('.sticker-kopf').getByRole('button', { name, exact: true });
const zaehler = (p) => p.locator('.sticker-zaehler span').first().innerText();
const gewaehlt = (p) => p.locator('.auswahl-zeile').evaluateAll((z) => z.filter((x) => x.querySelector('input').checked).map((x) => x.querySelector('.row-title').textContent.trim()));
const felder = (p) => p.locator('.sheet-preview .sheet-hit').evaluateAll((b) => b.map((x) => (x.classList.contains('used') ? 'X' : x.classList.contains('empty') ? '-' : 'S')).join(''));
const haupt = (p) => p.locator('.sticker-fuss .btn-primary').innerText();
const bild = async (p, name, farbe) => ({ name, mimeType: 'image/png', buffer: Buffer.from(await p.evaluate((f) => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const x = c.getContext('2d'); x.fillStyle = f; x.fillRect(0, 0, 400, 300); return c.toDataURL('image/png').split(',')[1]; }, farbe), 'base64') });

/** Rollflächen, die gerade rollen, je Spalte; Knöpfe, über denen etwas anderes liegt; ob der Hauptknopf ganz im Fenster ist. */
const lage = (p) => p.evaluate(() => {
  const sicht = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const rollt = (e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1;
  const spalten = [document.querySelector('.sticker-leiste, .sticker-handy'), document.querySelector('.blatt-bereich')].filter(Boolean);
  const rollen = spalten.map((s) => [...s.querySelectorAll('*')].filter((e) => sicht(e) && rollt(e)).length);
  const verdeckt = [];
  for (const b of document.querySelectorAll('.sticker-teile .btn, .sticker-kopf .btn, .sticker-kopf input, .sticker-fuss .btn, .blatt-leiste .btn, .blatt-zeile .btn, .view-switcher-bar .btn')) {
    const r = b.getBoundingClientRect();
    if (!r.width || b.disabled) continue;
    for (const [x, y] of [[0.5, 0.5], [0.08, 0.5], [0.92, 0.5]]) { const px = r.left + r.width * x, py = r.top + r.height * y, t = document.elementFromPoint(px, py); const n = t?.closest('.btn')?.getBoundingClientRect(); if (n && (px < n.left || px > n.right)) continue; /* nur der unsichtbare Fingerrand des Nachbarn */ if (!t || !(b.contains(t) || t.closest('.search-entry')?.contains(b))) { verdeckt.push(`${b.textContent || b.getAttribute('aria-label')}@${x}`); break; } }
  }
  const f = document.querySelector('.sticker-fuss .btn-primary').getBoundingClientRect();
  const liste = document.querySelector('.sticker-liste');
  // Bei wenig Höhe stehen die Knöpfe neben der Liste, nicht darunter.
  const fuss = document.querySelector('.sticker-fuss').getBoundingClientRect();
  const grenze = liste && fuss.left < liste.getBoundingClientRect().right - 1 && fuss.top > innerHeight / 2 ? fuss.top : innerHeight;
  const zeilen = liste ? [...liste.querySelectorAll('.auswahl-zeile')].filter((z) => { const r = z.getBoundingClientRect(); return r.top >= 0 && r.bottom <= grenze + 1; }).length : 0;
  return { rollen, verdeckt, haupt: f.top >= 0 && f.bottom <= innerHeight && f.left >= 0 && f.right <= innerWidth, quer: document.documentElement.scrollWidth - innerWidth, zeilen };
});

await teil('groessen', async () => {
  // Mindestens so viele Zeilen der Liste ohne Rollen (vorher bei 1000x700 keine, die Liste lag in einem Dialog).
  const mindest = { '1440x900': 9, '2000x1250': 14, '1366x768': 7, '1000x700': 5, '390x844': 7, '768x1024': 9, '844x390': 3, '667x375': 2, '640x360': 2 };
  for (const [g, min] of Object.entries(mindest)) {
    const gr = g.split('x').map(Number);
    for (const farbe of ['1440x900', '390x844', '2000x1250'].includes(g) ? ['light', 'dark'] : ['light']) {
      const { p, ctx } = await neu(gr, { farbe });
      await zumSticker(p);
      const handy = gr[0] <= 640, fehl = [];
      let zeilen = 0;
      for (const t of ['sticker', 'aussehen', 'papier', ...(handy ? ['blatt'] : [])]) {
        await reiter(p, t).click(); await warte(p, 500);
        const l = await lage(p);
        if (t === 'sticker') zeilen = l.zeilen;
        if (l.rollen.some((n) => n > 1)) fehl.push(`${t}: Rollen im Rollen (${l.rollen})`);
        if (l.verdeckt.length) fehl.push(`${t}: verdeckt ${l.verdeckt}`);
        if (!l.haupt) fehl.push(`${t}: Hauptknopf nicht im Bild`);
        if (l.quer > 0) fehl.push(`${t}: ${l.quer} px zu breit`);
        await foto(p, `${t}-${g}-${farbe === 'dark' ? 'dunkel' : 'hell'}`);
      }
      ok(!fehl.length && zeilen >= min, `${g} ${farbe}: ${zeilen} Zeilen zu sehen, eine Rollfläche, nichts verdeckt${fehl.length ? ` · ${fehl.join(' · ')}` : ''}`);
      // Rollt man am Ende der Liste weiter, bleibt alles stehen.
      await reiter(p, 'sticker').click(); await warte(p);
      await p.locator('.sticker-liste').hover({ position: { x: 60, y: 60 } }).catch(() => undefined);
      for (let i = 0; i < 15; i++) await p.mouse.wheel(0, 400);
      await warte(p);
      const am = await p.evaluate(() => ({ kopf: document.querySelector('.sticker-teile').getBoundingClientRect().top, seite: document.scrollingElement.scrollTop, letzte: [...document.querySelectorAll('.auswahl-zeile')].at(-1).getBoundingClientRect().bottom <= (innerHeight <= 480 ? innerHeight : document.querySelector('.sticker-fuss').getBoundingClientRect().top) + 1 }));
      if (!am.letzte || am.seite || am.kopf > 60) ok(false, `${g}: am Listenende (${JSON.stringify(am)})`);
      await ctx.close();
    }
  }
});

await teil('liste', async () => {
  const { p, ctx } = await neu([1440, 900]);
  await zumSticker(p);
  ok(await zaehler(p) === '15 von 15 gewählt', `Zähler: ${await zaehler(p)}`);
  await knopf(p, 'Keine').click(); await warte(p);
  ok(await zaehler(p) === '0 von 15 gewählt', `„Keine“: ${await zaehler(p)}`);
  // Leeres Blatt: der Weg zu den Ordnern, graue Knöpfe mit Grund.
  ok(await p.locator('.blatt-bereich').getByText('Kein Sticker gewählt').count() === 1 && await p.locator('.blatt-bereich').getByRole('button', { name: 'Alle 15 Ordner' }).count() === 1, 'Leeres Blatt: „Kein Sticker gewählt“, „Alle 15 Ordner“');
  ok(await p.locator('.sticker-fuss .btn-primary').getAttribute('title') === 'Kein Sticker gewählt', 'Grauer Knopf nennt den Grund');
  await foto(p, 'leer-1440x900-hell');
  // Klick auf den Text schaltet; Umschalt+Klick nimmt den Bereich, auch zurück.
  const z = (i) => p.locator('.auswahl-zeile').nth(i);
  await z(2).locator('.row-title').click(); await warte(p);
  await z(6).locator('.row-title').click({ modifiers: ['Shift'] }); await warte(p, 500);
  ok((await gewaehlt(p)).length === 5 && await haupt(p) === '5 Sticker drucken', `Umschalt+Klick: ${(await gewaehlt(p)).length} gewählt, Knopf „${await haupt(p)}“`);
  await z(4).locator('input').click({ modifiers: ['Shift'] }); await warte(p);
  ok((await gewaehlt(p)).length === 2, `Umschalt+Klick auf ein Häkchen nimmt den Bereich weg (${(await gewaehlt(p)).length})`);
  // Suche: „Alle“ und „Keine“ nur für die Treffer; Umlaut auch ohne Punkte; Enter springt in den ersten Treffer.
  await p.keyboard.press('Control+f'); await warte(p);
  ok(await p.evaluate(() => document.activeElement.getAttribute('aria-label')) === 'Sticker suchen', 'Strg+F: Suche');
  await p.keyboard.type('zappelmaenner'); await warte(p);
  ok(await p.locator('.auswahl-zeile').count() === 1, 'Suche „zappelmaenner“ findet „Zappelmänner“');
  const vorher = (await zaehler(p));
  await p.keyboard.press('Enter'); await p.keyboard.press('Space'); await warte(p);
  const getauscht = await zaehler(p);
  ok(vorher !== getauscht && getauscht.startsWith('1 Treffer'), `Enter, Leertaste schaltet den Treffer (${vorher} → ${getauscht})`);
  await p.getByLabel('Sticker suchen').fill('e'); await warte(p);
  const treffer = await p.locator('.auswahl-zeile').count();
  await knopf(p, 'Alle').click(); await warte(p); const mit = Number(/(\d+) gewählt/.exec(await zaehler(p))[1]);
  await knopf(p, 'Keine').click(); await warte(p); const ohne = Number(/(\d+) gewählt/.exec(await zaehler(p))[1]);
  ok(mit - ohne === treffer && treffer < 15, `„Alle“ und „Keine“ nur für die ${treffer} Treffer (${ohne} ↔ ${mit})`);
  await p.getByLabel('Sticker suchen').fill(''); await warte(p);
  await z(0).locator('input').focus();
  await p.keyboard.press('Control+a'); await warte(p); ok(await zaehler(p) === '15 von 15 gewählt', 'Strg+A: alle');
  await p.keyboard.press('ArrowDown');
  ok(await p.evaluate(() => [...document.querySelectorAll('.auswahl-zeile input')].indexOf(document.activeElement)) === 1, 'Pfeil runter: nächste Zeile');
  await p.keyboard.press('Control+Shift+A'); await warte(p); ok(await zaehler(p) === '0 von 15 gewählt', 'Strg+Umschalt+A: keine');
  // Ein Haken weiter hinten zeigt gleich sein Blatt.
  await p.keyboard.press('Control+a'); await warte(p); await z(14).locator('input').click(); await z(14).locator('input').click(); await warte(p, 600);
  ok(await p.locator('.blatt-titel').innerText() === 'Blatt 2 von 2', `Haken in Zeile 15 zeigt Blatt 2 (${await p.locator('.blatt-titel').innerText()})`);
  // Pfeile wechseln den Teil.
  await reiter(p, 'sticker').focus(); await p.keyboard.press('ArrowRight'); await warte(p);
  ok(await reiter(p, 'aussehen').getAttribute('aria-selected') === 'true' && await p.locator('.look-wahl').count() === 1, 'Pfeil rechts: Teil „Aussehen“');
  await p.keyboard.press('Control+f'); await warte(p, 500);
  ok(await reiter(p, 'sticker').getAttribute('aria-selected') === 'true', 'Strg+F aus „Aussehen“: Teil „Sticker“');
  await ctx.close();
});

// Bewertung 22.12. Nr. 1–3, 7, 8: die Sticker rücken in Nummernfolge nach, nach dem Druck beginnt ein neues Blatt.
await teil('folge', async () => {
  const { p, ctx } = await neu([1440, 900]);
  await zumSticker(p);
  await knopf(p, 'Alle').click(); await warte(p, 900);
  const namen = () => p.locator('.sheet-preview .sheet-hit').evaluateAll((b) => b.map((x) => (x.classList.contains('used') ? 'X' : x.classList.contains('empty') ? '-' : x.getAttribute('aria-label').replace(/^[^:]*: /, '').slice(0, 14))));
  const vor = await namen(), feld = (i) => p.locator(`.sheet-hit[data-slot="${i}"]`);
  await feld(3).click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Bis hier abgezogen' }).click(); await warte(p, 800);
  let n = await namen();
  ok(n.slice(0, 4).join('') === 'XXXX' && n.slice(4).join() === vor.slice(0, 6).join(), `Nach „Bis hier abgezogen“ geht es mit dem ersten Sticker weiter (${n[4]})`);
  await feld(0).click(); await p.getByRole('menuitem', { name: 'Alle Etiketten wieder frei' }).click(); await warte(p, 700);
  ok((await namen()).join() === vor.join(), '„Alle Etiketten wieder frei“: keine Lücken');
  await feld(1).hover(); await warte(p, 300);
  await feld(1).locator('xpath=following-sibling::button[contains(@class,"sheet-more")][1]').click(); await warte(p);
  ok(/Anzahl[\s\S]*Blatt füllen[\s\S]*Bis hier abgezogen/.test(await p.locator('.kontext-menue').innerText()), '⋮ am Sticker öffnet das Menü');
  await p.keyboard.press('Escape'); await warte(p);
  await feld(1).focus(); await p.keyboard.press('Delete'); await warte(p, 700);
  n = await namen();
  ok(n[1] === vor[2] && await p.evaluate(() => document.activeElement?.dataset.slot) === '1', 'Entf nimmt den Sticker vom Blatt, der Fokus bleibt');
  await p.keyboard.press('Control+z'); await warte(p, 700);
  ok((await namen()).join() === vor.join(), 'Strg+Z holt ihn zurück');
  await feld(3).click({ button: 'right' }); await p.getByRole('menuitem', { name: 'Bis hier abgezogen' }).click(); await warte(p, 700);
  const datei = p.waitForEvent('download', { timeout: 90000 });
  await p.getByRole('button', { name: 'Als PDF speichern' }).click(); await warte(p, 500);
  const so = p.getByRole('button', { name: 'So speichern' }); if (await so.count()) await so.click();
  await datei; await warte(p, 900);
  await p.locator('.auswahl-zeile').nth(1).click(); await warte(p, 800);
  ok(!(await namen()).includes('X') && (await p.locator('.angefangen > button').innerText()).trim() === 'Angefangenes Blatt', 'Nach dem PDF beginnt die nächste Auswahl auf einem neuen Blatt');
  await p.locator('.angefangen > button').click(); await warte(p);
  const ab = Number(/Ab Etikett (\d+)/.exec(await p.locator('.angefangen .dropdown-menu').innerText())?.[1]);
  await p.getByText('Weiter auf dem letzten Blatt').click(); await warte(p, 700);
  n = await namen();
  ok(ab > 1 && n.slice(0, ab - 1).every((x) => x === 'X') && n[ab - 1] === vor[0], `„Weiter auf dem letzten Blatt“ (ab Feld ${ab}: ${n[ab - 1]})`);
  await p.locator('.angefangen > button').click(); await p.getByRole('button', { name: 'Neues Blatt' }).click(); await warte(p, 700);
  ok(!(await namen()).includes('X'), '„Neues Blatt“');
  // Die gewählte Größe bleibt nach dem Neuladen.
  await p.getByRole('button', { name: 'Ganzes Blatt' }).click(); await warte(p, 600);
  const ganz = () => p.evaluate(() => { const b = document.querySelector('.sheet-preview').getBoundingClientRect(); return b.bottom <= innerHeight; });
  ok(await ganz(), 'Ganzes Blatt zu sehen');
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit?.(), null, { timeout: 60000 }); await zumSticker(p);
  ok(await ganz(), 'Nach dem Neuladen wieder das ganze Blatt');
  await ctx.close();
});

await teil('blatt', async () => {
  const { p, ctx } = await neu([1440, 900]);
  await zumSticker(p);
  await knopf(p, 'Keine').click(); await warte(p);
  for (const i of [0, 1]) await p.locator('.auswahl-zeile').nth(i).locator('input').click();
  await warte(p, 800);
  await p.getByRole('button', { name: 'Ganzes Blatt' }).click(); await warte(p, 700);
  const feld = (i) => p.locator(`.sheet-hit[data-slot="${i}"]`), punkt = (t) => p.locator('ul.dropdown-menu.show .dropdown-item', { hasText: t });
  await feld(3).click(); await warte(p);
  await foto(p, 'feldmenue-1440x900-hell');
  await punkt('Bis hier abgezogen').click(); await warte(p, 700);
  ok(await felder(p) === 'XXXXSS----', `„Bis hier abgezogen“ an Feld 4 (${await felder(p)})`);
  ok((await p.locator('.angefangen > button').innerText()).trim() === 'Ab Etikett 5', `Knopf „${(await p.locator('.angefangen > button').innerText()).trim()}“`);
  await feld(1).click(); await warte(p);
  ok((await p.locator('ul.dropdown-menu.show .dropdown-item').allInnerTexts()).map((t) => t.trim()).join() === 'Wieder frei,Alle Etiketten wieder frei', 'Abgezogenes Feld: „Wieder frei“ und „Alle Etiketten wieder frei“');
  await punkt(/^Wieder frei$/).click(); await warte(p, 600);
  ok(await felder(p) === 'XSXXS-----', `„Wieder frei“: der nächste Sticker rückt nach (${await felder(p)})`);
  await p.locator('.angefangen > button').click(); await warte(p);
  await foto(p, 'angefangen-1440x900-hell');
  const zahl = p.locator('.angefangen input');
  await zahl.fill('8'); await zahl.press('Enter'); await warte(p, 700);
  ok(await felder(p) === 'XXXXXXXSS-' && await p.locator('.angefangen .dropdown-menu').count() === 0, `„Erstes freies Etikett“ 8 mit Enter (${await felder(p)})`);
  await p.locator('.angefangen > button').click(); await zahl.fill('1'); await p.keyboard.press('Tab'); await warte(p, 600); await p.keyboard.press('Escape'); await warte(p);
  ok(await felder(p) === 'SS--------' && (await p.locator('.angefangen > button').innerText()).trim() === 'Angefangenes Blatt', `wieder 1 (${await felder(p)})`);

  // Anzahl: dreimal derselbe, X nimmt einen, „Rückgängig“ holt ihn zurück; Enter im Feld übernimmt.
  await p.locator('.auswahl-zeile').first().getByRole('button', { name: /anpassen/ }).click(); await warte(p, 900);
  const anzahl = p.locator('.modal').getByLabel('Anzahl', { exact: true });
  await anzahl.scrollIntoViewIfNeeded(); await foto(p, 'anzahl-1440x900-hell');
  await anzahl.fill('3'); await anzahl.press('Enter'); await warte(p, 1200);
  const s = async () => ((await felder(p)).match(/S/g) ?? []).length;
  ok(await p.locator('.modal').count() === 0 && await s() === 4 && await haupt(p) === '4 Sticker drucken', `Anzahl 3: ${await s()} Felder belegt, „${await haupt(p)}“`);
  ok((await p.locator('.auswahl-zeile').first().innerText()).includes('3×'), 'Liste zeigt „3×“');
  const erstes = await p.locator('.sheet-hit:not(.empty)').first().getAttribute('data-slot');
  await feld(erstes).hover(); await p.locator(`.sheet-hit[data-slot="${erstes}"] + .sheet-remove`).click(); await warte(p, 700);
  ok(await s() === 3, `X nimmt genau einen (${await s()})`);
  await p.locator('.toast-adw button', { hasText: 'Rückgängig' }).last().click(); await warte(p, 700);
  ok(await s() === 4, `„Rückgängig“ (${await s()})`);
  // „Vom Blatt nehmen“ im Dialog nimmt alle drei, „Rückgängig“ bringt alle zurück.
  await feld(erstes).click(); await warte(p, 900); await p.locator('.modal').getByRole('button', { name: 'Vom Blatt nehmen' }).click(); await warte(p, 700);
  ok(await s() === 1, `„Vom Blatt nehmen“ nimmt alle drei (${await s()})`);
  await p.locator('.toast-adw button', { hasText: 'Rückgängig' }).last().click(); await warte(p, 700);
  ok(await s() === 4, `„Rückgängig“ bringt alle zurück (${await s()})`);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await zumSticker(p);
  ok(await s() === 4, `nach dem Neuladen noch da (${await s()})`);
  await ctx.close();
});

/** Titel hinzufügen bis zum Ergebnis „… ist auf der SD-Karte“. */
async function hinzu(p, dateien) {
  await zeige(p, 'regal').catch(() => undefined);
  await p.locator('nav.view-switcher').getByText('Meine Box').click(); await warte(p, 600);
  await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
  const m = p.locator('.modal.d-block').last();
  const [wahl] = await Promise.all([p.waitForEvent('filechooser'), m.getByRole('button', { name: 'Dateien auswählen …' }).click()]);
  await wahl.setFiles(dateien);
  const los = m.getByRole('button', { name: 'Auf die SD-Karte übertragen' });
  await los.waitFor({ timeout: 60000 }); await warte(p, 800); await los.click();
  await m.getByText(/ (ist|sind) auf der SD-Karte/).first().waitFor({ timeout: 90000 }); await warte(p, 500);
  return m;
}
const pdf = async (p) => { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), p.locator('.sticker-fuss').getByRole('button', { name: 'Als PDF speichern' }).click()]); await warte(p, 800); return d.suggestedFilename(); };

await teil('neu', async () => {
  const mp3 = readdirSync(c.imp).filter((n) => /\.mp3$/i.test(n)).map((n) => join(c.imp, n));
  const { p, ctx } = await neu([1440, 900]);
  await zumSticker(p);
  // Einmal alles gespeichert, dann ein neuer Ordner in derselben Sitzung: nur er ist gewählt und steht unter „Neu“.
  await zeige(p, 'stickerwahl', '1+2+3+4+5'); await warte(p, 900);
  const frage = p.locator('.modal').getByRole('button', { name: 'So speichern' });
  p.on('dialog', (d) => d.dismiss());
  await knopf(p, 'Alle').click(); await warte(p, 500);
  await p.locator('.sticker-fuss').getByRole('button', { name: 'Als PDF speichern' }).click(); await warte(p, 700);
  if (await frage.count()) { const [d] = await Promise.all([p.waitForEvent('download', { timeout: 90000 }), frage.click()]); ok(/^Sticker .*\.pdf$/.test(d.suggestedFilename()), `gespeichert: ${d.suggestedFilename()}`); }
  await warte(p, 800);
  ok(await p.locator('.sticker-liste .pref-group-title').first().innerText() === 'Ordner', 'Alles gedruckt: keine Gruppe „Neu“');
  let m = await hinzu(p, mp3.slice(0, 2));
  await m.getByRole('button', { name: /^(Fertig|Schließen)$/ }).last().click(); await warte(p, 700);
  await zumSticker(p);
  const n1 = await gewaehlt(p);
  ok(n1.length >= 1 && n1.length <= 2 && await p.locator('.sticker-liste .pref-group-title').first().innerText() === 'Neu', `Neuer Ordner von selbst gewählt, oben unter „Neu“: ${n1.join(', ')} (${await zaehler(p)})`);
  await foto(p, 'neu-1440x900-hell');
  ok(await haupt(p) === `${n1.length} Sticker drucken`, `Hauptknopf „${await haupt(p)}“`);
  // „Nur diese“ nach einer Änderung von Hand.
  await knopf(p, 'Alle').click(); await warte(p);
  await p.locator('.sticker-liste').getByRole('button', { name: 'Nur diese' }).click(); await warte(p, 500);
  ok((await gewaehlt(p)).join() === n1.join(), '„Nur diese“');
  // Leeres Blatt nennt die neuen zuerst.
  await knopf(p, 'Keine').click(); await warte(p, 500);
  const knoepfe = (await p.locator('.blatt-bereich .status-child button').allInnerTexts()).map((t) => t.trim());
  ok(/^\d+ neuer? Ordner$/.test(knoepfe[0]) && /^Alle \d+ Ordner$/.test(knoepfe[1]), `Leeres Blatt: ${knoepfe.join(' | ')}`);
  await foto(p, 'leer-neu-1440x900-hell');
  // Andere Auswahl, dann „Sticker drucken“ gleich nach dem Hinzufügen: genau die eben hinzugefügten, Teil „Sticker“.
  await knopf(p, 'Alle').click(); await reiter(p, 'papier').click();
  m = await hinzu(p, mp3.slice(-1));
  const titel = await m.locator('h1, h2').first().innerText().catch(() => '');
  await m.getByRole('button', { name: 'Sticker drucken' }).click(); await warte(p, 1500);
  const n2 = await gewaehlt(p);
  ok(n2.length === 1 && !n1.includes(n2[0]) && await reiter(p, 'sticker').getAttribute('aria-selected') === 'true', `Nach dem Hinzufügen genau dieser: ${n2.join(', ')} (${titel})`);
  await ctx.close();
});

await teil('ordner', async () => {
  // Aus einem Ordner, ohne dass „Sticker drucken“ schon offen war: genau dieser Ordner, seine Zeile ist zu sehen.
  const { p, ctx } = await neu([1440, 900]);
  await zeige(p, 'fach', '18'); await warte(p, 700);
  await p.locator('.fach-knoepfe').getByRole('button', { name: 'Sticker drucken' }).click(); await warte(p, 2000);
  let g = await gewaehlt(p);
  ok(g.length === 1 && g[0].startsWith('18'), `Aus Ordner 18: ${g.join(', ')}`);
  const sicht = await p.evaluate(() => { const z = document.querySelector('.auswahl-zeile:has(input:checked)').getBoundingClientRect(), s = document.querySelector('.sticker-liste').parentElement.getBoundingClientRect(); return z.top >= s.top && z.bottom <= s.bottom; });
  ok(sicht, 'seine Zeile ist zu sehen');
  // War vorher „Papier“ offen und ein eigenes Bild dabei: wieder nur der Ordner, Teil „Sticker“.
  await reiter(p, 'papier').click();
  await zeige(p, 'fach', '3'); await p.locator('nav.view-switcher').getByText('Meine Box').click(); await warte(p, 700);
  await p.locator('.fach-knoepfe').getByRole('button', { name: 'Sticker drucken' }).click(); await warte(p, 1500);
  g = await gewaehlt(p);
  ok(g.length === 1 && g[0].startsWith('03') && await reiter(p, 'sticker').getAttribute('aria-selected') === 'true', `Aus Ordner 3: ${g.join(', ')}, Teil „Sticker“`);
  await ctx.close();
});

await teil('eigene', async () => {
  for (const gr of [[390, 844], [1440, 900], [2000, 1250]]) {
    const g = gr.join('x'), handy = gr[0] <= 640;
    for (const farbe of ['light', 'dark']) {
      const { p, ctx } = await neu(gr, { karte: false, farbe, touch: handy && !ff });
      await p.locator('.start-gross, .start-knoepfe .btn:has(.bi-printer)').first().click(); await p.waitForSelector('.sticker-fuss'); await warte(p, 800);
      if (handy) ok(await p.locator('#sticker-grund').isVisible(), `${g}: Grund unter den grauen Knöpfen`);
      await foto(p, `ohne-karte-${g}-${farbe}${ff ? '-firefox' : ''}`);
      const bilder = [];
      for (let i = 1; i <= 12; i++) bilder.push(await bild(p, `Bild ${String(i).padStart(2, '0')}.png`, `hsl(${i * 30} 60% 50%)`));
      const [wahl] = await Promise.all([p.waitForEvent('filechooser'), p.locator('.sticker-fragen-innen').getByText('Eigene Bilder …').click()]);
      await wahl.setFiles(bilder); await warte(p, 1500);
      ok(await zaehler(p) === '12 von 12 gewählt' && await haupt(p).then((t) => /^12 Sticker drucken$|speichern/.test(t)), `${g} ${farbe}: ${await zaehler(p)}, „${await haupt(p)}“`);
      // Umschalt+Klick auf den Text (Firefox schaltet dabei von sich aus nichts).
      const z = (i) => p.locator('.auswahl-zeile').nth(i).locator('.row-title');
      await z(1).click(); await z(4).click({ modifiers: ['Shift'] }); await warte(p);
      ok(await zaehler(p) === '8 von 12 gewählt', `${g}: Bereich weg (${await zaehler(p)})`);
      if (handy) { await reiter(p, 'blatt').click(); await warte(p, 900); }
      ok(await p.locator('.sheet-hit:not(.empty)').count() === 8, `${g}: 8 Sticker auf dem Blatt${handy ? ', ein Tipp' : ''}`);
      const l = await lage(p);
      ok(l.haupt && !l.verdeckt.length && l.quer <= 0 && l.rollen.every((n) => n <= 1), `${g}: nichts verdeckt, Hauptknopf im Bild ${l.verdeckt.join()}`);
      await foto(p, `eigene-${g}-${farbe}${ff ? '-firefox' : ''}`);
      if (handy) {
        // Leeres Feld antippen, Menü ganz im Bild; „Angefangenes Blatt“ klappt nach oben auf.
        await p.locator('.sheet-hit.empty').first().click(); await warte(p);
        const m = await p.locator('ul.dropdown-menu.show').boundingBox();
        ok(m.x >= 0 && m.x + m.width <= gr[0] && m.y + m.height <= gr[1], 'Menü am Feld ganz im Bild');
        await p.keyboard.press('Escape'); await p.locator('.angefangen > button').click(); await warte(p);
        const a = await p.locator('.angefangen .dropdown-menu').boundingBox();
        ok(a.x >= 0 && a.x + a.width <= gr[0] && a.y >= 0 && a.y + a.height <= gr[1], '„Erstes freies Etikett“ ganz im Bild');
        await foto(p, `angefangen-${g}-${farbe}${ff ? '-firefox' : ''}`);
        await p.keyboard.press('Escape');
        await reiter(p, 'aussehen').click(); await warte(p, 700);
        const v = () => p.locator('.aussehen-vorschau canvas').evaluate((x) => x.toDataURL());
        const vor = await v(); await p.locator('.look-wahl button', { hasText: 'Klassisch' }).click(); await warte(p, 900);
        ok(vor !== await v(), 'Aussehen: der Sticker oben zeigt die Änderung');
      }
      await ctx.close();
    }
  }
});

await browser.close();
await server.close?.();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
