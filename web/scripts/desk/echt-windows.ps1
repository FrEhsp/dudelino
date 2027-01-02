# Dudelino auf einem echten Windows (GitHub): installieren, eine SD-Karte als virtuelles Laufwerk anlegen, starten,
# durchklicken (echt-windows.mjs) und entfernen. Bilder nach bilder/.
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force bilder | Out-Null
$os = Get-CimInstance Win32_OperatingSystem
"$($os.Caption) $($os.Version)" | Tee-Object bilder/system.txt
if (Get-Command Set-DisplayResolution -ErrorAction SilentlyContinue) { Set-DisplayResolution -Width 1920 -Height 1080 -Force }

# Der Rechner von GitHub fragt beim ersten Anmelden nach Datenschutz-Einstellungen, über den ganzen Bildschirm.
reg add 'HKLM\SOFTWARE\Policies\Microsoft\Windows\OOBE' /v DisablePrivacyExperience /t REG_DWORD /d 1 /f | Out-Null
Get-Process | Where-Object { $_.MainWindowTitle } | Format-Table ProcessName, MainWindowTitle | Out-String | Write-Host
Get-Process WWAHost, UserOOBEBroker, CloudExperienceHost*, SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

# Das ganze Bild des Bildschirms, mit Titelleiste und Taskleiste.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Foto($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bild = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  $g = [System.Drawing.Graphics]::FromImage($bild)
  try { $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $bild.Save("$PWD\bilder\$name.png") } catch { "Foto $name ging nicht: $_" }
  $g.Dispose(); $bild.Dispose()
}

$setup = (Get-ChildItem out/*_klein.exe).FullName
# Der Installer, wie man ihn sieht.
$p = Start-Process $setup -PassThru
Start-Sleep 6; Foto 'installer'
Get-Process | Where-Object { $_.Path -eq $setup -or $_.MainWindowTitle -like '*Dudelino*' } | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep 1
Start-Process $setup -ArgumentList '/S' -Wait
$dir = Join-Path $env:LOCALAPPDATA 'Dudelino'
Get-ChildItem $dir | Format-Table Name, Length
$exe = Join-Path $dir 'Dudelino.exe'
if (-not (Test-Path $exe)) { throw 'nicht installiert' }
(Get-Item $exe).VersionInfo | Format-List ProductName, FileDescription, CompanyName, ProductVersion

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
Start-Sleep 12; Foto 'start'
$env:PW = "$env:RUNNER_TEMP\pw\node_modules\playwright-core"
$env:EXE = $exe
Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe'" | Select-Object -First 1 -ExpandProperty CommandLine
node web/scripts/desk/echt-windows.mjs
$code = $LASTEXITCODE

Get-Process Dudelino -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

# Ein echtes CD-Laufwerk von Windows mit einem Abbild darin: erkennen und auswerfen.
$iso = "$env:RUNNER_TEMP\probe.iso"
node web/scripts/desk/probe-cd.mjs iso $iso
$env:CD_LAUFWERK = (Mount-DiskImage -ImagePath $iso -PassThru | Get-Volume).DriveLetter
Start-Process $exe
Start-Sleep 10
node web/scripts/desk/echt-windows-cd.mjs
if ($LASTEXITCODE) { $code = 1 }
Dismount-DiskImage -ImagePath $iso -ErrorAction SilentlyContinue | Out-Null
Get-Process Dudelino -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep 2

# „Jetzt aktualisieren“: das Test-Programm an Stelle des installierten, der Installer dieser Fassung als „neueste“.
if (Test-Path out/Dudelino-proben.exe) {
  $env:RICHTIG = (Get-FileHash $exe -Algorithm SHA256).Hash
  $server = Start-Process node -ArgumentList 'web/scripts/desk/update-server.mjs', "`"$setup`"", (node -p 'require("./package.json").version') -PassThru -NoNewWindow -RedirectStandardOutput bilder/update-server.txt
  $env:DUDELINO_UPDATE = 'http://127.0.0.1:8123'; $env:DUDELINO_UPDATE_VON = '0.6.0'; $env:DUDELINO_UPDATE_KEY = (node web/scripts/desk/update-server.mjs schluessel)
  # Mehrmals: Der Installer kann stehen bleiben, während Dudelino sich noch schließt (installer-hooks.nsh).
  foreach ($runde in 1..5) {
    Get-Process Dudelino -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep 2
    Copy-Item out/Dudelino-proben.exe $exe -Force
    Start-Process $exe
    Start-Sleep 10
    $env:RUNDE = $runde
    node web/scripts/desk/echt-windows-update.mjs
    if ($LASTEXITCODE) { $code = 1; break }
  }
  # Von selbst: leise geladen, beim Schließen installiert.
  foreach ($runde in 1..3) {
    Get-Process Dudelino -ErrorAction SilentlyContinue | Stop-Process -Force
    Start-Sleep 2
    Copy-Item out/Dudelino-proben.exe $exe -Force
    Start-Process $exe
    Start-Sleep 10
    $env:RUNDE = $runde
    node web/scripts/desk/echt-windows-schliessen.mjs
    if ($LASTEXITCODE) { $code = 1; break }
  }
  Stop-Process $server -Force -ErrorAction SilentlyContinue
  Get-Process Dudelino -ErrorAction SilentlyContinue | Stop-Process -Force
  Start-Sleep 2
}
Start-Process (Join-Path $dir 'uninstall.exe') -ArgumentList '/S' -Wait
Start-Sleep 4
if (Test-Path $exe) { 'Nach dem Entfernen liegt das Programm noch da.'; exit 1 }
'Entfernt.'
exit $code
