// Handy, Tablet und Beispiel (Bewertung Web 2, Reste 1, 2, 4 bis 7, 12 und 13): Titel ohne Rollen, Reihen quer, Zurück schließt
// das Beispiel, stille Titel, „SD-Karte öffnen …“ aus dem Beispiel, Lötplan füllt das Handy, jede Tippfläche ab 44 px.
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-handy-w10.mjs   (nur einige: NUR=tipp; TIPP=390x844)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR?.split(',');
const teil = async (n, f) => { if (nur && !nur.includes(n)) return; try { await f(); } catch (e) { ok(false, `${n}: ${String(e.message).split('\n')[0]}`); } };
const w = (p, ms = 500) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => Promise.race([window.__bsFoto.zeige(n, a), new Promise((r) => setTimeout(r, 4000))]), [n, a]);
async function neu(breit, hoch, { karte = false, finger = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: breit, height: hoch }, hasTouch: finger, isMobile: finger && !karte, serviceWorkers: 'block', ...(karte ? { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36' } : {}) });
  if (karte) await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => /'serviceWorker' property/.test(e.message) || ok(false, `Seitenfehler: ${e.message}`));
  if (karte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  if (karte === 'ungeoeffnet') { // Die SD-Karte steckt, der Browser kennt sie noch nicht.
    await p.evaluate(() => new Promise((r) => { const q = indexedDB.open('tonuino-studio', 1); q.onsuccess = () => { const t = q.result.transaction('kv', 'readwrite'), s = t.objectStore('kv'); s.getAllKeys().onsuccess = (e) => e.target.result.filter((k) => /^volume:/.test(k)).forEach((k) => s.delete(k)); t.oncomplete = () => { q.result.close(); r(); }; }; }));
  }
  await p.goto(`${server.url}bootstrap.html`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte === true) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  else await p.locator('.startseite').waitFor();
  await w(p);
  return { p, ctx };
}
const beispiel = async (p) => { await p.getByRole('button', { name: /^Beispiel ansehen/ }).click(); await p.locator('.shelf-card').first().waitFor(); await w(p, 1000); };
/** Wie viele davon ganz zu sehen sind: im Fenster und nicht zugedeckt. */
const ganz = (p, sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => {
  const r = e.getBoundingClientRect(), x = r.left + r.width / 2;
  return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight + 1 && [r.top + 4, r.bottom - 4].every((y) => { const t = document.elementFromPoint(x, y); return !!t && e.contains(t); });
}).length, sel);

await teil('hochkant', async () => { // Rest 2, 4, 6
  const { p, ctx } = await neu(390, 844);
  await beispiel(p);
  await p.locator('.shelf-card').nth(2).tap(); await w(p, 1500);
  const n = await ganz(p, '.titel-zeile');
  ok(n >= 6, `Handy: Ordner zeigt ${n} Titel ohne Rollen`);
  const cover = await p.locator('.fach-kompakt .fach-cover').boundingBox();
  ok(cover.y < 130 && cover.width <= 60, `Handy: kleines Cover neben dem Namen (y=${Math.round(cover.y)})`);
  const name = p.getByRole('textbox', { name: 'Name', exact: true });
  ok(!(await name.isVisible()), 'Handy: Name und Interpret zugeklappt');
  await p.getByRole('button', { name: /^Angaben/ }).tap(); await w(p, 600);
  ok(await name.isVisible(), 'Handy: „Angaben“ klappt sie auf');
  await p.getByRole('button', { name: /^Angaben/ }).tap(); await w(p, 600);
  await p.locator('.titel-zeile').first().getByRole('button').first().tap(); await w(p, 700);
  ok(/Titel im Beispiel sind still/.test(await p.locator('.toast-stack').innerText()), 'Handy: beim Abspielen steht, dass die Titel still sind');
  await p.goBack(); await w(p, 800);
  ok(await p.locator('.titel-zeile').count() === 0 && await p.locator('.shelf-card').first().isVisible(), 'Zurück: aus dem Ordner ins Regal');
  await p.goBack(); await p.locator('.startseite').waitFor({ timeout: 8000 });
  ok(true, 'Zurück: aus dem Regal zum Start');
  await w(p, 1200);
  await beispiel(p);
  ok(await p.locator('.shelf-card').count() === 8, 'Danach öffnet das Beispiel wieder');
  await p.reload(); await w(p, 2500);
  ok(await p.locator('.shelf-card, .startseite').first().isVisible(), 'Neu laden im Beispiel: Seite steht da');
  await ctx.close();
});
await teil('quer', async () => { // Rest 1
  const { p, ctx } = await neu(844, 390);
  await beispiel(p);
  ok(await ganz(p, '.headerbar .beispiel-marke') === 1 && await p.locator('.beispiel-zeile').count() === 0, 'quer: „Beispiel“ steht in der Kopfleiste');
  ok(await ganz(p, '.shelf-card') === 8, `quer: ${await ganz(p, '.shelf-card')} Ordner ohne Rollen`);
  await zeige(p, 'sticker'); await w(p, 1500);
  ok(await ganz(p, '.auswahl-zeile') >= 4, `quer: Sticker-Liste zeigt ${await ganz(p, '.auswahl-zeile')} Zeilen`);
  await p.locator('.beispiel-marke').tap(); await p.locator('.startseite').waitFor({ timeout: 8000 });
  ok(true, 'quer: die Marke schließt das Beispiel');
  await ctx.close();
});
await teil('pc', async () => { // Rest 5 und 12
  const { p, ctx } = await neu(2000, 1250, { karte: 'ungeoeffnet', finger: false });
  const m = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return [r('.startkarte-bild').width, r('.start-rechts').right - r('.start-links').left]; });
  ok(m[0] >= 420 && m[1] >= 1300, `2000 px: Startseite wächst mit (Cover ${Math.round(m[0])}, Breite ${Math.round(m[1])})`);
  await beispiel(p);
  await p.evaluate(() => { const echt = window.showDirectoryPicker; window.showDirectoryPicker = async () => { window.showDirectoryPicker = echt; throw new DOMException('zu', 'AbortError'); }; });
  await p.locator('.beispiel-zeile').getByRole('button', { name: 'SD-Karte öffnen …' }).click(); await w(p, 800);
  ok(await p.locator('.beispiel-zeile').isVisible(), 'Beispiel: Auswahl abgebrochen, das Beispiel bleibt');
  await p.locator('.beispiel-zeile').getByRole('button', { name: 'SD-Karte öffnen …' }).click();
  await p.waitForFunction(() => window.__bsFoto?.bereit() && !document.querySelector('.beispiel-zeile'), null, { timeout: 60000 }); await w(p, 800);
  ok(await p.locator('.shelf-card').count() > 8, `Beispiel: „SD-Karte öffnen …“ öffnet die SD-Karte (${await p.locator('.shelf-card').count()} Ordner)`);
  await ctx.close();
});
await teil('loetplan', async () => { // Rest 13
  const { p, ctx } = await neu(390, 844);
  await zeige(p, 'loetplan'); await w(p, 2500);
  const bild = async () => { const f = await p.locator('.lp-plan .zoom-flaeche').boundingBox(), i = await p.locator('.lp-plan .zoom-flaeche img').boundingBox(); return { f, i, passt: i.width >= f.width - 40 || i.height >= f.height - 40 }; };
  const g = await bild();
  ok(g.f.height >= 400 && g.passt, `Lötplan: ganzer Plan ${Math.round(g.i.width)}x${Math.round(g.i.height)} in ${Math.round(g.f.width)}x${Math.round(g.f.height)}`);
  await p.getByRole('button', { name: 'Schritte', exact: true }).or(p.getByText('Schritte', { exact: true })).first().tap(); await w(p, 1200);
  for (let i = 1; i < 9; i++) {
    const s = await bild();
    ok(s.passt && s.i.width <= s.f.width + 1 && s.i.height <= s.f.height + 1, `Lötplan: ${await p.locator('.lp-schritt .heading').innerText()} ${Math.round(s.i.width)}x${Math.round(s.i.height)} in ${Math.round(s.f.width)}x${Math.round(s.f.height)}`);
    const vor = p.getByRole('button', { name: 'Nächster Schritt' });
    if (await vor.isDisabled()) break;
    await vor.tap(); await w(p, 900);
  }
  await ctx.close();
});
await teil('schritte', async () => { // Bewertung Web 3, Reste 1 und 6: jeder Schritt füllt das Blatt, sein Text steht ganz im Kasten
  for (const [b, h, finger] of [[390, 844, true], [844, 390, true], [768, 1024, true], [1440, 900, false]]) for (const plan of ['classic-3-platine||1', 'aio-5||1']) {
    const { p, ctx } = await neu(b, h, { finger });
    await zeige(p, 'loetplan', plan); await w(p, 2500);
    const schlecht = [];
    let n = 0;
    for (; n < 9; n++) {
      const m = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(), f = r('.lp-plan .zoom-flaeche'), i = r('.lp-plan img'), k = document.querySelector('.lp-kasten'); return { voll: Math.max(i.width / f.width, i.height / f.height), kasten: k ? k.scrollHeight - k.clientHeight : 0, bild: f.height }; });
      if (m.voll < 0.85 || m.kasten > 1 || m.bild < 200) schlecht.push(`Schritt ${n + 1}: ${JSON.stringify(m)}`);
      const vor = p.getByRole('button', { name: 'Nächster Schritt' });
      if (await vor.isDisabled()) break;
      await vor.click(); await w(p, 900);
    }
    ok(n > 1 && !schlecht.length, `${b}x${h} ${plan.split('|')[0]}: ${n + 1} Schritte füllen das Blatt, Text ganz im Kasten ${schlecht.join(' | ')}`);
    await ctx.close();
  }
});
await teil('meldung', async () => { // Bewertung Web 3, Rest 2: Meldung nie über der Knopfzeile eines Dialogs
  for (const [b, h] of [[390, 844], [768, 1024], [1366, 768]]) {
    const { p, ctx } = await neu(b, h, { finger: b < 1000 });
    await beispiel(p);
    await p.locator('.shelf-card').first().click(); await w(p, 900);
    const auf = () => p.locator('.fach-knoepfe').getByRole('button', { name: 'Karte einrichten' }).click();
    const lage = () => p.evaluate(() => { const t = document.querySelector('.toast-adw')?.getBoundingClientRect(), f = document.querySelector('.modal-footer').getBoundingClientRect(); return t ? { ueber: Math.round(f.top - t.bottom), unter: Math.round(t.top - f.bottom) } : null; });
    await zeige(p, 'probe-meldung', 'Probe'); await auf(); await w(p, 1000);
    const m = await lage();
    ok(m && (m.ueber >= 0 || m.unter >= 0), `${b}x${h}: frische Meldung nicht über „Karte ist fertig“ (${JSON.stringify(m)})`);
    await p.locator('.modal').getByRole('button', { name: 'Schließen', exact: true }).click(); await w(p, 800);
    await p.locator('.toast-adw').getByRole('button', { name: 'Schließen' }).click();
    await zeige(p, 'probe-meldung', 'Probe'); await w(p, 1000); await auf(); await w(p, 800);
    ok(await lage() === null, `${b}x${h}: gelesene Meldung geht zu, wenn ein Dialog aufgeht`);
    await ctx.close();
  }
});
await teil('tablet', async () => { // Bewertung Web 3, Rest 5
  const { p, ctx } = await neu(768, 1024);
  await beispiel(p);
  await p.locator('.shelf-card').nth(2).tap(); await w(p, 900);
  const m = await p.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); return { breit: r('.split-sidebar').width, daneben: r('.fach-daten').left > r('.fach-kopf').right, titel: r('.titel-liste').width, quer: document.documentElement.scrollWidth - innerWidth }; });
  ok(m.breit === 768 && m.daneben && m.titel > 700 && m.quer <= 0, `Tablet hochkant: Ordner über die ganze Breite, Angaben neben dem Cover (${JSON.stringify(m)})`);
  await p.goBack(); await w(p, 800);
  ok(await p.locator('.shelf-card').first().isVisible() && await p.locator('.titel-zeile').count() === 0, 'Tablet hochkant: Zurück führt ins Regal');
  await ctx.close();
});

/** Jede Tippfläche, wie der Finger sie trifft: in die Mitte gerollt, dann von der Mitte aus gemessen. Links, die mitten im Text stehen, zählen nicht. */
const zuKlein = () => {
  const oben = [...document.querySelectorAll('.modal.d-block')].at(-1) ?? [...document.querySelectorAll('.nav-page:not([hidden])')].at(-1) ?? document.body;
  const aus = [];
  for (const e of oben.querySelectorAll('button, a[href], input:not([type=hidden]):not([type=file]), select, textarea, [role=button], [role=tab], [role=menuitem], summary')) {
    if (e.disabled || e.closest('[inert]') || e.matches('.hilfe-wort, p a') || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    e.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (r.width < 2 || x < 0 || y < 0 || x > innerWidth || y > innerHeight) continue;
    const zeile = e.closest('label') ?? (e.matches('input[type=checkbox], input[type=radio]') ? e.closest('.row-item, .auswahl-zeile') : null) ?? (e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null);
    const mein = (px, py) => { const t = px >= 0 && py >= 0 && px < innerWidth && py < innerHeight ? document.elementFromPoint(px, py) : null; return !!t && (e.contains(t) || !!zeile?.contains(t)); };
    if (!mein(x, y)) continue; // unter einer Leiste oder Meldung: rollt weg
    const lauf = (dx, dy) => { let n = 0; while (n < 50 && mein(x + dx * (n + 1), y + dy * (n + 1))) n++; return n; };
    const b = lauf(1, 0) + lauf(-1, 0) + 1, h = lauf(0, 1) + lauf(0, -1) + 1;
    if (b < 43 || h < 43 || (r.height < 43 && !e.matches('input'))) aus.push(`${(e.getAttribute('aria-label') || e.textContent || e.type || '').trim().slice(0, 28)} ${b}x${h}`);
  }
  return aus;
};
await teil('tipp', async () => { // Rest 7
  const wo = ['regal', 'fach', 'sticker', 'look', 'stickerpapier', 'bogen', 'anpassen', 'karte', 'viele', 'titelhinzu', 'dlg', 'entdecken', 'werkstatt', 'loetplan', 'boxtest', 'leser', 'tastenzettel', 'tastensticker', 'pruefen', 'einstellen', 'firmware', 'sichern', 'paket', 'kopieren', 'einstellungen', 'hilfe', 'leiser', 'herkunft'];
  for (const [b, h] of (process.env.TIPP ?? '390x844,844x390,768x1024').split(',').map((s) => s.split('x').map(Number))) {
    const start = await neu(b, h);
    ok(!(await start.p.evaluate(zuKlein)).length, `${b}x${h}: Start ab 44 px (${await start.p.evaluate(zuKlein)})`);
    await start.ctx.close();
    const { p, ctx } = await neu(b, h, { karte: true });
    const schlecht = [];
    for (const a of wo) {
      await zeige(p, a); await w(p, 1000);
      for (const k of await p.evaluate(zuKlein)) schlecht.push(`${a}: ${k}`);
      await p.goto(p.url().split('#')[0]); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await w(p, 300);
    }
    ok(!schlecht.length, `${b}x${h}: ${wo.length} Seiten und Dialoge, jede Tippfläche ab 44 px${schlecht.length ? ` (${schlecht.join(' | ')})` : ''}`);
    await ctx.close();
  }
});

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'Alles gut');
process.exit(fehler ? 1 : 0);
