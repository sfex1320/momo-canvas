# 隔离模拟开发服务器短暂掉线，禁止测试影响真实应用或进程。
$ErrorActionPreference = 'Stop'
foreach ($taskHook in @('.Codex/hooks/restart-app.ps1', '.claude/hooks/restart-app.ps1')) {
    $global:taskKilled = $false
    $global:taskStarted = $false
    function Get-Process { [pscustomobject]@{ Id = 123; ProcessName = 'momo-canvas' } }
    function Get-CimInstance { @() }
    function New-Object { throw '模拟 Vite 重载期间端口暂时不可达' }
    function Stop-Process { $global:taskKilled = $true }
    function Start-Process { $global:taskStarted = $true }
    function Start-Sleep { }
    & (Join-Path (Split-Path -Parent $PSScriptRoot) $taskHook)
    if ($global:taskKilled -or $global:taskStarted) { throw "$taskHook 在前端端口短暂掉线时误杀/重复启动了仍在运行的应用" }
    Write-Output "通过：$taskHook 保留运行中的应用。"
}
