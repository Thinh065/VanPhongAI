$ErrorActionPreference = 'Stop'
$officeRoot = 'C:\Code\van-phong-ai'
$serverFile = Join-Path $officeRoot 'server.js'
$listener = Get-NetTCPConnection -LocalPort 7788 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
  $officeProcess = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $listener[0].OwningProcess)
  if ($officeProcess.CommandLine -notlike ('*' + $serverFile + '*')) { throw 'Port 7788 belongs to another application.' }
  Write-Host 'Office already running: http://localhost:7788'
  exit 0
}
$env:TZ = 'Asia/Tomsk'
$child = Start-Process -FilePath (Get-Command node).Source -ArgumentList $serverFile -WorkingDirectory $officeRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $officeRoot 'office.log') -RedirectStandardError (Join-Path $officeRoot 'office-error.log') -PassThru
[IO.File]::WriteAllText((Join-Path $officeRoot 'office.pid'), [string]$child.Id)
for ($attempt=0; $attempt -lt 20; $attempt++) {
  Start-Sleep -Milliseconds 200
  try { $response = Invoke-RestMethod 'http://127.0.0.1:7788/workspace/status'; if ($response.generation -and !$response.changing) { Write-Host 'Office ready: http://localhost:7788'; exit 0 } } catch {}
  if ($child.HasExited) { throw 'Office stopped. Read office-error.log.' }
}
throw 'Office did not become ready. Read office-error.log.'