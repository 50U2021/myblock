# MyBlock updater (Windows). Task Scheduler runs this every hour.
# If the version of manifest.json on GitHub differs from the local one, download the new version
# and replace the MyBlock folder. MyBlock notices the change and reloads itself.
param([string]$Conf = (Join-Path $env:LOCALAPPDATA 'MyBlock\updater.json'))
$ErrorActionPreference = 'Stop'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}
$c = Get-Content -Raw -Encoding UTF8 -Path $Conf | ConvertFrom-Json
$repo = $c.repo
$branch = if ($c.branch) { $c.branch } else { 'main' }
$dest = $c.dest
$log = if ($c.log) { $c.log } else { Join-Path (Split-Path -Parent $Conf) 'updater.log' }
function Write-Log([string]$m) { Add-Content -Encoding UTF8 -Path $log -Value ('{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }
function Get-Ver([string]$path) { try { (Get-Content -Raw -Encoding UTF8 -Path $path | ConvertFrom-Json).version } catch { '' } }
function To-Ver($body) { if ($body -is [string]) { try { ($body | ConvertFrom-Json).version } catch { '' } } else { $body.version } }

$api = if ($c.apiUrl) { $c.apiUrl } else { "https://api.github.com/repos/$repo/contents/manifest.json?ref=$branch" }
$raw = if ($c.rawBase) { $c.rawBase } else { "https://raw.githubusercontent.com/$repo/$branch" }
$zipUrl = if ($c.zipUrl) { $c.zipUrl } else { "https://codeload.github.com/$repo/zip/refs/heads/$branch" }
$headers = @{ 'User-Agent' = 'MyBlock-updater'; 'Accept' = 'application/vnd.github.raw' }

$local = Get-Ver (Join-Path $dest 'manifest.json')
$remote = ''
# GitHub API first (raw.githubusercontent.com can serve a copy up to 5 minutes old), raw as a fallback
try { $remote = To-Ver (Invoke-RestMethod -Uri $api -Headers $headers -UseBasicParsing -TimeoutSec 30) } catch {}
if (-not $remote) { try { $remote = To-Ver (Invoke-RestMethod -Uri "$raw/manifest.json" -UseBasicParsing -TimeoutSec 30) } catch {} }
if (-not $remote) { Write-Log 'check failed (network)'; exit 0 }
if ($remote -eq $local) { Write-Log "up to date ($local)"; exit 0 }

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('myblock-' + [Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
try {
  $zip = Join-Path $tmp 'src.zip'
  try { Invoke-WebRequest -Uri $zipUrl -OutFile $zip -UseBasicParsing -TimeoutSec 300 } catch { Write-Log 'download failed'; exit 0 }
  try { Expand-Archive -Path $zip -DestinationPath (Join-Path $tmp 'x') -Force } catch { Write-Log 'unzip failed'; exit 0 }
  $m = Get-ChildItem -Path (Join-Path $tmp 'x') -Filter manifest.json -Recurse -Depth 1 | Select-Object -First 1
  if (-not $m) { Write-Log 'manifest.json missing'; exit 0 }
  $new = $m.DirectoryName
  $got = Get-Ver $m.FullName
  if ($got -ne $remote) { Write-Log "version mismatch ($got / $remote)"; exit 0 }
  if (-not (Test-Path (Join-Path $new 'src/background.js'))) { Write-Log 'files missing'; exit 0 }
  New-Item -ItemType Directory -Force -Path $dest | Out-Null
  $destFull = (Resolve-Path $dest).Path.TrimEnd('\', '/')
  # copy everything new
  Get-ChildItem -Path $new -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($new.Length).TrimStart('\', '/')
    $to = Join-Path $destFull $rel
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
    Copy-Item -LiteralPath $_.FullName -Destination $to -Force
  }
  # remove files that no longer exist (keep Chrome's _metadata)
  $keep = @{}
  Get-ChildItem -Path $new -Recurse -File | ForEach-Object { $keep[$_.FullName.Substring($new.Length).TrimStart('\', '/').Replace('\', '/')] = $true }
  Get-ChildItem -Path $destFull -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($destFull.Length).TrimStart('\', '/').Replace('\', '/')
    if (-not $rel.StartsWith('_metadata/') -and -not $keep.ContainsKey($rel)) { Remove-Item -LiteralPath $_.FullName -Force }
  }
  try { Get-ChildItem -Path $destFull -Recurse -File | Unblock-File -ErrorAction SilentlyContinue } catch {}
  Write-Log "updated: $local -> $remote"
  # update this updater too (PowerShell has already read the whole script, so overwriting is safe)
  $newSelf = Join-Path $destFull 'updater/myblock-update.ps1'
  if ($PSCommandPath -and (Test-Path $newSelf) -and ((Get-FileHash $newSelf).Hash -ne (Get-FileHash $PSCommandPath).Hash)) {
    Copy-Item -LiteralPath $newSelf -Destination $PSCommandPath -Force
    Write-Log 'updater updated'
  }
} finally {
  Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
