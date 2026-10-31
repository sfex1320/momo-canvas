param([string]$ModelPath)
$ErrorActionPreference = 'Stop'
$sceneBase = Join-Path $env:APPDATA 'site.jinpengi.momo/poster'
$scenePython = Join-Path $sceneBase 'runtime/Scripts/python.exe'
if (!(Test-Path -LiteralPath $scenePython)) { throw '请先运行 tools/poster/setup.ps1 安装独立 CPU 环境' }
$env:SAM2_BUILD_CUDA = '0'
& $scenePython -m pip install --index-url https://download.pytorch.org/whl/cpu 'torch==2.7.1' 'torchvision==0.22.1'
if ($LASTEXITCODE) { throw 'CPU 推理依赖安装失败' }
& $scenePython -m pip install --index-url https://pypi.org/simple 'hydra-core==1.3.2' 'iopath==0.1.10' 'tqdm==4.67.1'
if ($LASTEXITCODE) { throw '分割依赖安装失败' }
& $scenePython -m pip install --no-build-isolation --no-deps 'https://codeload.github.com/facebookresearch/sam2/zip/2b90b9f5ceec907a1c18123530e92e794ad901a4'
if ($LASTEXITCODE) { throw 'SAM 2.1 安装失败' }
$sceneModel = Join-Path $sceneBase 'models/sam2.1_hiera_small.pt'
New-Item -ItemType Directory -Path (Split-Path $sceneModel) -Force | Out-Null
$sceneExpectedHash = '6D1AA6F30DE5C92224F8172114DE081D104BBD23DD9DC5C58996F0CAD5DC4D38'
if ($ModelPath) {
  if ((Get-FileHash -LiteralPath $ModelPath -Algorithm SHA256).Hash -ne $sceneExpectedHash) { throw '所选模型 SHA256 不符' }
  Copy-Item -LiteralPath $ModelPath -Destination $sceneModel
} elseif (!(Test-Path -LiteralPath $sceneModel)) {
  Invoke-WebRequest -Uri 'https://dl.fbaipublicfiles.com/segment_anything_2/092824/sam2.1_hiera_small.pt' -OutFile $sceneModel
}
if ((Get-FileHash -LiteralPath $sceneModel -Algorithm SHA256).Hash -ne $sceneExpectedHash) { throw '分割模型校验失败' }
Write-Output '独立 CPU 分面环境已就绪；ComfyUI 环境与原模型未修改。'
