<#
.SYNOPSIS
  停掉自己電腦上的慢信正式版（資料庫的資料會留著，下次 start.ps1 再開）。
#>
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot
if (-not (Test-Path secrets.env)) { Write-Host '還沒啟動過（沒有 secrets.env）。'; exit 0 }
$env:APP_URL = 'https://stopping.invalid'
& docker compose -f compose.yml --env-file secrets.env stop
if ($LASTEXITCODE -ne 0) { Write-Host "停止失敗（exit $LASTEXITCODE）" -ForegroundColor Red; exit 1 }
Write-Host '慢信停了。資料都還在，要再開就跑 start.ps1（網址會換）。'
