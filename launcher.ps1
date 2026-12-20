# AvmaDrive launcher (Windows). The Desktop / Start-menu shortcut runs this file.
# 1. asks GitHub (about 0.3 s) whether a newer version exists, 2. if so downloads it into %LOCALAPPDATA%\AvmaDrive\app,
# 3. opens the app in its own Edge/Chrome window. Offline, or if anything fails, the installed copy simply opens.
param([switch]$NoLaunch, [switch]$Force)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repo  = 'amachitadze/avma-gallery'
$dir   = if ($env:AVMA_HOME) { $env:AVMA_HOME } else { Join-Path $env:LOCALAPPDATA 'AvmaDrive' }
$app   = Join-Path $dir 'app'
$stamp = Join-Path $dir 'version.txt'
New-Item -ItemType Directory -Force -Path $dir | Out-Null

function Find-Browser {
  @(
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
  ) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
}

function Get-LatestSha {
  try {
    $r = Invoke-RestMethod "https://api.github.com/repos/$repo/commits/main" -Headers @{ Accept = 'application/vnd.github.sha'; 'User-Agent' = 'AvmaDrive' } -TimeoutSec 4
    $s = ([string]$r).Trim()
    if ($s -match '^[0-9a-f]{40}$') { return $s }
  } catch { }
  return $null
}

# Downloads the given commit (or branch) and swaps the local copy. The old copy stays if anything goes wrong.
function Update-App([string]$ref, [string]$stampValue) {
  $tmp = Join-Path $env:TEMP ('avmadrive-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp 'app.zip'
    Invoke-WebRequest "https://github.com/$repo/archive/$ref.zip" -OutFile $zip -UseBasicParsing -TimeoutSec 120
    Expand-Archive $zip -DestinationPath $tmp -Force
    $src = Get-ChildItem $tmp -Directory | Where-Object { Test-Path (Join-Path $_.FullName 'web\index.html') } | Select-Object -First 1
    if (-not $src) { throw 'The downloaded package does not contain the app.' }
    $new = Join-Path $dir 'app.new'
    if (Test-Path $new) { Remove-Item $new -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $new | Out-Null
    foreach ($item in 'index.html', 'manifest.webmanifest', 'sw.js', 'assets') {
      $p = Join-Path (Join-Path $src.FullName 'web') $item
      if (Test-Path $p) { Copy-Item $p -Destination $new -Recurse -Force }
    }
    $old = Join-Path $dir 'app.old'
    if (Test-Path $old) { Remove-Item $old -Recurse -Force }
    if (Test-Path $app) { Move-Item $app $old }
    try { Move-Item $new $app } catch { if (Test-Path $old) { Move-Item $old $app }; throw }
    Remove-Item $old -Recurse -Force -ErrorAction SilentlyContinue
    Set-Content -Path $stamp -Value $stampValue -Encoding ASCII
    $l = Join-Path $src.FullName 'launcher.ps1'   # the launcher updates itself too (used from the next start)
    if (Test-Path $l) { Copy-Item $l (Join-Path $dir 'Launch.ps1') -Force -ErrorAction SilentlyContinue }
  } finally {
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

$browser = Find-Browser
if ($browser) { Set-Content -Path (Join-Path $dir 'browser.txt') -Value $browser -Encoding UTF8 }
$hasApp = Test-Path (Join-Path $app 'index.html')
$have = if (Test-Path $stamp) { (Get-Content $stamp -Raw).Trim() } else { '' }
$latest = Get-LatestSha

try {
  if ($latest -and ($Force -or -not $hasApp -or $latest -ne $have)) { Update-App $latest $latest }
  elseif (-not $latest -and ($Force -or -not $hasApp)) { Update-App 'refs/heads/main' '' }
} catch {
  if (-not (Test-Path (Join-Path $app 'index.html'))) { throw }   # no copy to fall back to
}

if ($NoLaunch) { return }
if (-not $browser) { throw 'Microsoft Edge or Google Chrome was not found.' }
Start-Process $browser -ArgumentList ('--app=' + ([Uri](Join-Path $app 'index.html')).AbsoluteUri)
