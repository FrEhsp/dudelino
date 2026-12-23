// „Sticker drucken“ nach der Fehlersuche vom 23.12.2026: Text an der Seite sofort in der Vorschau (B1), Schnittmarken und
// Kreise auf dem Blatt (C3), schräger Pfeil (C4), Link ohne Bild lässt das gewählte Bild stehen (C5), „Alle entfernen“ mit
// „Rückgängig“ (C6), Anzahl in der Zeile (V1), Haken bringt die Anzahl zurück (V2), „Neues Blatt“ nur mit abgezogenen
// Feldern (V5), 360 px (H6), Cover in Regal und Liste (T6), was der Service Worker wann lädt (T3).
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-2312-sticker.mjs   (nur einige: NUR=B1,C6)
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dist = process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname;
const nur = process.env.NUR ? process.env.NUR.split(',') : null;
const c = await ensureCard();
const server = await serve(dist, { card: c.card, imp: c.imp });
// Fremde Adressen gibt es nicht.
const browser = await chromium.launch({ args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const w = (p, ms = 400) => p.waitForTimeout(ms);
const bis = async (f, ms = 12000) => { const ende = Date.now() + ms; for (;;) { const x = await f(); if (x || Date.now() > ende) return x; await new Promise((r) => setTimeout(r, 100)); } };
const draussen = (u) => /^https?:$/.test(u.protocol) && !/^(127\.0\.0\.1|localhost)$/.test(u.hostname);

/** Eine Seite auf „Sticker drucken“, mit Mias Box; diese Ordner sind gewählt ("1+5"). `netz` antwortet für fremde Adressen. */
async function neu({ b = 1440, h = 900, touch = false, wahl = '', netz } = {}) {
  const ctx = await browser.newContext({ viewport: { width: b, height: h }, hasTouch: touch, serviceWorkers: 'block' });
  await ctx.addInitScript(PROBE);
  if (netz) await ctx.route(draussen, netz);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { if (!/context is sandboxed/.test(e.message)) ok(false, `Seitenfehler: ${e.message}`); });
  await p.goto(`${server.url}__bench/blank.html`);
  await p.evaluate(() => window.__bench.setupInto());
  await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 });
  if (wahl) { await zeige(p, 'stickerwahl', wahl); await p.waitForSelector('.sticker-fuss', { timeout: 20000 }); await w(p, 1500); }
  return { ctx, p };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const dlg = (p) => p.locator('.modal').last();
const zeile = (p, key) => p.locator(`.auswahl-zeile[data-key="${key}"]`);
const zaehler = async (p) => (await p.locator('.sticker-zaehler span').first().innerText()).trim();
/** Die Pixel des Blatts als Zahl; ruhig, wenn sie zweimal gleich ist. */
const blattBild = async (p) => {
  const lies = () => p.evaluate(() => { const k = document.querySelector('.sheet-preview canvas'), d = k.getContext('2d').getImageData(0, 0, k.width, k.height).data; let n = 7; for (let i = 0; i < d.length; i += 4) n = (n * 31 + d[i] + d[i + 1] * 3 + d[i + 2] * 7) >>> 0; return n; });
  let alt = await lies();
  for (let i = 0; i < 20; i++) { await w(p, 400); const n = await lies(); if (n === alt) return n; alt = n; }
  return alt;
};
const bildDatei = (p, farbe) => p.evaluate((f) => { const k = document.createElement('canvas'); k.width = k.height = 400; const x = k.getContext('2d'); x.fillStyle = f; x.fillRect(0, 0, 400, 400); return k.toDataURL('image/png').split(',')[1]; }, farbe).then((s) => Buffer.from(s, 'base64'));

const faelle = {
  async B1() {
    const { ctx, p } = await neu({ wahl: '1' });
    await zeige(p, 'look', 'tape'); await zeige(p, 'stickerliste');
    const vorher = await blattBild(p);
    await zeile(p, 'f1').getByRole('button', { name: /anpassen/ }).click(); await w(p, 1000);
    await dlg(p).locator('.row-item', { hasText: 'Text an der Seite' }).locator('input').fill('NEUE SEITE'); await w(p, 800);
    await dlg(p).getByRole('button', { name: 'Übernehmen' }).click(); await w(p, 800);
    ok((await blattBild(p)) !== vorher, 'B1: das Blatt zeigt den neuen „Text an der Seite“');
    await ctx.close();
  },
  async C3() {
    const { ctx, p } = await neu({ wahl: '1+5' });
    for (const [papier, name] of [['card-a4', 'Schnittmarken'], ['round-30', 'Kreise zum Ausschneiden']]) {
      await zeige(p, 'stickerpapier', papier); await w(p, 800);
      const s = p.getByRole('switch', { name }).or(p.getByRole('checkbox', { name })).first();
      if (!(await s.isVisible().catch(() => false))) { await zeige(p, 'stickerausklappen'); await w(p, 800); }
      const an = await blattBild(p), war = await s.isChecked();
      await s.click(); await w(p, 300);
      const aus = await blattBild(p);
      ok(an !== aus, `C3: „${name}“ ändert das Blatt (${war ? 'an, dann aus' : 'aus, dann an'})`);
      await s.click(); await w(p, 300);
      ok((await blattBild(p)) === an, `C3: „${name}“ zurück: wie vorher`);
    }
    await ctx.close();
  },
  async C4() {
    const { ctx, p } = await neu({ wahl: '1' });
    await zeige(p, 'druckereinrichten'); await w(p, 800);
    const feld = (n) => dlg(p).locator('.row-item', { hasText: n }).locator('input').first();
    for (const [seite, mm] of [['Oben', '1.5'], ['Links', '2']]) { await feld(seite).fill(mm); await feld(seite).press('Tab'); }
    await w(p, 500);
    ok(await dlg(p).locator('.bi-arrow-up-left').count(), 'C4: „Drucker einrichten“ mit Oben und Links zeigt den schrägen Pfeil');
    await ctx.close();
  },
  async C5() {
    let jpg;
    const { ctx, p } = await neu({ wahl: '7', netz: (r) => {
      const u = new URL(r.request().url()), kopf = { 'access-control-allow-origin': '*' };
      if (u.hostname === 'www.bild.test' && u.protocol === 'https:') return r.fulfill({ status: 200, contentType: 'image/png', headers: kopf, body: jpg });
      if (u.hostname === 'html.test') return r.fulfill({ status: 200, contentType: 'text/html', headers: kopf, body: '<html>kein Bild</html>' });
      return r.abort();
    } });
    jpg = await bildDatei(p, '#a00');
    await zeile(p, 'f7').getByRole('button', { name: /anpassen/ }).click(); await w(p, 800);
    await dlg(p).getByRole('button', { name: 'Cover suchen …' }).click(); await w(p, 1000);
    await dlg(p).getByText('Eigenes Bild', { exact: true }).first().click(); await w(p, 300);
    await p.evaluate(async () => { const k = document.createElement('canvas'); k.width = k.height = 300; k.getContext('2d').fillRect(0, 0, 300, 300); const b = await new Promise((r) => k.toBlob(r, 'image/png')); const t = new DataTransfer(); t.items.add(new File([b], 'image.png', { type: 'image/png' })); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: t, bubbles: true, cancelable: true })); });
    const nehmen = dlg(p).getByRole('button', { name: 'Übernehmen' });
    const bereit = () => bis(() => nehmen.isEnabled(), 5000);
    ok(await bereit(), 'C5: eingefügtes Bild gewählt');
    const quelle = () => dlg(p).innerText().then((t) => /Quelle: (\S+)/.exec(t)?.[1] ?? '');
    const link = dlg(p).getByRole('textbox', { name: 'Link zum Bild oder zur Seite' });
    await link.fill('https://html.test/seite'); await link.press('Enter'); await w(p, 1500);
    ok((await nehmen.isEnabled()) && (await quelle()) === 'Eingefügt', `C5: Link ohne Bild lässt das gewählte Bild stehen (Quelle: ${await quelle()})`);
    ok(/kein Bild/i.test(await dlg(p).locator('.text-danger-adw').innerText().catch(() => '')), 'C5: und sagt, dass dort kein Bild ist');
    await link.fill('www.bild.test/cover.png');
    ok(await dlg(p).getByRole('button', { name: 'Holen' }).isEnabled(), 'C5: „Holen“ geht auch bei „www.“');
    await link.press('Enter');
    ok(await bis(async () => (await quelle()) === 'Link', 5000) && (await bereit()), 'C5: das Bild von „www.“ ist gewählt');
    await ctx.close();
  },
  async C6() {
    const { ctx, p } = await neu({ wahl: '1' });
    const farben = ['#a00', '#0a0', '#00a', '#aa0'];
    const dateien = await Promise.all(farben.map(async (f, i) => ({ name: `Bild ${'ABCD'[i]}.png`, mimeType: 'image/png', buffer: await bildDatei(p, f) })));
    // Ohne den Dialog des Browsers für Dateien nimmt die Seite das Dateifeld.
    await p.evaluate(() => { for (const o of [window, Window.prototype]) delete o.showOpenFilePicker; });
    await p.locator('.sticker-kopf .dropdown > button').click(); await w(p, 300);
    const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.locator('.dropdown-menu.show').getByText('Eigene Bilder …').click()]);
    await fc.setFiles(dateien);
    const eigene = p.locator('.auswahl-zeile[data-key^="l:"]'), namen = () => eigene.locator('.row-title').allInnerTexts().then((l) => l.join('|'));
    await bis(async () => (await eigene.count()) === 4);
    const alle = await namen();
    await eigene.first().getByRole('button', { name: /entfernen/ }).click(); await w(p, 300);
    await p.keyboard.press('Control+z'); await w(p, 400);
    ok((await namen()) === alle, `C6: ein gelöschtes Bild kommt an seine Stelle zurück (${await namen()})`);
    await p.getByRole('button', { name: 'Alle entfernen' }).click(); await w(p, 500);
    const frage = dlg(p).getByRole('button', { name: 'Entfernen', exact: true });
    if (await frage.count()) await frage.click();
    await w(p, 400);
    ok((await eigene.count()) === 0 && !(await p.locator('.modal').count()), 'C6: „Alle entfernen“ nimmt alle ohne Nachfrage');
    ok((await p.getByRole('button', { name: 'Rückgängig' }).count()) === 1, 'C6: nur eine Meldung mit „Rückgängig“');
    await p.getByRole('button', { name: 'Rückgängig' }).last().click(); await w(p, 500);
    ok((await namen()) === alle, `C6: „Rückgängig“ holt alle in ihrer Reihenfolge zurück (${await namen()})`);
    await p.getByRole('button', { name: 'Alle entfernen' }).click(); await w(p, 400);
    if (await frage.count()) await frage.click();
    await p.keyboard.press('Control+z'); await w(p, 500);
    ok((await namen()) === alle, 'C6: Strg+Z ebenso');
    await ctx.close();
  },
  async V1() {
    const { ctx, p } = await neu({ wahl: '1+5' });
    const knopf = zeile(p, 'f1').getByRole('button', { name: /^Anzahl/ });
    ok(await knopf.count(), 'V1: „1×“ steht als Knopf in der Zeile');
    await knopf.click(); await w(p, 300);
    for (let i = 0; i < 2; i++) await p.getByRole('menuitem', { name: 'Mehr', exact: true }).click();
    await p.keyboard.press('Escape'); await w(p, 300);
    ok(/2 Ordner · 4 Sticker/.test(await zaehler(p)) && (await knopf.innerText()) === '3×', `V1: dreimal auf dem Blatt (${await zaehler(p)}, ${await knopf.innerText()})`);
    // V2: Haken weg und wieder da.
    await zeile(p, 'f1').locator('input').click(); await w(p, 300);
    ok(/^1 von/.test(await zaehler(p)), `V2: Haken weg (${await zaehler(p)})`);
    await zeile(p, 'f1').locator('input').click(); await w(p, 300);
    ok(/2 Ordner · 4 Sticker/.test(await zaehler(p)), `V2: mit dem Haken kommt die Anzahl zurück (${await zaehler(p)})`);
    await p.getByRole('button', { name: 'Keine', exact: true }).click(); await w(p, 200);
    await zeile(p, 'f5').locator('input').click(); await w(p, 300);
    ok(/^1 von/.test(await zaehler(p)), `V2: ein einzelner Sticker bleibt einer (${await zaehler(p)})`);
    await ctx.close();
  },
  async V5() {
    const { ctx, p } = await neu({ wahl: '1+5' });
    const menue = p.locator('.angefangen > button'), neuesBlatt = p.locator('.angefangen .dropdown-menu').getByRole('button', { name: 'Neues Blatt' });
    await menue.click(); await w(p, 300);
    ok(!(await neuesBlatt.count()), 'V5: ohne abgezogene Felder kein graues „Neues Blatt“');
    await p.locator('.angefangen input').fill('3'); await p.locator('.angefangen input').press('Tab'); await w(p, 300);
    ok(await neuesBlatt.isEnabled().catch(() => false), 'V5: ab Feld 3 steht „Neues Blatt“ da');
    await neuesBlatt.click(); await w(p, 300);
    ok(/Angefangenes Blatt/.test(await menue.innerText()), 'V5: „Neues Blatt“ gibt alle Felder frei');
    ok(/Ganzes Blatt|Große Ansicht/.test(await p.locator('.blatt-zoom').innerText()), 'V4: der mittlere Knopf der Blatt-Leiste trägt ein Wort');
    await ctx.close();
  },
  async H6() {
    for (const [b, h] of [[360, 640], [390, 844]]) {
      const ctx = await browser.newContext({ viewport: { width: b, height: h }, hasTouch: true, isMobile: true, serviceWorkers: 'block', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36' });
      const p = await ctx.newPage();
      await p.goto(`${server.url}bootstrap.html`);
      await p.getByText('Beispiel ansehen').tap(); await w(p, 800);
      await p.locator('.view-switcher-bar').getByRole('button', { name: /Sticker/ }).tap(); await p.waitForSelector('.sticker-fuss'); await w(p, 1000);
      const r = await p.locator('.sticker-fuss > .btn').evaluateAll((l) => l.map((x) => { const q = x.getBoundingClientRect(); return { t: x.innerText.trim(), n: x.getAttribute('aria-label') ?? '', y: Math.round(q.top), re: Math.round(q.right), eng: x.scrollWidth > x.clientWidth + 1 }; }));
      ok(r.length === 2 && r[0].y === r[1].y && r.every((x) => x.re <= b && !x.eng), `H6: ${b} px, beide Knöpfe in einer Zeile (${JSON.stringify(r)})`);
      await ctx.close();
    }
  },
  async T6() {
    const { ctx, p } = await neu();
    const da = (sel) => p.evaluate((s) => { const l = [...document.querySelectorAll(s)].filter((i) => { const r = i.getBoundingClientRect(); return r.width && r.bottom > 0 && r.top < innerHeight; }); return { n: l.length, leer: l.filter((i) => !i.complete || !i.naturalWidth).length }; }, sel);
    const gut = async (sel) => bis(async () => { const x = await da(sel); return x.n > 0 && !x.leer ? x : null; }, 5000);
    ok(await gut('.shelf-card img'), 'T6: die Cover im Regal sind da');
    await p.locator('.shelf-card').last().scrollIntoViewIfNeeded(); await w(p, 300);
    ok(await gut('.shelf-card img'), 'T6: auch ganz unten');
    await zeige(p, 'stickerwahl', '1'); await p.waitForSelector('.auswahl-zeile'); await w(p, 800);
    ok(await gut('img.zeilen-bild'), 'T6: die Cover in der Liste der Sticker sind da');
    await ctx.close();
  },
  async T3() {
    const { ctx, p, s } = await mitArbeiter();
    await p.goto(s.url); await start(p); await w(p, 9000);
    const teile = () => { const l = s.log; return { schrift: l.filter((x) => /woff2$/.test(x)).length, plan: l.filter((x) => /^bs-loetplan\//.test(x)).length, alle: l.length }; };
    const erst = teile();
    ok(erst.plan === 0, `T3: der erste Besuch lädt keine Lötpläne (${JSON.stringify(erst)})`);
    await p.getByRole('button', { name: /Sticker/ }).first().click(); await p.waitForSelector('.sticker-fuss, .sticker-split', { timeout: 20000 });
    await bis(() => teile().schrift > erst.schrift + 3, 15000); await w(p, 1500);
    ok(teile().schrift > erst.schrift + 3, `T3: „Sticker drucken“ holt seine Schriften für später (${teile().schrift})`);
    const auf = s.log.length;
    s.aus = true;
    await p.reload(); await start(p);
    await p.getByRole('button', { name: /Sticker/ }).first().click();
    ok(await p.waitForSelector('.sticker-fuss', { timeout: 10000 }).then(() => true, () => false), 'T3: ohne Netz geht „Sticker drucken“');
    const fehlt = s.log.slice(auf).filter((x) => /woff2$|^assets\//.test(x));
    ok(!fehlt.length, `T3: und fragt dabei nichts nach (${fehlt.slice(0, 3).join(' ')})`);
    await ctx.close(); await s.zu();
  },
};

/** Der Bau hinter einem eigenen Server, der mitschreibt, ausfallen kann (`aus`). */
async function mitArbeiter() {
  const ART = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
  const s = { log: [], aus: false };
  const srv = createServer((q, r) => {
    const rel = decodeURIComponent(new URL(q.url, 'http://x').pathname).slice(1) || 'bootstrap.html', f = join(dist, rel);
    s.log.push(rel);
    if (s.aus) { q.socket.destroy(); return; }
    if (!existsSync(f) || !statSync(f).isFile()) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'content-type': ART[extname(f)] ?? 'application/octet-stream', 'cache-control': rel.startsWith('assets/') ? 'max-age=31536000, immutable' : 'no-cache' }).end(readFileSync(f));
  });
  await new Promise((x) => srv.listen(0, '127.0.0.1', x));
  s.url = `http://127.0.0.1:${srv.address().port}/`;
  s.zu = () => { srv.closeAllConnections(); return new Promise((x) => srv.close(x)); };
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 }, serviceWorkers: 'allow' });
  return { ctx, p: await ctx.newPage(), s };
}
const start = (p) => p.waitForFunction(() => !document.getElementById('start') && document.querySelector('#app')?.children.length, null, { timeout: 20000 });

for (const [name, fall] of Object.entries(faelle)) {
  if (nur && !nur.includes(name)) continue;
  try { await fall(); } catch (e) { ok(false, `${name}: Abbruch, ${e.message.split('\n')[0]}`); }
}
await browser.close(); await server.close();
console.log(fehler ? `${fehler} Fehler` : 'Alles in Ordnung');
process.exit(fehler ? 1 : 0);
