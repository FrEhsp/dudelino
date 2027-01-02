// Updates von selbst auf dem echten Windows: das Test-Programm (echt-windows.ps1) lädt den Installer von
// update-server.mjs leise und installiert ihn beim Schließen, ohne Fenster und ohne neu zu starten.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const { chromium } = createRequire(import.meta.url)(process.env.PW);
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const RUNDE = Number(process.env.RUNDE ?? 1);
let fehl = 0;
const ok = (w, was, mehr = '') => { if (!w) fehl++; console.log(`${w ? 'ok  ' : 'FEHL'} Von selbst, Runde ${RUNDE}: ${was} ${w ? '' : mehr}`); };
const ps = (b) => execFileSync('powershell', ['-NoProfile', '-Command', b]).toString().trim();
const summe = () => { try { return createHash('sha256').update(readFileSync(process.env.EXE)).digest('hex').toUpperCase(); } catch { return ''; } };
const pids = () => ps('(Get-Process Dudelino -ErrorAction SilentlyContinue).Id -join ","');
// Wie der Klick auf das X. Das Programm endet danach selbst.
const schliessen = async () => {
  ps('Get-Process Dudelino | ForEach-Object { [void]$_.CloseMainWindow() }');
  for (let i = 0; i < 20 && pids(); i++) await warte(500);
  return !pids();
};

const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
const p = b.contexts()[0].pages()[0];
await p.route('https://api.github.com/**', (r) => r.fulfill({ json: { tag_name: 'v9.9.9', html_url: 'https://github.com/FrEhsp/dudelino/releases', assets: [] }, headers: { 'access-control-allow-origin': '*' } }));
await fetch(`http://127.0.0.1:8123/modus/${RUNDE === 1 ? 'unterschrift' : 'gut'}`);
await p.evaluate(() => { localStorage.setItem('tonuino-studio:auto-update', 'on'); localStorage.removeItem('tonuino-studio:auto-update-told'); });
await p.reload();
const meldung = () => p.getByText('ist geladen und wird beim Schließen installiert').first();
if (RUNDE === 1) {
  // Die Prüfsummen sind nicht vom Projekt unterschrieben: nichts wird geladen, der Hinweis kommt.
  await p.getByRole('button', { name: 'Jetzt aktualisieren' }).waitFor({ timeout: 40000 }).then(() => ok(true, 'falsche Unterschrift, der Hinweis kommt'), () => ok(false, 'falsche Unterschrift, der Hinweis kommt'));
  ok(await schliessen(), 'das Programm schließt sich');
  await warte(15000);
  ok(summe() !== process.env.RICHTIG, 'falsche Unterschrift, beim Schließen wird nichts installiert');
  process.exit(fehl ? 1 : 0);
}
await meldung().waitFor({ timeout: 60000 }).then(() => ok(true, 'geladen'), async () => ok(false, 'geladen', await p.evaluate(() => document.body.innerText)));
await p.screenshot({ path: `bilder/42-von-selbst-${RUNDE}.png` });
ok(await schliessen(), 'das Programm schließt sich');
const start = Date.now();
let ablauf = '';
const lies = () => { try { return readFileSync(`${tmpdir()}/Dudelino-Update.log`, 'utf8'); } catch { return ''; } };
for (let i = 0; i < 90 && !(summe() === process.env.RICHTIG && /done/.test((ablauf = lies()))); i++) await warte(1000);
console.log(`Runde ${RUNDE}: ${Math.round((Date.now() - start) / 1000)} s\n${ablauf}`);
ok(summe() === process.env.RICHTIG && /done/.test(ablauf), 'beim Schließen installiert');
await warte(5000);
ok(!pids(), 'Dudelino startet nicht von selbst');
ok(!ps('(Get-Process Dudelino-Windows* -ErrorAction SilentlyContinue).Id -join ","'), 'der Installer ist fertig');
process.exit(fehl ? 1 : 0);
