param([ValidateSet('before','after')][string]$Phase='before')
$ErrorActionPreference='Continue'
$env:TEMP=Join-Path (Get-Location) 'work/build-cache/tmp'; $env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PORT='1430'
$root="docs/qa/parts-workflow-20261104/p4/$Phase"
New-Item -ItemType Directory -Force $root | Out-Null
$commands=@('node scripts/test-parts-text-vector.mjs','node scripts/test-parts-assemble.mjs','node scripts/test-parts-detect.mjs','node scripts/test-quick-elements.mjs','node scripts/test-quick-elements-runtime.mjs','node scripts/test-vector-rebuild-ui.mjs','node scripts/test-vector-rebuild-ui-actions.mjs','node scripts/qa/planar-ui.mjs','node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json','npm run build')
$results=@()
foreach($command in $commands){
 $index=$results.Count; $env:MOMO_QA_EVIDENCE="$root/check-$index"; $env:VECTOR_REBUILD_EVIDENCE_DIR="$root/check-$index"
 New-Item -ItemType Directory -Force $env:MOMO_QA_EVIDENCE | Out-Null
 $tokens=$command.Split(' '); $exe=$tokens[0]; $arguments=$tokens[1..($tokens.Length-1)]
 & $exe @arguments *> "$root/check-$index.log"
 $results+=@{command=$command;exitCode=$LASTEXITCODE;log="check-$index.log"}
 $results | ConvertTo-Json -Depth 5 | Set-Content "$root/commands.json" -Encoding utf8
 Write-Output "$($LASTEXITCODE) $command"
}
