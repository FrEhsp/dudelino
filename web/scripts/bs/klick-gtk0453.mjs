// Klick-Test für GTK 0.4.53 im Web (Frank 15.11.): „Text an der Seite“ beim Stil Kassette, „Anderes Bild …“ eines
// eigenen Stickers öffnet die Coversuche (mit Piktogramm) und gilt erst mit „Übernehmen“, ein Piktogramm auf seiner
// weißen Platte (1600×1000) füllt den Sticker.
//   LANG=C.UTF-8 DIST=/tmp/bs-end node scripts/bs/klick-gtk0453.mjs   (FOTO=datei.png: Bild des Blatts)
import { chromium } from 'playwright';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch();
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const warte = (p, ms = 300) => p.waitForTimeout(ms);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1, serviceWorkers: 'block' });
await ctx.addInitScript(() => { for (const o of [window, Window.prototype]) { delete o.showOpenFilePicker; delete o.showSaveFilePicker; } });
const p = await ctx.newPage();
// Playwright selbst greift im abgeschotteten Rahmen der Cover-Suche nach dem Service Worker, wenn der gesperrt ist.
p.on('pageerror', (e) => { if (/context is sandboxed/.test(e.message)) return; fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}bootstrap.html`);
await p.waitForFunction(() => window.__bsFoto, null, { timeout: 20000 });
await p.locator('.start-gross, .start-knoepfe .btn:has(.bi-printer)').first().click();
await p.waitForSelector('.sticker-fuss');
await warte(p, 800);

// Ein buntes Bild und ein „Piktogramm“: kleines schwarzes Quadrat in der Mitte einer weißen 1600×1000-Platte.
const png = async (name, w, h, mal) => {
  const b64 = await p.evaluate(([w, h, mal]) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); new Function('x', mal)(x); return c.toDataURL('image/png').split(',')[1]; }, [w, h, mal]);
  return { name, mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') };
};
const bunt = await png('Bunt.png', 400, 300, "x.fillStyle='#2e86c1';x.fillRect(0,0,400,300);x.fillStyle='#fff';x.fillRect(150,100,100,100);");
const platte = await png('Platte.png', 1600, 1000, "x.fillStyle='#fff';x.fillRect(0,0,1600,1000);x.fillStyle='#000';x.fillRect(700,300,200,200);");
const [wahl] = await Promise.all([p.waitForEvent('filechooser'), p.getByText('Eigene Bilder …').first().click()]);
await wahl.setFiles([bunt, platte]);
await p.waitForSelector('.sheet-hit:not(.empty)', { timeout: 30000 });
await warte(p, 2000);

// Das Piktogramm auf der Platte: der Sticker zeigt fast nur Schwarz (kein großer weißer Rand).
const schwarzAnteil = await p.evaluate(() => {
  const hits = [...document.querySelectorAll('.sheet-hit:not(.empty)')];
  const cv = document.querySelector('.sheet canvas, canvas.sheet, .blatt canvas') ?? document.querySelector('canvas');
  if (!cv || hits.length < 2) return -1;
  const r = hits[1].getBoundingClientRect(), cr = cv.getBoundingClientRect();
  const sx = cv.width / cr.width, sy = cv.height / cr.height;
  const d = cv.getContext('2d').getImageData(Math.round((r.left - cr.left) * sx), Math.round((r.top - cr.top) * sy), Math.round(r.width * sx), Math.round(r.height * sy)).data;
  let s = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60) s++;
  return s / (d.length / 4);
});
ok(schwarzAnteil > 0.15, `Piktogramm auf der Platte füllt den Sticker (Schwarz-Anteil ${(schwarzAnteil * 100).toFixed(0)} %, mit Platte wäre es ~4 %)`);
if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });

// „Sticker anpassen“ des bunten Stickers
const feld = (name) => p.locator('.modal').getByLabel(name, { exact: true });
await p.locator('.sheet-hit[data-slot="0"]').click(); await warte(p, 900);
ok(await p.locator('.modal', { hasText: 'Sticker anpassen' }).count() === 1, '„Sticker anpassen“ offen');
const anders = p.locator('.modal button', { hasText: 'Anderes Bild …' });
ok(await anders.count() === 1, 'Knopf „Anderes Bild …“');
await anders.click(); await warte(p, 800);
const suche = p.locator('.modal', { hasText: 'Bild für den Sticker' });
ok(await suche.count() === 1, '„Anderes Bild …“ öffnet die Coversuche');
const text = await suche.innerText();
ok(/Piktogramm/.test(text) && /CD-Cover/.test(text), 'Coversuche mit CD-Cover und Piktogramm');
await suche.locator('.modal-footer button', { hasText: 'Abbrechen' }).click(); await warte(p, 500);
ok(await p.locator('.modal', { hasText: 'Sticker anpassen' }).count() === 1, 'nach Abbrechen wieder „Sticker anpassen“');

// „Text an der Seite“ nur bei Kassette
await feld('Stil').selectOption({ label: 'Klassisch' }); await warte(p, 500);
ok(await p.locator('.modal').getByText('Text an der Seite').count() === 0, 'kein „Text an der Seite“ bei Klassisch');
await feld('Stil').selectOption({ label: 'Kassette' }); await warte(p, 500);
const seite = p.locator('.modal').getByLabel('Text an der Seite');
ok(await seite.count() === 1, '„Text an der Seite“ bei Kassette');
await seite.fill('Meine Reihe'); await warte(p, 300);
await p.locator('.modal .modal-footer button', { hasText: 'Übernehmen' }).click(); await warte(p, 900);
await p.locator('.sheet-hit[data-slot="0"]').click(); await warte(p, 900);
ok(await p.locator('.modal').getByLabel('Text an der Seite').inputValue() === 'Meine Reihe', 'Text an der Seite bleibt nach „Übernehmen“');

await ctx.close();
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles ok');
process.exit(fehler ? 1 : 0);
