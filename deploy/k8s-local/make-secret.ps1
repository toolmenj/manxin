<#
  慢信：把密鑰放進本機叢集（只需要跑一次）。

  做的事：
  1. 讀 deploy\home\home.env（你之前填好的 Gmail、應用程式密碼、管理員信箱、聯絡信箱），只檢查有沒有填，不印出內容。
  2. 產生新的 APP_SECRET 與資料庫密碼（隨機）。
  3. 直接在叢集的 manxin 命名空間建立 manxin-secret；不會在專案裡留下任何含密碼的檔案。

  叢集裡已經有 manxin-secret 時不會覆蓋（資料庫密碼換掉會連不上、APP_SECRET 換掉舊的開信連結全失效）。
  用法：powershell -ExecutionPolicy Bypass -File deploy\k8s-local\make-secret.ps1
#>
$ErrorActionPreference = 'Continue'
function Fail($msg) { Write-Host $msg -ForegroundColor Red; exit 1 }

$envFile = Join-Path $PSScriptRoot '..\home\home.env'
if (-not (Test-Path $envFile)) { Fail "找不到 $envFile。請先從 home.env.example 複製一份填好。" }

$ctx = kubectl config current-context
if ($ctx -ne 'k3d-manxin') { Fail "kubectl 現在連的是「$ctx」，不是本機叢集 k3d-manxin，先不動。" }

kubectl create namespace manxin *> $null
$has = kubectl -n manxin get secret manxin-secret --ignore-not-found -o name
if ($has) { Fail '叢集裡已經有 manxin-secret，不覆蓋。真的要重建請先自己刪掉（資料庫也要一起清掉）。' }

$kv = [ordered]@{}
foreach ($line in Get-Content $envFile -Encoding UTF8) {
  if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*)$' -and $Matches[2].Trim()) { $kv[$Matches[1]] = $Matches[2].Trim() }
}
$missing = @('SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'ADMIN_EMAILS', 'CONTACT_EMAIL') | Where-Object { -not $kv[$_] -or $kv[$_] -match '你的慢信Gmail' }
if ($missing) { Fail "home.env 還沒填好：$($missing -join '、')" }
# Gmail 顯示的應用程式密碼中間有空格，拿掉
$kv['SMTP_PASS'] = $kv['SMTP_PASS'] -replace '\s', ''

function Hex($n) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
$pw = Hex 24
$kv['APP_SECRET'] = Hex 32
$kv['POSTGRES_PASSWORD'] = $pw
$kv['DATABASE_URL'] = "postgres://manxin:$pw@manxin-postgres:5432/manxin"

# 經過暫存檔交給 kubectl（不帶 BOM），用完馬上刪
$tmp = [IO.Path]::GetTempFileName()
try {
  [IO.File]::WriteAllLines($tmp, ($kv.Keys | ForEach-Object { "$_=$($kv[$_])" }), (New-Object Text.UTF8Encoding($false)))
  kubectl -n manxin create secret generic manxin-secret "--from-env-file=$tmp" | Out-Null
  if ($LASTEXITCODE -ne 0) { Fail 'kubectl 建立 manxin-secret 失敗。' }
} finally {
  Remove-Item $tmp -Force -ErrorAction SilentlyContinue
}
Write-Host "好了：manxin-secret 已建立（$($kv.Count) 個設定）。" -ForegroundColor Green
