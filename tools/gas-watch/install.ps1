# Sets up the hourly gas price check in Windows Task Scheduler for the signed-in user.
$here   = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $here 'check-gas-prices.ps1'
$name   = 'StoreOps Gas Price Watch'

$action   = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$script`"" -WorkingDirectory $here
$start    = (Get-Date).Date.AddHours((Get-Date).Hour + 1)
$trigger  = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Hours 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName $name -Action $action -Trigger $trigger -Settings $settings `
    -Description 'Checks GasBuddy every hour and warns if a station in town is cheaper.' -Force | Out-Null

Write-Host "Installed. It will check every hour from $($start.ToString('h:mm tt'))."
Write-Host "Running a test now..."
Write-Host ""
& $script -Test
