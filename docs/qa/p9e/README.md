# P9e 海报精修修复与补齐｜2026-11-05

海报精修保留为独立模式。指定的 7 条验收命令退出码全部为 0；新增 P9e 运行时 24/24 项通过，18 张关键截图已核看。另有一个旧反馈脚本在改前和改后均因 P9a 已替换的 `.dialog-error` 选择器退出 1，未标为通过。

## 改动与验收

- 舞台、步骤①②、对照原图、原图人工修补层共用原分辨率 `img draggable={false}`，`object-fit:contain`。3840×2160 大 data URL 实测 naturalWidth=3840、naturalHeight=2160；显示比例误差小于 0.002，按钮与 Ctrl+滚轮缩放均通过。Thumb 默认行为与节点卡片未改。
- 新稿明确使用 sam2；旧稿保存的引擎继续使用，缺省的历史稿恢复为 ming。下拉触发器、选项均有图标。
- 模型预检、字体枚举、在线探活均为只读；未安装、启动、下载任何环境。
- 导入使用同一节点的 quickElementJob，不修改拆件稿。已有计划先显示面板内确认条，取消保留原计划；采用后清识别确认及旧图层的逐层审阅，像素仍保留供对照。
- 含文字件时先完成第①步 OCR 与逐字校对，防止本地蒙版引擎跳过未定位文字。已校对文案优先；后续 OCR/校对变更同步到导入计划。文字归属按 OCR 中心点与文字框的距离选择，重叠时优先小框；真实字形像素仍按 OCR 原图坐标处理，需要人工审阅。
- 海报、拆件、①平面总稿的提示均改为面板内 absolute 浮层；步骤条/头部作为锚点，旧 WebView 有令牌定位后备。提示本身接收指针，不增加覆盖整面的拦截层；预览与右侧控件出现/消失前后的 top 坐标相等。ErrorNotice 的 P9a 自动消失、悬停暂停、Esc 关闭及运行错误进中心沿用原实现。

## 预检方式与按钮门槛

| 项目 | 可靠检测范围 | 缺失或失败时 |
| --- | --- | --- |
| OCR | AppData/poster/models 下 det/rec 的 inference.json、inference.pdiparams、inference.yml 共六个文件存在 | 识别文字、残字检查及需要 OCR 的合成检查置灰；运行 tools/poster/setup.ps1 |
| LaMa | 同目录 big-lama.pt 存在 | LaMa 候选与仅文字分层置灰；运行 tools/poster/setup.ps1 -WithLama |
| 本机字体 | posterFonts(true) 返回非空列表 | 可编辑文字合成/导出置灰；安装本机字体后重新进入面板；纯位图导出保留 |
| ComfyUI | 复用 useComfy.online 与共享只读探活 | 非纯色 SAM/GrabCut、MING、Qwen 修补置灰；启动 ComfyUI 并检查连接；纯色底 SAM/GrabCut 不依赖在线状态 |
| SAM 2.1 | 前端无法可靠确定实际生产 Python 的权重搜索结果 | 显示“拆分时检查”，由正式拆分检查；可在生产工具选择含已有权重的 ComfyUI Python，或改用 CPU 蒙版 |

文件存在不证明 Python 依赖、模型内容或推理质量已经通过；读取失败显示“未检测”，不误报“缺失”。OCR、LaMa、字体各自检查，互不连带误报。partsTextAvailability 只抽出原有文件读取函数，检查项与拆件行为保持原样。预检状态的就绪/缺失/失败由隔离文件与字体桩验收，未在原生 MOMO 宿主实测本机环境。

## 拆件导入映射

| 拆件角色 | 海报角色 |
| --- | --- |
| subject | subject |
| decoration | decoration |
| logo | logo |
| text | text |
| 额外末层 | background，整幅归一化框 [0,0,1,1] |

名称、composeItemPrompt/description 和归一化 box 沿用原值。sam2/GrabCut 总上限 16 层，为背景预留一层，最多 15 件；MING/旧稿 6 层，最多 5 件。仅超限时复制列表并按框面积降序取前 N 件，显示省略数量和原因；不合并、重排或覆盖源拆件稿。

## 纯色底判定

面板预检与 maskSplit 共用 posterBackground → detectSheetParts。复用既有约长边 0.6% 的边缘带、RGB 中位底色、70 分位噪声与匹配率判断：非透明底噪声需不高于 28，边缘匹配率至少 0.78；阈值限制在 10–32。透明边缘也沿用既有透明判定。该判定是边缘底色启发式，不是整幅场景语义证明。

uniform=true 时创建源图同尺寸 PNG，铺满取样 RGB（透明底保持透明），不调用 Qwen/ComfyUI 补底；诊断写“纯色底，已跳过 Qwen 补底”。本地实体/光效蒙版仍正常执行。非纯色保留原 Qwen 分支、落库和画幅检查。运行时纯色桩调用 0 次、非纯色 1 次；正式 CPU 分割回归使用非纯色夹具，保持原有 Qwen 分支断言。

## 改前与改后逐命令结果

表内为“退出码 / 通过数”。“组”表示旧脚本只打印的一组业务断言，不冒称精确 assertion 数；类型/构建没有用例计数。快速拆件按 JSON 报告统计 67＋42＋9＋27=145 项，去除了同一脚本内部重复打印的行数。重复执行的子脚本不再另作全局总数。

| 命令 | 改前 | 改后 |
| --- | --- | --- |
| `node scripts/test-poster-psd.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-product-psd.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-overlay-runtime.mjs` | 0 / 8项 | 0 / 8项 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 145项 | 0 / 145项 |
| `node scripts/test-parts-popover-runtime.mjs` | 0 / 27项 | 0 / 27项 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / — | 0 / — |
| `npm run build` | 0 / — | 0 / — |
| `node scripts/qa/poster-manual-flow.mjs` | 0 / 138项 | 0 / 138项 |
| `node scripts/qa/ux-audit.mjs` | 0 / 27项 | 0 / 27项 |
| `node scripts/test-node-feedback-ui.mjs` | 1 / 4项（随后中断） | 1 / 4项（随后中断） |
| `node scripts/test-parts-assemble.mjs` | 0 / 13项 | 0 / 13项 |
| `node scripts/test-parts-cross-origin.mjs` | 0 / 17项 | 0 / 17项 |
| `node scripts/test-parts-export.mjs` | 0 / 34项 | 0 / 34项 |
| `node scripts/test-parts-p9a-runtime.mjs` | 0 / 18项 | 0 / 18项 |
| `node scripts/test-parts-recognition-runtime.mjs` | 0 / 27项 | 0 / 27项 |
| `node scripts/test-parts-svg-text-runtime.mjs` | 0 / 24项 | 0 / 24项 |
| `node scripts/test-parts-text-color.mjs` | 0 / 8项 | 0 / 8项 |
| `node scripts/test-parts-text-sheet-runtime.mjs` | 0 / 26项 | 0 / 26项 |
| `node scripts/test-parts-text-sheet.mjs` | 0 / 23项 | 0 / 23项 |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 / 42项 | 0 / 42项 |
| `node scripts/test-parts-text-vector.mjs` | 0 / 12项 | 0 / 12项 |
| `node scripts/test-photoshop-tiff-runtime.mjs` | 0 / 9项 | 0 / 9项 |
| `node scripts/test-planar-step-runtime.mjs` | 0 / 14项 | 0 / 14项 |
| `node scripts/test-poster-alpha-pdf.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-complex-limits.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-contract.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-font-refresh.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-initialization.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-isolation.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-layer-alpha.mjs` | 1 / 0组（随后中断） | 0 / 1组 |
| `node scripts/test-poster-manual-plan.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-mask-pipeline.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-ming-request.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-model-repair.mjs` | 0 / 5组 | 0 / 5组 |
| `node scripts/test-poster-original-split.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-p9e-runtime.mjs` | 1 / 3项，失败18 | 0 / 24项 |
| `node scripts/test-poster-photoshop-pixels.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-pipeline.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-planner.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-processing.mjs` | 1 / 1组（随后中断） | 0 / 1组 |
| `node scripts/test-poster-products.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-recognition-controls.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-recognition.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-reliability.mjs` | 0 / 2组 | 0 / 2组 |
| `node scripts/test-poster-repair-versions.mjs` | 0 / 1组 | 0 / 1组 |
| `node scripts/test-poster-text-fit.mjs` | 1 / 0组（随后中断） | 0 / 1组 |
| `node scripts/test-quick-elements.mjs` | 0 / 49组 | 0 / 49组 |

完整机器可读记录见 [commands.json](commands.json)，逐命令原始日志在 logs/before 与 logs/after。新运行时改前版本为 21 项（3 通过、18 失败），最终追加了 OCR 同步与另外两处布局覆盖，共 24 项。

## 失败与测试适配说明

- 改前 layer-alpha、processing、text-fit 因 Node 无法解析 textLayout 的无扩展名 TypeScript 依赖而退出 1；用项目已有 esbuild 装载真实函数，并隔离其像素解码边界，原业务断言保留，改后退出 0。
- 旧反馈脚本仍断言 P9a 前的居中 `.dialog-error`，开工快照与当前源码均在前 4 项后中断。保留该失败，未改为宽松断言，也未让生产 UI 倒退。P9a 的 18 项及本轮三面板浮层/记错测试均通过。
- 新预检启用后，旧交互夹具补了只读模型文件桩。手动流程按真实 URL origin 区分同源 Blob 与外部服务，并主动阻断外部请求，仍断言 remote=[]。改前/改后均为 138 项通过。
- 首轮新测试复现 512≠3840 和提示布局跳动；旧 CSS 回放再次复现海报、拆件 top 各下移 71px。最终断言通过。相关失败、回放及最终结果均单独保留。
- Photoshop 像素脚本只读取既有手动回开产物，六组位置/字框指标通过；本轮没有操作 Photoshop，不能据此称新版本原生回开已验收。

补充回归的改前运行使用 G 盘 baseline-view：复制当前未改文件，再覆盖开工保存的八个受影响生产文件；测试入口与改后相同。未切换或回滚主仓。P5b/P6c 聚合脚本只会重复执行已列子命令并写旧证据，未重复调用；搜索中 Agent/矢量等仅偶然提及 poster 的无关测试不扩展到本任务。

## 关键截图（18 张）

所有关键图均为 3840×2160 确定性夹具、真实组件和隔离环境状态。三主题各覆盖 1280/1440，字体、比例、预检指引与完整导入清单已目视检查。

| 主题 / 宽度 | 清晰预览与预检 | 缺失状态 | 导入计划 |
| --- | --- | --- | --- |
| light / 1280 | [原像素预览与就绪预检](preview-preflight-light-1280.png) | [缺失预检与操作指引](preflight-missing-light-1280.png) | [导入后的五层计划](imported-plan-light-1280.png) |
| light / 1440 | [原像素预览与就绪预检](preview-preflight-light-1440.png) | [缺失预检与操作指引](preflight-missing-light-1440.png) | [导入后的五层计划](imported-plan-light-1440.png) |
| dark / 1280 | [原像素预览与就绪预检](preview-preflight-dark-1280.png) | [缺失预检与操作指引](preflight-missing-dark-1280.png) | [导入后的五层计划](imported-plan-dark-1280.png) |
| dark / 1440 | [原像素预览与就绪预检](preview-preflight-dark-1440.png) | [缺失预检与操作指引](preflight-missing-dark-1440.png) | [导入后的五层计划](imported-plan-dark-1440.png) |
| black / 1280 | [原像素预览与就绪预检](preview-preflight-black-1280.png) | [缺失预检与操作指引](preflight-missing-black-1280.png) | [导入后的五层计划](imported-plan-black-1280.png) |
| black / 1440 | [原像素预览与就绪预检](preview-preflight-black-1440.png) | [缺失预检与操作指引](preflight-missing-black-1440.png) | [导入后的五层计划](imported-plan-black-1440.png) |

聚焦 UX 抽查包含海报、拆件、错误提示 3 类 × 3 主题 × 3 宽度，共 27 张；改前和改后均通过相同断言。该批图及其余回归截图只在 work/build-cache/qa/p9e/run-20261105，docs 只保存结果 JSON、日志和本轮 18 张关键图。并未执行无关全量 UX 状态。

## 本轮文件清单

- `src/modules/canvas/PosterRebuildPanel.tsx`
- `src/modules/canvas/posterRebuild.css`
- `src/modules/canvas/quickElements.css`
- `src/ui/errorNotice.css`
- `src/core/poster/pipeline.ts`
- `src/core/poster/maskSplit.ts`
- `src/core/poster/manualPlan.ts`
- `src/core/partsText.ts`
- `src/core/posterEnv.ts`
- `AGENTS.md`
- `scripts/test-poster-p9e-runtime.mjs`
- `scripts/qa/poster-p9e.tsx`
- `scripts/qa/run-p9e-regressions.mjs`
- `scripts/qa/run-p9e-related.mjs`
- `scripts/qa/report-p9e.mjs`
- `scripts/qa/poster-text-runtime.mjs`
- `scripts/test-poster-mask-pipeline.mjs`
- `scripts/test-poster-layer-alpha.mjs`
- `scripts/test-poster-processing.mjs`
- `scripts/test-poster-text-fit.mjs`
- `scripts/test-poster-photoshop-pixels.mjs`
- `scripts/qa/poster-manual-flow.mjs`
- `scripts/test-node-feedback-ui.mjs`
- `scripts/qa/ux-audit.mjs`

另新增本目录中的报告、JSON、日志、补丁和关键截图。生产差异以开工副本为基准见 [change.patch](change.patch)，最终文件 SHA-256 见 [source-hashes.json](source-hashes.json)；AGENTS.md 验证只增加顶部一行。未提交、推送或委派；未新增依赖、修改 Rust/Python、启动/强杀/重启 MOMO，也未发送真实模型请求。TEMP/TMP/TMPDIR、Node 编译缓存及批量 QA 输出均指定到 G 盘项目 work/build-cache；最终 npm 缓存也显式指定到该目录。
