P18-W16b 非 Agent 测试整治，基线 9410a9e。仅改 75 个既有测试及辅助文件，清单见 [changed-files.md](changed-files.md)，完整补丁见 [tests.patch](tests.patch)。没有产品或 Rust 源码修复，没有安装依赖、提交、推送或调用其他 Agent。

| 范围 | 总数 | 退出码 0 | 失败 | 未执行 |
| --- | ---: | ---: | ---: | ---: |
| 主仓原基线（非 Agent） | 195 | 137 | 58 | 0 |
| 本工作区完整运行原始结果 | 195 | 170 | 24 | 1 |
| 修复后合并针对性复测 | 195 | 181 | 13 | 1 |
| 原 58 项失败的最终状态 | 58 | 48 | 9 | 1 |

上表是测试文件退出码口径。完整原始运行在 [full-sweep.json](full-sweep.json)，后续失败项复测在 [targeted-rechecks.json](targeted-rechecks.json) 与 [controls-final.json](controls-final.json)，195 项矩阵和 58 项原因表都在 [summary.json](summary.json)。没有通过结果覆盖原始失败日志。

修复集中在：隔离证据/缓存与端口、运行库/源码参数、过时桩缺导出、TS/TSX/?raw 加载、合成项目继承错误目录、私有函数抽取漏依赖、Cargo target/TEMP 落点。各测试仍用原产品逻辑和原断言。原生日志依赖的两个纯单元测试改为便携字段/正文夹具，保留原五项/八项边界断言；这两个结果不再称作原生快照验收。

唯一有产品行为依据的期望更新是 image-continuity：AGENTS.md 的“2026-11-02 网络路由与生图改造”明确 GPT Image 不发 response_format，400 不再兼容重发。测试现严格验证 400 拒绝、仅一次 POST、无 response_format、备用模拟响应未消费。其他四个行为冲突未找到相同等级的明确依据，未修改期望。主图写回的 options 仍严格 deepEqual，只补上现有可选 boardId:undefined 字段；端口断言改为严格等于调用方指定 QA 端口。

| 检查 | 退出码 | 实测范围 |
| --- | ---: | --- |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 产品/类型源码后续未变；实际工具输出未另存纯文本日志 |
| Vite build `--configLoader runner --outDir work/build-cache/p18-w16b/dist` | 0 | 1244 modules，44.29 秒；构建缓存清理前已用于 Worker 检查 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 157 passed、0 failed、19 unsupported、11 partial；只做打包，不是全套产品回归通过 |
| 75 个修改脚本 `node --check` / `git diff --check` | 0 / 0 | [audit.json](audit.json)；旧未修改历史文件只有换行警告 |
| 新清单驱动正常退出验证 | 0 | 一项 TS 单元检查后输出 RUNNER EXIT 0；[gates/driver-exit.json](gates/driver-exit.json) |

三项旧超时已区分：enhance-vector-colors 完整八项 CPU 诊断用时 855811ms（14.3 分钟），p13-perf-suite 十五子项用时 379225ms（6.3 分钟），两者均退出 0；仅本轮外部进程预算从 300 秒给到 1200 秒，断言阈值未改。comfy-video-recovery 约 8111ms 即结束，22 项通过、5 项失败，当前不是卡死。

poster-repair-seam 的 1.5 秒断言在繁忙整轮中实测 1558.2/1553.8ms 失败，重负载结束后独立复测 1122.7ms，蒙版外与 Alpha 改动均 0；原 1500ms 门槛未动。canvas-drag-perf-runtime 退出 0，但原报告 p95=false，不能据此宣称所有性能目标达标。浏览器冷启动的导航等待调整没有改变交互/性能门槛。

聚合验收复用同轮实际证据：canvas-subscription 完整跑了非 Agent 42 项，复用 41 项未变更通过日志，重跑失败组工具条后 42/42；P10d3 完整九项先执行，再重跑 edge/parts 两个失败项，另外七项日志复用。两轮日志均保留。

最终 13 项失败包括九项环境/夹具缺失，以及四项产品契约候选冲突。九项环境中有四项在主仓基线通过、在本 worktree 因资料未复制而失败：codex-strict-adapter、codex-recovery-cancel、local-mcp-http、psd-layer-info；不能将其算成修复成功或产品回归。具体缺失路径及已跑部分见 summary.json matrix/table。负面图像回执测试还可能有后续桩缺导出，当前先被缺夹具阻断；导演音频测试已补 media_time_map.rs 复制，但未进入真实链接，仍需主仓验证。

四项需 Claude 决定的契约：canvas-job-recovery 的 cancelled/blocked；Comfy 图片与视频的显式本机文件恢复/HTTP-only；APIMart 预检对尾帧和多参考的转发声明。未改产品、未放宽断言。test-p11-w6-host-diagnostic 依赖两套历史树，是否退役交 Claude 决定，本轮保留失败。

test-poster-mask-pipeline 会启动真实 Python 分割，按本任务约束未执行（null，不计通过）；脚本仅做基础设施修改和语法验证。需 Claude 在主仓/沙箱外补跑该项、缺夹具/原生依赖九项，并判定四项契约。没有运行真实 GPU、ComfyUI、OCR、Python、付费模型或原生 MOMO；只运行了自有私有进程的五项真实 media-process 单元检查。关键截图是独立 Chromium 夹具截图，不是原生 GUI 认证。

旧整轮驱动写完 195 项报告后，未观测正常退出。随后 tasklist 查询被系统拒绝访问（exit 1），没有执行后续 taskkill，也未换工具绕过，旧进程退出状态未确认。新驱动增加报告完成后的 esbuild.stop()/显式退出，独立退出检查已为 0。临时文件清理结果另见 cleanup.json；若有锁定残留会如实保留。

复现使用现有测试入口，先把 TEMP/TMP/TMPDIR、MOMO_QA_CACHE、MOMO_QA_EVIDENCE 指到本工作区 G 盘临时目录，把 MOMO_QA_NODE_MODULES 指到已安装运行库；QA 端口 1960–1999，MOMO_QA_TEST_TIMEOUT=1200000。原始 58 项可加 --failed；全 195 项不加。真实 Python 的未执行限制必须显式保留：

```powershell
$qaTemp = Join-Path (Get-Location) "work/build-cache/p18-w16b"
New-Item -ItemType Directory -Force -Path $qaTemp | Out-Null
$env:TEMP=$qaTemp; $env:TMP=$qaTemp; $env:TMPDIR=$qaTemp
$env:MOMO_QA_CACHE=$qaTemp; $env:MOMO_QA_EVIDENCE=$qaTemp
$env:MOMO_QA_NODE_MODULES="C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules"
$env:MOMO_QA_TEST_TIMEOUT="1200000"
# 先按本轮命令构建 dist；Worker 检查使用此构建产物。
node node_modules/vite/bin/vite.js build --configLoader runner --outDir work/build-cache/p18-w16b/dist
node scripts/qa/run-core-tests.mjs --manifest=work/build-cache/p18-baseline/results.json --label=all --defer=test-poster-mask-pipeline.mjs
```

| 原失败测试 | 原因 | 类别 | 处理 | 修后退出码 |
| --- | --- | --- | --- | ---: |
| `test-asset-preview-runtime.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-board-empty-video-slot.mjs` | 固定历史输出目录使用 wx，重复执行 EEXIST；输入另依赖未入库的原生日志。 | 测试基础设施问题 | 使用每次独占证据目录；将显式空视频槽的字段结构固化为确定性单元夹具，五组原断言保留；不再冒称原生快照验收。 | 0 |
| `test-board-save-perf.mjs` | 缺少 MOMO_QA_NODE_MODULES，前置断言失败。 | 测试基础设施问题 | 驱动提供运行库与独占输出；共享保存 harness 的缓存读取 MOMO_QA_CACHE；保留 50ms 目标。 | 0 |
| `test-canvas-selected-text-context.mjs` | 必传输出参数缺失；依赖未入库原生三镜正文日志。 | 测试基础设施问题 | 支持 MOMO_QA_EVIDENCE；固化 3090 字确定性正文，保留全文、分组、上游截断、12000 字及总量八项断言。 | 0 |
| `test-canvas-job-recovery.mjs` | 恢复暂停且未知的任务时，实际 cancelled，期望 blocked。 | 产品缺陷（候选，需 Claude 判定） | 保留断言。需判定该恢复状态的产品契约；若是缺陷，只改恢复状态投影并覆盖暂停/取消边界。 | 1 |
| `test-canvas-drag-perf-runtime.mjs` | 缺少 MOMO_QA_NODE_MODULES，前置断言失败；输出写历史目录。 | 测试基础设施问题 | 驱动提供运行库，脚本支持独占缓存/证据、watch 排除项。退出码 0，但结果中的 p95=false 仍原样留存，未宣称全部性能目标达标。 | 0 |
| `test-canvas-task-runner.mjs` | 画布桩没有 subscribe、archived 与原画布快照；生产范围守卫将任务判为 blocked。 | 测试基础设施问题 | 补齐实际使用的只读接口与按 boardId 写回语义；切空画布时保留原画布，原任务/取消/单提交/资产断言全部保留。 | 0 |
| `test-canvas-wire-apply.mjs` | modelMeta 桩缺 gptSize/imageFamily/familyMaxRef 等实际导出。 | 测试基础设施问题 | 改用真实纯 modelMeta/utils，隔离设置端口；原六节点六边、撤销及防环断言保留。 | 0 |
| `test-codex-credits-precheck.mjs` | 宿主 window 桩缺事件接口，真实依赖初始化失败。 | 测试基础设施问题 | 补 addEventListener/removeEventListener，保留开关/积分/限额分类断言。 | 0 |
| `test-codex-vision.mjs` | Ollama 桩缺 ollamaCompletionDiagnostic 导出，esbuild 失败。 | 测试基础设施问题 | 补齐与原 ollamaCompletion 一致的诊断适配导出，原模型/提示词断言保留。 | 0 |
| `test-comfy-output-recovery.mjs` | 实现只走 HTTP/view，测试期待 HTTP 失败后使用显式本机文件端口恢复图片。 | 产品缺陷（候选，需 Claude 判定） | 保留失败。需 Claude 判定是否恢复显式本机文件回退；若恢复，继续禁止远程根目录/危险路径与新 POST。 | 1 |
| `test-comfy-controls-ui.mjs` | 依赖外部 Vite 夹具而驱动未启动服务；窄视口检查还需等待 ResizeObserver 提交。 | 测试基础设施问题 | 驱动在 1960–1999 启动独立 Vite；保留原 HTML/组件夹具，尺寸变化后等两帧。17 项交互与单列断言全部通过。 | 0 |
| `test-comfy-video-recovery.mjs` | 同一 HTTP-only 与显式本机文件回退冲突；快速结束，27 项中 22 通过、5 失败，并非当前超时。 | 产品缺陷（候选，需 Claude 判定） | 保留五项断言。需判定本机恢复契约及文件读取取消/时限行为；不改真实 ComfyUI 或请求新生成。 | 1 |
| `test-director-audio-title-render.mjs` | 基线漏复制 media_time_map.rs；修正后本工作区缺 src-tauri/target/debug/deps。 | 依赖本机环境或真实服务 | 已补合成源文件复制，语法检查 0；真实编译尚未进入，需 Claude 在具备依赖的主仓验证。 | 1 |
| `test-apimart-frame-upload-lifecycle.mjs` | 画布桩缺 subscribe；modelKeys 桩将图像处理模型误当视频。 | 测试基础设施问题 | 补订阅端口并调用真实纯 modelKeys 白名单，保持上传/取消/陈旧响应断言。 | 0 |
| `test-director-capability-project-scope.mjs` | esbuild 缺 .md?raw 文本加载，Skill 导入打包失败。 | 测试基础设施问题 | 按真实文件加载 Markdown 文本，保留能力作用域断言，不替换 Skill 内容。 | 0 |
| `test-comfy-text-mapping-ui.mjs` | 外部 Vite 夹具未启动，连接旧默认端口被拒绝。 | 测试基础设施问题 | 驱动提供隔离 Vite 与端口，证据写 MOMO_QA_EVIDENCE。 | 0 |
| `test-director-prompt-review.mjs` | 隔离边界桩缺新增依赖导出，提示词审阅测试连带初始化无关设计与任务模块。 | 测试基础设施问题 | 补实际边界端口并隔离无关设计能力模块（调用即失败），保留生产审阅逻辑及原断言。 | 0 |
| `test-director-time-map.mjs` | 时间映射宿主的 assetFiles/persist/runControl 等桩缺当前生产导出。 | 测试基础设施问题 | 补齐隔离端口并原文加载 Markdown，保持真实时间映射和断言。 | 0 |
| `test-editing-export-title-gate.mjs` | 导出桩缺 trackRunCommand，音频来源夹具不是现行 version=1 元数据结构。 | 测试基础设施问题 | 补跟踪包装端口，音频夹具按既有音频来源测试的同一结构构造；导出门禁断言保留。 | 0 |
| `test-flow-edge-drag-runtime.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-image-continuity.mjs` | 先是 modelMeta 桩缺三个纯函数；修复后发现仍期待 GPT Image 400 后第二次兼容 POST。 | 测试期望过时 | 复用真实纯函数；依 AGENTS.md 2026-11-02 的明确决定改为 400 拒绝且仅一次 POST，并严格断言请求无 response_format、第二个模拟响应未消费。 | 0 |
| `test-enhance-worker.mjs` | 默认读取不存在的 work/build-cache/p15-u7/dist/assets。 | 测试基础设施问题 | 支持 MOMO_QA_DIST，使用本轮 G 盘构建产物，证据单独输出；Worker 原断言不变。 | 0 |
| `test-negative-image-reconcile.mjs` | 缺 work/agent-runs/20261027-autonomy-native-acceptance/isolated-negative-image-reconcile/work/native-negative-fixture.json。基线另有边界桩缺导出，当前尚未走到该阶段。 | 依赖本机环境或真实服务 | 只修输出与加载基础设施；不伪造原生负面回执。补齐夹具后仍需验证后续桩/断言。 | 1 |
| `test-node-edit-chroma-runtime.mjs` | 缺冻结的 docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts。 | 依赖本机环境或真实服务 | 不读取主仓或重造旧源码；保留比较逻辑，待 Claude 补齐历史夹具重跑。 | 1 |
| `test-node-image-writeback.mjs` | 只抽取 writeMainImage，遗漏其私有 mediaBoard/assertMediaCurrent 及 mediaScopes，导致 ReferenceError。 | 测试基础设施问题 | 通过 AST 同时抽取实际私有依赖；断言仍严格核对单次 commit，并包含新可选 boardId:undefined 字段，保留候选索引与图片槽位断言。 | 0 |
| `test-p10d3-regressions.mjs` | 运行库未提供、旧输出写历史 docs、复制的脚本相对导入失效。 | 测试基础设施问题 | 输出/缓存读取环境变量；复制脚本的相对静态 import 改为真实绝对文件 URL；九项全跑后复跑失败两项，复用另外七项同轮原始日志。 | 0 |
| `test-p11-w6-host-diagnostic.mjs` | 缺 work/build-cache/p11-w6/pre-w4-tree 与 current-tree 历史源码树，模块无法解析。 | 依赖本机环境或真实服务 | 不拼造历史树、不退役脚本；由 Claude 补齐或依据历史用途决定是否退役。 | 1 |
| `test-p14-integ-runner.mjs` | 合成项目继承父级 QA 端口范围，范围小于声明并行数。 | 测试基础设施问题 | 给合成项目单独的 1960–1999 端口范围与本项目内 evidence/dist/cache；保留并行隔离测试。 | 0 |
| `test-p16-integ-runner.mjs` | 合成项目继承父工作区 MOMO_QA_EVIDENCE，触发“必须位于当前 G 盘工作区”守卫。 | 测试基础设施问题 | 重设合成项目的 evidence/cache/dist 与合法 QA 端口，不更改生产路径守卫。 | 0 |
| `test-poster-alpha-pdf.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-isolation.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-media-process.mjs` | Cargo 被仓库 target-dir 重定向，但测试仍从 host/target 拷 exe；仓库强制 TEMP 又指向未建目录。 | 测试基础设施问题 | 显式 --target-dir 并按实际路径复制，进程级 Cargo TEMP/TMP/TMPDIR 指向独占 G 盘目录。五项真实私有进程单元检查退出 0；未改 Rust 源码。 | 0 |
| `test-poster-mask-pipeline.mjs` | 执行真实 Python 分割/抠图；本任务明确禁止真实 OCR/Python/GPU 检查。 | 依赖本机环境或真实服务 | 仅修 G 盘缓存/证据和监听排除路径、做语法检查；本轮显式标未执行（null），不计通过。由 Claude 沙箱外补跑。 | 未执行 |
| `test-poster-model-repair.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-original-split.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-overlay-runtime.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-p9e-runtime.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-photoshop-pixels.mjs` | 缺 docs/qa/poster-rebuild/artifacts/photoshop-roundtrip.tsv 和实际 Photoshop 往返图像。 | 依赖本机环境或真实服务 | 运行库就绪后按实际缺文件失败保留；需主仓真实 Photoshop 证据，不造假夹具。 | 1 |
| `test-poster-product-psd.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-psd.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-poster-repair-seam.mjs` | 缺少运行库/输出位置；繁忙整轮中原 1.5 秒性能断言两次约 1558/1554ms 超标。 | 测试基础设施问题 | 基础设施就绪后在重负载结束独立复测，4096² 实测 1122.7ms，原 1500ms 门槛、蒙版外和 Alpha 零修改断言保留。 | 0 |
| `test-prompt-output.mjs` | Ollama 桩缺 ollamaCompletionDiagnostic 导出，esbuild 失败。 | 测试基础设施问题 | 补齐与原 ollamaCompletion 一致的诊断适配导出，原模型/提示词断言保留。 | 0 |
| `test-precision-manual.mjs` | 缺 Markdown loader，且浏览器 backgroundSession 外部 store 没有 SSR 快照。 | 测试基础设施问题 | 按文本读 Markdown；静态手绘宿主用 React useState/useRef 实现会话端口，生产静态 UI、入口与断言不变。 | 0 |
| `test-result-strip-runtime.mjs` | MOMO_QA_NODE_MODULES 未提供，路径拼接收到 undefined（部分脚本也将缓存写入只读 node_modules 或历史证据目录）。 | 测试基础设施问题 | 清单驱动提供已安装的本地运行库、独占 G 盘证据/缓存及 QA 端口；相关脚本改为读取 MOMO_QA_CACHE/EVIDENCE。原断言保留。 | 0 |
| `test-thumb-main-eager.mjs` | 测试要求 Thumb 源文件与独占证据目录，但基线运行未传参数。 | 测试基础设施问题 | 清单驱动传入 src/ui/Thumb.tsx 和独占输出目录；缓存由 MOMO_QA_CACHE 指定。 | 0 |
| `test-thumb-main-intrinsic.mjs` | 测试要求 Thumb 源文件与独占证据目录，但基线运行未传参数。 | 测试基础设施问题 | 清单驱动传入 src/ui/Thumb.tsx 和独占输出目录；缓存由 MOMO_QA_CACHE 指定。 | 0 |
| `test-video-preset-preflight.mjs` | APIMart 请求构造器现会转发尾帧/多参考图，测试仍期待 dropped 或拒绝第二参考。 | 产品缺陷（候选，需 Claude 判定） | 未找到明确用户决策，保留两项失败。由 Claude 确认当前模板与预检能力声明应同步的契约。 | 1 |
| `src/core/directorIsolation.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `src/core/scriptIngest.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `src/core/services/comfyVideoSpec.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `src/core/services/videoGenBodies.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `src/core/studio/projectAssetRouter.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `src/core/studio/projectWorkspace.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `src/core/studio/specCapability.test.ts` | Node ESM 直跑无法解析 bundler 使用的无扩展名 TS 导入；还涉及 enum、TSX、?raw 资源。 | 测试基础设施问题 | 通过现有 ts-resolve hook 补扩展名、TypeScript 转译和实际 ?raw 文本加载。测试源码与产品源码均未改。 | 0 |
| `test-canvas-subscription-regressions.mjs` | 子项打包缺边界导出、历史输出冲突，以及单独浏览器驱动缺失。 | 测试基础设施问题 | 隔离输出并修相关子项；只收非 Agent 42 项。完整 42 项先跑，失败项重试后 42/42，复用同轮未变更 41 项通过日志。 | 0 |
| `test-enhance-vector-colors.mjs` | 300 秒外部时限截断完整原图 CPU 结构化诊断，实际尚未结束；并非卡死。 | 测试基础设施问题 | 只将本轮外部进程预算设为 1200 秒，保留全部样本/校准断言，855811ms 正常退出 0；八项诊断与 SVG SHA 已留证。 | 0 |
| `test-p13-perf-suite.mjs` | 原 300 秒外部时限小于 15 子项运行总长；运行库/独占目录未传，写回历史 test-results.json。 | 测试基础设施问题 | 驱动传递运行库与独占 G 盘缓存/证据，汇总输出改为 MOMO_QA_EVIDENCE；379225ms 正常结束，15 子项均退出 0。 | 0 |

初次诊断发现硬编码主仓路径后已改为当前工作区；最终该项缺本地原生夹具而失败。没有把首次诊断结果当成最终验收。

早期聚合测试把同文历史清单以 LF 写回，最终已按 Windows 检出格式恢复为 CRLF，文字与 HEAD 完全一致，状态为未修改；见 restored-incidental-eol.json。最终改动仍仅有上述 75 个测试/辅助文件与本目录证据。任务临时根已删除，349 份保留产物的摘要与 194 项已运行测试日志均在清理前核验，见 cleanup.json。
