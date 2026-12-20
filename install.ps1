# AvmaDrive installer / updater (Windows).
# Copies the app to this PC (%LOCALAPPDATA%\AvmaDrive\app) and opens it from there as a standalone window using the
# Microsoft Edge (or Google Chrome) already on the PC. No .exe is installed, so it also works where Windows blocks
# unsigned programs (Application Control / Smart App Control). Run it again any time to update.
# Usage: irm https://raw.githubusercontent.com/amachitadze/avma-gallery/main/install.ps1 | iex
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$zipUrl = 'https://github.com/amachitadze/avma-gallery/archive/refs/heads/main.zip'
$dir    = Join-Path $env:LOCALAPPDATA 'AvmaDrive'
$app    = Join-Path $dir 'app'
$name   = 'AvmaDrive'

Write-Host 'AvmaDrive: installing...'

# 1. Find a browser that is already installed
$candidates = @(
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
  "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
)
$browser = $candidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $browser) { throw 'Microsoft Edge or Google Chrome was not found. Please install one of them and run this command again.' }

# 2. Download the app and copy it to this PC (the old copy is kept if the download fails)
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$tmp = Join-Path $env:TEMP ('avmadrive-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'app.zip'
  Write-Host 'Downloading the app...'
  Invoke-WebRequest $zipUrl -OutFile $zip -UseBasicParsing
  Expand-Archive $zip -DestinationPath $tmp -Force
  $src = Get-ChildItem $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'web\index.html') } | Select-Object -First 1
  if (-not $src) { throw 'The downloaded package does not contain the app.' }
  $new = Join-Path $dir 'app.new'
  if (Test-Path $new) { Remove-Item $new -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $new | Out-Null
  foreach ($item in 'index.html','manifest.webmanifest','sw.js','assets') {
    $p = Join-Path (Join-Path $src.FullName 'web') $item
    if (Test-Path $p) { Copy-Item $p -Destination $new -Recurse -Force }
  }
  if (Test-Path $app) { Remove-Item $app -Recurse -Force }
  Move-Item $new $app
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

# 3. Icon (PNG wrapped as .ico)
$ico = Join-Path $dir 'AvmaDrive.ico'
$bytes = [IO.File]::ReadAllBytes((Join-Path $app 'assets\icons\icon-192.png'))
$ms = New-Object IO.MemoryStream
$bw = New-Object IO.BinaryWriter($ms)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]1)
$bw.Write([byte]192); $bw.Write([byte]192); $bw.Write([byte]0); $bw.Write([byte]0)
$bw.Write([uint16]1); $bw.Write([uint16]32)
$bw.Write([uint32]$bytes.Length); $bw.Write([uint32]22)
$bw.Write($bytes); $bw.Flush()
[IO.File]::WriteAllBytes($ico, $ms.ToArray())

# 4. Shortcuts (Desktop + Start menu) that open the local copy in its own window
$appUrl = ([Uri](Join-Path $app 'index.html')).AbsoluteUri
$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) "$name.lnk"),
  (Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk")
)
foreach ($t in $targets) {
  $s = $shell.CreateShortcut($t)
  $s.TargetPath   = $browser
  $s.Arguments    = "--app=$appUrl"
  $s.IconLocation = $ico
  $s.Description  = 'AvmaDrive'
  $s.WorkingDirectory = $dir
  $s.Save()
}

# 5. Uninstaller (your photos and folders are never touched)
@"
Remove-Item "$($targets[0])","$($targets[1])" -Force -ErrorAction SilentlyContinue
Remove-Item "$dir" -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'AvmaDrive removed.'
"@ | Set-Content -Path (Join-Path $dir 'Uninstall.ps1') -Encoding UTF8

Write-Host 'Done. AvmaDrive is installed on this PC (Start menu and Desktop).'
Write-Host 'To update, run the install command again. To remove it: powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\AvmaDrive\Uninstall.ps1"'
Start-Process $browser -ArgumentList "--app=$appUrl"
