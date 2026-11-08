# 常驻 Rust worktree：只重置源码，永久保留 src-tauri/target 与 work。
[CmdletBinding()]
param(
    [Parameter(Position=0,Mandatory=$true)][ValidateSet('init','reset','status')][string]$Command,
    [ValidatePattern('^rust-[1-9][0-9]*$')][string]$Name='rust-1',
    [string]$Repository=(Join-Path $PSScriptRoot '../..'),
    [string]$Base='HEAD',
    [switch]$SyncSourceChanges,
    [string]$Source,
    [string[]]$CopyPaths=@('models/sr')
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest

function Full-GPath([string]$Value) {
    $result=[IO.Path]::GetFullPath($Value).TrimEnd('\','/')
    if ($result -notmatch '^[Gg]:[\\/]') { throw "只允许 G 盘路径：$result" }
    return $result
}
function Same-Path([string]$Left,[string]$Right) { return [StringComparer]::OrdinalIgnoreCase.Equals((Full-GPath $Left),(Full-GPath $Right)) }
function In-Tree([string]$Path,[string]$Tree) {
    $pathValue=Full-GPath $Path; $treeValue=Full-GPath $Tree
    return (Same-Path $pathValue $treeValue) -or $pathValue.StartsWith($treeValue+'\',[StringComparison]::OrdinalIgnoreCase)
}
function Git([string]$Directory,[string[]]$Arguments) {
    $result=& git.exe -C $Directory @Arguments
    if ($LASTEXITCODE -ne 0) { throw "git 失败（$LASTEXITCODE）：$($Arguments -join ' ')" }
    return $result
}
function Assert-NoParentLink([string]$Path) {
    $cursor=Full-GPath $Path
    while ($cursor.Length -gt 3) {
        if (Test-Path -LiteralPath $cursor) {
            $item=Get-Item -LiteralPath $cursor -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "工作树及父目录不允许链接点：$cursor" }
        }
        $cursor=Split-Path -Parent $cursor
    }
}
$repositoryPath=Full-GPath $Repository
$repositoryRoot=Full-GPath ((Git $repositoryPath @('rev-parse','--show-toplevel')) -join '')
if (-not (Same-Path $repositoryPath $repositoryRoot)) { throw 'Repository 必须是仓库顶层目录' }
function Common-Directory([string]$Directory) {
    $common=((Git $Directory @('rev-parse','--git-common-dir')) -join '')
    if (-not [IO.Path]::IsPathRooted($common)) { $common=Join-Path $Directory $common }
    return Full-GPath $common
}
$repositoryCommon=Common-Directory $repositoryRoot
$mainLine=Git $repositoryRoot @('worktree','list','--porcelain') | Select-Object -First 1
if ($mainLine -notmatch '^worktree (.+)$') { throw '无法识别主仓路径' }
$mainRoot=Full-GPath $Matches[1]
$worktree=Full-GPath (Join-Path 'G:/Project/momo-wt' $Name)
$target=Full-GPath (Join-Path $worktree 'src-tauri/target')
$work=Full-GPath (Join-Path $worktree 'work')
$branch='codex/'+$Name
if (Same-Path $worktree $mainRoot) { throw '禁止在主仓运行' }
if (Same-Path $worktree $repositoryRoot) { throw '禁止把派发仓库自身作为 Rust worktree' }
Assert-NoParentLink $worktree
if (-not $Source) { $Source=$repositoryRoot }
$sourceRoot=Full-GPath $Source
if (-not (Same-Path $sourceRoot ((Git $sourceRoot @('rev-parse','--show-toplevel')) -join ''))) { throw 'Source 必须是仓库顶层目录' }
function Assert-Worktree {
    Assert-NoParentLink $worktree
    Assert-NoParentLink $target
    Assert-NoParentLink $work
    $actual=Full-GPath ((Git $worktree @('rev-parse','--show-toplevel')) -join '')
    if (-not (Same-Path $actual $worktree) -or (Same-Path $actual $mainRoot)) { throw '工作树顶层核对失败，拒绝写入' }
    if (-not (Same-Path (Common-Directory $worktree) $repositoryCommon)) { throw '目标属于另一个 Git 仓库，拒绝写入' }
    if (((Git $worktree @('branch','--show-current')) -join '') -ne $branch) { throw "目标不是专用分支 $branch，拒绝写入" }
    $gitFile=Get-Item -LiteralPath (Join-Path $worktree '.git') -Force
    if ($gitFile.PSIsContainer -or ($gitFile.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw '目标不是独立的 Git linked worktree' }
    if (Test-Path -LiteralPath $target) {
        if ((Get-Item -LiteralPath $target -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'target 不允许是链接点' }
    }
}
function Assert-Deletable([string]$Path) {
    $absolute=Full-GPath $Path
    if (-not (In-Tree $absolute $worktree) -or (Same-Path $absolute $worktree) -or (In-Tree $absolute $target) -or (In-Tree $absolute $work)) { throw "禁止删除：$absolute" }
    return $absolute
}
function Find-Links([string]$Directory) {
    $queue=[Collections.Generic.Queue[string]]::new(); $queue.Enqueue($Directory)
    while ($queue.Count) {
        $current=$queue.Dequeue()
        foreach ($item in Get-ChildItem -LiteralPath $current -Force) {
            if ((In-Tree $item.FullName $target) -or (In-Tree $item.FullName $work)) { continue }
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { $item }
            elseif ($item.PSIsContainer -and $item.Name -ne '.git') { $queue.Enqueue($item.FullName) }
        }
    }
}
function Disconnect-Links {
    Assert-Worktree
    $links=@(Find-Links $worktree)
    Write-Output '删除前的 ReparsePoint 清单（target/work 为保护区，不遍历、不解除）：'
    $links | Select-Object FullName,LinkType,Target | Format-Table -AutoSize | Out-Host
    foreach ($item in $links) {
        $safePath=Assert-Deletable $item.FullName
        # 原生非递归删除只解除链接，避免跨 shell 拼接删除命令或跟随链接目标。
        if ($item.PSIsContainer) { [IO.Directory]::Delete($safePath,$false) }
        else { [IO.File]::Delete($safePath) }
    }
    if (@(Find-Links $worktree).Count) { throw '仍有未解除的链接点，停止删除' }
}
function Set-LocalCargo {
    Assert-Worktree
    $tmp=Full-GPath (Join-Path $work 'build-cache/tmp'); $ort=Full-GPath (Join-Path $work 'build-cache/ort')
    foreach ($dir in @($tmp,$ort,$target,(Join-Path $worktree '.cargo'))) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    $env:TEMP=$tmp; $env:TMP=$tmp; $env:TMPDIR=$tmp; $env:ORT_CACHE_DIR=$ort; $env:CARGO_TARGET_DIR=$target
    $config=Join-Path $worktree '.cargo/config.toml'
    $text=if (Test-Path -LiteralPath $config) { [IO.File]::ReadAllText($config) } else { '' }
    $newline=if ($text.Contains("`r`n")) { "`r`n" } else { "`n" }
    function Set-TomlValue([string]$Section,[string]$Key,[string]$Value) {
        $sectionPattern='(?ms)^\['+[regex]::Escape($Section)+'\][^\r\n]*(?:\r?\n)(?:(?!^\[).)*'
        $match=[regex]::Match($script:text,$sectionPattern)
        $line=$Key+' = '+$Value
        if (-not $match.Success) { $script:text+=$newline+'['+$Section+']'+$newline+$line+$newline; return }
        $body=$match.Value; $keyPattern='(?m)^'+[regex]::Escape($Key)+'\s*=.*$'
        if ([regex]::IsMatch($body,$keyPattern)) { $body=[regex]::Replace($body,$keyPattern,$line) }
        else { $body=$body.TrimEnd("`r","`n")+$newline+$line+$newline }
        $script:text=$script:text.Substring(0,$match.Index)+$body+$script:text.Substring($match.Index+$match.Length)
    }
    # 嵌套函数显式共享文本，其他 cargo 配置原样保留。
    $script:text=$text
    Set-TomlValue 'build' 'target-dir' ('"'+$target.Replace('\','/')+'"')
    foreach ($entry in @{TEMP=$tmp;TMP=$tmp;TMPDIR=$tmp;ORT_CACHE_DIR=$ort}.GetEnumerator()) { Set-TomlValue 'env' $entry.Key ('{ value = "'+$entry.Value.Replace('\','/')+'", force = true }') }
    [IO.File]::WriteAllText($config,$script:text,[Text.UTF8Encoding]::new($false))
}
function Check-CargoTarget {
    Assert-Worktree
    $metadata=& cargo metadata --manifest-path (Join-Path $worktree 'src-tauri/Cargo.toml') --format-version 1 --no-deps
    if ($LASTEXITCODE -ne 0) { throw 'cargo metadata 失败' }
    $actual=Full-GPath (($metadata -join "`n" | ConvertFrom-Json).target_directory)
    if (-not (Same-Path $actual $target)) { throw "cargo target_directory 不匹配：$actual" }
    Write-Output "cargo target_directory 已核对：$actual"
}
function Restore-LinksAndAssets {
    Assert-Worktree
    $modules=Join-Path $worktree 'node_modules'; $moduleSource=Join-Path $sourceRoot 'node_modules'
    if (-not (Test-Path -LiteralPath $modules)) {
        if (-not (Test-Path -LiteralPath $moduleSource)) { throw 'Source 缺少 node_modules；不自动安装' }
        New-Item -ItemType Junction -Path $modules -Target $moduleSource | Out-Null
    } elseif (-not ((Get-Item -LiteralPath $modules -Force).Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'node_modules 已存在且不是链接点，拒绝覆盖' }
    foreach ($relativePath in $CopyPaths) {
        $from=Full-GPath (Join-Path $sourceRoot $relativePath); $to=Full-GPath (Join-Path $worktree $relativePath)
        if (-not (In-Tree $from $sourceRoot) -or -not (In-Tree $to $worktree) -or $relativePath -notmatch '^models[\\/]') { throw "只允许复制 models 下的必需资产：$relativePath" }
        if ((Test-Path -LiteralPath $from) -and -not (Test-Path -LiteralPath $to)) {
            $asset=Get-Item -LiteralPath $from -Force
            if (($asset.Attributes -band [IO.FileAttributes]::ReparsePoint) -or @(Get-ChildItem -LiteralPath $from -Recurse -Force -Attributes ReparsePoint).Count) { throw '资产含链接点，拒绝递归复制' }
            New-Item -ItemType Directory -Path (Split-Path -Parent $to) -Force | Out-Null
            Copy-Item -LiteralPath $from -Destination $to -Recurse
        }
    }
}
function Sync-Source {
    # 只复制 source 的未提交 src/scripts 文件；不复制 target、配置或依赖。
    $changed=@(Git $sourceRoot @('-c','core.quotePath=false','diff','--name-only','HEAD','--','src','scripts'))
    $changed+=@(Git $sourceRoot @('-c','core.quotePath=false','ls-files','--others','--exclude-standard','--','src','scripts'))
    foreach ($file in @($changed | Sort-Object -Unique)) {
        if (-not $file) { continue }
        if ($file -notmatch '^(src|scripts)/') { throw "超出同步白名单：$file" }
        $from=Full-GPath (Join-Path $sourceRoot $file); $to=Full-GPath (Join-Path $worktree $file)
        if (-not (In-Tree $from $sourceRoot) -or -not (In-Tree $to $worktree)) { throw '同步路径越界' }
        if (Test-Path -LiteralPath $from) {
            Assert-NoParentLink $from
            New-Item -ItemType Directory -Path (Split-Path -Parent $to) -Force | Out-Null
            Copy-Item -LiteralPath $from -Destination $to -Force
        } elseif (Test-Path -LiteralPath $to) {
            Disconnect-Links
            $safe=Assert-Deletable $to
            Remove-Item -LiteralPath $safe -Force
        }
    }
}

if ($Command -eq 'init') {
    if (-not (Test-Path -LiteralPath $worktree)) {
        $existing=@(Git $repositoryRoot @('branch','--list',$branch))
        if ($existing.Count) { Git $repositoryRoot @('worktree','add',$worktree,$branch) | Out-Host }
        else { Git $repositoryRoot @('worktree','add','-b',$branch,$worktree,$Base) | Out-Host }
    }
    Assert-Worktree; Set-LocalCargo; Restore-LinksAndAssets; Check-CargoTarget
} elseif ($Command -eq 'reset') {
    Assert-Worktree
    $tree=((Git $repositoryRoot @('rev-parse','--verify',($Base+'^{tree}'))) -join '')
    $kind=((Git $repositoryRoot @('cat-file','-t',$Base)) -join '')
    $protected=@(Git $repositoryRoot @('ls-tree','-r','--name-only',$tree,'--','src-tauri/target','work','node_modules'))
    if ($protected.Count) { throw '基线跟踪了 target/work/node_modules；拒绝重置保护区' }
    $parentEntry=((Git $repositoryRoot @('ls-tree',$tree,'--','src-tauri')) -join '')
    if ($parentEntry -notmatch '^040000 tree ') { throw '基线的 src-tauri 不是目录，拒绝覆盖 target 的父目录' }
    Disconnect-Links
    Git $worktree @('restore','--source=HEAD','--staged','--worktree','--','.cargo/config.toml') | Out-Host
    if ($kind -eq 'tree') {
        # 树对象不是 commit，不能直接 git reset --hard；不创建合成提交。
        Git $worktree @('reset','--hard','HEAD') | Out-Host
        Git $worktree @('read-tree','--reset','-u',$tree) | Out-Host
    } else { Git $worktree @('reset','--hard',$Base) | Out-Host }
    # 不使用 -x；即使未来忽略规则变化，target/work 仍有显式保护。
    Git $worktree @('clean','-nd','-e','src-tauri/target/','-e','work/','-e','node_modules/') | Out-Host
    Git $worktree @('clean','-fd','-e','src-tauri/target/','-e','work/','-e','node_modules/') | Out-Host
    if ($SyncSourceChanges) { Sync-Source }
    Set-LocalCargo; Restore-LinksAndAssets; Check-CargoTarget
    $state=@{base=$Base;tree=$tree;head=((Git $worktree @('rev-parse','HEAD')) -join '');source=$sourceRoot;synced=[bool]$SyncSourceChanges;at=[DateTime]::UtcNow.ToString('o')}
    [IO.File]::WriteAllText((Join-Path $work 'rust-worktree-state.json'),($state | ConvertTo-Json),[Text.UTF8Encoding]::new($false))
}
Assert-Worktree
$bytes=[long]0
if (Test-Path -LiteralPath $target) {
    $queue=[Collections.Generic.Queue[string]]::new();$queue.Enqueue($target)
    while ($queue.Count) { foreach ($item in Get-ChildItem -LiteralPath $queue.Dequeue() -Force) { if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { continue };if ($item.PSIsContainer) {$queue.Enqueue($item.FullName)} else {$bytes+=$item.Length} } }
}
$stateFile=Join-Path $work 'rust-worktree-state.json'
[pscustomobject]@{worktree=$worktree;head=((Git $worktree @('rev-parse','HEAD')) -join '');headTree=((Git $worktree @('rev-parse','HEAD^{tree}')) -join '');target=$target;targetGiB=[Math]::Round($bytes/1GB,2);baseline=if(Test-Path -LiteralPath $stateFile){Get-Content -LiteralPath $stateFile -Raw}else{'尚无 reset 记录'}} | Format-List
