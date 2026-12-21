// Klick-Test Firefox online (ohne Ordnerzugriff, ohne starten.sh): SD-Karte einlesen, Titel dazu, Paket herunterladen,
// Anleitung, „Fertig“ ohne Prüfen (Fable 5.2, 14.11.). Danach ist die Karte zu; beim nächsten Einlesen prüft die App still.
// DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-paket-fertig.mjs   (BILD=<ordner>)
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
await ctx.addInitScript(() => {
  delete window.showDirectoryPicker; delete window.showOpenFilePicker; delete window.showSaveFilePicker;
  if (window.DataTransferItem) delete DataTransferItem.prototype.getAsFileSystemHandle;
});
await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
const modal = () => p.locator('.modal.d-block').last();
await p.goto(`${server.url}bootstrap.html`);
await p.waitForTimeout(2500);
const [ein] = await Promise.all([p.waitForEvent('filechooser'), p.getByRole('button', { name: 'SD-Karte einlesen …' }).first().click()]);
await ein.setFiles(c.card);
await p.getByText('Mias Box').first().waitFor({ timeout: 60000 });
ok(true, 'Karte eingelesen');

await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
const [wahl] = await Promise.all([p.waitForEvent('filechooser'), modal().getByRole('button', { name: 'Dateien auswählen …' }).click()]);
await wahl.setFiles(readdirSync(c.imp).slice(0, 2).map((n) => join(c.imp, n)));
const insPaket = modal().getByRole('button', { name: /Ins Paket|Auf die SD-Karte übertragen/ });
await insPaket.waitFor({ timeout: 60000 });
await p.waitForTimeout(800);
await insPaket.click();
await modal().getByText(/bereit fürs Paket/).waitFor({ timeout: 60000 });
await p.keyboard.press('Escape');
await p.waitForTimeout(800);
// Paket herunterladen (Banner, dann Dialog).
const laden = p.getByRole('button', { name: 'Paket herunterladen' }).last();
await laden.waitFor({ timeout: 30000 });
await laden.click();
await p.waitForTimeout(800);
const zweit = modal().getByRole('button', { name: 'Paket herunterladen' });
const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 60000 }), (await zweit.count()) ? zweit.click() : Promise.resolve()]);
ok(/\.zip$/.test(dl.suggestedFilename()), `Paket: ${dl.suggestedFilename()}`);
await modal().getByText('Paket auf die SD-Karte bringen').first().waitFor({ timeout: 30000 });
await modal().getByRole('tab', { name: 'Linux' }).click();
await p.waitForTimeout(300);
const t = (await modal().innerText()).replace(/\s+/g, ' ');
const schritte = await modal().locator('.paket-schritt').count();
ok(schritte === 6, `Linux: ${schritte} kurze Schritte`);
ok(!/Terminal|prüfen lassen|Paket prüfen/.test(t), 'kein Terminal, kein Pflicht-Prüfen');
ok(/Download-Pfeil/.test(t), 'Entpacken über den Download-Pfeil');
if (process.env.BILD) await p.screenshot({ path: join(process.env.BILD, 'paket-fertig-linux.png') });
await modal().getByRole('tab', { name: 'Windows' }).click();
await p.waitForTimeout(300);
if (process.env.BILD) await p.screenshot({ path: join(process.env.BILD, 'paket-fertig-windows.png') });
await modal().getByRole('button', { name: 'Fertig' }).click();
await p.waitForTimeout(1500);
const danach = (await p.locator('body').innerText()).replace(/\s+/g, ' ');
ok(await p.locator('.modal.d-block').count() === 0, 'Dialog zu');
ok(/SD-Karte einlesen/.test(danach) && !/Mias Box/.test(danach), 'Karte zu, bereit zum nächsten Einlesen');
await ctx.close();
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
