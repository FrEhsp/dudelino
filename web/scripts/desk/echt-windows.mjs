// Klickt das installierte Dudelino auf einem echten Windows durch (echt-windows.ps1): über den Debug-Anschluss von
// WebView2, mit dem echten Rust-Teil und einer FAT32-Karte auf T:. Fotos vom ganzen Bildschirm nach bilder/.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);

let fehl = 0;
const ok = (gut, was, dazu = '') => { if (!gut) fehl++; console.log(`${gut ? 'ok  ' : 'FEHL'} ${was}${gut ? '' : ` ${String(dazu).slice(0, 400)}`}`); };
let browser;
for (let i = 0; i < 30 && !browser; i++) browser = await chromium.connectOverCDP('http://127.0.0.1:9222').catch(() => new Promise((r) => setTimeout(() => r(null), 1000)));
if (!browser) { console.log('FEHL kein Debug-Anschluss'); process.exit(1); }
// Der Anschluss ist manchmal schon da, bevor es die Seite gibt.
let p;
for (let i = 0; i < 30 && !p; i++) { p = browser.contexts()[0]?.pages()[0]; if (!p) await new Promise((r) => setTimeout(r, 1000)); }
p.setDefaultTimeout(8000);
p.on('pageerror', (e) => ok(false, 'Fehler der Seite', e.stack));
p.on('console', (m) => { if (m.type() === 'error') console.log('konsole', m.text().slice(0, 300)); });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
/** Ganzer Bildschirm, dazu die Seite allein. */
async function foto(name) {
  // Auf dem ARM-Rechner fragt ein Fenster von WSL, ob es sich aktualisieren darf.
  try { execFileSync('taskkill', ['/F', '/IM', 'wsl.exe'], { stdio: 'ignore' }); } catch { /* keins da */ }
  await warte(700);
  const ps = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save("$PWD\\bilder\\${name}.png")`;
  try { execFileSync('powershell', ['-NoProfile', '-Command', ps]); } catch (e) { console.log(`Bildschirmfoto ${name} ging nicht: ${String(e).slice(0, 200)}`); }
  await p.screenshot({ path: `bilder/${name}-seite.png` }).catch((e) => console.log(String(e).slice(0, 200)));
}
const da = (t, ms = 8000) => p.getByText(t, { exact: false }).first().waitFor({ timeout: ms }).then(() => true, () => false);
const text = () => p.evaluate(() => document.body.innerText);
async function schritt(was, tun) { try { await tun(); } catch (e) { ok(false, was, e); await foto(`fehl-${was.replace(/\W+/g, '-')}`); } }

console.log(await p.evaluate(() => JSON.stringify({ ua: navigator.userAgent, mica: document.documentElement.className, b: innerWidth, h: innerHeight, dpr: devicePixelRatio, schrift: getComputedStyle(document.body).fontFamily, segoe: document.fonts.check("14px 'Segoe UI Variable Text'"), url: location.href })));
await foto('01-startseite');
await schritt('SD-Karte öffnen', async () => {
  if (!(await p.locator('.shelf-card').first().waitFor({ timeout: 6000 }).then(() => true, () => false))) {
    const zeile = p.locator('.row-item', { has: p.getByText('TONUINO', { exact: true }) }).first();
    ok(await zeile.isVisible().catch(() => false), 'das Laufwerk steht zur Wahl', await text());
    await zeile.click();
    const ja = p.locator('.modal-footer .btn-primary, .modal-footer .btn-danger').last();
    if (await ja.isVisible({ timeout: 1500 }).catch(() => false)) { await foto('02-frage'); await ja.click(); }
  }
  ok(await p.locator('.shelf-card').first().waitFor({ timeout: 30000 }).then(() => true, () => false), 'das Regal steht da', await text());
});
await foto('03-regal');
await schritt('Ordner', async () => {
  await p.locator('.shelf-card').nth(1).click();
  ok(await da('Karte einrichten'), 'Ordner offen');
  await foto('04-ordner');
  const feld = p.getByLabel('Name', { exact: true }).first();
  await feld.fill('Testname ä ö ü'); await feld.press('Tab'); await warte(1500);
  ok(existsSync('T:\\tonuino-studio.json') && readFileSync('T:\\tonuino-studio.json', 'utf8').includes('Testname ä ö ü'), 'der neue Name steht auf der Karte');
  await p.locator('.titel-zeile .btn').first().click(); await warte(2500);
  ok(!/ging nicht|Fehler/.test(await text()), 'Anhören ohne Fehlermeldung', await text());
  await foto('05-anhoeren');
});
const punkt = (t) => p.locator(`.leiste-punkt[aria-label="${t}"], .leiste-punkt:has-text("${t}")`).first();
await schritt('Abspielleiste', async () => {
  // Die Rechner bei GitHub haben oft keinen Ton: Dann sagt Dudelino das, und es gibt nichts abzuspielen.
  if (/kein Lautsprecher/.test(await text())) { ok(await p.locator('.spieler-leiste').count() === 0, 'Rechner ohne Lautsprecher: Dudelino sagt es, keine Leiste'); return; }
  const stelle = () => p.evaluate(() => Number(document.querySelector('.spieler-leiste input')?.value ?? -1));
  ok(await p.locator('.spieler-leiste').count() === 1, 'Abspielleiste ist da');
  await punkt('Werkstatt').click(); await warte(1000);
  const a = await stelle(); await warte(1500); const b = await stelle();
  ok(a >= 0 && b > a, `in der Werkstatt läuft der Titel weiter (${a} → ${b})`); await foto('05-leiste-werkstatt');
  await p.locator('.spieler-angabe').click(); await warte(1200);
  ok(await p.locator('.titel-zeile').first().isVisible(), 'Klick in der Leiste öffnet den Ordner');
  await p.getByRole('button', { name: 'Anhören beenden' }).click(); await warte(500);
  ok(await p.locator('.spieler-leiste').count() === 0, 'Anhören beendet, die Leiste ist weg');
});
await schritt('Cover in den MP3-Dateien', async () => {
  const titel = await p.locator('.titel-zeile').count();
  const mitBild = () => readdirSync('T:\\').filter((d) => /^\d\d$/.test(d)).flatMap((d) => readdirSync(`T:\\${d}`).map((f) => readFileSync(`T:\\${d}\\${f}`)).filter((x) => x.subarray(0, 200_000).includes('APIC'))).length;
  const vorher = mitBild();
  await p.getByRole('button', { name: 'Mehr zu den Titeln' }).click(); await p.getByRole('menuitem', { name: /Titel-Infos bearbeiten/ }).click(); await warte(1500);
  const z = p.locator('.cover-in-dateien'); await z.waitFor(); await foto('05-cover-in-dateien');
  await z.getByRole('button', { name: 'Cover einfügen' }).click();
  await p.locator('.modal').last().getByRole('button', { name: /^Speichern/ }).click();
  for (let i = 0; i < 40 && await p.locator('.cover-in-dateien').count(); i++) await warte(500);
  ok(mitBild() - vorher === titel, `das Cover steckt in allen ${titel} Dateien auf der Karte`, `${mitBild()} mit Bild, vorher ${vorher}`);
});
// Im schmalen Fenster liegt der offene Ordner über dem Regal.
await schritt('Rechtsklick', async () => { await p.keyboard.press('Escape'); await warte(600); await p.locator('.shelf-card').nth(3).click({ button: 'right' }); await foto('06-rechtsklick'); await p.keyboard.press('Escape'); });
await schritt('Suche', async () => { await p.keyboard.press('Control+f'); await p.keyboard.type('testalbum'); await foto('07-suche'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); });
// In der schmalen Leiste stehen nur Symbole.
for (const [i, t] of ['Sticker drucken', 'Werkstatt', 'Entdecken', 'Hilfe', 'Einstellungen'].entries()) {
  await schritt(t, async () => { await punkt(t).click(); await warte(t === 'Entdecken' || t === 'Sticker drucken' ? 6000 : 800); await foto(`1${i}-${t.split(' ')[0].toLowerCase()}`); });
}
await schritt('Dunkel', async () => {
  await p.locator('select', { has: p.locator('option', { hasText: 'Dunkel' }) }).first().selectOption({ label: 'Dunkel' });
  await foto('20-dunkel-einstellungen');
  await punkt('Meine Box').click(); await foto('21-dunkel-regal');
  await punkt('Einstellungen').click(); await p.locator('select', { has: p.locator('option', { hasText: 'Dunkel' }) }).first().selectOption({ label: 'Automatisch' });
});
await schritt('Lötplan', async () => { await punkt('Werkstatt').click(); await p.getByText('Lötplan', { exact: true }).first().click(); await warte(5000); await foto('22-loetplan'); ok(await p.evaluate(() => { const i = document.querySelector('.lp-plan img, .lp-plan svg'); return !!i && (!i.matches('img') || i.naturalWidth > 0); }), 'der Plan ist da', await text()); await p.keyboard.press('Escape'); });
await schritt('Karte einrichten', async () => { await punkt('Meine Box').click(); await warte(800); await p.getByRole('button', { name: 'Mehr zur Box' }).click(); await p.getByRole('menuitem', { name: 'Karte einrichten …' }).click(); await warte(1200); await foto('23-karte'); await p.keyboard.press('Escape'); });
await schritt('Über Dudelino', async () => { await punkt('Einstellungen').click(); await warte(800); await p.locator('.list-group-item', { hasText: 'Über Dudelino' }).click(); await warte(800); await foto('24-ueber'); await p.keyboard.press('Escape'); });
await schritt('Titel hinzufügen', async () => {
  // Der Dateidialog von Windows: kommt er, liegt er über dem Fenster; Escape schließt ihn.
  await punkt('Meine Box').click(); await p.locator('.btn-primary', { hasText: 'Titel hinzufügen' }).first().click(); await warte(2500); await foto('25-hinzufuegen');
  execFileSync('powershell', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{ESC}')"]);
  await warte(800);
  await p.keyboard.press('Escape');
});
await schritt('Zweiter Start', async () => {
  const z = spawn(process.env.EXE, [], { stdio: 'ignore' });
  const aus = await Promise.race([new Promise((r) => z.on('exit', () => r(true))), warte(10000).then(() => false)]);
  ok(aus, 'ein zweiter Start öffnet kein zweites Fenster');
});
for (const [b, h] of [[1024, 700], [760, 560]]) {
  await schritt(`Fenster ${b}`, async () => {
    const ps = `Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h,int x,int y,int b,int c,bool r);' -Name W -Namespace N; $h=(Get-Process Dudelino | Where-Object MainWindowHandle -ne 0).MainWindowHandle; [N.W]::MoveWindow($h,40,40,${b},${h},$true)`;
    execFileSync('powershell', ['-NoProfile', '-Command', ps]);
    await punkt('Meine Box').click(); await foto(`30-fenster-${b}`);
  });
}
// Was Windows vor dem Herunterfahren fragt (WM_QUERYENDSESSION): ruht das Schreiben, sagt Dudelino ja; schreibt es, nein und fragt.
await schritt('Herunterfahren', async () => {
  const frag = () => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern System.IntPtr SendMessage(System.IntPtr h,uint m,System.IntPtr w,System.IntPtr l);' -Name S -Namespace N; $h=(Get-Process Dudelino | Where-Object MainWindowHandle -ne 0).MainWindowHandle; [N.S]::SendMessage($h,0x11,0,0)`]).toString().trim();
  await p.evaluate(() => { const t = window.__TAURI_INTERNALS__; return t.invoke('plugin:event|listen', { event: 'tauri://close-requested', target: { kind: 'Window', label: 'main' }, handler: t.transformCallback(() => { window.__gefragt = 1; }) }); });
  ok(frag() === '1', 'Herunterfahren geht, wenn nichts schreibt');
  await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('beenden_halten', { an: true })); await warte(500);
  const nein = frag(); await warte(1000);
  ok(nein === '0' && await p.evaluate(() => window.__gefragt === 1), 'beim Schreiben hält Dudelino das Herunterfahren auf und fragt', nein);
  await p.evaluate(() => window.__TAURI_INTERNALS__.invoke('beenden_halten', { an: false })); await warte(500);
});
await schritt('Auswerfen', async () => { await punkt('Meine Box').click(); await warte(800); const a = p.getByRole('button', { name: 'SD-Karte auswerfen' }).first(); if (await a.isVisible().catch(() => false)) { await a.click(); await warte(4000); await foto('31-ausgeworfen'); console.log('nach dem Auswerfen:', (await text()).slice(-200).replace(/\n/g, ' | ')); } else console.log('Auswerfen steht bei dieser Karte nicht da.'); });
writeFileSync('bilder/ergebnis.txt', `${fehl} Fehler\n`);
console.log(`${fehl} Fehler`);
process.exit(fehl ? 1 : 0);
