// „Jetzt aktualisieren“ auf dem echten Windows: das installierte Programm ist gegen das Test-Programm getauscht
// (echt-windows.ps1), der Installer der Fassung kommt von update-server.mjs. Am Ende läuft wieder die richtige.
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';

const { chromium } = createRequire(import.meta.url)(process.env.PW);
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const RUNDE = Number(process.env.RUNDE ?? 1);
let fehl = 0;
const ok = (w, was, mehr = '') => { if (!w) fehl++; console.log(`${w ? 'ok  ' : 'FEHL'} ${was} ${w ? '' : mehr}`); };
const summe = () => { try { return createHash('sha256').update(readFileSync(process.env.EXE)).digest('hex').toUpperCase(); } catch { return ''; } };
const pids = () => execFileSync('powershell', ['-NoProfile', '-Command', '(Get-Process Dudelino -ErrorAction SilentlyContinue).Id -join ","']).toString().trim();

// Wer die Programmdatei gerade benutzt, nach der Auskunft von Windows.
const wer = () => { try { console.log(execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'web/scripts/desk/wer-benutzt.ps1', process.env.EXE]).toString()); } catch (e) { console.log(String(e.stdout ?? e)); } };

const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
const p = b.contexts()[0].pages()[0];
// Dudelino fragt bei jedem Start: die Antwort nennt die erfundene Fassung, sonst käme die öffentliche.
await p.route('https://api.github.com/**', (r) => r.fulfill({ json: { tag_name: 'v9.9.9', html_url: 'https://github.com/FrEhsp/dudelino/releases', assets: [] }, headers: { 'access-control-allow-origin': '*' } }));
// Hier geht es um den Knopf. Von selbst: echt-windows-schliessen.mjs.
await p.evaluate(() => localStorage.setItem('tonuino-studio:auto-update', 'off'));
await p.evaluate(() => localStorage.setItem('tonuino-studio:update-check', JSON.stringify({ on: true, lastCheck: Date.now(), latest: { version: '9.9.9', url: 'https://github.com/FrEhsp/dudelino/releases' } })));
await p.reload(); await warte(6000);
if (RUNDE === 1) {
  await fetch('http://127.0.0.1:8123/modus/veraendert');
  await p.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
  await p.getByText('stimmt nicht mit der veröffentlichten überein').waitFor({ timeout: 60000 }).then(() => ok(true, 'veränderte Datei abgelehnt'), async () => ok(false, 'veränderte Datei abgelehnt', await p.evaluate(() => document.body.innerText)));
  await p.screenshot({ path: 'bilder/40-update-veraendert.png' });
  ok(summe() !== process.env.RICHTIG && pids(), 'nichts installiert, das Programm läuft weiter');
}
await fetch('http://127.0.0.1:8123/modus/gut');
const alt = pids();
if (RUNDE === 1) {
  // Solange geschrieben wird, tut das Backend nichts, auch wenn die Seite es verlangte.
  await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('beenden_halten', { an: true }));
  ok(await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('update_einspielen').then(() => 'ging', (e) => e.code)) === 'busy', 'beim Schreiben wird nicht installiert');
  await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('beenden_halten', { an: false }));
  await p.getByRole('button', { name: 'Erneut versuchen' }).click();
} else await p.getByRole('button', { name: 'Jetzt aktualisieren' }).click();
let neu = '';
const start = Date.now();
for (let i = 0; i < 170 && !(summe() === process.env.RICHTIG && (neu = pids()) && neu !== alt); i++) {
  if (i === 6 || i === 45) wer();
  await warte(1000);
}
console.log(`Runde ${RUNDE}: ${Math.round((Date.now() - start) / 1000)} s`);
// Was der Installer mitgeschrieben hat (installer-hooks.nsh): Versuch, Fehlernummer beim Öffnen, beim Verschieben.
let ablauf = ''; try { ablauf = readFileSync(`${tmpdir()}/Dudelino-Update.log`, 'utf8'); } catch { /* unten */ }
console.log(ablauf);
ok(/done/.test(ablauf), `Runde ${RUNDE}: der Installer geht den Weg für Updates (installer-hooks.nsh)`);
ok(summe() === process.env.RICHTIG, `Runde ${RUNDE}: das Programm ist jetzt das aus dem Installer`);
ok(neu && neu !== alt, `Runde ${RUNDE}: Dudelino startet von selbst neu`, `${alt} → ${neu}`);
if (fehl) {
  wer();
  // Was im Fenster des Installers steht.
  console.log(execFileSync('powershell', ['-NoProfile', '-Command', "Get-Process wsl, WindowsTerminal -ErrorAction SilentlyContinue | Stop-Process -Force; Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; Get-Process Dudelino-Windows* | ForEach-Object { if ($_.MainWindowHandle -ne 0) { [System.Windows.Automation.AutomationElement]::FromHandle($_.MainWindowHandle).FindAll([System.Windows.Automation.TreeScope]::Subtree, [System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } } }"]).toString());
}
if (!fehl && RUNDE > 1) process.exit(0);
await warte(8000);
execFileSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save(\"$PWD\\bilder\\41-nach-update.png\")"]);
console.log('Update-Ordner:', readdirSync(tmpdir()).filter((x) => x.startsWith('Dudelino-Update')).join(' '));
process.exit(fehl ? 1 : 0);
