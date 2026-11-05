param([string]$Phase='before')
$env:TEMP=Join-Path (Get-Location) 'work/build-cache/tmp';$env:TMP=$env:TEMP;$env:TMPDIR=$env:TEMP
$env:MOMO_QA_PYTHON='G:/ComfyUI-aki-v2/python/python.exe'
$env:PYTHONDONTWRITEBYTECODE='1'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$root="docs/qa/parts-workflow-20261104/p4/$Phase/poster";New-Item -ItemType Directory -Force $root|Out-Null
$results=@()
foreach($file in (Get-ChildItem scripts/test-poster-*.mjs|Where-Object {$_.Name -ne 'test-poster-photoshop-pixels.mjs'})){
 $env:MOMO_QA_EVIDENCE="$root/$($file.BaseName)";New-Item -ItemType Directory -Force $env:MOMO_QA_EVIDENCE|Out-Null
 & node $file.FullName *> "$root/$($file.BaseName).log"
 $results+=@{command="node scripts/$($file.Name)";exitCode=$LASTEXITCODE;log="$($file.BaseName).log"}
 $results|ConvertTo-Json -Depth 5|Set-Content "$root/commands.json" -Encoding utf8
 Write-Output "$LASTEXITCODE $($file.Name)"
}
