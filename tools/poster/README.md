# 海报独立 CPU 环境

运行位置是 `%APPDATA%/site.jinpengi.momo/poster`。不使用或修改 ComfyUI 的 Python。应用从固定路径启动 worker，每次任务使用独立临时目录；原图只按字节读取。字体、OCR、简单修补、LaMa 和透明擦除复用该环境。

```powershell
powershell -ExecutionPolicy Bypass -File tools/poster/setup.ps1 -Python "Python 3.11 的完整路径" -WithLama
```

已实测 Python 3.11.15、PaddlePaddle 3.2.0、PaddleOCR 3.3.2、PaddleX 3.3.13、NumPy 1.26.4、opencv-contrib-python 4.10.0.84；CPU 四线程，MKLDNN 开启。关闭 MKLDNN 的本机组合出现原生崩溃，不作为兜底。精确依赖见 requirements-lock.txt。可选 PyTorch 2.7.1+cpu 从官方 CPU 索引安装。

`runtime-lock.json` 固定官方 Paddle 模型仓库 revision、URL 与 SHA-256，下载后校验，不通过不替换文件；2026-09-26 已与固定版本上游逐项核对。LaMa 使用 simple-lama-inpainting v0.1.0 的社区 TorchScript 转换权重，来源及 SHA-256 单独登记，不宣称它是官方原始 checkpoint。无 GPU 权重竞争，复杂区域修补在 CPU 执行。

安装是显式操作。运行时不下载模型。OCR 不可用仍可人工录入；LaMa 不可用仍可简单修补或导入人工修补 PNG。字体只枚举已安装文件，不下载、不嵌入字体。CPU 任务最长 600 秒，取消只终止本任务进程。

本机结果、缺陷和能力范围见 ../../docs/qa/poster-rebuild/acceptance.md。
