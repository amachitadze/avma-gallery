# AvmaDrive installer: downloads the latest release from GitHub, verifies SHA256 and installs.
# Usage: irm https://raw.githubusercontent.com/amachitadze/avma-gallery/main/install.ps1 | iex
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$repo = 'amachitadze/avma-gallery'
Write-Host 'AvmaDrive: looking for the latest version...'
$rel  = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers @{ 'User-Agent' = 'AvmaDrive-Installer' }
$exe  = $rel.assets | Where-Object { $_.name -eq 'AvmaDrive-Setup.exe' } | Select-Object -First 1
if (-not $exe) { throw 'AvmaDrive-Setup.exe was not found in the latest release.' }
$sha  = $rel.assets | Where-Object { $_.name -eq 'AvmaDrive-Setup.exe.sha256' } | Select-Object -First 1
$tmp  = Join-Path $env:TEMP 'AvmaDrive-Setup.exe'
Write-Host "Downloading $($rel.tag_name)..."
Invoke-WebRequest $exe.browser_download_url -OutFile $tmp -UseBasicParsing
if ($sha) {
  $want = (Invoke-RestMethod $sha.browser_download_url).ToString().Trim().ToLower()
  $got  = (Get-FileHash $tmp -Algorithm SHA256).Hash.ToLower()
  if ($want -ne $got) { Remove-Item $tmp -Force; throw 'Checksum mismatch. Installation aborted.' }
  Write-Host 'Checksum OK.'
}
Write-Host 'Installing...'
Start-Process $tmp -Wait
Remove-Item $tmp -Force -ErrorAction SilentlyContinue
Write-Host 'Done. AvmaDrive is in the Start menu and on the Desktop.'
