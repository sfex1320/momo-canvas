param([string]$Python = 'python', [switch]$WithLama, [switch]$WithGpu)
$ErrorActionPreference='Stop'
$posterRoot=Join-Path $env:APPDATA 'site.jinpengi.momo\poster'
New-Item -ItemType Directory -Force $posterRoot | Out-Null
if($WithGpu){
  Write-Output 'LaMa 独立 CUDA 环境实测占用约 5.8GB。'
  # 独立 LaMa CUDA 环境；不改现有 CPU/OCR 或 ComfyUI 依赖。
  $gpuRuntime=Join-Path $posterRoot 'runtime-gpu'
  $gpuPython=Join-Path $gpuRuntime 'Scripts\python.exe'
  if(!(Test-Path -LiteralPath $gpuPython)){
    & $Python -c "import sys; assert sys.version_info[:2] == (3,11), '请使用 Python 3.11'"
    if($LASTEXITCODE -ne 0){throw '需要 Python 3.11 的完整路径：-Python 路径'}
    & $Python -m venv $gpuRuntime
    if($LASTEXITCODE -ne 0){throw 'GPU 独立环境创建失败'}
  }
  & $gpuPython -m pip install torch==2.7.1 --index-url https://download.pytorch.org/whl/cu128
  if($LASTEXITCODE -ne 0){throw 'CUDA PyTorch 安装失败；CPU 环境未变'}
  & $gpuPython -m pip install numpy==1.26.4 pillow==12.3.0 opencv-python-headless==4.10.0.84
  if($LASTEXITCODE -ne 0){throw 'GPU 图片依赖安装失败；CPU 环境未变'}
  & $gpuPython "$PSScriptRoot\install_models.py" $posterRoot lama
  if($LASTEXITCODE -ne 0){throw 'LaMa 模型校验失败'}
  Copy-Item -LiteralPath "$PSScriptRoot\worker.py" -Destination "$posterRoot\worker.py" -Force
  Write-Output 'LaMa 独立 CUDA 12.8 环境已就绪；运行时检测显卡，CUDA 出错自动回退 CPU。OCR 仍使用 CPU。'
  if(!$WithLama){return}
}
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
