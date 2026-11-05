param([ValidateSet('before','after')][string]$Phase='after')
$ErrorActionPreference='Continue'
Set-Location 'G:/Project/momo智能画布'
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:CARGO_TARGET_DIR='G:/Project/momo智能画布/src-tauri/target'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PORT='1493'
$root="docs/qa/parts-workflow-20261104/p3/$Phase"
New-Item -ItemType Directory -Force $root | Out-Null
if ($env:CARGO_TARGET_DIR -notmatch '^G:[/\\]' -or $env:TEMP -notmatch '^G:[/\\]') { throw '构建或临时目录不在G盘' }
@{target=$env:CARGO_TARGET_DIR;temp=$env:TEMP;tmp=$env:TMP;tmpdir=$env:TMPDIR;cargoConfig=(Get-Content .cargo/config.toml -Raw)} | ConvertTo-Json | Set-Content "$root/environment.json" -Encoding utf8
$commands=@(
 'cargo test --manifest-path src-tauri/Cargo.toml layer_export',
 'node scripts/test-psd-layer-info.mjs',
 'node scripts/test-parts-export.mjs',
 'node scripts/test-quick-elements-runtime.mjs',
 'node scripts/test-poster-psd.mjs',
 'node scripts/test-poster-product-psd.mjs',
 'node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json',
 'npm run build'
)
$results=@()
foreach($command in $commands){
 $index=$results.Count; $env:MOMO_QA_EVIDENCE="$root/check-$index"
 New-Item -ItemType Directory -Force $env:MOMO_QA_EVIDENCE | Out-Null
 # 基线 Node 仍检查历史三个变体，只复制到新证据目录。
 if ($Phase -eq 'before' -and $index -eq 1) { Copy-Item docs/qa/parts-workflow-20261104/p3-spike/*.tif $env:MOMO_QA_EVIDENCE }
 $tokens=$command.Split(' '); $exe=$tokens[0]; $arguments=$tokens[1..($tokens.Length-1)]
 $timer=[Diagnostics.Stopwatch]::StartNew()
 & $exe @arguments *> "$root/check-$index.log"
 $code=$LASTEXITCODE
 $results+=@{command=$command;exitCode=$code;seconds=[math]::Round($timer.Elapsed.TotalSeconds,2);log="check-$index.log"}
 $results | ConvertTo-Json -Depth 5 | Set-Content "$root/commands.json" -Encoding utf8
 Write-Output "$code $command"
}
