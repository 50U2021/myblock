# Remove the MyBlock updater (MyBlock itself stays)
Unregister-ScheduledTask -TaskName 'MyBlock Updater' -Confirm:$false -ErrorAction SilentlyContinue
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'MyBlock') -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Removed the MyBlock updater (MyBlock itself is unchanged).'
