# Runs 9Router on 127.0.0.1 only. The 9router CLI menu crash-loops with --host, so this starts the server process directly.
# Same globally installed package and same data dir (%APPDATA%\9router) as the CLI. ASCII only: Windows PowerShell 5.1 reads this file as ANSI.
$ErrorActionPreference = 'Stop'
$package = Join-Path $env:APPDATA 'npm\node_modules\9router'
$app = Join-Path $package 'app'
if (!(Test-Path -LiteralPath (Join-Path $app 'custom-server.js'))) { throw '9router is not installed globally (npm install -g 9router).' }
$listener = Get-NetTCPConnection -LocalPort 20128 -State Listen -ErrorAction SilentlyContinue
if ($listener) { Write-Host '9Router already listening on port 20128.'; exit 0 }
$env:HOSTNAME = '127.0.0.1'
$env:PORT = '20128'
$env:NODE_PATH = (Join-Path $env:APPDATA '9router\runtime\node_modules') + ';' + (Join-Path $app 'node_modules')
Set-Location -LiteralPath $app
Write-Host 'Starting 9Router at http://127.0.0.1:20128 (this machine only). Ctrl-C stops it.'
& (Get-Command node).Source --dns-result-order=ipv4first --max-old-space-size=6144 custom-server.js
