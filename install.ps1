# AvmaDrive installer (Windows).
# Puts the app on this PC (%LOCALAPPDATA%\AvmaDrive) and creates Desktop + Start-menu shortcuts. The shortcuts run a small
# launcher that checks for a new version on every start (offline it just opens the installed copy) and then opens the app
# in its own Microsoft Edge / Google Chrome window. No .exe is installed, so it also works where Windows blocks unsigned
# programs (Application Control / Smart App Control). Updates are automatic; running this command again is never required.
# Usage: irm https://raw.githubusercontent.com/amachitadze/avma-gallery/main/install.ps1 | iex
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$repo = 'amachitadze/avma-gallery'
$dir  = Join-Path $env:LOCALAPPDATA 'AvmaDrive'
$app  = Join-Path $dir 'app'
$name = 'AvmaDrive'
$launcher = Join-Path $dir 'Launch.ps1'

Write-Host 'AvmaDrive: installing...'
New-Item -ItemType Directory -Force -Path $dir | Out-Null

# 1. Launcher (it also downloads and updates the app)
Invoke-WebRequest "https://raw.githubusercontent.com/$repo/main/launcher.ps1" -OutFile $launcher -UseBasicParsing
Write-Host 'Downloading the app...'
& "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File $launcher -Force -NoLaunch
if ($LASTEXITCODE -ne 0) { throw "The app download failed. Check the internet connection and run the command again." }
$browser = (Get-Content (Join-Path $dir 'browser.txt') -ErrorAction SilentlyContinue -Raw)
if (-not $browser) { throw 'Microsoft Edge or Google Chrome was not found. Please install one of them and run this command again.' }
$browser = $browser.Trim()

# 2. Icon (PNG wrapped as .ico)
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

# 3. Shortcuts (Desktop + Start menu): run the launcher without a visible console window
$shell = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) "$name.lnk"),
  (Join-Path ([Environment]::GetFolderPath('Programs')) "$name.lnk")
)
foreach ($t in $targets) {
  $s = $shell.CreateShortcut($t)
  $s.TargetPath   = "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe"
  $s.Arguments    = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$launcher`""
  $s.IconLocation = $ico
  $s.Description  = 'AvmaDrive'
  $s.WorkingDirectory = $dir
  $s.WindowStyle  = 7
  $s.Save()
}

# 4. Uninstaller (your photos and folders are never touched)
@"
Remove-Item "$($targets[0])","$($targets[1])" -Force -ErrorAction SilentlyContinue
Remove-Item "$dir" -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'AvmaDrive removed.'
"@ | Set-Content -Path (Join-Path $dir 'Uninstall.ps1') -Encoding UTF8

Write-Host 'Done. AvmaDrive is installed on this PC (Start menu and Desktop) and updates itself automatically.'
Write-Host 'To remove it: powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\AvmaDrive\Uninstall.ps1"'
Start-Process $browser -ArgumentList ('--app=' + ([Uri](Join-Path $app 'index.html')).AbsoluteUri)
