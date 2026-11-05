param([ValidateSet('before','after')][string]$Phase='after')
$ErrorActionPreference='Stop'
Set-Location 'G:/Project/momo智能画布'
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:CARGO_TARGET_DIR='G:/Project/momo智能画布/src-tauri/target'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PORT='1430'
$root="docs/qa/parts-workflow-20261104/p2/$Phase"
New-Item -ItemType Directory -Force $root | Out-Null
$commands=@(
 'node scripts/test-parts-assemble.mjs',
 'node scripts/test-parts-detect.mjs',
 'node scripts/test-quick-elements.mjs',
 'node scripts/test-quick-elements-runtime.mjs',
 'node scripts/qa/planar-ui.mjs',
 'node scripts/qa/background-run.mjs',
 'node scripts/test-codex-generation-confirm.mjs',
 'node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json',
 'npm run build',
 'cargo test --manifest-path src-tauri/Cargo.toml layer_export'
)
$results=@()
foreach($command in $commands){
 $index=$results.Count
 $env:MOMO_QA_EVIDENCE="$root/check-$index"
 New-Item -ItemType Directory -Force $env:MOMO_QA_EVIDENCE | Out-Null
 $tokens=$command.Split(' ')
 $exe=$tokens[0]; $arguments=$tokens[1..($tokens.Length-1)]
 $timer=[Diagnostics.Stopwatch]::StartNew()
 & $exe @arguments *> "$root/check-$index.log"
 $code=$LASTEXITCODE
 $results+=@{command=$command;exitCode=$code;seconds=[math]::Round($timer.Elapsed.TotalSeconds,2);log="check-$index.log"}
 $results | ConvertTo-Json -Depth 5 | Set-Content "$root/commands.json" -Encoding utf8
 Write-Output "$code $command"
}
