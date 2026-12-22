<#
.SYNOPSIS
  在自己的電腦啟動慢信正式版，並用 Cloudflare 的免費暫時網址對外（D-049）。

.DESCRIPTION
  1. 檢查 Docker Desktop 有開、home.env 有填（沒有就從 home.env.example 複製一份給你填）。
  2. 第一次跑時產生 secrets.env（APP_SECRET 與資料庫密碼，之後不要刪，刪了舊信連結全失效、資料庫也連不上）。
  3. 開 Cloudflare 臨時通道，拿到 https://xxx.trycloudflare.com 網址。
  4. 用這個網址啟動資料庫遷移、API、worker。
  網址每次重開都會變：舊的登入信、送達通知裡的連結會失效（收件人的信還在，只是連結要重寄）。

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File deploy\home\start.ps1

.EXAMPLE
  # 程式碼更新後，重建映像檔再啟動
  powershell -ExecutionPolicy Bypass -File deploy\home\start.ps1 -Rebuild
#>
param([switch]$Rebuild)
# PowerShell 5.1 在 Stop 模式下會把 docker 寫到 stderr 的進度訊息當成錯誤，所以改成自己檢查結束碼
$ErrorActionPreference = 'Continue'
Set-Location $PSScriptRoot

function Fail($msg) { Write-Host $msg -ForegroundColor Red; exit 1 }
function Run { & docker @compose @args; if ($LASTEXITCODE -ne 0) { Fail "docker compose $($args -join ' ') 失敗（exit $LASTEXITCODE）" } }

docker info *> $null
if ($LASTEXITCODE -ne 0) { Fail '連不到 Docker。請先打開 Docker Desktop，等它顯示 Engine running 再跑一次。' }

if (-not (Test-Path home.env)) {
  Copy-Item home.env.example home.env
  Fail "已經建立 $PSScriptRoot\home.env，請用記事本打開填好（Gmail、應用程式密碼、管理員信箱、聯絡信箱），存檔後再跑一次。"
}

# 只檢查有沒有填，不印出內容
$kv = @{}
foreach ($line in Get-Content home.env -Encoding UTF8) {
  if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $kv[$Matches[1]] = $Matches[2].Trim() }
}
$missing = @('SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'ADMIN_EMAILS', 'CONTACT_EMAIL') | Where-Object { -not $kv[$_] -or $kv[$_] -match '你的慢信Gmail' }
if ($missing) { Fail "home.env 還沒填好：$($missing -join '、')" }

if (-not (Test-Path secrets.env)) {
  function Hex($n) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
  [IO.File]::WriteAllText("$PSScriptRoot\secrets.env", "APP_SECRET=$(Hex 32)`nPOSTGRES_PASSWORD=$(Hex 24)`n")
  Write-Host '產生了 secrets.env（APP_SECRET 與資料庫密碼）。這個檔案不要刪，備份時一起留一份。'
}

$compose = @('compose', '-f', 'compose.yml', '--env-file', 'secrets.env')
# 拿到通道網址之前先給一個佔位值，compose 才讀得了設定檔
$env:APP_URL = 'https://starting.invalid'

docker image inspect manxin:home *> $null
if ($Rebuild -or $LASTEXITCODE -ne 0) {
  Write-Host '建置慢信映像檔（第一次要幾分鐘）…'
  Run build migrate
}

Write-Host '停掉舊的 API、worker、通道…'
Run rm -s -f tunnel api worker migrate

Write-Host '啟動資料庫與 Cloudflare 通道…'
Run up -d postgres tunnel

$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep -Seconds 1
  $log = (& docker @compose logs tunnel 2>&1 | Out-String)
  if ($log -match 'https://[a-z0-9-]+\.trycloudflare\.com') { $url = $Matches[0] }
}
if (-not $url) { Fail '60 秒內沒拿到 Cloudflare 網址。看 docker compose -f deploy\home\compose.yml logs tunnel 的訊息。' }

$env:APP_URL = $url
Write-Host "通道網址：$url"
Write-Host '跑資料庫遷移、啟動 API 與 worker…'
Run up -d api worker

$ok = $false
for ($i = 0; $i -lt 60 -and -not $ok; $i++) {
  Start-Sleep -Seconds 2
  try { $ok = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 3 'http://127.0.0.1:8080/readyz').StatusCode -eq 200 } catch {}
}
if (-not $ok) {
  & docker @compose logs --tail 30 migrate api
  Fail 'API 沒有起來，上面是最後的 log（設定有錯時會寫哪一項不對）。'
}

$public = $false
for ($i = 0; $i -lt 30 -and -not $public; $i++) {
  try { $public = (Invoke-WebRequest -UseBasicParsing -TimeoutSec 5 "$url/healthz").StatusCode -eq 200 } catch { Start-Sleep -Seconds 2 }
}

$last = if (Test-Path last-url.txt) { (Get-Content last-url.txt -Raw).Trim() } else { '' }
Set-Content last-url.txt $url -Encoding ascii

Write-Host ''
Write-Host "慢信開好了：$url" -ForegroundColor Green
if (-not $public) { Write-Host '（外面的網址暫時還連不到，通常再等一兩分鐘就好）' -ForegroundColor Yellow }
if ($last -and $last -ne $url) { Write-Host "網址換了（上次是 $last）：之前寄出的登入信、送達通知裡的連結都失效了。" -ForegroundColor Yellow }
Write-Host '這台電腦要一直開著、不能睡眠；關機或重開後再跑一次這支腳本。'
Write-Host '停止：powershell -ExecutionPolicy Bypass -File deploy\home\stop.ps1'
