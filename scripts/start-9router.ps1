# Runs 9Router on 127.0.0.1 only. The 9router CLI menu crash-loops with --host, so this starts the server process directly.
# Same globally installed package and same data dir (%APPDATA%\9router) as the CLI. ASCII only: Windows PowerShell 5.1 reads this file as ANSI.
$ErrorActionPreference = 'Stop'
$package = Join-Path $env:APPDATA 'npm\node_modules\9router'
$app = Join-Path $package 'app'
$server = Join-Path $app 'custom-server.js'
if (!(Test-Path -LiteralPath $server)) { throw '9router is not installed globally (npm install -g 9router).' }
$listener = Get-NetTCPConnection -LocalPort 20128 -State Listen -ErrorAction SilentlyContinue
if ($listener) {
  # The office sends the router key and selected file contents to this port, so only accept our own 9Router process.
  $owner = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $listener[0].OwningProcess)
  if (!$owner -or $owner.CommandLine -notlike ('*' + $server + '*')) { throw 'Port 20128 belongs to another program. Stop it before starting 9Router; do not send the key to it.' }
  Write-Host '9Router already listening on port 20128.'
  exit 0
}
$env:HOSTNAME = '127.0.0.1'
$env:PORT = '20128'
$env:NODE_PATH = (Join-Path $env:APPDATA '9router\runtime\node_modules') + ';' + (Join-Path $app 'node_modules')
Write-Host 'Starting 9Router at http://127.0.0.1:20128 (this machine only). Ctrl-C stops it.'
# Run from the app folder but give the shell its folder back afterwards; absolute path on the command line so the owner check above recognises this process.
Push-Location -LiteralPath $app
try { & (Get-Command node).Source --dns-result-order=ipv4first --max-old-space-size=6144 $server } finally { Pop-Location }
