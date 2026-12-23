// Fensterbilder für die Startseite auf GitHub (bilder-windows.ps1): das ganze Fenster mit Titelleiste.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)(process.env.PW);

let browser;
for (let i = 0; i < 30 && !browser; i++) browser = await chromium.connectOverCDP('http://127.0.0.1:9222').catch(() => new Promise((r) => setTimeout(() => r(null), 1000)));
const p = browser.contexts()[0].pages()[0];
p.setDefaultTimeout(8000);
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const win = (s) => execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; Add-Type '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool MoveWindow(System.IntPtr h,int x,int y,int b,int c,bool r); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h); [System.Runtime.InteropServices.DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(System.IntPtr h,int a,out System.Drawing.Rectangle r,int s);' -Name W -Namespace N -ReferencedAssemblies System.Drawing; $h=(Get-Process Dudelino | Where-Object MainWindowHandle -ne 0).MainWindowHandle; ${s}`]).toString().trim();
const schirm = win('$b=[System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea; "$($b.Width) $($b.Height)"').split(' ').map(Number);
const [b, h] = [Math.min(1294, schirm[0]), Math.min(847, schirm[1])];
console.log('Bildschirm', schirm, 'Fenster', b, h);
win(`[N.W]::MoveWindow($h,${Math.floor((schirm[0] - b) / 2)},${Math.floor((schirm[1] - h) / 2)},${b},${h},$true); [N.W]::SetForegroundWindow($h)`);
async function foto(name) {
  try { execFileSync('taskkill', ['/F', '/IM', 'wsl.exe'], { stdio: 'ignore' }); } catch { /* keins da */ }
  await p.mouse.move(0, 0);
  await p.evaluate(() => document.activeElement?.blur());
  await warte(800);
  // DWMWA_EXTENDED_FRAME_BOUNDS: das Fenster ohne den unsichtbaren Rand. Rectangle liest rechts und unten als Breite und Höhe.
  console.log(name, win(`$r=New-Object System.Drawing.Rectangle; [void][N.W]::DwmGetWindowAttribute($h,9,[ref]$r,16); $w=$r.Width-$r.X; $z=$r.Height-$r.Y; $i=New-Object System.Drawing.Bitmap $w,$z; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($r.X,$r.Y,0,0,$i.Size); $i.Save("$PWD\\bilder\\${name}.png"); $a=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $a.Width,$a.Height; $g=[System.Drawing.Graphics]::FromImage($i); $g.CopyFromScreen(0,0,0,0,$i.Size); $i.Save("$PWD\\bilder\\${name}-ganz.png"); "$w x $z"`));
}
if (!(await p.locator('.shelf-card').first().waitFor({ timeout: 6000 }).then(() => true, () => false))) {
  await p.locator('.row-item', { has: p.getByText('TONUINO', { exact: true }) }).first().click();
  const ja = p.locator('.modal-footer .btn-primary, .modal-footer .btn-danger').last();
  if (await ja.isVisible({ timeout: 1500 }).catch(() => false)) await ja.click();
  await p.locator('.shelf-card').first().waitFor({ timeout: 30000 });
}
await warte(5000);
await foto('windows-regal');
await p.locator('.shelf-card', { hasText: 'Aschenputtel' }).click(); await warte(1500);
await foto('windows-ordner');
await p.keyboard.press('Escape');
await p.locator('.leiste-punkt[aria-label="Sticker drucken"], .leiste-punkt:has-text("Sticker drucken")').first().click(); await warte(7000);
await foto('windows-sticker');
process.exit(0);
