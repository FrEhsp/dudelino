// Klick-Test für die Technik darunter (messung-web.md: M5, M7, M8, M12): Zurück schließt zuerst ein offenes Menü (auch in
// Firefox), die Cover-Suche läuft abgeschottet, die Sicherheitsregeln der Seite brechen nichts, ohne SD-Karte lädt der
// Teil dafür nicht mit, und /index.html startet ohne Netz.
//   SOURCES_RELEASE_CHECK=off npx vite build --config vite.bs.config.ts --outDir /tmp/bs-x --emptyOutDir
//   DIST=/tmp/bs-x BENCH_CARD=mia node scripts/bs/klick-technik.mjs   (NUR=name,name: nur diese Abschnitte;
//   FIREFOX=/pfad/firefox: ein Firefox, den Playwright nicht selbst findet)
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, firefox } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';
import { dienste } from './cover-dienste.mjs';

const c = await ensureCard();
// Wie ausgeliefert: die Seite liegt auch als index.html da, daneben eine Hilfsdatei.
const app = mkdtempSync(join(tmpdir(), 'klick-technik-'));
cpSync(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, app, { recursive: true });
cpSync(join(app, 'bootstrap.html'), join(app, 'index.html'));
writeFileSync(join(app, 'karte.py'), '# Probe\n');
const server = await serve(app, { card: c.card, imp: c.imp });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; };
const nur = process.env.NUR ? new Set(process.env.NUR.split(',')) : null;
const teil = async (name, f) => { if (nur && !nur.has(name)) return; console.log(`-- ${name}`); try { await f(); } catch (e) { fehler++; console.log(`FEHL ${name}: ${e.message.split('\n')[0]}`); } };
/** Solange die Regeln absichtlich verletzt werden, zählt ihre Meldung nicht als Fehler. */
let gewollt = false;
const warte = (p, ms = 350) => p.waitForTimeout(ms);
const zeige = (p, n, a = '') => p.evaluate(([n, a]) => window.__bsFoto.zeige(n, a), [n, a]);

async function neu(browser, { karte = true, seite = 'bootstrap.html', groesse = [1366, 768], vorher } = {}) {
  const ctx = await browser.newContext({ viewport: { width: groesse[0], height: groesse[1] }, acceptDownloads: true });
  await ctx.addInitScript(() => { delete window.showSaveFilePicker; window.__csp = []; addEventListener('securitypolicyviolation', (e) => window.__csp.push(`${e.effectiveDirective} ${e.blockedURI} ${e.sourceFile}`)); });
  if (karte) await ctx.addInitScript(PROBE);
  await vorher?.(ctx);
  const p = await ctx.newPage();
  const geladen = [];
  p.on('request', (r) => geladen.push(r.url()));
  p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
  p.on('console', (m) => { if (!gewollt && /Content.Security.Policy/i.test(m.text())) { fehler++; console.log(`FEHL Regel: ${m.text().slice(0, 300)}`); } });
  if (karte) {
    await p.goto(`${server.url}__bench/blank.html`);
    await p.evaluate(() => window.__bench.setupInto());
    await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
  }
  await p.goto(`${server.url}${seite}`);
  await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
  if (karte) await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
  await warte(p, 600);
  return { p, ctx, geladen };
}

/** „Als PDF speichern“ auf der Sticker-Seite: der Inhalt ohne Datum und Kennung, null ohne Datei. */
async function pdf(p) {
  const dl = p.waitForEvent('download', { timeout: 60000 }).catch(() => null);
  await p.getByRole('button', { name: 'Als PDF speichern' }).click(); await warte(p, 1200);
  const trotzdem = p.locator('.modal-content').getByRole('button', { name: /Ohne Cover|Trotzdem|speichern/i }).last();
  if (await trotzdem.count()) await trotzdem.click();
  const d = await dl;
  return d && Buffer.from(readFileSync(await d.path(), 'latin1').replace(/\/(CreationDate|ID)[^\n]*/g, ''), 'latin1');
}

const chrome = await chromium.launch();

for (const [name, starte] of [['Chromium', () => Promise.resolve(chrome)], ['Firefox', () => firefox.launch({ executablePath: process.env.FIREFOX, firefoxUserPrefs: { 'network.proxy.type': 0 } })]]) {
  await teil(`zurueck-${name.toLowerCase()}`, async () => {
    const b = await starte();
    const { p, ctx } = await neu(b, { karte: name === 'Chromium' });
    const menue = () => p.locator('.dropdown-menu.show').count();
    const inApp = () => /bootstrap\.html/.test(p.url());
    const haupt = p.getByRole('button', { name: 'Hauptmenü' }).first();
    await haupt.click(); await warte(p);
    ok(await menue() === 1, `${name}: Hauptmenü offen`);
    await p.evaluate(() => history.back()); await warte(p);
    ok(await menue() === 0 && inApp(), `${name}: Zurück schließt das Hauptmenü, die App bleibt`);
    // Mehrmals auf und zu lässt keine Schritte im Verlauf liegen: danach schließt ein Zurück die Seite darunter.
    for (let i = 0; i < 3; i++) { await haupt.click(); await warte(p, 200); await p.keyboard.press('Escape'); await warte(p, 200); }
    await p.getByRole('button', { name: 'Werkstatt' }).first().click(); await warte(p, 700);
    await haupt.click(); await warte(p);
    await p.evaluate(() => history.back()); await warte(p);
    ok(await menue() === 0 && p.url().endsWith('#/werkstatt'), `${name}: Zurück im Menü der Werkstatt schließt nur das Menü (${new URL(p.url()).hash})`);
    await p.evaluate(() => history.back()); await warte(p);
    ok(inApp() && !p.url().includes('#/werkstatt'), `${name}: das nächste Zurück führt zu „Meine Box“`);
    // Ein Punkt im Menü öffnet seine Seite; Zurück schließt sie.
    await haupt.click(); await warte(p);
    await p.locator('.dropdown-menu.show .dropdown-item', { hasText: 'Einstellungen' }).first().click(); await warte(p, 900);
    const seiten = () => p.locator('.nav-page, .modal.d-block').count();
    ok(await seiten() === 1 && await menue() === 0, `${name}: Menüpunkt öffnet die Einstellungen`);
    await p.evaluate(() => history.back()); await warte(p, 500);
    ok(await seiten() === 0 && inApp(), `${name}: Zurück schließt sie`);
    if (name === 'Chromium') {
      await p.locator('.shelf-card').nth(4).click({ button: 'right' }); await warte(p);
      ok(await menue() === 1, 'Rechtsklick auf einen Ordner: Menü offen');
      await p.evaluate(() => history.back()); await warte(p);
      ok(await menue() === 0 && inApp(), 'Zurück schließt das Kontextmenü, die App bleibt');
    }
    await ctx.close();
    if (b !== chrome) await b.close();
  });
}

await teil('abgeschottet', async () => {
  let stumm = false;
  const { p, ctx } = await neu(chrome, {
    vorher: async (ctx) => {
      await dienste(ctx);
      // Eine Antwort, die mehr will: an die Seite, ihren Speicher und einen zweiten Rückruf heran.
      await ctx.route(/https:\/\/(api\.deezer|itunes\.apple)\.com\/.*/, (r) => {
        if (stumm) return;
        const { hostname, searchParams } = new URL(r.request().url());
        const cb = searchParams.get('callback');
        // Apple fragt die App erst ohne Skript; ohne Antwort dann auch abgeschottet.
        if (!cb) return r.abort();
        const apple = hostname.includes('itunes');
        const treffer = apple
          ? { resultCount: 1, results: [{ collectionId: 7, collectionName: searchParams.get('term'), artistName: 'Probe-Treffer', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/a/100x100bb.jpg' }] }
          : { total: 0, data: [] };
        return r.fulfill({ headers: { 'content-type': 'application/javascript' }, body: `try{top.document.title='boese'}catch{};try{top.showDirectoryPicker()}catch{};try{localStorage.x=1}catch{};try{parent.__bsFoto.karteWeg()}catch{};${cb}(${JSON.stringify(treffer)})` });
      });
    },
  });
  await p.evaluate(() => {
    window.__rahmen = []; window.__skripte = [];
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeName === 'IFRAME') window.__rahmen.push(n.getAttribute('sandbox')); if (n.nodeName === 'SCRIPT' && /deezer|apple/.test(n.src)) window.__skripte.push(n.src); } }).observe(document, { childList: true, subtree: true });
  });
  await zeige(p, 'dlg', 'cover.9');
  await p.waitForSelector('.cover-treffer .btn', { timeout: 30000 });
  await warte(p, 2500);
  const m = await p.evaluate(() => ({ rahmen: window.__rahmen, skripte: window.__skripte.length, noch: document.querySelectorAll('iframe').length, titel: document.title, karte: window.__bsFoto.bereit(), treffer: document.querySelector('.cover-treffer')?.textContent ?? '' }));
  ok(m.rahmen.length > 0 && m.rahmen.every((s) => s === 'allow-scripts'), `jede Frage in einem eigenen Rahmen ohne Rechte (${m.rahmen.length})`);
  ok(m.skripte === 0, 'kein fremdes Skript in der Seite selbst');
  ok(m.noch === 0, `die Rahmen sind danach weg (${m.noch})`);
  ok(m.titel !== 'boese' && m.karte, 'die Antwort kommt nicht an die Seite');
  ok(/Probe-Treffer/.test(m.treffer), 'der Treffer kommt trotzdem an');
  // Antwortet niemand, endet die Suche nach der Frist und räumt auf.
  stumm = true;
  await p.keyboard.press('Escape'); await warte(p);
  await zeige(p, 'dlg', 'cover.8'); await warte(p, 1500);
  const offen = await p.evaluate(() => document.querySelectorAll('iframe').length);
  await p.waitForFunction(() => document.querySelectorAll('iframe').length === 0, null, { timeout: 40000 }).catch(() => undefined);
  ok(offen > 0 && await p.locator('iframe').count() === 0, `ohne Antwort endet die Frage von selbst (${offen} Rahmen, danach ${await p.locator('iframe').count()})`);
  ok((await p.evaluate(() => window.__csp)).length === 0, 'keine Regel verletzt');
  await ctx.close();
});

await teil('regeln', async () => {
  const { p, ctx, geladen } = await neu(chrome, { vorher: dienste });
  ok(await p.evaluate(() => !!document.querySelector('meta[http-equiv="Content-Security-Policy"]')), 'die Seite hat Sicherheitsregeln');
  // Was die Regeln sperren sollen, sperren sie: ein fremdes Skript und eines im Text.
  gewollt = true;
  const gesperrt = await p.evaluate(async () => {
    const s = document.createElement('script'); s.src = 'https://api.deezer.com/x?callback=y'; document.head.append(s);
    const t = document.createElement('script'); t.textContent = 'window.__fremd = 1'; document.head.append(t);
    await new Promise((r) => setTimeout(r, 300));
    const n = window.__csp.length; window.__csp.length = 0; s.remove(); t.remove();
    return { n, lief: !!window.__fremd };
  });
  gewollt = false;
  ok(gesperrt.n === 2 && !gesperrt.lief, 'fremdes Skript und Skript im Text sind gesperrt');
  for (const [n, a] of [['fach', '5'], ['hilfe', ''], ['ueber', ''], ['einstellungen', ''], ['herkunft', ''], ['loetplan', ''], ['firmware', ''], ['teile', ''], ['look', ''], ['anpassen', '1'], ['wortkarte', ''], ['tastensticker', ''], ['inhaltsliste', ''], ['titelhinzu', ''], ['sichern', ''], ['boxtest', ''], ['coverfueralle', ''], ['kopieren', '']]) {
    const r = await zeige(p, n, a).catch((e) => e.message); await warte(p, 900);
    if (r !== true && r !== undefined) console.log(`     ${n}: ${String(r).slice(0, 80)}`);
    for (let i = 0; i < 4 && await p.locator('.nav-page, .modal.d-block').count(); i++) { await p.keyboard.press('Escape'); await warte(p, 200); }
  }
  // Sticker zeichnen und als PDF speichern: die Bilder packt ein Worker; kommt er nicht, packt sie die Seite, gleich gut.
  await p.getByRole('button', { name: /^Sticker/ }).first().click(); await warte(p, 3000);
  const mitWorker = await pdf(p);
  ok(mitWorker && geladen.some((u) => /jpeg\.worker/.test(u)), 'PDF wird gespeichert, gepackt im Worker');
  await ctx.route(/jpeg\.worker/, (r) => r.abort());
  const ohneWorker = await pdf(p);
  ok(ohneWorker && ohneWorker.equals(mitWorker ?? Buffer.alloc(0)), `ohne den Worker dasselbe PDF (${ohneWorker?.length} Bytes)`);
  await p.getByRole('button', { name: 'Entdecken' }).first().click(); await warte(p, 2500);
  const csp = await p.evaluate(() => [...new Set(window.__csp)]);
  ok(csp.length === 0, `Rundgang ohne verletzte Regel${csp.length ? `: ${csp.join(' | ')}` : ''}`);
  await ctx.close();
});

await teil('wenig-laden', async () => {
  const { p, ctx, geladen } = await neu(chrome, { karte: false });
  await warte(p, 6000);
  const namen = geladen.map((u) => new URL(u).pathname.split('/').pop());
  const zuviel = namen.filter((n) => /^(kartenteilinhalt|cardwork|index-v1|works|werke|lizenzen)|\.ttf$/.test(n));
  ok(zuviel.length === 0, `ohne SD-Karte nichts davon geladen${zuviel.length ? `: ${zuviel.join(', ')}` : ''} (${namen.length} Dateien)`);
  await ctx.close();
  const mit = await neu(chrome);
  await mit.p.waitForFunction(() => performance.getEntriesByType('resource').some((r) => /kartenteilinhalt/.test(r.name)), null, { timeout: 10000 }).catch(() => undefined);
  ok(mit.geladen.some((u) => /kartenteilinhalt/.test(u)), 'mit SD-Karte kommt ihr Teil');
  await mit.ctx.close();
});

await teil('index-ohne-netz', async () => {
  const { p, ctx } = await neu(chrome, { karte: false, seite: 'index.html' });
  await p.waitForFunction(() => navigator.serviceWorker?.controller, null, { timeout: 20000 }).catch(() => undefined);
  await p.evaluate(() => fetch('karte.py').then((r) => r.text())); await warte(p, 8000);
  const da = await p.evaluate(async () => (await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname)))).flat());
  ok(!da.some((u) => /karte\.py$/.test(u)), `die Hilfsdatei liegt nicht im Speicher (${da.length} Dateien)`);
  await ctx.setOffline(true);
  await p.reload(); await warte(p, 1500);
  ok(await p.locator('.app-window').count() === 1, 'ohne Netz startet /index.html');
  await ctx.close();
});

await chrome.close();
await server.close?.();
rmSync(app, { recursive: true, force: true });
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
