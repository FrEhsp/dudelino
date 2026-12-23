# Fensterbilder von Windows 11 für die Startseite auf GitHub (.github/workflows/bilder.yml), nach bilder/.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force bilder | Out-Null
reg add 'HKLM\SOFTWARE\Policies\Microsoft\Windows\OOBE' /v DisablePrivacyExperience /t REG_DWORD /d 1 /f | Out-Null
Get-Process WWAHost, UserOOBEBroker, CloudExperienceHost*, SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
# Größerer Bildschirm, wenn der Rechner es kann.
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Schirm {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct M {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string n; public ushort a, b, size, extra; public uint fields; public int x, y; public uint o, f;
    public short c, d, e, t, co; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string fn; public ushort lp; public uint bpp, w, h, fl, fr, i1, i2, i3, i4, i5, i6, i7, i8; }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string d, int n, ref M m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref M m, int f);
  public static string Liste() { var s = ""; var m = new M(); m.size = (ushort)Marshal.SizeOf(m); for (int i = 0; EnumDisplaySettings(null, i, ref m); i++) s += m.w + "x" + m.h + " "; return s; }
  public static int Setze(uint w, uint h) { var m = new M(); m.size = (ushort)Marshal.SizeOf(m); EnumDisplaySettings(null, -1, ref m); m.w = w; m.h = h; m.fields = 0x180000; return ChangeDisplaySettings(ref m, 0); }
}
'@
[Schirm]::Liste()
"Umstellen: $([Schirm]::Setze(1920, 1080))"
Start-Sleep 2

$setup = (Get-ChildItem out/*_klein.exe).FullName
Start-Process $setup -ArgumentList '/S' -Wait
$exe = Join-Path $env:LOCALAPPDATA 'Dudelino\Dudelino.exe'

# Eine SD-Karte: 1 GB, FAT32, Laufwerk T:
$vhd = "$env:RUNNER_TEMP\karte.vhd"
@"
create vdisk file="$vhd" maximum=1024 type=expandable
select vdisk file="$vhd"
attach vdisk
create partition primary
format fs=fat32 label=TONUINO quick
assign letter=T
"@ | Set-Content "$env:RUNNER_TEMP\karte.txt"
diskpart /s "$env:RUNNER_TEMP\karte.txt"
tar -xf out/karte.tar -C T:\
Get-ChildItem T:\ | Select-Object -First 5

# Hier läuft alles als Administrator, da zählt nur die Richtlinie, nicht die Umgebungsvariable.
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=9222'
reg add 'HKLM\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments' /v Dudelino.exe /t REG_SZ /d '--remote-debugging-port=9222' /f | Out-Null
# Startmenü und Konsole aus dem Bild.
Get-Process StartMenuExperienceHost, SearchHost, wsl -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
(New-Object -ComObject Shell.Application).MinimizeAll(); Start-Sleep 3
Start-Process $exe
Start-Sleep 12
$env:PW = "$env:RUNNER_TEMP\pw\node_modules\playwright-core"
$env:EXE = $exe
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Select-Object -First 1 -ExpandProperty CommandLine
node scripts/desk/bilder-windows.mjs
exit $LASTEXITCODE
