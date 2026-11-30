# Install the MyBlock updater on Windows (once). Runs every hour via Task Scheduler. No admin rights needed.
param([string]$Repo = '50U2021/myblock', [string]$Dest = (Split-Path -Parent $PSScriptRoot))
$ErrorActionPreference = 'Stop'
if (-not (Test-Path (Join-Path $Dest 'manifest.json'))) { Write-Host "MyBlock folder not found: $Dest"; exit 1 }
$app = Join-Path $env:LOCALAPPDATA 'MyBlock'
New-Item -ItemType Directory -Force -Path $app | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'myblock-update.ps1') -Destination $app -Force
@{ repo = $Repo; branch = 'main'; dest = (Resolve-Path $Dest).Path } | ConvertTo-Json | Set-Content -Encoding UTF8 -Path (Join-Path $app 'updater.json')
try { Get-ChildItem -Path $Dest -Recurse -File | Unblock-File -ErrorAction SilentlyContinue } catch {}
$script = Join-Path $app 'myblock-update.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
Register-ScheduledTask -TaskName 'MyBlock Updater' -Action $action -Trigger $trigger -Settings $settings -Force | Out-Null
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script
Write-Host ''
Write-Host "Installed. Source: $Repo / Folder: $((Resolve-Path $Dest).Path)"
Write-Host "Checks every hour. Log: $app\updater.log"
Get-Content -Path (Join-Path $app 'updater.log') -Tail 3 -ErrorAction SilentlyContinue
