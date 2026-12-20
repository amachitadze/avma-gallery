# AvmaDrive installer (Windows).
# Installs AvmaDrive as a standalone app window using Microsoft Edge (or Google Chrome) that is already on the PC.
# No .exe is downloaded, so it also works on PCs where Windows blocks unsigned programs (Application Control / Smart App Control).
# Usage: irm https://raw.githubusercontent.com/amachitadze/avma-gallery/main/install.ps1 | iex
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$url     = 'https://amachitadze.github.io/avma-gallery/'
$iconUrl = $url + 'assets/icons/icon-192.png'
$dir     = Join-Path $env:LOCALAPPDATA 'AvmaDrive'
$name    = 'AvmaDrive'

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

# 2. Download the icon and wrap it as .ico (PNG inside ICO)
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$png = Join-Path $dir 'icon.png'
$ico = Join-Path $dir 'AvmaDrive.ico'
Invoke-WebRequest $iconUrl -OutFile $png -UseBasicParsing
$bytes = [IO.File]::ReadAllBytes($png)
$ms = New-Object IO.MemoryStream
$bw = New-Object IO.BinaryWriter($ms)
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]1)          # ICONDIR
$bw.Write([byte]192); $bw.Write([byte]192); $bw.Write([byte]0); $bw.Write([byte]0)
$bw.Write([uint16]1); $bw.Write([uint16]32)
$bw.Write([uint32]$bytes.Length); $bw.Write([uint32]22)                     # size, offset
$bw.Write($bytes); $bw.Flush()
[IO.File]::WriteAllBytes($ico, $ms.ToArray())

# 3. Shortcuts: Desktop + Start menu, opening the app in its own window
$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) "$name.lnk"),
  (Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk")
)
foreach ($t in $targets) {
  $s = $shell.CreateShortcut($t)
  $s.TargetPath   = $browser
  $s.Arguments    = "--app=$url"
  $s.IconLocation = $ico
  $s.Description  = 'AvmaDrive'
  $s.WorkingDirectory = $dir
  $s.Save()
}

# 4. Uninstaller
@"
Remove-Item "$($targets[0])","$($targets[1])" -Force -ErrorAction SilentlyContinue
Remove-Item "$dir" -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'AvmaDrive removed.'
"@ | Set-Content -Path (Join-Path $dir 'Uninstall.ps1') -Encoding UTF8

Write-Host 'Done. AvmaDrive is in the Start menu and on the Desktop.'
Write-Host 'To remove it later, run: powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\AvmaDrive\Uninstall.ps1"'
Start-Process $browser -ArgumentList "--app=$url"
