<#
  ダッシュボードの「AIに指示」の受け取りを、このPCで動かす。
    Kanri-Inbox    5分おき。新しい指示の有無を見るだけ（AIは使わない）。ある時だけ、いまある Codex-Queue-Runner を起こす
    Kanri-Suggest  毎日 07:10 と 13:10。次の一手とおすすめを作る作業を1つ、同じ列へ入れる
    Kanri-Work     毎日 07:40 と 13:40。担当がAIの行を、期限の近い順に3つまで始める
  使い方: powershell -ExecutionPolicy Bypass -File .\register_kanri_inbox.ps1 [-Remove]
#>
param([int]$Minutes = 5, [string]$Dir = "C:\AI-Agent\kanri", [switch]$Remove)
$ErrorActionPreference = "Stop"
foreach ($n in "Kanri-Inbox", "Kanri-Suggest", "Kanri-Work") {
  if (Get-ScheduledTask -TaskName $n -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName $n -Confirm:$false; Write-Host "[OK] removed $n" }
}
if ($Remove) { return }
if (-not (Test-Path "C:\AI-Agent\queue\codex")) { throw "AI queue not found" }
if (-not (Get-ScheduledTask -TaskName "Codex-Queue-Runner" -ErrorAction SilentlyContinue)) { throw "Codex-Queue-Runner not found" }
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
foreach ($f in "kanri.py", "kanri_inbox.py") {
  $src = Join-Path $PSScriptRoot $f
  if (-not (Test-Path $src)) { throw "not found: $src" }
  if ((Resolve-Path $PSScriptRoot).Path -ne (Resolve-Path $Dir).Path) { Copy-Item $src (Join-Path $Dir $f) -Force }
}
$Pythonw = Join-Path (Split-Path (Get-Command python.exe -ErrorAction Stop).Source -Parent) 'pythonw.exe'
if (-not (Test-Path $Pythonw)) { throw 'pythonw.exe not found beside python.exe' }
$Script = Join-Path $Dir "kanri_inbox.py"
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 4) -MultipleInstances IgnoreNew
$every = New-ScheduledTaskTrigger -Once -At (Get-Date).Date -RepetitionInterval (New-TimeSpan -Minutes $Minutes) -RepetitionDuration (New-TimeSpan -Days 3650)
Register-ScheduledTask -TaskName "Kanri-Inbox" -Action (New-ScheduledTaskAction -Execute $Pythonw -Argument "`"$Script`"" -WorkingDirectory $Dir) -Trigger $every -Settings $settings -Description "Dashboard instructions: poll every 5 min, wake Codex only when there is one" -RunLevel Limited | Out-Null
$daily = @((New-ScheduledTaskTrigger -Daily -At "07:10"), (New-ScheduledTaskTrigger -Daily -At "13:10"))
Register-ScheduledTask -TaskName "Kanri-Suggest" -Action (New-ScheduledTaskAction -Execute $Pythonw -Argument "`"$Script`" --suggest" -WorkingDirectory $Dir) -Trigger $daily -Settings $settings -Description "Dashboard suggestions: twice a day" -RunLevel Limited | Out-Null
$workAt = @((New-ScheduledTaskTrigger -Daily -At "07:40"), (New-ScheduledTaskTrigger -Daily -At "13:40"))
Register-ScheduledTask -TaskName "Kanri-Work" -Action (New-ScheduledTaskAction -Execute $Pythonw -Argument "`"$Script`" --work" -WorkingDirectory $Dir) -Trigger $workAt -Settings $settings -Description "Dashboard: start up to 3 AI-owned rows, twice a day" -RunLevel Limited | Out-Null
Write-Host "[OK] Kanri-Inbox: every $Minutes min / Kanri-Suggest: 07:10, 13:10 / Kanri-Work: 07:40, 13:40"
