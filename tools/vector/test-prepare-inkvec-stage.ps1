param([string]$CandidatePath = "$PSScriptRoot/prepare-inkvec.ps1", [string]$WorkDirectory = "$PSScriptRoot/../../work/agent-runs/inkvec-staging-tests", [string]$RunName = 'green', [switch]$OnlyStaging, [switch]$SkipReparseFixture, [string]$OnlyCase)
$ErrorActionPreference = 'Stop'
$runRoot = [IO.Path]::GetFullPath((Join-Path $WorkDirectory $RunName))
if ($runRoot -notmatch '^[Gg]:[\\/]') { throw '直接脚本测试输出必须在G盘' }
if (Test-Path -LiteralPath $runRoot) { throw '测试输出目录已存在，不覆写证据' }
New-Item -ItemType Directory -Path "$runRoot/tmp" -Force | Out-Null
$env:TEMP = "$runRoot/tmp"; $env:TMP = $env:TEMP; $env:TMPDIR = $env:TEMP
$fakeSource = @'
using System;
public static class FakeInkvec {
    public static int Main(string[] args) {
        Console.WriteLine(Environment.GetEnvironmentVariable("FAKE_INKVEC_VERSION") ?? "inkvec 0.3.1");
        return 0;
    }
}
'@
[IO.File]::WriteAllText("$runRoot/fake.cs", $fakeSource)
& 'C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe' /nologo /utf8output /target:exe ('/out:'+[IO.Path]::GetFullPath("$runRoot/fake-inkvec.exe")) ([IO.Path]::GetFullPath("$runRoot/fake.cs"))
if ($LASTEXITCODE -ne 0) { throw 'fake exe编译失败' }
$global:TestFakeInkvecExecutable = [IO.Path]::GetFullPath("$runRoot/fake-inkvec.exe")
$global:TestActualGit = (Get-Command git.exe).Source
$results = [Collections.Generic.List[object]]::new()
$revision = '063398552190e9e8a1077338d6cbc4e902c387ed'
$tracked = @('Cargo.toml','Cargo.lock','LICENSE','NOTICE','docs/THIRD_PARTY.md','crates/inkvec-cli/src/main.rs')
function Hash([string]$p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLowerInvariant() }
function Assert($value,[string]$message) { if (!$value) { throw $message } }
function Fixture([string]$name) {
    $global:fixture = Join-Path $runRoot $name
    $global:project = [IO.Path]::GetFullPath("$fixture/project"); $global:source = [IO.Path]::GetFullPath("$fixture/source"); $global:target = [IO.Path]::GetFullPath("$fixture/target")
    New-Item -ItemType Directory -Path "$project/tools/vector","$project/work","$source/.git","$source/docs","$source/crates/inkvec-cli/src",$target -Force | Out-Null
    Copy-Item -LiteralPath $CandidatePath -Destination "$project/tools/vector/prepare-inkvec.ps1"
    foreach ($file in $tracked) { [IO.File]::WriteAllText("$source/$file", "official:$file`n") }
    [IO.File]::WriteAllText("$source/untracked-secret", 'must not copy')
    $global:patch = "$fixture/local.patch"
    [IO.File]::WriteAllText($patch, "diff --git a/crates/inkvec-cli/src/main.rs b/crates/inkvec-cli/src/main.rs`n--- a/crates/inkvec-cli/src/main.rs`n+++ b/crates/inkvec-cli/src/main.rs`n@@ -1 +1 @@`n-official:crates/inkvec-cli/src/main.rs`n+local:crates/inkvec-cli/src/main.rs`n")
    $global:gitCalls = [Collections.Generic.List[object]]::new(); $global:cargoCalls = [Collections.Generic.List[object]]::new()
    $global:mode = ''; $global:builtSource = ''; $env:FAKE_INKVEC_VERSION = $null
    $global:TestSkipped = $false
    $global:sourceHashes = @{}; foreach ($file in $tracked) { $sourceHashes[$file] = Hash "$source/$file" }
}
function git {
    $a = @($args); $global:gitCalls.Add($a); $global:LASTEXITCODE = 0
    Assert ($a[0] -eq '-C') 'git必须固定-C目录'
    while ($a[2] -eq '-c') { $a=@($a[0],$a[1]) + @($a[4..($a.Count-1)]) }
    $dir = $a[1]; $verb = $a[2]
    switch ($verb) {
        'remote' { if ($mode -eq 'wrong-origin') { 'https://example.invalid/inkvec' } else { 'https://github.com/logolabs/inkvec' }; return }
        'rev-parse' { if ($mode -eq 'wrong-rev') { 'bad-revision' } else { $revision }; return }
        'status' { if ($mode -eq 'dirty') { ' M Cargo.lock' }; return }
        'ls-files' { ($tracked -join [char]0) + [char]0; return }
        'apply' {
            Assert ($a -contains '--no-index') '源码副本apply必须无index，不能操作项目.git'
            if ($mode -eq 'silent-skip') { return }
            if (($a -contains '--check') -and $mode -eq 'patch-fail') { $global:LASTEXITCODE=1; 'fixture patch check failed'; return }
            if ($a -notcontains '--check') {
                $checked=@($gitCalls | Where-Object { $_ -contains 'apply' -and $_ -contains '--check' })
                Assert ($checked.Count -gt 0) '必须先apply --check'
            }
            & $global:TestActualGit @args
            if ($LASTEXITCODE -ne 0 -or $a -contains '--check') { return }
            if ($mode -eq 'license-patch') { [IO.File]::WriteAllText("$dir/LICENSE", 'altered license') }
            return
        }
        default { throw "未授权fake git命令：$a" }
    }
}
function cargo {
    $a = @($args); $global:cargoCalls.Add($a); $global:LASTEXITCODE = 0
    $manifest = $a[[Array]::IndexOf($a,'--manifest-path') + 1]
    $to = $a[[Array]::IndexOf($a,'--target-dir') + 1]
    $global:builtSource = Split-Path -Parent $manifest
    if ($mode -eq 'cargo-fail') { $global:LASTEXITCODE = 1; 'fixture cargo failed'; return }
    if ($a -contains '--offline') { Assert ($a -contains '--locked') '离线仍须locked' }
    if ($builtSource -ne $source) {
        Assert (!(Test-Path -LiteralPath "$builtSource/.git")) '不能复制.git'
        Assert (!(Test-Path -LiteralPath "$builtSource/target")) '不能复制target'
        Assert (!(Test-Path -LiteralPath "$builtSource/untracked-secret")) '只能复制tracked源'
        foreach ($k in @('TEMP','TMP','TMPDIR','CARGO_HOME','CARGO_TARGET_DIR')) {
            Assert ([Environment]::GetEnvironmentVariable($k) -match '^[Gg]:[/\\]') "$k必须G盘"
        }
        Assert ([IO.File]::ReadAllText("$builtSource/crates/inkvec-cli/src/main.rs").StartsWith('local:')) 'cargo必须读取已打patch副本'
    }
    New-Item -ItemType Directory -Path "$to/release" -Force | Out-Null
    Copy-Item -LiteralPath $global:TestFakeInkvecExecutable -Destination "$to/release/inkvec.exe"
}
function InvokeCandidate([hashtable]$arguments) {
    $beforeEnv=@{}; foreach($key in @('TEMP','TMP','TMPDIR','CARGO_HOME','CARGO_TARGET_DIR','GIT_DIR','GIT_WORK_TREE','GIT_CEILING_DIRECTORIES')) { $beforeEnv[$key]=[Environment]::GetEnvironmentVariable($key) }
    try { & "$project/tools/vector/prepare-inkvec.ps1" @arguments }
    finally { foreach($key in $beforeEnv.Keys) { Assert ([Environment]::GetEnvironmentVariable($key) -eq $beforeEnv[$key]) "调用结束必须恢复环境：$key" } }
}
function ExpectFail([hashtable]$arguments,[string]$pattern) {
    $failed = $false
    try { InvokeCandidate $arguments } catch { $failed = $true; Assert ($_.Exception.Message -match $pattern) "错误不符：$($_.Exception.Message)" }
    Assert $failed '应拒绝本次调用'
}
function StageArgs { @{ SourcePath=$source; Offline=$true; PatchSet=@($patch); StageDirectory="$project/work/staged"; TargetDirectory=$target } }
function NoProductWrites {
    Assert (!(Test-Path -LiteralPath "$project/src-tauri/resources")) 'stage不得写resources'
    Assert (!(Test-Path -LiteralPath "$project/work/staged")) '失败不得产生stage'
    Assert (@(Get-ChildItem -LiteralPath "$project/work" -Filter '*.partial-*').Count -eq 0) '失败不得残留自己的stage partial'
}
function Test([string]$name,[scriptblock]$body) {
    if ($OnlyCase -and $OnlyCase -ne $name) { return }
    Fixture $name
    try {
        & $body
        foreach ($file in $tracked) { Assert ((Hash "$source/$file") -eq $sourceHashes[$file]) "原始源被改：$file" }
        $results.Add([ordered]@{name=$name;passed=(!$global:TestSkipped);skipped=$global:TestSkipped;gitCalls=$gitCalls.Count;cargoCalls=$cargoCalls.Count})
    } catch {
        $results.Add([ordered]@{name=$name;passed=$false;error=$_.Exception.Message})
        throw
    } finally { $results | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath "$runRoot/results.json" -Encoding utf8 }
}
Test 'staging-success' {
    InvokeCandidate (StageArgs)
    Assert (Test-Path -LiteralPath "$project/work/staged/runtime.json") '显式stage必须交付runtime.json'
    Assert (!(Test-Path -LiteralPath "$project/src-tauri/resources")) 'stage不得写resources'
    $entry = Get-Content -LiteralPath "$project/work/staged/runtime.json" -Raw | ConvertFrom-Json
    Assert ($entry.revision -eq $revision -and $entry.baseRevision -eq $revision) 'base revision必须准确'
    Assert ($entry.sourceKind -eq 'local-patched' -and $entry.localPatchSetSHA256 -match '^[a-f0-9]{64}$') '必须明确本地patch身份'
    $hasher=[Security.Cryptography.SHA256]::Create()
    try { $expectedPatchSet=([BitConverter]::ToString($hasher.ComputeHash([Text.Encoding]::UTF8.GetBytes($revision+"`n"+(Hash $patch)+"`n")))).Replace('-','').ToLowerInvariant() } finally { $hasher.Dispose() }
    Assert ($entry.localPatchSetSHA256 -eq $expectedPatchSet) 'patch集合hash必须可独立重算'
    Assert ($entry.binarySHA256 -eq (Hash "$project/work/staged/inkvec.exe")) 'binary hash不符'
    Assert ($entry.sourceCargoLockSHA256 -eq $sourceHashes['Cargo.lock']) 'lock hash必须原值'
    foreach ($pair in @(@('LICENSE','INKVEC-LICENSE.txt'),@('NOTICE','INKVEC-NOTICE.txt'),@('docs/THIRD_PARTY.md','INKVEC-THIRD-PARTY.md'))) {
        Assert ((Hash "$project/work/staged/$($pair[1])") -eq $sourceHashes[$pair[0]]) '许可文本必须原字节'
    }
    Assert (Test-Path -LiteralPath "$project/work/staged/patch-provenance.json") '缺patch来源'
    Assert ($builtSource -like "$project*work*build-cache*inkvec-patched*") '源码副本必须项目work/build-cache keyed目录'
}
if (!$OnlyStaging) {
    Test 'explicit-empty-new-flags-never-install' {
        ExpectFail @{SourcePath=$source;Offline=$true;PatchSet=@();StageDirectory=''} 'PatchSet|StageDirectory'
        Assert ($gitCalls.Count -eq 0 -and $cargoCalls.Count -eq 0) '显式空新参数不得落旧clone/build/install'
        NoProductWrites
    }
    Test 'reject-c-stage' { $a=StageArgs; $a.StageDirectory='C:/not-authorized-stage'; ExpectFail $a 'G'; Assert ($cargoCalls.Count -eq 0) '拒C不得构建'; NoProductWrites }
    Test 'reject-c-target' { $a=StageArgs; $a.TargetDirectory='C:/not-authorized-target'; ExpectFail $a 'G'; NoProductWrites }
    Test 'reject-resource-stage' { $a=StageArgs; $a.StageDirectory="$project/src-tauri/resources/vector/staged"; ExpectFail $a 'work|resources'; NoProductWrites }
    Test 'missing-stage' { $a=StageArgs; $a.Remove('StageDirectory'); ExpectFail $a 'StageDirectory'; NoProductWrites }
    Test 'missing-patch' { $a=StageArgs; $a.Remove('PatchSet'); ExpectFail $a 'PatchSet'; NoProductWrites }
    Test 'existing-stage' {
        New-Item -ItemType Directory -Path "$project/work/staged" | Out-Null
        [IO.File]::WriteAllText("$project/work/staged/sentinel",'keep'); $before=Hash "$project/work/staged/sentinel"
        ExpectFail (StageArgs) '已存在'; Assert ((Hash "$project/work/staged/sentinel") -eq $before) '不可覆写stage'
        Assert ($cargoCalls.Count -eq 0) '既有stage拒绝应在构建前'
    }
    foreach ($bad in @('wrong-origin','wrong-rev','dirty','patch-fail','license-patch','cargo-fail','silent-skip')) {
        Test $bad {
            $global:mode=$bad; ExpectFail (StageArgs) 'origin|提交|修改|patch|许可|构建'
            NoProductWrites
            Assert (@(Get-ChildItem -LiteralPath "$project/work/build-cache/inkvec-patched/runs" -Filter status.json -Recurse).Count -eq 1) '失败必须保留run状态与日志'
        }
    }
    Test 'bad-version' { $env:FAKE_INKVEC_VERSION='inkvec wrong'; ExpectFail (StageArgs) '版本'; NoProductWrites }
    Test 'fallback-existing-env-target' {
        $saved=$env:CARGO_TARGET_DIR
        try { $env:CARGO_TARGET_DIR=$target; $a=StageArgs; $a.Remove('TargetDirectory'); InvokeCandidate $a; Assert ($cargoCalls[0] -contains $target) '应复用已有环境target' } finally { if($null -eq $saved){Remove-Item Env:CARGO_TARGET_DIR -ErrorAction SilentlyContinue}else{$env:CARGO_TARGET_DIR=$saved} }
    }
    Test 'mutated-cached-source' {
        InvokeCandidate (StageArgs)
        [IO.File]::WriteAllText("$builtSource/crates/inkvec-cli/src/main.rs",'tampered')
        $a=StageArgs; $a.StageDirectory="$project/work/staged2"; $before=$cargoCalls.Count
        ExpectFail $a '缓存|清单'; Assert ($cargoCalls.Count -eq $before) '缓存漂移不得重新构建'
    }
    Test 'reject-reparse-stage' {
        if ($SkipReparseFixture) { $global:TestSkipped=$true; return }
        New-Item -ItemType Directory -Path "$fixture/outside" | Out-Null
        New-Item -ItemType Junction -Path "$project/work/link" -Target "$fixture/outside" | Out-Null
        $a=StageArgs; $a.StageDirectory="$project/work/link/staged"; ExpectFail $a '重解析|链接'; NoProductWrites
    }
    Test 'legacy-source-offline-path' {
        $env:CARGO_HOME="$project/work/cargo-home"
        InvokeCandidate @{SourcePath=$source;Offline=$true}
        Assert (Test-Path -LiteralPath "$project/src-tauri/resources/vector/runtime.json") '旧路径仍安装到原resources'
        $e=Get-Content -LiteralPath "$project/src-tauri/resources/vector/runtime.json" -Raw | ConvertFrom-Json
        Assert ($e.revision -eq $revision -and !$e.localPatchSetSHA256) '旧元数据保持原路径'
        Assert ($cargoCalls[0] -contains (Join-Path $source 'target')) '旧target参数保持原行为'
    }
    Test 'legacy-reject-c-source-before-clone' { ExpectFail @{SourcePath='C:/not-authorized-legacy';Offline=$true} 'G'; Assert ($gitCalls.Count -eq 0 -and $cargoCalls.Count -eq 0) '旧C路径须在clone/build前拒绝' }
    Test 'legacy-reject-c-temp-before-build' {
        $previous=$env:TEMP
        try { $env:TEMP='C:/not-authorized-temp'; ExpectFail @{SourcePath=$source;Offline=$true} 'G'; Assert ($gitCalls.Count -eq 0 -and $cargoCalls.Count -eq 0) '旧C临时路径须在build前拒绝' } finally {$env:TEMP=$previous}
    }
}
Write-Output "fake git/cargo/exe直接测试：$(@($results | Where-Object passed).Count)项通过；$(@($results | Where-Object skipped).Count)项环境跳过；真实cargo构建/下载=0"
