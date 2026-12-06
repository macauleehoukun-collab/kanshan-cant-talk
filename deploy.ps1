# 发布前后挪大目录（上传沙箱会把 .venv、vendor、promo 一起传，太大会超时）
#   发布前：powershell -ExecutionPolicy Bypass -File deploy.ps1 prep
#   发布后：powershell -ExecutionPolicy Bypass -File deploy.ps1 restore
# 挪到桌面 hks_deploy_aside\，不删任何东西。
param([Parameter(Mandatory)][ValidateSet("prep", "restore")][string]$Step)

$root = $PSScriptRoot
$aside = Join-Path (Split-Path $root) "hks_deploy_aside"
$dirs = @("server\.venv", "vendor", "promo")

if ($Step -eq "prep") {
    # 前端产物要最新（沙箱跳过 web/dist，线上用 server/static）
    npm --prefix "$root\web" run build
    if (-not $?) { throw "前端构建失败" }
    & "$root\server\.venv\Scripts\python.exe" "$root\server\tools\pack_static.py"
    if (-not $?) { throw "打包失败" }
    New-Item -ItemType Directory -Force $aside | Out-Null
    foreach ($d in $dirs) {
        $src = Join-Path $root $d
        if (Test-Path $src) {
            $dst = Join-Path $aside ($d -replace "\\", "__")
            Move-Item $src $dst
            Write-Output "挪出 $d"
        }
    }
} else {
    foreach ($d in $dirs) {
        $src = Join-Path $aside ($d -replace "\\", "__")
        if (Test-Path $src) {
            Move-Item $src (Join-Path $root $d)
            Write-Output "挪回 $d"
        }
    }
}
