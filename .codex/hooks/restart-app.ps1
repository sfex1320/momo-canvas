# Stop-hook: ensure the momo canvas dev app is running.
# IMPORTANT: never kill a healthy instance -- an in-flight generation would be lost
# (the provider still charges). Vite HMR applies frontend edits live, and `tauri dev`
# watches src-tauri and rebuilds Rust changes by itself, so no forced restart is needed.
$ErrorActionPreference = 'SilentlyContinue'
$proj = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$log = Join-Path $proj '.claude\dev-server.log'

$serverUp = $false
try {
    $c = New-Object Net.Sockets.TcpClient
    $c.Connect('127.0.0.1', 1430)
    $serverUp = $c.Connected
    $c.Close()
} catch {}
$appUp = [bool](Get-Process 'momo-canvas' -ErrorAction SilentlyContinue)

if ($appUp) { exit 0 }

# 前端短暂重载或探活失败不能成为强杀应用的理由；已有 dev 宿主自行负责热更新。
$projEsc = [regex]::Escape($proj)
$devHostUp = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
    Where-Object { $_.CommandLine -match $projEsc -and $_.CommandLine -match 'tauri|vite' }
if ($serverUp -or $devHostUp) { exit 0 }

# 应用与开发宿主都已退出时才补启动，不强杀任何进程。

Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "pnpm tauri dev > `"$log`" 2>&1" `
    -WorkingDirectory $proj -WindowStyle Hidden

Write-Output '{"systemMessage": "momo canvas was down - relaunched via pnpm tauri dev (log: .claude/dev-server.log)"}'
exit 0
