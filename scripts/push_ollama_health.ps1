# Separate Windows status publisher; never changes the existing screening task.
param(
  [Parameter(Mandatory=$true)][string]$StatusFile,
  [Parameter(Mandatory=$true)][string]$TokenFile,
  [Parameter(Mandatory=$true)][string]$LocalReceipt,
  [switch]$ObserveOnly
)
$ErrorActionPreference = 'Stop'
function Save-Receipt([string]$result) {
  $tmp = $LocalReceipt + '.tmp'
  [pscustomobject]@{ result=$result; checkedAt=[DateTime]::UtcNow.ToString('o') } | ConvertTo-Json -Compress | Set-Content -LiteralPath $tmp -Encoding UTF8
  Move-Item -LiteralPath $tmp -Destination $LocalReceipt -Force
}
try {
  # Detect partial / concurrent writes without ever transmitting the source JSON.
  $name = ''
  for ($i=0; $i -lt 3; $i++) {
    $first = Get-Item -LiteralPath $StatusFile
    if ($first.Length -gt 32768) { throw 'invalid_source' }
    try { $source = Get-Content -LiteralPath $StatusFile -Raw -Encoding UTF8 | ConvertFrom-Json } catch { Start-Sleep -Seconds 1; continue }
    $second = Get-Item -LiteralPath $StatusFile
    if ($first.LastWriteTimeUtc -ne $second.LastWriteTimeUtc -or $first.Length -ne $second.Length) { Start-Sleep -Seconds 1; continue }
    $name = switch -Regex ([string]$source.status) {
      '^(ok|success)$' { 'ok'; break }
      '^(running|processing)$' { 'running'; break }
      '^(error|failed)$' { 'error'; break }
      default { '' }
    }
    $stamp = $second.LastWriteTimeUtc.ToString('yyyy-MM-ddTHH:mm:ss.fffZ',[Globalization.CultureInfo]::InvariantCulture)
    break
  }
  if (!$name) { throw 'invalid_source' }
} catch { Save-Receipt 'source_unavailable'; exit 2 }
$body = @{status=$name; updatedAt=$stamp} | ConvertTo-Json -Compress
if ($ObserveOnly) { $body; exit 0 }
try {
  $s = (Get-Content -LiteralPath $TokenFile -Raw -Encoding UTF8).Trim() | ConvertTo-SecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { $key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
} catch { Save-Receipt 'auth_not_available'; exit 3 }
try {
  $headers = @{Authorization="Bearer $key"}
  for ($i=0; $i -lt 3; $i++) {
    try {
      $response = Invoke-RestMethod -UseBasicParsing -Uri 'https://cloud-local-task-dashboard.pages.dev/api/ollama-health' -MaximumRedirection 0 -TimeoutSec 6 -Method Post -ContentType 'application/json' -Headers $headers -Body $body
      if ($response.ok -ne $true) { throw 'invalid_receipt' }
      Save-Receipt $(if($response.applied){'published'}else{'already_seen'})
      exit 0
    } catch {
      $sc = 0
      if ($_.Exception.Response) { $sc = [int]$_.Exception.Response.StatusCode }
      if ($sc -in 401,403) { Save-Receipt 'auth_rejected'; exit 3 }
      if ($sc -ge 300 -and $sc -lt 500 -and $sc -notin 408,429) { Save-Receipt 'request_rejected'; exit 4 }
      if ($i -lt 2) { Start-Sleep -Seconds ([math]::Pow(2,$i+1)) }
    }
  }
  Save-Receipt 'publish_unavailable'; exit 5
} finally { $headers=$null; $key=$null }
