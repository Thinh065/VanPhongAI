$ErrorActionPreference = 'Stop'
$pidFile = 'C:\Code\van-phong-ai\office.pid'
if (!(Test-Path -LiteralPath $pidFile)) { Write-Host 'No office process recorded.'; exit 0 }
$officePid = [int]([IO.File]::ReadAllText($pidFile))
$officeProcess = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $officePid)
if (!$officeProcess) { Write-Host 'Office already stopped.'; exit 0 }
if ($officeProcess.Name -ne 'node.exe' -or $officeProcess.CommandLine -notlike '*C:\Code\van-phong-ai\server.js*') { throw 'Recorded PID belongs to another process; leaving it unchanged.' }
Stop-Process -Id $officePid
Write-Host 'Office stopped.'