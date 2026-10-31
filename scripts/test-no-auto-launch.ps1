# 不调用旧 Stop 入口，以免脚本 exit 提前退出验收；直接核验配置与可执行语法。
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
foreach ($taskConfig in @('.codex/hooks.json', '.claude/settings.json')) {
    $taskSettings = Get-Content -LiteralPath (Join-Path $taskRoot $taskConfig) -Raw | ConvertFrom-Json
    if (@($taskSettings.hooks.PSObject.Properties).Count -ne 0) {
        throw "$taskConfig 仍有自动执行钩子"
    }
    Write-Output "通过：$taskConfig 没有自动启动钩子。"
}
foreach ($taskHook in @('.codex/hooks/restart-app.ps1', '.claude/hooks/restart-app.ps1')) {
    $taskTokens = $null
    $taskErrors = $null
    $taskAst = [System.Management.Automation.Language.Parser]::ParseFile((Join-Path $taskRoot $taskHook), [ref]$taskTokens, [ref]$taskErrors)
    if ($taskErrors.Count -or $taskAst.EndBlock.Statements.Count -ne 1) { throw "$taskHook 不符合空操作约束" }
    $taskStatement = $taskAst.EndBlock.Statements[0]
    if ($taskStatement -isnot [System.Management.Automation.Language.ExitStatementAst] -or $taskStatement.Extent.Text.Trim() -ne 'exit 0') {
        throw "$taskHook 仍会执行退出以外的操作"
    }
    Write-Output "通过：$taskHook 仅 exit 0，不启动或关闭应用。"
}
