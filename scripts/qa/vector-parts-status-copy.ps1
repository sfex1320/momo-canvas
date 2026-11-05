param([Parameter(Mandatory=$true)][string]$Source)
# 沙箱外可用；源目录只读，全部修改和测试均发生在 G 盘独立副本。
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$sourceRoot = (Resolve-Path -LiteralPath $Source).Path
$cache = (Resolve-Path -LiteralPath (Join-Path $project 'work/build-cache')).Path
$copyRoot = Join-Path $cache ('i2e-status-copy-' + [guid]::NewGuid().ToString('N'))
if (-not $copyRoot.StartsWith($cache + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or -not $copyRoot.StartsWith('G:', [StringComparison]::OrdinalIgnoreCase)) { throw '副本必须位于项目 G 盘 build-cache' }
$registry = Join-Path $sourceRoot 'registry.json'
$before = (Get-FileHash -LiteralPath $registry -Algorithm SHA256).Hash
New-Item -ItemType Directory -Path $copyRoot | Out-Null
# 排除缓存/下载与目录联结，不跟随用户目录中的重解析点，不建立硬链接。
& robocopy.exe $sourceRoot $copyRoot /E /XJ /COPY:DAT /DCOPY:T /R:0 /W:0 /NFL /NDL /NJH /NJS /NP /XD (Join-Path $sourceRoot 'cache') (Join-Path $sourceRoot 'downloads')
if ($LASTEXITCODE -ge 8) { throw "复制失败：$LASTEXITCODE" }
Set-Content -LiteralPath (Join-Path $copyRoot '.i2e-status-copy') -Value $sourceRoot
$env:VECTOR_PARTS_STATUS_COPY = $copyRoot
$env:TEMP = Join-Path $cache 'tmp'; $env:TMP = $env:TEMP; $env:TMPDIR = $env:TEMP
$env:CARGO_TARGET_DIR = Join-Path $project 'src-tauri/target'
$env:CARGO_NET_OFFLINE = 'true'
$ort = Join-Path $cache 'ort/dfbin/x86_64-pc-windows-msvc/f7c654b3729cb9e5ad2a36a0c38e5b48e63bf4eed22968931aed33a0ad0b527d'
if (-not (Test-Path -LiteralPath (Join-Path $ort 'onnxruntime.lib'))) { throw '缺少既有 G 盘 ORT 库；不下载' }
$env:ORT_LIB_PATH = $ort
Push-Location $project
try {
    & cargo test --offline --manifest-path src-tauri/Cargo.toml vector_parts::tests::copied_install_quick_status_benchmark --lib -- --ignored --exact --nocapture
    $testExit = $LASTEXITCODE
} finally { Pop-Location }
if ((Get-FileHash -LiteralPath $registry -Algorithm SHA256).Hash -ne $before) { throw '源注册表发生变化，停止验收' }
Write-Output "副本与报告保留在：$copyRoot"
exit $testExit
