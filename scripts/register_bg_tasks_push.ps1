<#
  Task Control Center — PC裏方タスク(AGY-* / Codex* + HANDOFF_LEDGER) push定期タスク登録（30分ごと）
  既存の TCC-Quota-Push と同じ方式（pythonw.exe + DPAPI）。
  使い方: powershell -ExecutionPolicy Bypass -File .\scripts\register_bg_tasks_push.ps1 [-Remove]
#>
param([string]$TaskName = "TCC-BgTasks-Push", [int]$Minutes = 30, [switch]$Remove)
$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Runner = Join-Path $RepoRoot "scripts\run_bg_tasks_push.pyw"
if ($Remove) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false; Write-Host "[OK] removed $TaskName" }
  return
}
if (-not (Test-Path $Runner)) { throw "runner not found: $Runner" }
if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false }
$Pythonw = Join-Path (Split-Path (Get-Command python.exe -ErrorAction Stop).Source -Parent) 'pythonw.exe'
if (-not (Test-Path $Pythonw)) { throw 'pythonw.exe not found beside python.exe' }
$action = New-ScheduledTaskAction -Execute $Pythonw -Argument "`"$Runner`"" -WorkingDirectory $RepoRoot
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes $Minutes) -RepetitionDuration (New-TimeSpan -Days 3650)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Description "PC上のAGY-*/Codex*定期タスク状態とHANDOFF_LEDGER.mdをTask Control Center APIへ30分ごとにpush" -RunLevel Limited | Out-Null
Write-Host "[OK] $TaskName registered: every $Minutes minutes"
