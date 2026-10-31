param([string]$Python = 'python', [switch]$WithLama)
$ErrorActionPreference='Stop'
$posterRoot=Join-Path $env:APPDATA 'site.jinpengi.momo\poster'
New-Item -ItemType Directory -Force $posterRoot | Out-Null
if (!(Test-Path "$posterRoot\runtime\Scripts\python.exe")) {
  & $Python -c "import sys; assert sys.version_info[:2] == (3,11), '请使用 Python 3.11'"
  if($LASTEXITCODE -ne 0){throw '需要 Python 3.11 的完整路径：-Python 路径'}
  & $Python -m venv "$posterRoot\runtime"
}
$posterPython=Join-Path $posterRoot 'runtime\Scripts\python.exe'
& $posterPython -m pip install -r "$PSScriptRoot\requirements-lock.txt"
if($LASTEXITCODE -ne 0){throw '依赖安装失败'}
if($WithLama){
  & $posterPython -m pip install torch==2.7.1 --index-url https://download.pytorch.org/whl/cpu
  if($LASTEXITCODE -ne 0){throw 'CPU PyTorch 安装失败'}
}
& $posterPython "$PSScriptRoot\install_models.py" $posterRoot $(if($WithLama){'lama'}else{'ocr'})
if($LASTEXITCODE -ne 0){throw '模型校验失败'}
Copy-Item -LiteralPath "$PSScriptRoot\worker.py" -Destination "$posterRoot\worker.py" -Force
Write-Output '海报独立 CPU 环境已就绪。没有修改 ComfyUI Python。'
