param([string[]]$Files = @('duck-192-cpu-before.svg','duck-192-cpu-after.svg'))
$ErrorActionPreference = 'Stop'
$env:TEMP = 'G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
# 优先连接已有实例；COM 激活仅用于用户授权的只读 SVG 检查，不保存任何文档。
$app = $null
try { $app = [Runtime.InteropServices.Marshal]::GetActiveObject('Illustrator.Application') } catch { }
if ($null -eq $app) { $app = New-Object -ComObject Illustrator.Application }
if ($null -eq $app) { throw '未验证：已有 Illustrator 实例未向当前会话提供可用 COM 对象。请手动打开 SVG 核对。' }
$rows = @()
foreach ($name in $Files) {
    $file = Join-Path (Get-Location) ('docs/qa/svg-structure-20261103/' + $name)
    if (-not (Test-Path -LiteralPath $file)) { throw "缺少导出文件 $name" }
    $literal = ConvertTo-Json ($file.Replace('\','/')) -Compress
    $script = @"
(function () {
  var previous = app.documents.length ? app.activeDocument : null;
  var ui = app.userInteractionLevel, document = null, opened = false;
  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    var file = new File($literal);
    for (var i = 0; i < app.documents.length; i++) {
      try { if (app.documents[i].fullName.fsName === file.fsName) document = app.documents[i]; } catch (_) {}
    }
    if (!document) { document = app.open(file); opened = true; }
    var result = ['version=' + app.version, 'layers=' + document.layers.length,
      'groups=' + document.groupItems.length, 'paths=' + document.pathItems.length,
      'compoundPaths=' + document.compoundPathItems.length];
    for (var i = 0; i < document.groupItems.length; i++) result.push('group=' + encodeURIComponent(document.groupItems[i].name));
    for (var i = 0; i < document.compoundPathItems.length; i++) {
      var item = document.compoundPathItems[i];
      result.push('compound=' + encodeURIComponent(item.name) + ':' + item.pathItems.length);
    }
    return result.join('\n');
  } finally {
    if (opened && document) document.close(SaveOptions.DONOTSAVECHANGES);
    if (previous) previous.activate();
    app.userInteractionLevel = ui;
  }
})()
"@
    $result = $app.DoJavaScript($script)
    $rows += [pscustomobject]@{ file = $name; result = [uri]::UnescapeDataString($result); readOnly = $true; saved = $false }
}
$rows | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 'docs/qa/svg-structure-20261103/illustrator.json'
$rows | Format-List
