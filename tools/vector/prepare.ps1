[CmdletBinding()]
param([switch]$Offline,[ValidateNotNullOrEmpty()][string]$OutputDirectory)
$ErrorActionPreference = 'Stop'
function Get-VectorFileSHA256([string]$LiteralPath) {
    $qaStream = $null
    $qaAlgorithm = $null
    try {
        $qaStream = [IO.File]::OpenRead($LiteralPath)
        $qaAlgorithm = [Security.Cryptography.SHA256]::Create()
        return [BitConverter]::ToString($qaAlgorithm.ComputeHash($qaStream)).Replace('-','').ToLowerInvariant()
    } finally {
        if ($null -ne $qaStream) { $qaStream.Dispose() }
        if ($null -ne $qaAlgorithm) { $qaAlgorithm.Dispose() }
    }
}
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$manifestPath = Join-Path $PSScriptRoot 'worker/Cargo.toml'
$resourcePath = Join-Path $projectRoot 'src-tauri/resources/vector'
if ($OutputDirectory) {
    $resourcePath = [System.IO.Path]::GetFullPath($OutputDirectory)
    $qaAllowedRoot = [System.IO.Path]::GetFullPath((Join-Path $projectRoot 'work/agent-runs'))
    if (-not $resourcePath.StartsWith($qaAllowedRoot.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)) { throw '隔离资源目录必须在本项目work/agent-runs内' }
    if (Test-Path -LiteralPath $resourcePath) { throw '隔离资源目录已存在，保留原内容' }
    $qaAncestor = [System.IO.DirectoryInfo]::new([System.IO.Path]::GetDirectoryName($resourcePath))
    if (-not $qaAncestor.Exists) { throw '隔离资源父目录必须已经存在' }
    while ($null -ne $qaAncestor) {
        if (($qaAncestor.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) { throw '隔离资源路径不允许重解析点' }
        $qaAncestor = $qaAncestor.Parent
    }
}
$previousJobs = $env:CARGO_BUILD_JOBS
$buildArgs = @('build', '--manifest-path', $manifestPath, '--release', '--locked', '--target-dir', (Join-Path $PSScriptRoot 'worker/target'))
if ($Offline) { $buildArgs += '--offline' }
try {
    $env:CARGO_BUILD_JOBS = '2'
    & cargo @buildArgs
    if ($LASTEXITCODE -ne 0) { throw '固定版本矢量worker编译失败，未登记安装完成' }
} finally { $env:CARGO_BUILD_JOBS = $previousJobs }
$builtPath = Join-Path $PSScriptRoot 'worker/target/release/momo-vector-worker.exe'
$version = (& $builtPath --version | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $version -cne 'momo-vector/inkvec-0.3.1-0633985/worker-0.1.0/build25-source4-global-protected-initial-source6-verified-cli-pending-review') { throw '矢量worker实际版本或启动验证失败' }
$capabilities = (& $builtPath --capabilities | Out-String).Trim() | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or $capabilities.continuousMaterialSource -isnot [bool] -or ($capabilities.flatProfileVersion -isnot [long] -and $capabilities.flatProfileVersion -isnot [int]) -or ($capabilities.ridgeGuidedSource.profileVersion -isnot [long] -and $capabilities.ridgeGuidedSource.profileVersion -isnot [int]) -or ($capabilities.ridgeGuidedSource.markerVersion -isnot [long] -and $capabilities.ridgeGuidedSource.markerVersion -isnot [int]) -or @($capabilities.ridgeGuidedSource.PSObject.Properties).Count -ne 4 -or $capabilities.continuousMaterialSource -ne $true -or $capabilities.flatProfileVersion -ne 5 -or $capabilities.ridgeGuidedSource.profileVersion -ne 6 -or $capabilities.ridgeGuidedSource.markerVersion -ne 2 -or $capabilities.ridgeGuidedSource.recipe -cne 'native-two-material-ridge-guided-ms-v2' -or $capabilities.ridgeGuidedSource.rootRecipe -cne 'native-certified-root-piecewise-unique-v3') { throw 'worker实际来源6能力验证失败，不登记安装完成' }
if ($capabilities.ridgeGuidedSource -isnot [pscustomobject] -or @($capabilities.ridgeGuidedSource.PSObject.Properties.Name | Where-Object { $_ -cnotin @('profileVersion','markerVersion','recipe','rootRecipe') }).Count -ne 0 -or $capabilities.ridgeGuidedSource.recipe -isnot [string] -or $capabilities.ridgeGuidedSource.rootRecipe -isnot [string]) { throw 'worker来源6能力结构/recipe类型不合法' }
if ($capabilities.bandGuidedSource -isnot [pscustomobject] -or @($capabilities.bandGuidedSource.PSObject.Properties.Name | Where-Object { $_ -cnotin @('profileVersion','markerVersion','recipe') }).Count -ne 0 -or $capabilities.bandGuidedSource.recipe -isnot [string]) { throw 'worker来源7能力结构/recipe类型不合法' }
if ($capabilities.bandGuidedSource.profileVersion -isnot [long] -and $capabilities.bandGuidedSource.profileVersion -isnot [int]) { throw 'worker来源7profile类型不合法' }
if ($capabilities.bandGuidedSource.markerVersion -isnot [long] -and $capabilities.bandGuidedSource.markerVersion -isnot [int]) { throw 'worker来源7marker类型不合法' }
if (@($capabilities.bandGuidedSource.PSObject.Properties).Count -ne 3 -or $capabilities.bandGuidedSource.profileVersion -ne 7 -or $capabilities.bandGuidedSource.markerVersion -ne 3 -or $capabilities.bandGuidedSource.recipe -cne 'native-bright-island-band-source-v3-whole-lossless-wire') { throw 'worker实际来源7能力验证失败，不登记安装完成' }
# 新表示必须来自本次固定worker的真实能力输出，字段类型和值均严格核验。
$verifiedRepresentation = $capabilities.verifiedSource6Representation
if ($verifiedRepresentation -isnot [pscustomobject] -or @($verifiedRepresentation.PSObject.Properties).Count -ne 5 -or @($verifiedRepresentation.PSObject.Properties.Name | Where-Object { $_ -cnotin @('enabled','recipe','postTraceBudgetTakeover','source8Approved','qualityStatus') }).Count -ne 0 -or $verifiedRepresentation.enabled -isnot [bool] -or $verifiedRepresentation.recipe -isnot [string] -or $verifiedRepresentation.postTraceBudgetTakeover -isnot [bool] -or $verifiedRepresentation.source8Approved -isnot [bool] -or $verifiedRepresentation.qualityStatus -isnot [string]) { throw 'worker来源6表示能力结构/字段类型不合法' }
if ($verifiedRepresentation.enabled -ne $true -or $verifiedRepresentation.recipe -cne 'strict-source6-two-material-overlay-v2' -or $verifiedRepresentation.postTraceBudgetTakeover -ne $true -or $verifiedRepresentation.source8Approved -ne $false -or $verifiedRepresentation.qualityStatus -cne 'NEEDS_REVIEW') { throw 'worker来源6表示能力值不一致，不登记安装完成' }
$noticeArgs = @((Join-Path $PSScriptRoot 'dependency-notices.mjs'))
if ($OutputDirectory) { $noticeArgs += @('--output-dir',$resourcePath) }
& node @noticeArgs
if ($LASTEXITCODE -ne 0) { throw '矢量worker依赖许可清单生成失败，未登记安装完成' }
New-Item -ItemType Directory -Path $resourcePath -Force | Out-Null
$destination = Join-Path $resourcePath 'momo-vector-worker.exe'
Copy-Item -LiteralPath $builtPath -Destination $destination
$hash = Get-VectorFileSHA256 -LiteralPath $destination
if ($hash -ne (Get-VectorFileSHA256 -LiteralPath $builtPath)) { throw 'worker复制哈希不一致，不登记安装完成' }
$entry = [ordered]@{
    schemaVersion=1; engine='momo-constrained-v1'; workerVersion=$version
    upstream='https://github.com/logolabs/inkvec'; upstreamCommit='063398552190e9e8a1077338d6cbc4e902c387ed'
    upstreamLicense='Apache-2.0'; builtUtc=[DateTime]::UtcNow.ToString('o')
    sha256=$hash; bytes=(Get-Item -LiteralPath $destination).Length
    verification='本机构建后哈希，不是发布者签名；Cargo.lock固定Git及registry依赖'
    runtimeDownloads=$false; gpuRequired=$false
    flatProfileVersion=5
    capabilities=[ordered]@{
        continuousMaterialSource=$true
        continuousMaterialSourceRecipe='native-two-material-center-ms-v1'
        ridgeGuidedSource=[ordered]@{profileVersion=6;markerVersion=2;recipe='native-two-material-ridge-guided-ms-v2';rootRecipe='native-certified-root-piecewise-unique-v3'}
        bandGuidedSource=[ordered]@{profileVersion=7;markerVersion=3;recipe='native-bright-island-band-source-v3-whole-lossless-wire'}
        verifiedSource6Representation=[ordered]@{enabled=$true;recipe='strict-source6-two-material-overlay-v2';postTraceBudgetTakeover=$true;source8Approved=$false;qualityStatus='NEEDS_REVIEW'}
    }
}
$runtimeJson = $entry | ConvertTo-Json -Depth 5
[IO.File]::WriteAllText((Join-Path $resourcePath 'worker-runtime.json'), $runtimeJson, [Text.UTF8Encoding]::new($false))
Write-Output "已构建并验证项目隔离worker：$hash"
