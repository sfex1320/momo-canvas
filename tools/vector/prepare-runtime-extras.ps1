param([switch]$VerifyOnly)
$ErrorActionPreference = 'Stop'
$project = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
if ($project -notmatch '^[Gg]:[\\/]') { throw '运行库准备只能写入项目G盘资源' }
$destination = Join-Path $project 'src-tauri/resources/runtime/prepared'
$lockPath = Join-Path $PSScriptRoot 'runtime-extras.lock.json'
$metadata = Get-Content -LiteralPath $lockPath -Raw -Encoding UTF8 | ConvertFrom-Json
if ($metadata.schemaVersion -ne 1 -or $metadata.entries.Count -ne 6 -or $metadata.licenses.Count -lt 4) { throw '固定运行库清单格式不符' }
function Assert-NoLinks([string]$Path) {
    $cursor = [IO.Path]::GetFullPath($Path)
    while ($cursor) {
        if ((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "拒绝运行库链接路径：$cursor" }
        $parent = Split-Path -Parent $cursor
        if ($parent -eq $cursor) { break }
        $cursor = $parent
    }
}
function Get-SHA([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $hash = [Security.Cryptography.SHA256]::Create()
    try { ([BitConverter]::ToString($hash.ComputeHash($stream))).Replace('-','').ToLowerInvariant() }
    finally { $hash.Dispose(); $stream.Dispose() }
}
$allowed = @('app-local/msvcp140.dll','app-local/msvcp140_1.dll','app-local/vcruntime140.dll','app-local/vcruntime140_1.dll','app-local/DirectML.dll','vector-local/vcruntime140.dll')
$seen = @{}
$verified = @()
foreach ($row in $metadata.entries) {
    if ($allowed -cnotcontains $row.destination -or $seen.ContainsKey($row.destination) -or $row.sha256 -notmatch '^[0-9a-f]{64}$') { throw '[RUNTIME_DESTINATION] 固定运行库目标/哈希无效或重复' }
    $seen[$row.destination] = $true
    Assert-NoLinks $row.source
    if (!(Test-Path -LiteralPath $row.source -PathType Leaf) -or (Get-Item -LiteralPath $row.source).Length -ne $row.bytes -or (Get-SHA $row.source) -ne $row.sha256) { throw "[RUNTIME_HASH] 固定官方运行库SHA/大小不符：$($row.source)" }
    $verified += [ordered]@{destination=$row.destination;sha256=$row.sha256;bytes=$row.bytes;source=$row.source;license=$row.license}
}
foreach ($row in $metadata.licenses) {
    if ($row.path -notmatch '^src-tauri/resources/runtime/licenses/[A-Za-z0-9._-]+$') { throw '许可路径越界' }
    $file = Join-Path $project $row.path
    Assert-NoLinks $file
    if (!(Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file).Length -ne $row.bytes -or (Get-SHA $file) -ne $row.sha256) { throw "[RUNTIME_LICENSE] 运行库许可SHA/大小不符：$($row.path)" }
}
Assert-NoLinks $destination
if (Test-Path -LiteralPath $destination) { throw '[RUNTIME_EXISTS] 运行库prepared目录已存在，保留并拒绝覆写' }
if ($VerifyOnly) {
    [ordered]@{verified=$true;copied=$false;systemInstalled=$false;files=$verified} | ConvertTo-Json -Depth 8
    exit 0
}
# 只创建本次新临时目录，最后原子发布；不修改系统/用户环境或原始运行库。
$parent = Split-Path -Parent $destination
$partial = $destination + '.partial-' + [Guid]::NewGuid().ToString('N')
$expectedPrefix = [IO.Path]::GetFullPath($parent).TrimEnd('\','/') + [IO.Path]::DirectorySeparatorChar
if (![IO.Path]::GetFullPath($partial).StartsWith($expectedPrefix,[StringComparison]::OrdinalIgnoreCase)) { throw '临时运行库目录越界' }
New-Item -ItemType Directory -Path $partial | Out-Null
try {
    foreach ($row in $metadata.entries) {
        $out = Join-Path $partial $row.destination
        New-Item -ItemType Directory -Path (Split-Path -Parent $out) -Force | Out-Null
        Copy-Item -LiteralPath $row.source -Destination $out
        if ((Get-SHA $out) -ne $row.sha256) { throw '运行库复制后SHA不符' }
    }
    $receipt = [ordered]@{schemaVersion=1;sourceKind=$metadata.sourceKind;vsRedistVersion=$metadata.vsRedistVersion;nativeOrtVersion=$metadata.nativeOrtVersion;nativeOrtCommit=$metadata.nativeOrtCommit;directMLVersion=$metadata.directMLVersion;nativeOrtArchiveSHA256=$metadata.nativeOrtArchiveSHA256;lockSHA256=(Get-SHA $lockPath);files=$verified;licenses=$metadata.licenses;systemInstalled=$false;modelsDownloaded=$false}
    [IO.File]::WriteAllText((Join-Path $partial 'runtime-extras.json'),($receipt | ConvertTo-Json -Depth 10),[Text.UTF8Encoding]::new($false))
    [IO.Directory]::Move($partial,$destination)
    Write-Output "已准备G盘app-local运行库，未安装系统组件：$destination"
} finally {
    if (Test-Path -LiteralPath $partial) {
        $checked = [IO.Path]::GetFullPath($partial)
        if (!$checked.StartsWith($expectedPrefix,[StringComparison]::OrdinalIgnoreCase) -or $checked -eq [IO.Path]::GetFullPath($destination)) { throw '拒绝清理非本次运行库临时目录' }
        Assert-NoLinks $partial
        Remove-Item -LiteralPath $checked -Recurse -Force
    }
}
