param([string]$SourcePath, [switch]$Offline, [string[]]$PatchSet, [string]$StageDirectory, [string]$TargetDirectory)
$ErrorActionPreference = 'Stop'
$projectRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$repository = 'https://github.com/logolabs/inkvec'
$revision = '063398552190e9e8a1077338d6cbc4e902c387ed'
# 只有显式新参数进入本地补丁分支；下面的原默认安装流程保留。
if ($PSBoundParameters.ContainsKey('PatchSet') -or $PSBoundParameters.ContainsKey('StageDirectory') -or $PSBoundParameters.ContainsKey('TargetDirectory')) {
    if (!$PatchSet -or !$StageDirectory) { throw '本地修复版必须同时显式提供PatchSet和StageDirectory' }
    if (!$SourcePath) { throw '本地修复版必须提供已有原始SourcePath，不下载或修改原始源码' }
    function Get-InkvecSHA([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
    function Write-InkvecJSON([string]$Path, $Value) { [IO.File]::WriteAllText($Path, ($Value | ConvertTo-Json -Depth 12), [Text.UTF8Encoding]::new($false)) }
    function Assert-InkvecNoLink([string]$Path) {
        $cursor = [IO.Path]::GetFullPath($Path)
        while ($cursor) {
            if ((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "拒绝重解析点/链接路径：$cursor" }
            $parent = Split-Path -Parent $cursor
            if ($parent -eq $cursor) { break }
            $cursor = $parent
        }
    }
    function Get-InkvecGPath([string]$Path) {
        $full = [IO.Path]::GetFullPath($Path).TrimEnd('\','/')
        if ($full -notmatch '^[Gg]:[\\/]') { throw "构建、暂存及临时目录必须在G盘：$full" }
        Assert-InkvecNoLink $full
        $full
    }
    $workRoot = Get-InkvecGPath (Join-Path $projectRoot 'work')
    function Assert-InkvecWorkPath([string]$Path) {
        $full = Get-InkvecGPath $Path
        if (!$full.StartsWith($workRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'StageDirectory及源码缓存必须位于本项目G盘work内，不能写resources或安装目录' }
        $full
    }
    function Get-InkvecTree([string]$Directory) {
        $prefix = [IO.Path]::GetFullPath($Directory).TrimEnd('\','/') + [IO.Path]::DirectorySeparatorChar
        @(Get-ChildItem -LiteralPath $Directory -Recurse -Force | Sort-Object FullName | ForEach-Object {
            $relative = $_.FullName.Substring($prefix.Length).Replace('\','/')
            if ($_.Attributes -band [IO.FileAttributes]::ReparsePoint -or $relative -match '(^|/)(\.git|target)(/|$)') { throw "源码清单包含禁止的链接/.git/target：$relative" }
            if (!$_.PSIsContainer) { [ordered]@{path=$relative;sha256=(Get-InkvecSHA $_.FullName);bytes=$_.Length} }
        })
    }
    $stage = Assert-InkvecWorkPath $StageDirectory
    if (Test-Path -LiteralPath $stage) { throw 'StageDirectory已存在，拒绝覆写任何已有交付' }
    $baseSource = [IO.Path]::GetFullPath($SourcePath)
    if (!(Test-Path -LiteralPath $baseSource -PathType Container)) { throw '原始源码不存在；stage模式不下载' }
    Assert-InkvecNoLink $baseSource
    if ($stage.StartsWith($baseSource.TrimEnd('\','/')+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'StageDirectory不能写入原始源码目录' }
    if (!$TargetDirectory) { if ($env:CARGO_TARGET_DIR) { $TargetDirectory=$env:CARGO_TARGET_DIR } else { $TargetDirectory=Join-Path $baseSource 'target' } }
    $buildTarget = Get-InkvecGPath $TargetDirectory
    if (!(Test-Path -LiteralPath $buildTarget -PathType Container)) { throw 'TargetDirectory必须是已有G盘target，不另建完整target' }
    if ($buildTarget -eq $stage -or $buildTarget.StartsWith($stage+[IO.Path]::DirectorySeparatorChar,[StringComparison]::OrdinalIgnoreCase)) { throw 'target不能位于StageDirectory内' }
    $patchEntries = @(); $index=0
    foreach ($path in $PatchSet) {
        $full=[IO.Path]::GetFullPath($path)
        if (!(Test-Path -LiteralPath $full -PathType Leaf)) { throw "patch文件不存在：$full" }
        Assert-InkvecNoLink $full
        $digest=Get-InkvecSHA $full; $index++
        $patchEntries += [ordered]@{file=('{0:D2}-{1}.patch' -f $index,$digest);originalName=[IO.Path]::GetFileName($full);sha256=$digest;bytes=(Get-Item -LiteralPath $full).Length}
    }
    $identity=$revision+"`n"+(($patchEntries | ForEach-Object {$_.sha256}) -join "`n")+"`n"
    $hasher=[Security.Cryptography.SHA256]::Create()
    try { $patchSHA=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($identity)))).Replace('-','').ToLowerInvariant() } finally { $hasher.Dispose() }
    $cacheRoot=Assert-InkvecWorkPath (Join-Path $workRoot 'build-cache/inkvec-patched')
    $cache=Assert-InkvecWorkPath (Join-Path $cacheRoot ($revision+'-'+$patchSHA))
    $runId=[Guid]::NewGuid().ToString('N')
    $runRoot=Assert-InkvecWorkPath (Join-Path $cacheRoot ('runs/'+$runId))
    $preparing=Assert-InkvecWorkPath (Join-Path $cacheRoot ('prepare-'+$runId))
    $partial=Assert-InkvecWorkPath ($stage+'.partial-'+$runId)
    $savedEnvironment=@{}
    foreach ($name in @('TEMP','TMP','TMPDIR','CARGO_BUILD_JOBS','CARGO_TARGET_DIR','CARGO_HOME','GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE','GIT_CEILING_DIRECTORIES','GIT_OPTIONAL_LOCKS')) { $savedEnvironment[$name]=[Environment]::GetEnvironmentVariable($name) }
    New-Item -ItemType Directory -Path (Join-Path $runRoot 'tmp') -Force | Out-Null
    $phase='verify-source'; $ownedDirectories=@()
    try {
        foreach ($name in @('TEMP','TMP','TMPDIR')) { [Environment]::SetEnvironmentVariable($name,(Join-Path $runRoot 'tmp')) }
        $env:CARGO_BUILD_JOBS='4'; $env:CARGO_TARGET_DIR=$buildTarget
        if ($env:CARGO_HOME -and $env:CARGO_HOME -match '^[Gg]:[\\/]') { $env:CARGO_HOME=Get-InkvecGPath $env:CARGO_HOME } else { $env:CARGO_HOME=Get-InkvecGPath (Join-Path $workRoot 'build-cache/cargo-home') }
        foreach ($name in @('GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE')) { Remove-Item -LiteralPath ('Env:'+ $name) -ErrorAction SilentlyContinue }
        $env:GIT_OPTIONAL_LOCKS='0' # git status不刷新写入原始index。
        $actualOrigin=(& git -C $baseSource remote get-url origin | Out-String).Trim().TrimEnd('/') -replace '\.git$', ''
        if ($LASTEXITCODE -ne 0 -or $actualOrigin -ne $repository) { throw '源码origin不是固定官方仓库' }
        $actualBase=(& git -C $baseSource rev-parse HEAD | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $actualBase -ne $revision) { throw '原始源码提交与锁定版本不一致' }
        $baseDirty=(& git -C $baseSource status --porcelain --untracked-files=no | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $baseDirty) { throw '原始源码含已跟踪修改，不把未知修改当官方base' }
        $protected=@('Cargo.lock','LICENSE','NOTICE','docs/THIRD_PARTY.md'); $protectedSHA=[ordered]@{}
        foreach ($file in $protected) { $protectedSHA[$file]=Get-InkvecSHA (Join-Path $baseSource $file) }
        $trackedText=(& git -C $baseSource ls-files -z | Out-String)
        if ($LASTEXITCODE -ne 0) { throw '读取原始tracked源码清单失败' }
        $trackedFiles=@($trackedText.TrimEnd("`r","`n").Split([char]0,[StringSplitOptions]::RemoveEmptyEntries))
        if (!$trackedFiles.Count) { throw '原始tracked源码清单为空' }
        New-Item -ItemType Directory -Path (Join-Path $preparing 'source'),(Join-Path $preparing 'patches') -Force | Out-Null
        $ownedDirectories += $preparing
        $preparedSource=Join-Path $preparing 'source'; $baseManifest=@()
        foreach ($file in $trackedFiles) {
            if ([IO.Path]::IsPathRooted($file) -or $file -match '(^|[/\\])(\.\.|\.git|target)([/\\]|$)' -or $file.Contains(':')) { throw "拒绝非安全tracked路径：$file" }
            $from=Join-Path $baseSource $file; $to=Join-Path $preparedSource $file
            Assert-InkvecNoLink $from
            if (!(Test-Path -LiteralPath $from -PathType Leaf)) { throw "tracked源码不是普通文件：$file" }
            $originalSHA=Get-InkvecSHA $from
            New-Item -ItemType Directory -Path (Split-Path -Parent $to) -Force | Out-Null
            Copy-Item -LiteralPath $from -Destination $to
            if ((Get-InkvecSHA $to) -ne $originalSHA) { throw 'tracked源码复制校验失败' }
            $baseManifest += [ordered]@{path=$file;sha256=$originalSHA}
        }
        $phase='apply-patches'
        # no-index仍会发现上层项目仓库并跳过前缀外patch，必须限定副本的仓库发现边界。
        foreach ($name in @('GIT_DIR','GIT_WORK_TREE','GIT_COMMON_DIR','GIT_INDEX_FILE')) { Remove-Item -LiteralPath ('Env:'+ $name) -ErrorAction SilentlyContinue }
        $env:GIT_CEILING_DIRECTORIES=$cacheRoot.Replace('\','/')
        for ($i=0; $i -lt $PatchSet.Count; $i++) {
            $copy=Join-Path (Join-Path $preparing 'patches') $patchEntries[$i].file
            Copy-Item -LiteralPath ([IO.Path]::GetFullPath($PatchSet[$i])) -Destination $copy
            if ((Get-InkvecSHA $copy) -ne $patchEntries[$i].sha256) { throw 'patch复制时内容改变' }
            & git -C $preparedSource -c core.longpaths=true -c core.autocrlf=false apply --no-index --check -- $copy 2>&1 | Out-File -LiteralPath (Join-Path $runRoot 'patch.log') -Append -Encoding utf8
            if ($LASTEXITCODE -ne 0) { throw 'patch --check失败；不构建、不交付' }
            & git -C $preparedSource -c core.longpaths=true -c core.autocrlf=false apply --no-index -- $copy 2>&1 | Out-File -LiteralPath (Join-Path $runRoot 'patch.log') -Append -Encoding utf8
            if ($LASTEXITCODE -ne 0) { throw 'patch应用失败；不构建、不交付' }
        }
        foreach ($file in $protected) { if ((Get-InkvecSHA (Join-Path $preparedSource $file)) -ne $protectedSHA[$file]) { throw "patch不得改变锁或许可：$file" } }
        $patchedManifest=@(Get-InkvecTree $preparedSource)
        $baseByPath=@{}; foreach ($item in $baseManifest) { $baseByPath[$item.path]=$item.sha256 }
        if ($patchedManifest.Count -eq $baseManifest.Count -and @($patchedManifest | Where-Object {$_.sha256 -ne $baseByPath[$_.path]}).Count -eq 0) { throw 'patch未改变任何源码，拒绝将跳过或空补丁登记为本地修复版' }
        $provenance=[ordered]@{schemaVersion=1;repository=$repository;baseRevision=$revision;sourceKind='local-patched';localPatchSetSHA256=$patchSHA;patchSetHashAlgorithm='SHA256(baseRevision + LF + ordered patch SHA256 values separated by LF + LF)';patches=$patchEntries;officialTrackedSource=$baseManifest;patchedSource=$patchedManifest;protectedSourceSHA256=$protectedSHA}
        Write-InkvecJSON (Join-Path $preparing 'patch-provenance.json') $provenance
        # 重新从base派生预期树，比对已有keyed源码缓存，拒绝未知缓存改动。
        if (Test-Path -LiteralPath $cache) {
            $expected=@(Get-InkvecTree $preparing) | ConvertTo-Json -Depth 6 -Compress
            $actual=@(Get-InkvecTree $cache) | ConvertTo-Json -Depth 6 -Compress
            if ($actual -ne $expected) { throw '已有补丁源码缓存与本次派生清单不符；不覆写未知缓存' }
        } else { [IO.Directory]::Move($preparing,$cache) }
        $buildSource=Join-Path $cache 'source'; $phase='build'
        $stageBuildArgs=@('build','--manifest-path',(Join-Path $buildSource 'Cargo.toml'),'--release','--locked','-p','inkvec-cli','--no-default-features','--target-dir',$buildTarget)
        if ($Offline) { $stageBuildArgs += '--offline' }
        Write-InkvecJSON (Join-Path $runRoot 'command.json') @{command='cargo';arguments=$stageBuildArgs;source=$buildSource;target=$buildTarget;patchSetSHA256=$patchSHA}
        & cargo @stageBuildArgs 1> (Join-Path $runRoot 'build.stdout.log') 2> (Join-Path $runRoot 'build.stderr.log')
        if ($LASTEXITCODE -ne 0) { throw '本地修复版构建失败，不交付stage' }
        if ((@(Get-InkvecTree $buildSource) | ConvertTo-Json -Depth 6 -Compress) -ne ($patchedManifest | ConvertTo-Json -Depth 6 -Compress)) { throw '构建后源码清单改变；拒绝交付' }
        foreach ($file in $trackedFiles) { if ((Get-InkvecSHA (Join-Path $baseSource $file)) -ne $baseByPath[$file]) { throw '原始tracked源码在执行期间变化；拒绝交付' } }
        $builtBinary=Join-Path $buildTarget 'release/inkvec.exe'
        $builtVersion=(& $builtBinary -V | Out-String).Trim()
        if ($LASTEXITCODE -ne 0 -or $builtVersion -ne 'inkvec 0.3.1') { throw '本地修复版实际启动版本校验失败' }
        $phase='stage'; Assert-InkvecNoLink $stage
        New-Item -ItemType Directory -Path (Join-Path $partial 'patches') -Force | Out-Null
        $ownedDirectories += $partial
        Copy-Item -LiteralPath $builtBinary -Destination (Join-Path $partial 'inkvec.exe')
        $binarySHA=Get-InkvecSHA (Join-Path $partial 'inkvec.exe')
        if ($binarySHA -ne (Get-InkvecSHA $builtBinary)) { throw 'stage二进制复制校验失败' }
        foreach ($pair in @(@('LICENSE','INKVEC-LICENSE.txt'),@('NOTICE','INKVEC-NOTICE.txt'),@('docs/THIRD_PARTY.md','INKVEC-THIRD-PARTY.md'))) {
            Copy-Item -LiteralPath (Join-Path $baseSource $pair[0]) -Destination (Join-Path $partial $pair[1])
            if ((Get-InkvecSHA (Join-Path $partial $pair[1])) -ne $protectedSHA[$pair[0]]) { throw '许可文件复制校验失败' }
        }
        Copy-Item -LiteralPath (Join-Path $cache 'patch-provenance.json') -Destination (Join-Path $partial 'patch-provenance.json')
        foreach ($patchEntry in $patchEntries) {
            Copy-Item -LiteralPath (Join-Path (Join-Path $cache 'patches') $patchEntry.file) -Destination (Join-Path (Join-Path $partial 'patches') $patchEntry.file)
            if ((Get-InkvecSHA (Join-Path (Join-Path $partial 'patches') $patchEntry.file)) -ne $patchEntry.sha256) { throw 'stage patch复制校验失败' }
        }
        $entry=[ordered]@{
            schemaVersion=1;engine='inkvec-quality';version='0.3.1';revision=$revision;baseRevision=$revision
            repository=$repository;sourceTag='v0.3.1';license='Apache-2.0';sourceKind='local-patched'
            localPatchSetSHA256=$patchSHA;patchProvenance='patch-provenance.json';patchProvenanceSHA256=(Get-InkvecSHA (Join-Path $partial 'patch-provenance.json'))
            binary='inkvec.exe';binaryBytes=(Get-Item -LiteralPath (Join-Path $partial 'inkvec.exe')).Length;binarySHA256=$binarySHA
            sourceCargoLockSHA256=$protectedSHA['Cargo.lock'];sourceLicenseSHA256=$protectedSHA['LICENSE'];sourceNoticeSHA256=$protectedSHA['NOTICE'];sourceThirdPartySHA256=$protectedSHA['docs/THIRD_PARTY.md']
            hashProvenance='本地修复版构建SHA256；官方base提交加独立列明的本地patch，不是未修改上游或发布者签名'
            build='cargo build --release --locked -p inkvec-cli --no-default-features';buildSourceDirectory=$buildSource;buildTargetDirectory=$buildTarget
            modelsDownloaded=$false;runtimeDownloads=$false
        }
        Write-InkvecJSON (Join-Path $partial 'runtime.json') $entry
        Assert-InkvecNoLink $stage
        New-Item -ItemType Directory -Path (Split-Path -Parent $stage) -Force | Out-Null
        [IO.Directory]::Move($partial,$stage) # 已存在即失败，绝不移动进或替换已有目录。
        Write-InkvecJSON (Join-Path $runRoot 'status.json') @{status='staged';stage=$stage;binarySHA256=$binarySHA;patchSetSHA256=$patchSHA}
        Write-Output "已暂存本地修复Inkvec（未安装）：$stage；patch=$patchSHA；binary=$binarySHA"
    } catch {
        Write-InkvecJSON (Join-Path $runRoot 'status.json') @{status='failed';phase=$phase;error=$_.Exception.Message;stage=$stage;patchSetSHA256=$patchSHA}
        throw
    } finally {
        try {
            foreach ($owned in $ownedDirectories) {
                if (Test-Path -LiteralPath $owned) {
                    $checked=Assert-InkvecWorkPath $owned
                    if ($checked -ne $preparing -and $checked -ne $partial) { throw '拒绝清理非本次独占临时目录' }
                    Remove-Item -LiteralPath $checked -Recurse -Force
                }
            }
        } finally {
            foreach ($name in $savedEnvironment.Keys) {
                if ($null -eq $savedEnvironment[$name]) { Remove-Item -LiteralPath ('Env:'+ $name) -ErrorAction SilentlyContinue }
                else { [Environment]::SetEnvironmentVariable($name,$savedEnvironment[$name]) }
            }
        }
    }
    return
}
if (!$SourcePath) { $SourcePath = Join-Path $PSScriptRoot 'cache/inkvec' }
$source = [IO.Path]::GetFullPath($SourcePath)
# 兼容旧参数/资源路径，但任何clone/build实际写入仍必须遵守永久G盘偏好。
$legacyWritePaths=@($source,(Join-Path $source 'target'),$projectRoot)
foreach ($name in @('TEMP','TMP','TMPDIR')) {
    $value=[Environment]::GetEnvironmentVariable($name)
    if (!$value) { throw "旧构建也必须显式设置G盘$name" }
    $legacyWritePaths += $value
}
if ($env:CARGO_HOME) { $legacyWritePaths += $env:CARGO_HOME } else { $legacyWritePaths += (Join-Path $env:USERPROFILE '.cargo') }
foreach ($path in $legacyWritePaths) {
    $cursor=[IO.Path]::GetFullPath($path)
    if ($cursor -notmatch '^[Gg]:[\\/]') { throw "旧构建的源码/target/缓存/临时写入必须在G盘：$cursor" }
    while ($cursor) {
        if ((Test-Path -LiteralPath $cursor) -and ((Get-Item -LiteralPath $cursor -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw "旧构建拒绝重解析点/链接路径：$cursor" }
        $parent=Split-Path -Parent $cursor
        if ($parent -eq $cursor) { break }
        $cursor=$parent
    }
}
if (!(Test-Path -LiteralPath $source)) {
    if ($Offline) { throw '指定的Inkvec源码缓存不存在，离线模式不下载' }
    New-Item -ItemType Directory -Path (Split-Path -Parent $source) -Force | Out-Null
    & git clone --filter=blob:none --no-checkout $repository $source
    if ($LASTEXITCODE -ne 0) { throw '官方源码获取失败；保留断点，不登记安装成功' }
    & git -C $source checkout --detach $revision
    if ($LASTEXITCODE -ne 0) { throw '无法检出锁定提交，未运行构建' }
}
$origin = (& git -C $source remote get-url origin | Out-String).Trim().TrimEnd('/') -replace '\.git$', ''
if ($LASTEXITCODE -ne 0 -or $origin -ne $repository) { throw '源码origin不是固定官方仓库；不构建未知来源' }
$actualRevision = (& git -C $source rev-parse HEAD | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $actualRevision -ne $revision) { throw '源码提交与锁定版本不一致，不移动现有源码或分支' }
$dirty = (& git -C $source status --porcelain --untracked-files=no | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $dirty) { throw '源码含已跟踪修改，拒绝覆盖或将未知修改打包' }
foreach ($file in @('Cargo.lock','LICENSE','NOTICE','docs/THIRD_PARTY.md')) {
    if (!(Test-Path -LiteralPath (Join-Path $source $file) -PathType Leaf)) { throw "固定源码缺少$file" }
}
$buildArgs = @('build','--manifest-path',(Join-Path $source 'Cargo.toml'),'--release','--locked','-p','inkvec-cli','--no-default-features','--target-dir',(Join-Path $source 'target'))
if ($Offline) { $buildArgs += '--offline' }
$previousJobs = $env:CARGO_BUILD_JOBS
try {
    $env:CARGO_BUILD_JOBS = '4'
    & cargo @buildArgs
    if ($LASTEXITCODE -ne 0) { throw 'Inkvec固定依赖构建失败，不登记安装完成' }
} finally { $env:CARGO_BUILD_JOBS = $previousJobs }
$binary = Join-Path $source 'target/release/inkvec.exe'
$version = (& $binary -V | Out-String).Trim()
if ($LASTEXITCODE -ne 0 -or $version -ne 'inkvec 0.3.1') { throw '构建产物版本或实际启动检查不通过' }
$resources = Join-Path $projectRoot 'src-tauri/resources/vector'
New-Item -ItemType Directory -Path $resources -Force | Out-Null
$target = Join-Path $resources 'inkvec.exe'
Copy-Item -LiteralPath $binary -Destination $target
$hash = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLowerInvariant()
if ($hash -ne (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant()) { throw '资源复制校验失败' }
$entry = [ordered]@{
    schemaVersion=1; engine='inkvec-quality'; version='0.3.1'; revision=$revision
    repository=$repository; sourceTag='v0.3.1'; license='Apache-2.0'; binary='inkvec.exe'
    binaryBytes=(Get-Item -LiteralPath $target).Length; binarySHA256=$hash
    sourceCargoLockSHA256=(Get-FileHash -LiteralPath (Join-Path $source 'Cargo.lock')).Hash.ToLowerInvariant()
    hashProvenance='本机构建后SHA256；非发布者签名；固定提交与Cargo.lock'
    build='cargo build --release --locked -p inkvec-cli --no-default-features'
    modelsDownloaded=$false; runtimeDownloads=$false
}
$runtimeJson = $entry | ConvertTo-Json -Depth 4
[IO.File]::WriteAllText((Join-Path $resources 'runtime.json'), $runtimeJson, [Text.UTF8Encoding]::new($false))
Copy-Item -LiteralPath (Join-Path $source 'LICENSE') -Destination (Join-Path $resources 'INKVEC-LICENSE.txt')
Copy-Item -LiteralPath (Join-Path $source 'docs/THIRD_PARTY.md') -Destination (Join-Path $resources 'INKVEC-THIRD-PARTY.md')
Copy-Item -LiteralPath (Join-Path $source 'NOTICE') -Destination (Join-Path $resources 'INKVEC-NOTICE.txt')
Write-Output "已验证固定Inkvec源码/许可/实际启动与复制：$hash"
