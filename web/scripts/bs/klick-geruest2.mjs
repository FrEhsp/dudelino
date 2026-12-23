// Klick-Test für das Gerüst nach Audit 2 (fenster.tsx, app.tsx, ui.tsx, scripts/bs/sw.js): Doppelklick, Adressen je
// Ebene und Neu laden, Vor im Browser, Start-Adressen, Strg+F, Strg+P, Escape im Suchfeld, Fokus, Menühöhe,
// Meldungen über der Fußleiste, Wiedergabe beim Reiterwechsel, Nachladen (Zeichen, zweiter Versuch, doppelt),
// Symbole, Browserleiste, Werkstatt lädt wenig, ohne Netz mit Schrift und Logo.
//   SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir /tmp/bs3-geruest --emptyOutDir
//   DIST=/tmp/bs3-geruest BENCH_CARD=mia node scripts/bs/klick-geruest2.mjs   (NUR=name,name: nur diese Abschnitte)
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? new Set(process.env.NUR.split(',')) : null;
const teil = async (name, f) => { if (nur && !nur.has(name)) return; console.log(`-- ${name}`); try { await f(); } catch (e) { fehler++; console.log(`FEHL ${name}: ${e.message.split('\n')[0]}`); } };

async function neu(hash = '', groesse = [1366, 768], o = {}) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, deviceScaleFactor: 1, serviceWorkers: o.sw ? 'allow' : 'block', hasTouch: !!o.touch, isMobile: !!o.touch });
  if (!o.ohneKarte) await ctx.addInitScript(PROBE);
  const p = await ctx.newPage();
  // Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
  p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  if (!o.ohneKarte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  } else await p.goto(`${server.url}favicon.svg`);
  if (o.vorher) await o.vorher(p, ctx);
  await p.goto(`${server.url}bootstrap.html${hash}`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (!o.ohneKarte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await p.waitForTimeout(400);
  return { p, ctx };
}
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);
const warte = (p, ms = 300) => p.waitForTimeout(ms);
const zahl = (p, sel) => p.locator(sel).count();
const seiten = (p) => p.locator('.nav-page').count();
const titel = (p) => p.evaluate(() => [...document.querySelectorAll('.nav-page:not([hidden]) .window-title')].map((t) => t.textContent).at(-1) ?? '');
const reiter = (p) => p.locator('nav.view-switcher .active, nav.view-switcher-bar .active').first().innerText();
const hash = (p) => new URL(p.url()).hash;
/** Ein Tastendruck als Ereignis: liefert, ob die App ihn abgefangen hat (sonst bekäme ihn der Browser). */
const taste = (p, key, mod = { ctrlKey: true }) => p.evaluate(([key, mod]) => {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mod });
  (document.activeElement ?? document.body).dispatchEvent(e);
  return e.defaultPrevented;
}, [key, mod]);

await teil('doppelklick', async () => {
  const { p, ctx } = await neu();
  // Kachel 05: der zweite Klick öffnet nicht die Kachel, die danach unter dem Zeiger liegt (Nr. 8).
  await p.locator('.shelf-card').nth(4).dblclick();
  await warte(p, 600);
  const offen = await p.evaluate(() => document.querySelector('.shelf-card[aria-pressed="true"]')?.getAttribute('aria-label') ?? '');
  ok(offen.startsWith('05'), `Doppelklick auf Kachel 05 öffnet 05 (${offen})`);
  await p.keyboard.press('Escape'); await warte(p);
  await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 600);
  for (const [zeile, pruef] of [
    ['Sichern und umziehen', async () => (await seiten(p)) === 1 && (await zahl(p, '.modal.d-block')) === 0],
    ['Systemansagen', async () => (await seiten(p)) === 1 && (await zahl(p, '.modal.d-block')) === 0],
    ['Viele Karten auf einmal', async () => (await seiten(p)) === 1],
    ['Box testen', async () => (await seiten(p)) === 1],
  ]) {
    await p.locator('.werkstatt .row-item', { hasText: zeile }).first().dblclick();
    await warte(p, 1500);
    ok(await pruef(), `Doppelklick „${zeile}“: eine Seite, kein Dialog (${await seiten(p)} Seiten, ${await zahl(p, '.modal.d-block')} Dialoge)`);
    while (await seiten(p) || await zahl(p, '.modal.d-block')) { await p.keyboard.press('Escape'); await warte(p, 200); }
  }
  // Menü: Doppelklick auf den Knopf lässt es offen (der zweite Klick klappt es nicht gleich wieder zu).
  await p.getByRole('button', { name: 'Hauptmenü' }).first().dblclick(); await warte(p);
  ok(await zahl(p, '.dropdown-menu.show') === 1, 'Doppelklick auf das Hauptmenü: Menü bleibt offen');
  await p.keyboard.press('Escape');
  // Strg+Komma mehrmals: eine Seite Einstellungen (Nr. 28).
  for (let i = 0; i < 3; i++) { await p.keyboard.press('Control+Comma'); await warte(p, 700); }
  ok(await seiten(p) === 1, `Strg+Komma dreimal: ${await seiten(p)} Seite(n)`);
  await ctx.close();
});

await teil('adressen', async () => {
  const { p, ctx } = await neu();
  await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 500);
  await p.locator('.werkstatt .row-item', { hasText: 'Lötplan' }).first().click(); await warte(p, 1500);
  ok(hash(p) === '#/werkstatt/loetplan', `Lötplan hat eine Adresse (${hash(p)})`);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await warte(p, 2000);
  ok(await titel(p) === 'Lötplan' && await reiter(p) === 'Werkstatt', `Neu laden: wieder Lötplan im Reiter Werkstatt (${await titel(p)}, ${await reiter(p)})`);
  await p.goBack(); await warte(p, 600);
  ok(await seiten(p) === 0 && await reiter(p) === 'Werkstatt' && hash(p) === '#/werkstatt', `Zurück: Werkstatt (${hash(p)})`);
  await p.goBack(); await warte(p, 600);
  ok(await reiter(p) === 'Meine Box', 'Noch einmal Zurück: Meine Box');
  // Vor im Browser (Nr. 29).
  await p.goForward(); await warte(p, 600);
  ok(await reiter(p) === 'Werkstatt', `Vor: wieder Werkstatt (${await reiter(p)})`);
  await p.goForward(); await warte(p, 1500);
  ok(await titel(p) === 'Lötplan', `Noch einmal Vor: wieder Lötplan (${await titel(p)})`);
  await p.keyboard.press('Escape'); await warte(p, 300);
  await p.getByRole('button', { name: 'Meine Box' }).first().click(); await warte(p, 500);
  // Fach
  await zeige(p, 'fach', '5'); await warte(p, 600);
  ok(hash(p) === '#/ordner/05', `Fach 05 hat eine Adresse (${hash(p)})`);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await warte(p, 1500);
  ok(await p.evaluate(() => document.querySelector('.shelf-card[aria-pressed="true"]')?.getAttribute('aria-label')?.startsWith('05')), 'Neu laden: Fach 05 wieder offen');
  await p.keyboard.press('Escape'); await warte(p, 400);
  // Einstellungen, Hilfe-Thema, Karte einrichten
  await p.keyboard.press('Control+Comma'); await warte(p, 1000);
  ok(hash(p) === '#/einstellungen', `Einstellungen: ${hash(p)}`);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await warte(p, 1500);
  ok(await titel(p) === 'Einstellungen', `Neu laden: Einstellungen (${await titel(p)})`);
  await p.keyboard.press('Escape'); await warte(p, 400);
  await p.getByRole('button', { name: 'Hauptmenü' }).first().click();
  await p.locator('.dropdown-item', { hasText: 'Karte einrichten' }).click(); await warte(p, 1500);
  ok(hash(p).startsWith('#/karte'), `Karte einrichten: ${hash(p)}`);
  await p.reload(); await p.waitForFunction(() => window.__bsFoto?.bereit(), null, { timeout: 60000 }); await warte(p, 2000);
  ok(await zahl(p, '.modal.d-block') === 1, 'Neu laden: Karte einrichten wieder offen');
  await ctx.close();
});

await teil('startadressen', async () => {
  for (const [h, pruef, was] of [
    ['#/werkstatt/pruefen', async (p) => (await titel(p)) === 'SD-Karte prüfen' || (await zahl(p, '.modal.d-block')) === 1, 'SD-Karte prüfen geht auf'],
    ['#/werkstatt/loetplan', async (p) => (await titel(p)) === 'Lötplan' && (await reiter(p)) === 'Werkstatt', 'Lötplan im Reiter Werkstatt'],
    ['#/hinzufuegen', async (p) => (await zahl(p, '.modal.d-block')) === 1, 'Titel hinzufügen geht auf'],
    ['#/ordner/99', async (p) => (await seiten(p)) === 0 && !(await p.evaluate(() => !!document.querySelector('.split-sidebar') && !document.querySelector('.split.collapsed') && document.querySelector('.split-sidebar')?.offsetWidth > 0 && window.innerWidth < 1100)), 'Fach 99 (gibt es nicht): nichts geht auf'],
  ]) {
    const { p, ctx } = await neu(h);
    await warte(p, 2500);
    const meldungen = await p.locator('.toast-adw').allInnerTexts();
    ok(await pruef(p) && !meldungen.some((m) => /Keine SD-Karte/.test(m)), `${h}: ${was} (${meldungen.join(' | ') || 'keine Meldung'})`);
    await ctx.close();
  }
});

await teil('tasten', async () => {
  const { p, ctx } = await neu();
  // Strg+F in der Hilfe: ihr Suchfeld, die Seite bleibt (Nr. 13); F1: Fokus im Suchfeld (Nr. 33).
  await p.keyboard.press('F1'); await warte(p, 1200);
  ok(await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Hilfe durchsuchen'), 'F1: Fokus in „Hilfe durchsuchen“');
  await p.locator('.nav-page').last().locator('button').first().focus();
  ok(await taste(p, 'f') && await titel(p) === 'Hilfe', 'Strg+F in der Hilfe: eigenes Suchfeld, Seite bleibt');
  ok(await p.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Hilfe durchsuchen'), 'Strg+F: Fokus im Suchfeld der Hilfe');
  // Vorbelegtes Suchfeld: Escape schließt gleich (Nr. 32).
  await p.evaluate(() => { const f = document.querySelector('.nav-page input[type=search]'); f.value = 'Karte'; });
  await p.keyboard.press('Escape'); await warte(p, 400);
  ok(await seiten(p) === 0, 'Escape bei vorbelegtem Suchfeld schließt die Hilfe');
  // Getippt: Escape leert erst.
  await p.keyboard.press('F1'); await warte(p, 900);
  await p.keyboard.type('Karte'); await warte(p, 200);
  await p.keyboard.press('Escape'); await warte(p, 300);
  ok(await seiten(p) === 1 && await p.evaluate(() => document.querySelector('.nav-page input[type=search]')?.value === ''), 'Escape bei getipptem Text leert erst das Feld');
  await p.keyboard.press('Escape'); await warte(p, 300);
  ok(await seiten(p) === 0, 'Zweites Escape schließt');
  // Thema und Abschnitt der Hilfe tragen denselben Titel: beide Seiten gehen auf (der Schutz gegen doppelte Seiten greift nur mit gleichem Merkmal).
  await p.keyboard.press('F1'); await warte(p, 900);
  await p.locator('.nav-page').last().locator('button:has(.bi-chevron-right)', { hasText: 'Karten und Sticker' }).click(); await warte(p, 500);
  await p.locator('.nav-page').last().locator('button:has(.bi-chevron-right):not(.hilfe-weiter button)').first().click(); await warte(p, 500);
  const hilfeSeiten = await p.evaluate(() => [...document.querySelectorAll('.nav-page')].map((s) => s.getAttribute('aria-label')));
  ok(hilfeSeiten.length === 3, `Hilfe › Thema › Abschnitt: ${hilfeSeiten.join(' › ')}`);
  for (let i = 0; i < 3; i++) { await p.keyboard.press('Escape'); await warte(p, 250); }
  // Einstellungen: kein Suchfeld, kein eigener Druck: Strg+F und Strg+P bleiben dem Browser (Nr. 13, 31).
  await p.keyboard.press('Control+Comma'); await warte(p, 1000);
  ok(!(await taste(p, 'f')) && await titel(p) === 'Einstellungen', 'Strg+F auf den Einstellungen: Browser-Suche, Seite bleibt');
  ok(!(await taste(p, 'p')), 'Strg+P auf den Einstellungen: Druck des Browsers');
  await p.keyboard.press('Escape'); await warte(p, 300);
  // Meine Box mit SD-Karte: Strg+P führt zu Sticker drucken.
  ok(await taste(p, 'p') && (await warte(p, 600), await reiter(p)).startsWith('Sticker'), 'Strg+P in Meine Box: Sticker drucken');
  await ctx.close();
});

await teil('handy', async () => {
  const { p, ctx } = await neu('', [390, 844]);
  await p.getByRole('button', { name: /^Sticker/ }).first().click();
  const hinzu = p.locator('.sticker-kopf').getByRole('button', { name: 'Hinzufügen' });
  await hinzu.waitFor({ timeout: 20000 }); await warte(p, 800);
  await hinzu.click(); await warte(p, 400);
  const m = await p.evaluate(() => {
    const menu = document.querySelector('.dropdown-menu.show').getBoundingClientRect();
    // Als Blatt von unten liegt es über Fußleiste und Reitern.
    const grenze = innerHeight;
    return { unten: Math.round(menu.bottom), oben: Math.round(menu.top), grenze: Math.round(grenze), rollt: document.querySelector('.dropdown-menu.show').scrollHeight > document.querySelector('.dropdown-menu.show').clientHeight };
  });
  ok(m.unten <= m.grenze + 1 && m.oben >= 0, `Sticker-Menü am Handy ganz zu sehen (oben ${m.oben}, unten ${m.unten}, Grenze ${m.grenze}, rollt ${m.rollt})`);
  await p.keyboard.press('Escape'); await warte(p, 300);
  // Meldung über der Fußleiste (Nr. 22).
  await zeige(p, 'probe-meldung', 'Probe'); await warte(p, 300);
  const t = await p.evaluate(() => ({ toast: document.querySelector('.toast-adw').getBoundingClientRect().bottom, fuss: document.querySelector('.sticker-fuss').getBoundingClientRect().top }));
  ok(t.toast <= t.fuss + 1, `Meldung über „Sticker drucken“ (Meldung bis ${Math.round(t.toast)}, Fußleiste ab ${Math.round(t.fuss)})`);
  await ctx.close();
  // Tippziele 44 px am Finger (Nr. 47); ein Handy-Browser liest keine SD-Karte, darum ohne.
  const t2 = await neu('', [390, 844], { touch: true, ohneKarte: true });
  await t2.p.evaluate(() => window.__bsFoto.zeige('kuerzel')); await warte(t2.p, 400);
  await t2.p.keyboard.press('Escape'); await warte(t2.p, 300);
  await t2.p.getByRole('button', { name: 'Hauptmenü' }).first().click();
  await t2.p.locator('.dropdown-item', { hasText: 'Einstellungen' }).click(); await warte(t2.p, 1500);
  const hoehen = await t2.p.evaluate(() => [...document.querySelectorAll('.nav-page .btn:not(.btn-icon), .nav-page .form-control, .nav-page .form-select')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().height)));
  ok(hoehen.length > 0 && hoehen.every((h) => h >= 44), `Knöpfe und Felder am Finger mindestens 44 px (${[...new Set(hoehen)].join(', ')})`);
  await t2.ctx.close();
});

await teil('meldungen', async () => {
  const { p, ctx } = await neu();
  // SD-Karte weg auf den Einstellungen: Meldung (Nr. 17).
  await p.keyboard.press('Control+Comma'); await warte(p, 1000);
  await p.evaluate(() => window.__bsFoto.karteWeg()); await warte(p, 500);
  ok((await p.locator('.toast-adw').allInnerTexts()).some((t) => t.includes('SD-Karte nicht mehr da.')), 'SD-Karte weg auf den Einstellungen: Meldung');
  await ctx.close();
  // Fehler der Ebene auf Deutsch, der Programmtext unter „Einzelheiten“ (Nr. 23).
  const b = await neu('', [1366, 768], { ohneKarte: true });
  await zeige(b.p, 'probe-fehler'); await warte(b.p, 500);
  const text = await b.p.locator('.modal-body > p').first().innerText();
  ok(text === 'Diese Ansicht ließ sich nicht zeigen.' && await zahl(b.p, '.modal-body details') === 1, `Fehlergrenze: „${text}“, Einzelheiten zum Aufklappen`);
  await b.ctx.close();
});

await teil('wiedergabe', async () => {
  const { p, ctx } = await neu();
  const spielt = await p.evaluate(async () => {
    // Eine Sekunde Stille als WAV.
    const n = 8000, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
    const s = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
    s(0, 'RIFF'); v.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, 'data'); v.setUint32(40, n, true);
    for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
    const a = new Audio(URL.createObjectURL(new Blob([buf], { type: 'audio/wav' })));
    a.loop = true;
    window.__probeTon = a;
    await a.play();
    return !a.paused;
  });
  await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 400);
  ok(spielt && await p.evaluate(() => window.__probeTon.paused), 'Wiedergabe hält beim Wechsel des Reiters an (Nr. 40)');
  await ctx.close();
});

await teil('nachladen', async () => {
  // Langsames Netz: nach 300 ms die Leiste oben; zweimal F1 öffnet die Hilfe einmal (Nr. 26).
  const { p, ctx } = await neu();
  await ctx.route(/assets\/hilfe-[^/]*\.js/, async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue(); });
  await p.keyboard.press('F1'); await warte(p, 100); await p.keyboard.press('F1');
  await warte(p, 600);
  ok(await zahl(p, '.lade-leiste') === 1, 'Lädt länger: Leiste oben');
  await warte(p, 2000);
  ok(await seiten(p) === 1 && await zahl(p, '.lade-leiste') === 0, `Zweimal F1 beim Laden: ${await seiten(p)} Seite`);
  await ctx.close();
  // Erster Versuch scheitert: der zweite mit neuer Adresse klappt (Nr. 24).
  const b = await neu();
  let mal = 0;
  await b.ctx.route(/assets\/einstellungen-[^/]*\.js/, async (r) => { if (mal++ === 0) await r.abort(); else await r.continue(); });
  await b.p.keyboard.press('Control+Comma'); await warte(b.p, 1500);
  ok(await titel(b.p) === 'Einstellungen' && mal >= 2, `Teil scheitert einmal: zweiter Versuch öffnet ihn (${mal} Anfragen)`);
  await b.ctx.close();
  // Werkstatt lädt nur sich, nicht die ganze Werkstatt-Logik (Nr. 64).
  const w = await neu();
  // Erst, was nach dem Start im Hintergrund lädt (Cover-Suche, Vorwärmen der Sticker).
  await warte(w.p, 4000);
  let bytes = 0;
  w.p.on('response', async (r) => { if (/\/assets\//.test(r.url())) { try { const n = (await r.body()).length; bytes += n; if (process.env.DBG) console.log('     ', Math.round(n / 1000), r.url().split('/').pop()); } catch { /* egal */ } } });
  await w.p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(w.p, 1500);
  ok(bytes < 60_000, `Reiter Werkstatt lädt ${Math.round(bytes / 1000)} kB`);
  bytes = 0;
  await w.p.getByRole('button', { name: 'Hauptmenü' }).first().click();
  await w.p.locator('.dropdown-item', { hasText: 'Karte einrichten' }).click(); await warte(w.p, 2500);
  console.log(`     (Karte einrichten lädt beim ersten Öffnen ${Math.round(bytes / 1000)} kB)`);
  await w.ctx.close();
});

await teil('symbole', async () => {
  const { p, ctx } = await neu();
  const leer = new Set();
  const pruefe = async () => {
    for (const n of await p.evaluate(() => [...document.querySelectorAll('.bi')].filter((i) => i.offsetParent).filter((i) => {
      const s = getComputedStyle(i, '::before');
      const maske = s.maskImage || s.webkitMaskImage;
      return (!maske || maske === 'none') && (s.content === 'none' || s.content === '""' || s.content === 'normal');
    }).map((i) => i.className))) leer.add(n);
  };
  await pruefe();
  for (const r of ['Entdecken', 'Werkstatt']) { await p.getByRole('button', { name: r }).first().click(); await warte(p, 900); await pruefe(); }
  await p.getByRole('button', { name: /^Sticker/ }).first().click(); await warte(p, 2500); await pruefe();
  await p.keyboard.press('F1'); await warte(p, 1000); await pruefe();
  await p.keyboard.press('Escape'); await p.keyboard.press('Control+Comma'); await warte(p, 1000); await pruefe();
  ok(leer.size === 0, `Jedes Symbol hat ein Bild oder ein Zeichen${leer.size ? `: ${[...leer].join(', ')}` : ''}`);
  await ctx.close();
});

await teil('browserleiste', async () => {
  const { p, ctx } = await neu('', [1366, 768], { vorher: (q) => q.evaluate(() => localStorage.setItem('tonuino-studio:settings', JSON.stringify({ ...(JSON.parse(localStorage.getItem('tonuino-studio:settings') || '{}')), theme: 'dark' }))) });
  const farben = await p.evaluate(() => [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => m.content));
  ok(farben.length === 2 && farben.every((f) => f === '#303030'), `Einstellung Dunkel: Browserleiste dunkel (${farben.join(', ')})`);
  await ctx.close();
});

await teil('zoom', async () => {
  const { p, ctx } = await neu('', [390, 844]);
  await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 500);
  await p.locator('.werkstatt .row-item', { hasText: 'Lötplan' }).first().click(); await warte(p, 2500);
  await p.waitForSelector('.zoom-flaeche img', { timeout: 20000 }); await warte(p, 800);
  const mitte = await p.evaluate(() => {
    const f = document.querySelector('.zoom-flaeche').getBoundingClientRect(), i = document.querySelector('.zoom-flaeche img').getBoundingClientRect();
    return { oben: Math.round(i.top - f.top), unten: Math.round(f.bottom - i.bottom) };
  });
  ok(Math.abs(mitte.oben - mitte.unten) <= 4, `Plan in der Mitte (oben ${mitte.oben} px, unten ${mitte.unten} px; Nr. 39)`);
  const prozent = await p.evaluate(async () => {
    const f = document.querySelector('.zoom-flaeche'), r = f.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const ev = (t, id, x) => f.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x, clientY: cy, bubbles: true }));
    ev('pointerdown', 11, cx - 20); ev('pointerdown', 12, cx + 20);
    for (let k = 1; k <= 5; k++) { ev('pointermove', 11, cx - 20 - k * 12); ev('pointermove', 12, cx + 20 + k * 12); await new Promise((x) => setTimeout(x, 30)); }
    ev('pointerup', 11, cx - 80); ev('pointerup', 12, cx + 80);
    await new Promise((x) => setTimeout(x, 100));
    return document.querySelector('.zoom-leiste .numeric')?.textContent ?? '';
  });
  ok(/^\d+ %$/.test(prozent) && parseInt(prozent) > 150, `Zwei Finger zoomen den Plan (${prozent}; Nr. 38)`);
  await ctx.close();
});

await teil('ohne-netz', async () => {
  // Einmal mit Netz: der Worker richtet sich ein; „Sticker drucken“ war offen, dann holt er dessen Schriften im
  // Hintergrund (Nr. 5, fable-web-2312b T3). Dann ohne Netz.
  const { p, ctx } = await neu('', [1366, 768], { sw: true });
  await p.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 20000 }).catch(() => undefined);
  await p.getByRole('button', { name: /^Sticker/ }).first().click(); await warte(p, 1000);
  await p.getByRole('button', { name: 'Meine Box' }).first().click();
  for (let i = 0; i < 60; i++) {
    const da = await p.evaluate(async () => (await (await caches.open('tonuino-bs-assets')).keys()).some((r) => /Nunito_900Black.*\.woff2$/.test(r.url)));
    if (da) break;
    await warte(p, 500);
  }
  if (process.env.DBG) console.log(await p.evaluate(async () => ({ ctl: !!navigator.serviceWorker.controller, caches: await Promise.all((await caches.keys()).map(async (n) => [n, (await (await caches.open(n)).keys()).length])) })));
  await ctx.setOffline(true);
  await p.reload(); await warte(p, 2000);
  if (process.env.DBG) console.log(await p.evaluate(() => [...document.images].map((i) => [i.src.slice(-40), i.naturalWidth])));
  const logo = await p.evaluate(() => { const i = document.querySelector('.headerbar img'); return i?.complete && i.naturalWidth > 0; });
  ok(logo, 'Ohne Netz: Logo in der Kopfleiste');
  await p.getByRole('button', { name: /^Sticker/ }).first().click(); await warte(p, 3500);
  const schrift = await p.evaluate(() => [...document.fonts].some((f) => f.family.replace(/"/g, '') === 'TS Nunito' && f.status === 'loaded'));
  ok(schrift, 'Ohne Netz: Schrift „Rund“ der Sticker geladen');
  await p.getByRole('button', { name: 'Hauptmenü' }).first().click();
  await p.locator('.dropdown-item', { hasText: 'Über' }).click(); await warte(p, 1500);
  const gross = await p.evaluate(() => [...document.querySelectorAll('.modal img')].every((i) => i.complete && i.naturalWidth > 0));
  ok(gross, 'Ohne Netz: großes Logo in „Über“');
  await ctx.close();
});

await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
