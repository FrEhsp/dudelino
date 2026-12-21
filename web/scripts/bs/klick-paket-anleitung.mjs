// Klick-Test „Paket auf die SD-Karte bringen“ in Firefox (ohne Ordnerzugriff), Frank 14.11. „viel zu aufwändig“:
// kein Terminal unter Linux und Windows, ein Schritt im Dateimanager, keine FAT32-Warnung bei einer Karte, die die Box schon liest.
// DIST=/tmp/bs-st node scripts/bs/klick-paket-anleitung.mjs   (BILD=<ordner> für Bildschirmfotos)
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { serve } from '../bench/server.mjs';
import { ensureCard } from '../bench/card.mjs';

const dir = mkdtempSync(join(tmpdir(), 'klick-paket-'));
mkdirSync(join(dir, 'p', '05'), { recursive: true });
writeFileSync(join(dir, 'p', '05', '001.mp3'), Buffer.alloc(4096, 1));
const ZIP = 'TonUINO-Paket-1411-1530-7KQ.zip';
execFileSync('zip', ['-qr', join(dir, ZIP), '05'], { cwd: join(dir, 'p') });

const c = await ensureCard();
const server = await serve(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, { card: c.card, imp: c.imp });
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  delete window.showDirectoryPicker; delete window.showOpenFilePicker; delete window.showSaveFilePicker;
  if (window.DataTransferItem) delete DataTransferItem.prototype.getAsFileSystemHandle;
});
await ctx.route((u) => !u.href.startsWith(server.url) && /^https?:/.test(u.href), (r) => r.abort());
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });
await p.goto(`${server.url}bootstrap.html#/werkstatt`);
await p.waitForTimeout(2500);
await p.getByText('Sichern und umziehen').first().click();
await p.waitForTimeout(600);
await p.getByText('Paket auf die SD-Karte bringen').first().click();
await p.waitForTimeout(600);
const [wahl] = await Promise.all([p.waitForEvent('filechooser'), p.locator('.modal.d-block').last().getByRole('button', { name: 'Paket auswählen' }).click()]);
await wahl.setFiles(join(dir, ZIP));
const m = p.locator('.modal.d-block').last();
await m.locator('.paket-schritte').waitFor({ timeout: 15000 });
for (const os of ['Linux', 'Windows', 'Mac']) {
  await m.getByRole('tab', { name: os }).click();
  await p.waitForTimeout(300);
  const t = (await m.innerText()).replace(/\s+/g, ' ');
  const schritte = await m.locator('.paket-schritt').count();
  console.log(`${os}: ${schritte} Schritte`);
  ok(!/FAT32/.test(t), `${os}: keine FAT32-Warnung`);
  if (os !== 'Mac') {
    ok(!/Terminal|unzip|python/.test(t), `${os}: kein Terminal, kein unzip, kein python3`);
    ok(schritte <= 7, `${os}: kurze Schritte (${schritte})`);
    ok(/Oben auf „Entpacken“|Oben auf „Alle extrahieren“/.test(t), `${os}: Entpacken mit Bordmitteln`);
  }
  ok(/In Chrome oder Edge geht es ohne Paket direkt auf die SD-Karte|Am Mac geht es in Chrome ohne Paket/.test(t), `${os}: Hinweis auf Chrome/Edge`);
  if (process.env.BILD) await p.screenshot({ path: join(process.env.BILD, `paket-${os.toLowerCase()}.png`) });
}
await ctx.close();
await browser.close();
await server.close();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
