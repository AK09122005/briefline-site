# Registers (or refreshes) the Windows Scheduled Task that keeps Briefline live.
# Runs update-site.ps1 every 5 minutes for the current user while they are signed in.
# Re-run this file any time to restore the task.
$ErrorActionPreference = 'Stop'
$taskName = 'Briefline News Auto-Update'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$script = Join-Path $root 'update-site.ps1'
if (-not (Test-Path $script)) { throw "Missing wrapper script: $script" }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`"" `
  -WorkingDirectory $root

# First run two minutes from now (staggered after the WorldAtlas task), then every 5 minutes.
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) `
  -RepetitionInterval (New-TimeSpan -Minutes 5)

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 20)

Register-ScheduledTask -TaskName $taskName `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description 'Briefline news: every 5 minutes fetch publisher feeds (conditional GET) and rebuild + deploy to Firebase Hosting only when new stories were added.' `
  -Force | Out-Null

$task = Get-ScheduledTask -TaskName $taskName
$info = Get-ScheduledTaskInfo -TaskName $taskName
Write-Output ("Registered task '{0}' | state: {1} | next run: {2}" -f $task.TaskName, $task.State, $info.NextRunTime)
Write-Output ("Action: {0} {1}" -f $task.Actions[0].Execute, $task.Actions[0].Arguments)
