// Klick-Test für GTK 0.4.56 im Web (Frank 15.11.): Cover-Dialog, Reiter „Eigenes Bild“: Link mit „Holen“, Einfügen
// (Strg+V) und Hineinziehen.
//   LANG=C.UTF-8 DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-gtk0456.mjs
import { chromium } from 'playwright';
import { serve, PROBE } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (p, ms = 300) => p.waitForTimeout(ms);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
await ctx.addInitScript(PROBE);
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}__bench/blank.html`);
await p.evaluate(() => window.__bench.setupInto());
await p.waitForFunction(() => window.__benchResult, null, { timeout: 120000 });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.waitForFunction(() => window.__bsFoto.bereit(), null, { timeout: 60000 });
await warte(p, 600);

await p.locator('.shelf-card[aria-label^="03 "]').first().click({ button: 'right' }); await warte(p);
await p.locator('.kontext-menue .dropdown-item', { hasText: 'Cover ändern' }).click(); await warte(p, 800);
const d = p.locator('.modal', { hasText: 'Cover auswählen' });
ok(await d.count() === 1, 'Cover-Dialog offen');
await d.locator('nav button', { hasText: 'Eigenes Bild' }).click(); await warte(p, 400);
const link = d.getByLabel('Link zum Bild oder zur Seite');
const holen = d.getByRole('button', { name: 'Holen' });
ok(await link.count() === 1 && await d.getByRole('button', { name: 'Bild einfügen' }).count() === 1, 'Linkfeld, „Holen“ und „Bild einfügen“');
await link.fill('kein link'); ok(await holen.isDisabled(), '„Holen“ aus ohne https-Link');
await link.fill('https://seite.invalid/album'); await holen.click(); await warte(p, 2500);
const meldung = await d.locator('.text-danger-adw').allInnerTexts();
ok(meldung.some((t) => /rechten Maustaste kopieren|antwortet nicht|kein Bild/.test(t)), `Link geht nicht: ${meldung.join(' / ')}`);

// Strg+V mit einem Bild in der Zwischenablage (als Ereignis, wie der Browser es schickt)
const malen = (farbe) => p.evaluate(async (farbe) => {
  const cv = document.createElement('canvas'); cv.width = 600; cv.height = 600;
  const x = cv.getContext('2d'); x.fillStyle = farbe; x.fillRect(0, 0, 600, 600);
  const b = await new Promise((r) => cv.toBlob(r, 'image/png'));
  window.__bildDatei = new File([b], 'image.png', { type: 'image/png' });
}, farbe);
await malen('#c0392b');
await p.evaluate(() => { const dt = new DataTransfer(); dt.items.add(window.__bildDatei); document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true })); });
await warte(p, 1500);
ok(/Quelle: Eingefügt/.test(await d.locator('.cover-vorschau').innerText()), 'Strg+V: Bild in der Vorschau, „Quelle: Eingefügt“');
ok(await d.getByRole('button', { name: 'Übernehmen' }).isEnabled(), '„Übernehmen“ geht');

// Hineinziehen einer Bilddatei
await malen('#27ae60');
await p.evaluate(() => {
  const ziel = document.querySelector('.modal .cover-eigenes');
  const dt = new DataTransfer(); dt.items.add(new File([window.__bildDatei], 'Mein Cover.png', { type: 'image/png' }));
  ziel.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true }));
  ziel.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
});
await warte(p, 1500);
ok(/Quelle: Datei/.test(await d.locator('.cover-vorschau').innerText()), 'Hineingezogen: „Quelle: Datei“');
await d.getByRole('button', { name: 'Abbrechen' }).click(); await warte(p, 400);

await ctx.close();
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
