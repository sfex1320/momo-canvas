# P13-W3 重绘提速

基线树：`55053c903299128fdb7c823b45e7ee0182d4ad2b`。仅本工作区由 Codex 本人实施；无子 Agent、外部服务、付费模型请求、依赖安装、应用启动/重启、提交或推送。已有源文件保持原换行符。

用户真实六件基线为 699 秒（模型 256 秒、本地间隔 443 秒），来自任务 brief/留存日志；不是本轮独立实测。根因是全图加切块的 4K OCR、去字前重复 OCR、反复启动并加载 Python 模型，以及串行队列与模型额度包住本地步骤。

已落地：

- `quickElements.ts` / `quickElementRules.ts`：有界六路流水队列；模型独占既有 `acquireSlot`（默认 3），本地阶段独立共用两路；同步提交最新 job，失败隔离、即时取消、迟到结果只保留资产、不覆盖新 revision。`percent` 按终态件数更新；状态栏汇总各阶段在途数量。
- `types.ts`：仅新增可选 `result.timings`，包含 `preprocessMs/modelMs/checkMs/removeTextMs/totalMs`；阶段值不计等待本地/模型额度的时间，`totalMs` 包括排队与保存。去字段包含 LaMa 与修后复检。总稿来源和重绘指纹输入逐字保持基线。
- `partsText.ts` / `services/posterLocal.ts` / `worker.py`：只有重绘结果复检传 `maxLongEdge=2048, tiles=auto`；全图后已知或已检出字高小于 28px 时追加切块。按实际横纵缩放比恢复所有多边形坐标。海报/总稿无参数时保留原图、切块大小/步长、白底/黑底顺序和单条识别批次、MKLDNN。首次复检的候选仅在同一素材地址上复用，不进入持久化或指纹。原残字置信度/忽略行/修补蒙版与像素合成规则不变。
- `poster_local.rs` / `worker.py`：OCR、LaMa 各一个 `--serve` 常驻进程，懒加载并缓存模型；线程 `min(12, max(1, 核数/2))`。空闲默认 90 秒完全由 Rust `start_idle_reaper` 回收（`POSTER_IDLE_SECS` 仅配置 Rust）；Python 主线程 `for line in sys.stdin` 读任务，不再创建读管道线程或自行超时，stdin EOF 自然退出，任务异常仍返回 `{ok:false}`；取消结束所属进程，下次重建；退出接入既有 `owned_process_cleanup`；崩溃报错并允许下一任务重启。只在常驻启动失败且确认回收后退回单次模式，已派发任务不自动重试。fonts、scene_refine 等仍为单次模式。
- `setup.ps1` / `posterEnv.ts`：`-WithGpu` 独立安装到 `poster/runtime-gpu`，torch 2.7.1/CUDA 12.8，保留 CPU 环境；只有 LaMa 选择它，独立 GPU 环境实测约 5.8GB（用户提供的沙箱外测量）。LaMa 首次 `torch.jit.load` 前关闭 profiling executor 与 profiling mode，CPU/GPU 共用；运行时 CUDA 可用则用显卡，CUDA/OOM 失败回退 CPU，结果带 `device/fallbackReason`；环境检查提示安装状态及实际设备需运行时确认。本轮没有下载或执行安装。

验收已覆盖模型并发 3、本地并发 2、额度占满时本地仍推进、乱序归属、费用记录次数、失败继续、取消、面板重开、跨画布后台完成、revision 守卫、百分比；六件带残字每件仅首次与修后两次 OCR。Rust 六项测试覆盖启动、复用、空闲退出、取消隔离、崩溃重启、启动失败回收及单次模式。分段计时与指纹检查通过。

当前退出码和日志见 `validation.json`、`summary.json`。新增脚本 dry-run、纯文字、OCR 自动、总稿文字、P12 dry-run、拆件规则均为 0。上一轮完整 quick-elements 脚本曾因 TIFF 验收桩缺少 `PARTS_FONT_FILES_NOTICE` 导出而退出 1；本次按授权仅补 `test-photoshop-tiff-runtime.mjs` 的桩导出，所有断言不变。修正轮退出码以 `validation.json` 为准，历史失败证据保留在 `baseline-test-blocker.json`。

旧验收脚本的两项必要同步（没有放宽产品断言）：

1. `test-parts-text-only.mjs` 原硬编码 `2f6083e`，与本任务明确指定基线树不符；改为 `55053c903299128fdb7c823b45e7ee0182d4ad2b`，仍逐字比较指纹与请求函数，保留已有描述过期防护。
2. `test-quick-elements-runtime.mjs` 取消用例原只等待/释放一个模型响应；并发后须等待三路已发出并释放全部，期望请求数改为 3。取消后不得采用结果、费用不重复、后台继续等检查保留。

沙箱外执行（显式指定只读解释器/模型路径，不读取用户 AppData）：

```powershell
# 先运行常驻协议回归，仅需 Python 标准库，无模型依赖
node scripts/p13-serve-subprocess.mjs --python <python.exe>
node scripts/p13-ocr-recall.mjs --python <CPU-python.exe> --models <模型目录>
node scripts/p13-redraw-bench.mjs --python <CPU-python.exe> --models <模型目录>
# 可选：LaMa 显卡解释器；可用 --single 对照每次启动的成本
node scripts/p13-redraw-bench.mjs --python <CPU-python.exe> --gpu-python <GPU-python.exe> --models <模型目录>
```

召回脚本比较六张模型原图与六张合成残字图，使用产品残字规则核对基线命中、合成文字及原坐标；任何丢失退出 1。基准使用真实本地 OCR/LaMa、45 秒隔离模型响应及六件夹具，输出每件分段/总耗时、设备与进程启动次数。`--dry-run` 只运行桩，不证明真实召回、CUDA 能力或提速比。真实 OCR 召回、LaMa 基准和 GPU 结果由 Claude 在沙箱外执行，本轮未独立复测；原生 GUI 未验收。用户已提供真实 Paddle 的死锁根因及修法验证，不能将这些外部测量或 dry-run 当作本轮独立实测。全部大产物、构建 target/dist/日志均在 G 盘工作区缓存；证据目录仅保留小 JSON/说明。

本轮修改文件（10 个生产文件）：

- `src/core/quickElements.ts`
- `src/core/quickElementRules.ts`
- `src/core/partsText.ts`
- `src/core/services/posterLocal.ts`
- `src/core/posterEnv.ts`
- `src/core/types.ts`
- `src/modules/canvas/parts/PartsStatusBar.tsx`
- `src-tauri/src/poster_local.rs`
- `tools/poster/worker.py`
- `tools/poster/setup.ps1`

首轮新增六个脚本：`test-parts-redraw-parallel-runtime.mjs`、`p13-ocr-recall.mjs`、`p13-redraw-bench.mjs`、`p13-speed-harness.mjs`、`p13-local-runner.mjs`、`p13-speed-validate.mjs`；更新两个旧脚本见上文。本次另增 `p13-serve-subprocess.mjs`，更新 `p13-local-runner.mjs` 为结束 stdin 后等待进程关闭，不设置 Python 空闲超时、不以强杀代替正常关闭。完整文件哈希见 `source-hashes.json`。

`tsc && vite build` 最终退出 0；Rust 六项最终退出 0。Rust 测试也验证了原生库向 stdout 写普通日志不会被误认成任务回执。构建仅有既有包体大小、静态/动态导入及 Rust 未用代码提示。`.cargo/config.toml` 已逐字恢复；本轮 G 盘专用配置另存为缓存 `work/build-cache/p13-speed/cargo-local.toml`，不合并到项目。需要重跑 Rust 时使用该本地覆盖，并保留 `TAURI_CONFIG={"bundle":{"resources":[]}}`：

```powershell
cargo --config work/build-cache/p13-speed/cargo-local.toml test --manifest-path src-tauri/Cargo.toml poster_local --features ort/alternative-backend --offline
```


2026-11-06 修正轮：

- 本次直接修改：`tools/poster/worker.py`、`scripts/p13-local-runner.mjs`、`tools/poster/setup.ps1`、`src/core/posterEnv.ts`、`scripts/test-photoshop-tiff-runtime.mjs`；新增 `scripts/p13-serve-subprocess.mjs`，更新本 README 和小型验收 JSON。其余既有改动保留；Rust 生产代码无需再改。
- 新回归调用真实 worker 的 `--serve` 入口，只用 Python 标准库替换重模型任务：在父端 stdin 保持打开时，Windows 主动查询 `GetFileType`，再 `subprocess.run` 短命令；检查异常回执与后续复用、旧 Python 超时变量不再使进程自退、EOF 以 0 正常退出。脚本带 15 秒任务截止，失败只终止自己启动的进程；所有文件写到 G 盘本工作区缓存。
- 新回归的源码保护在旧实现上已退出 1；修正后源码保护及 `node --check` 通过。沙箱内 `py -3.11` 无可用运行时，`--python python` 返回 `spawn python ENOENT`；真实 Python 子进程检查交由 Claude 使用上面的显式路径命令运行，未冒充已通过。
- Rust 空闲回收 6 项 `poster_local` 测试通过；退出回收额外 5 项 `owned_process_cleanup` 测试通过。已核对 `lib.rs` 的 `ExitRequested` 与 `Exit` 都仍调用 `poster_local::stop_all`，回收已登记的常驻进程，不依赖 Python 自退；未启动应用做原生退出验收。
- 本轮指定的 10 项命令全部退出 0：`cargo test poster_local`（6 项）、7 个 Node 回归/dry-run、`tsc`、生产构建；完整 quick-elements 串联的 TIFF 桩也已通过。额外的退出回收 5 项通过。真实 Python 子进程回归仍待沙箱外执行。
- 本轮源文件修改前快照和日志为 `work/build-cache/p13-speed/r2-before/`、`r2-*.log`；本轮检查结果汇总写入 `summary.json` 的 `correctionR2`。

复跑时先设置本次进程环境（不修改系统或用户级设置）：

```powershell
$env:TEMP = (Resolve-Path 'work/build-cache/p13-speed').Path
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:MOMO_QA_PORT = '1463'
$env:MOMO_QA_NODE_MODULES = 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:CARGO_TARGET_DIR = Join-Path $env:TEMP 'target'
$env:ORT_CACHE_DIR = Join-Path $env:TEMP 'ort'
$env:TAURI_CONFIG = '{"bundle":{"resources":[]}}'
cargo --config work/build-cache/p13-speed/cargo-local.toml test --manifest-path src-tauri/Cargo.toml poster_local --features ort/alternative-backend --offline
cargo --config work/build-cache/p13-speed/cargo-local.toml test --manifest-path src-tauri/Cargo.toml owned_process_cleanup --features ort/alternative-backend --offline
node scripts/p13-speed-validate.mjs --only '^(parallel|recall-dry|bench-dry|text-only|ocr-auto|quick-runtime|p12-real-dry)$'
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build --configLoader runner --outDir work/build-cache/p13-speed/dist
```
