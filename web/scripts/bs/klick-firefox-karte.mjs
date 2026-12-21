// Klick-Test: Firefox (ohne Ordnerzugriff) schreibt über den Webserver aus starten.sh (webpaket/karte.py) direkt
// auf die SD-Karte (Frank 14.11.: „mach das nur mit dem Startscript“). Die „Karte“ ist eine Kopie der Bench-Karte,
// die karte.py über TONUINO_KARTEN als eingehängte SD-Karte meldet.
// DIST=/tmp/bs-end BENCH_CARD=mia node scripts/bs/klick-firefox-karte.mjs
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { ensureCard } from '../bench/card.mjs';

const c = await ensureCard();
const tmp = mkdtempSync(join(tmpdir(), 'klick-ff-'));
const karte = join(tmp, 'SD-KARTE');
cpSync(c.card, karte, { recursive: true });
const app = join(tmp, 'app');
cpSync(process.env.DIST ?? new URL('../../dist-bs', import.meta.url).pathname, app, { recursive: true });
cpSync(join(app, 'bootstrap.html'), join(app, 'index.html'));
cpSync(new URL('webpaket/karte.py', import.meta.url).pathname, join(app, 'karte.py'));

const server = spawn('python3', [join(app, 'karte.py')], { env: { ...process.env, PORT: '8790', TONUINO_KARTEN: karte, TONUINO_KEIN_BROWSER: '1' } });
const url = await new Promise((ok, nein) => {
  let puffer = '';
  server.stdout.on('data', (d) => { puffer += d; const m = /http:\/\/127\.0\.0\.1:\d+\/index\.html\?karte=\S+/.exec(puffer); if (m) ok(m[0]); });
  server.on('exit', () => nein(new Error('karte.py beendet')));
  setTimeout(() => nein(new Error('karte.py antwortet nicht')), 10000);
});

let fehler = 0;
const ok = (wahr, was) => { console.log(`${wahr ? 'ok  ' : 'FEHL'} ${was}`); if (!wahr) fehler++; return !!wahr; };
const browser = await chromium.launch({ env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' } });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
await ctx.addInitScript(() => {
  delete window.showDirectoryPicker; delete window.showOpenFilePicker; delete window.showSaveFilePicker;
  if (window.DataTransferItem) delete DataTransferItem.prototype.getAsFileSystemHandle;
});
await ctx.route((u) => !u.href.startsWith('http://127.0.0.1:') && /^https?:/.test(u.href), (r) => r.abort());
const p = await ctx.newPage();
p.on('pageerror', (e) => { fehler++; console.log(`SEITENFEHLER ${e.message}`); });

// Ohne Schlüssel kommt niemand an die Karte.
const ohne = await fetch(url.replace(/index\.html.*/, '__karte/karten'));
ok(ohne.status === 403, `ohne Schlüssel: ${ohne.status}`);

await p.goto(url);
await p.getByText('Mias Box').first().waitFor({ timeout: 60000 });
ok(!p.url().includes('karte='), 'Schlüssel steht nicht mehr in der Adresszeile');
const text = (await p.locator('body').innerText()).replace(/\s+/g, ' ');
ok(!/Paket herunterladen|Paket für die SD-Karte/.test(text), 'kein Paket, die Karte ist direkt da');
if (process.env.BILD) await p.screenshot({ path: join(process.env.BILD, 'firefox-karte.png') });

// Neue Titel in einen neuen Ordner: landen direkt auf der „Karte“.
const vorher = new Set(readdirSync(karte));
await p.locator('.app-body').getByRole('button', { name: 'Titel hinzufügen' }).first().click();
const modal = () => p.locator('.modal.d-block').last();
const [wahl] = await Promise.all([p.waitForEvent('filechooser'), modal().getByRole('button', { name: 'Dateien auswählen …' }).click()]);
await wahl.setFiles(readdirSync(c.imp).slice(0, 3).map((n) => join(c.imp, n)));
const uebertragen = modal().getByRole('button', { name: 'Auf die SD-Karte übertragen' });
await uebertragen.waitFor({ timeout: 60000 });
await p.waitForTimeout(800);
await uebertragen.click();
let neu = [];
for (let i = 0; i < 300 && !neu.length; i++) {
  await p.waitForTimeout(200);
  neu = readdirSync(karte).filter((n) => !vorher.has(n) && /^\d\d$/.test(n) && readdirSync(join(karte, n)).length >= 3);
}
ok(neu.length === 1, `neuer Ordner auf der Karte: ${neu.join(', ')}`);
if (neu.length) ok(['001.mp3', '002.mp3', '003.mp3'].every((f) => existsSync(join(karte, neu[0], f))), `001–003.mp3 in ${neu[0]}`);
await p.waitForTimeout(1500);
const nachher = (await modal().innerText().catch(() => '')).replace(/\s+/g, ' ');
console.log(`Dialog: ${nachher.slice(0, 160)}`);
if (process.env.BILD) await p.screenshot({ path: join(process.env.BILD, 'firefox-karte-fertig.png') });

await ctx.close();
await browser.close();
server.kill();
console.log(fehler ? `${fehler} Fehler` : 'alles gut');
process.exit(fehler ? 1 : 0);
