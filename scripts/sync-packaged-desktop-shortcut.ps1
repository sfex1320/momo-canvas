param(
    [Parameter(Mandatory)][string]$Target,
    [Parameter(Mandatory)][ValidatePattern('^[0-9a-f]{64}$')][string]$ExpectedSha256,
    [string]$DesktopPath = [Environment]::GetFolderPath('DesktopDirectory')
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$exe = Get-Item -LiteralPath $Target
if ($exe.PSIsContainer -or $exe.Name -ne 'MOMO-Canvas.exe' -or [IO.Path]::GetPathRoot($exe.FullName) -ne 'G:\' -or
    !(Test-Path -LiteralPath (Join-Path $exe.DirectoryName 'portable.txt') -PathType Leaf)) {
    throw '桌面入口要求本轮已校验的 G 盘便携版主程序。'
}
$stream = [IO.File]::OpenRead($exe.FullName)
$sha256 = [Security.Cryptography.SHA256]::Create()
try {
    $actualSha256 = [BitConverter]::ToString($sha256.ComputeHash($stream)).Replace('-', '')
} finally {
    $stream.Dispose()
    $sha256.Dispose()
}
if ($actualSha256 -ne $ExpectedSha256) { throw '便携版主程序与本轮构建的 SHA-256 不一致。' }

$desktop = Get-Item -LiteralPath $DesktopPath
if (!$desktop.PSIsContainer) { throw '找不到当前用户的桌面目录。' }
$name = 'MOMO 智能画布'
$preferred = Join-Path $desktop.FullName "$name.lnk"
$wsh = New-Object -ComObject WScript.Shell
$shortcut = $null
$links = Get-ChildItem -LiteralPath $desktop.FullName -File -Filter '*.lnk' |
    Sort-Object @{ Expression = { $_.FullName -ne $preferred } }, Name
foreach ($link in $links) {
    try { $candidate = $wsh.CreateShortcut($link.FullName) } catch { continue }
    if ([IO.Path]::GetFileName($candidate.TargetPath) -eq $exe.Name) {
        $shortcut = $candidate
        break
    }
}

if ($shortcut) {
    $path = $shortcut.FullName
    $status = 'updated'
    if ($shortcut.TargetPath -eq $exe.FullName -and $shortcut.WorkingDirectory -eq $exe.DirectoryName) {
        $status = 'unchanged'
    }
} else {
    $path = $preferred
    for ($i = 1; Test-Path -LiteralPath $path; $i++) {
        $path = Join-Path $desktop.FullName "${name}（便携版 $i）.lnk"
    }
    $shortcut = $wsh.CreateShortcut($path)
    $shortcut.Description = 'MOMO 智能画布（便携版）'
    $status = 'created'
}

if ($status -ne 'unchanged') {
    $original = if ($status -eq 'updated') { [IO.File]::ReadAllBytes($path) }
    $shortcut.TargetPath = $exe.FullName
    $shortcut.WorkingDirectory = $exe.DirectoryName
    $shortcut.IconLocation = "$($exe.FullName),0"
    try {
        $shortcut.Save()
        $saved = $wsh.CreateShortcut($path)
        if ($saved.TargetPath -ne $exe.FullName -or $saved.WorkingDirectory -ne $exe.DirectoryName) {
            throw '写入后读回的桌面快捷方式与本轮便携版不一致。'
        }
    } catch {
        if ($status -eq 'updated') { [IO.File]::WriteAllBytes($path, $original) }
        elseif (Test-Path -LiteralPath $path -PathType Leaf) { Remove-Item -LiteralPath $path }
        throw
    }
}

[pscustomobject]@{ status = $status; path = $path; target = $exe.FullName } | ConvertTo-Json -Compress
