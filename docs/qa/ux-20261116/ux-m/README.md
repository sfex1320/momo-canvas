# ux-m 交付记录

工作区：G:/Project/momo-wt/ux-m。基于该工作区现有第二批集成结果继续，未提交、未推送，未启动/重启用户软件，未调用外部编码服务、付费模型或用户原生业务服务。

## 改动与取舍

- 下架图片与 PSD 位图的背景修复入口，包括所有复用菜单的图层成员；删除独占卡片、样式、客户端、运行桥、Worker、平滑算法、旧 QA 宿主与已删除功能测试。删除前逐项查引用，证据见 [引用核对](agents/retire/references-before.txt)。
- 保留历史 backgroundRepair 类型、派生输出字段、节点 src/model/report/reportDetail/资产；类型迁入纯 backgroundRepairLegacy.ts。没有迁移、清空或删除旧成品。矢量 backgroundFit 的拟合、渲染、SVG 输出实现保持原逻辑，删除其图片线专用后半段与无用计时变量。
- 编辑主菜单在「局部重绘」之后提供「模糊锐化」。高清子菜单只有「本地放大 / VOSR 超分 / 模型重绘 / 本地去噪」，清理区只剩单项，使用细分隔线，去掉重复的「清理」标题。见 [四项菜单截图](regression/test-blur-sharpen-ui/quality-four.png)。
- 复用 mediaEdit、.ne-edit-session、EditSurface 和 MaskPaintSurface。第一行是标题、方式、长滑杆、数字框、对比/取消/应用；第二行是选区工具、笔刷与撤销/清空。两种方式分别记忆数值，NumberInput 空值恢复；1366px 窗口、240/360px 节点、闲置/运行均不超过三行。极窄窗口为左侧画布工具栏留出空间，控件可以多行，主滑杆不会被笔刷挤占。
- Worker 以线性光、预乘 Alpha 模糊，锐化 Alpha 不变；0 值和选区外原像素直接复制。预览按 RAF 合并最新参数，一次只计算一份；拖动按 1024px、松手按原尺寸。会话预览使用短生命周期 blob URL，替换/离开即回收，不把每一帧塞入全局缩略图缓存；正式输出仍是可持久保存的 PNG dataURL。
- 应用冻结画布、源图、唯一会话、方式、数值与蒙版；换源/删节点/切板/关闭/取消/参数改变均阻止迟到交付。按当前绝对位置找空位，一次 insertFragment 创建新图片与连线，原图不变；交付后去重收录资产，model 写实际方式/数值/局部，入库失败不回滚成品。
- SysMonitor 的浏览器分支单独保留 RunChips，隐藏原生资源仪表及入口，以支持本地 Worker 的可见任务；桌面原分支保留。其三个 QA 原生界面替身已同步新门槛，保证测试继续显示原监控按钮而不调用系统采样。
- 不增加高级锐化半径控件：自动半径 = clamp(原图长边/1600, 0.6, 2.4)px。羽化 = clamp(max(笔刷×0.12, 原图长边×0.002), 2, 32)px，仅向选区内过渡。锐化采用 3 级软阈值、通道 ±8 级限制与暗亮端衰减；说明见 [使用说明](../../../docs/使用说明/模糊锐化.md)。
- 8 位 sRGB PNG、亚灰阶有序抖动；与现有本地编辑相同，不保留源 ICC/高位深；GIF 第一帧、SVG 安全栅格化。上限沿用单边 8192 / 2400 万像素，输入 128MiB。
- 批量入口暂未加入：现有批量卡片与调度只提供尺寸/去噪，本工具若接入还需新增参数会话、批次取消与分组交付，超出“接入成本很小”的可选范围。Agent/MCP 按要求只登记未接入原因；背景修复登记已下架。
- run-task-coverage 由 AST --write-inventory 重新生成，保留其他功能条目，仅移除已删除背景图片线的真实条目并补新工具归属；最终 2231 个异步入口、284 个长任务标记/账本、43 个 beginTask、8 类重开映射通过。

## 性能、数值与体积

- 2400×1430、半径20：纯内核三次 637.7 / 1079.6 / 541.9ms，中位 **637.7ms**，目标≤1500ms；核心缓冲 **58,857,188 字节**（58.9MB，含输入输出，不含解码器/编码器），进程 RSS 208.9MiB。见 [纯逻辑结果](regression/test-blur-sharpen/results.json)。
- 浏览器独立 Worker 三次 **778.6 / 801.6 / 732.7ms**，中位 **778.6ms**；含 Worker 内解码、像素处理、PNG 编码，不含客户端读取/Worker 启动与资产收录；同一最终运行时其他类型/构建检查并行，合成夹具不代表所有照片都同速。见 [Worker 实测](regression/test-blur-sharpen-ui/worker-performance.json)。
- 与独立朴素二维高斯参考相比，σ0.5/1.5/4/8 的最大误差分别1/1/2/1级，MAE均≤0.361级；黑白边界中间值191，在线性光处理。零值、Alpha、防色边、选区外逐字节、向内单调羽化和锐化过冲检查均通过。
- 本工作区首次实建主包 **1,923,725 → 1,924,678 字节（+953）**，增量≤3000、主包<2000000。任务中的约数不是实际基线，以 before 报告为准。新面板、预览、客户端、运行桥和 Worker 均未进首屏静态依赖。总 JS 9,675,529 → 9,647,931 字节。见 [构建前](before/production-bundle.json)、[构建后](after/production-bundle.json)。

## 验证命令和退出码

所有进程 TEMP/TMP/TMPDIR 使用本工作区 work/build-cache/ux-m/tmp；MOMO_QA_EVIDENCE/CACHE 分别指向各命令独占子目录，端口经 MOMO_QA_PORT 提供或动态选择。Playwright 使用现有只读依赖，无额外安装。完整机器记录：[verification.json](verification.json)。

| 命令 | 退出码 | 日志 |
| --- | --- | --- |
| npx tsc --noEmit | 0 | [tsc-final.log](tsc-final.log) |
| node work/build-cache/ux-m/build-bundle.mjs before | 0 | [bundle-before.log](bundle-before.log) |
| node work/build-cache/ux-m/build-bundle.mjs after | 0 | [bundle-after.log](bundle-after.log) |
| `node scripts/test-blur-sharpen.mjs` | 0 | [test-blur-sharpen.log](test-blur-sharpen.log) |
| `node scripts/test-blur-sharpen-runtime.mjs` | 0 | [test-blur-sharpen-runtime.log](test-blur-sharpen-runtime.log) |
| `node scripts/test-background-repair-retired.mjs` | 0 | [test-background-repair-retired.log](test-background-repair-retired.log) |
| `node scripts/test-background-fit.mjs` | 0 | [test-background-fit.log](test-background-fit.log) |
| `node scripts/test-node-edit-assets.mjs` | 0 | [test-node-edit-assets.log](test-node-edit-assets.log) |
| `node scripts/test-edit-asset-dedup.mjs` | 0 | [test-edit-asset-dedup.log](test-edit-asset-dedup.log) |
| `node scripts/test-local-edit-landing-assets.mjs` | 0 | [test-local-edit-landing-assets.log](test-local-edit-landing-assets.log) |
| `node scripts/test-enhance-menu-names.mjs` | 0 | [test-enhance-menu-names.log](test-enhance-menu-names.log) |
| `node scripts/test-run-task-coverage.mjs` | 0 | [test-run-task-coverage.log](test-run-task-coverage.log) |
| `node scripts/test-capability-meta.mjs` | 0 | [test-capability-meta.log](test-capability-meta.log) |
| `node scripts/test-agent-capability-coverage.mjs` | 0 | [test-agent-capability-coverage.log](test-agent-capability-coverage.log) |
| `node scripts/test-ux-a-multi-runtime.mjs` | 0 | [test-ux-a-multi-runtime.log](test-ux-a-multi-runtime.log) |
| `node scripts/test-blur-sharpen-ui.mjs` | 0 | [test-blur-sharpen-ui.log](test-blur-sharpen-ui.log) |
| `node scripts/test-node-edit-assets-ui.mjs` | 0 | [test-node-edit-assets-ui.log](test-node-edit-assets-ui.log) |
| `node scripts/test-multiselect-ui.mjs` | 0 | [test-multiselect-ui.log](test-multiselect-ui.log) |
| `node scripts/test-enhance-model.mjs` | 0 | [test-enhance-model.log](test-enhance-model.log) |
| `node scripts/test-vector-background.mjs` | 0 | [agents/retire/vector-core.log](agents/retire/vector-core.log) |
| `node scripts/test-vector-background-candidate.mjs` | 0 | [agents/retire/vector-candidate.log](agents/retire/vector-candidate.log) |
| `node scripts/test-vector-background-ui.mjs` | 0 | [agents/retire/vector-ui.log](agents/retire/vector-ui.log) |
| `node scripts/test-edit-session-layout.mjs` | 0 | [layout-full.log](layout-full.log) |
| `node scripts/test-run-chips-runtime.mjs` | 0 | [test-run-chips-runtime.log](test-run-chips-runtime.log) |
| `node scripts/test-enhance-batch-ui.mjs` | 0 | [test-enhance-batch-ui.log](test-enhance-batch-ui.log) |
| `node scripts/test-p19-narrow.mjs` | 0 | [test-p19-narrow.log](test-p19-narrow.log) |
| `node scripts/test-p18-w4-bundle.mjs` | 0 | [test-p18-w4-bundle.log](test-p18-w4-bundle.log) |
| git diff --check | 0 | 最终 diff 无空白错误 |

- 24 个相关测试脚本最终退出码均为0；纯像素/客户端 **11/11**，应用运行桥 **26/26**，真实新工具界面 **10/10**，完整编辑布局 **51/51**，多选 UI **20/20**，旧窄窗 **26/26**。没有运行全仓整套回归。
- test-p18-w4-bundle 使用 MOMO_QA_DIST=本目录after/dist、MOMO_QA_BUNDLE_REPORT=after/production-bundle.json、MOMO_QA_BUNDLE_BASELINE_REPORT=before/production-bundle.json；同时核查新工具按需依赖和3000字节增量门。
- 矢量背景三个脚本由内置子代理执行，主代理检查实际 diff、日志、截图与结果；背景拟合及下架合同、像素、运行桥、界面和主包关键验收均由主代理独立执行。

## 截图与兼容

- [云白会话](regression/test-blur-sharpen-ui/session-light-1366.png)、[深空蓝会话](regression/test-blur-sharpen-ui/session-dark-1366.png)、[深邃黑会话](regression/test-blur-sharpen-ui/session-black-1366.png)。
- [600px 窗口](regression/test-blur-sharpen-ui/session-dark-600.png)、[390px 窗口](regression/test-blur-sharpen-ui/session-black-390.png)：工具条外框和控件都在窗口内，并避开左侧工具栏。
- [局部选区](regression/test-blur-sharpen-ui/selection-rect.png)、[新下游结果](regression/test-blur-sharpen-ui/applied-new-node.png)、[运行中小窗](regression/test-blur-sharpen-ui/running-worker.png)、[旧背景修复结果](regression/test-blur-sharpen-ui/legacy-result.png)。
- 1366px、240/360px 节点、未运行/运行中：[编辑布局证据](evidence/layout-full/results.json)。
- 矢量背景原入口与旧节点撤销：[矢量 UI 证据](agents/retire/vector-ui/result.json)，目录内保留三主题及390px截图。
- 新结果有 blurSharpen 元数据、摘要与悬停详情；旧节点缺此字段按原逻辑显示，不迁移历史标签。旧 backgroundRepair 结果继续显示原 report/reportDetail 和输入端口。

## 过程失败与剩余边界

- TDD 红灯为有意先写测试：入口五项旧预期、缺失算法/运行桥、下架前文件仍存在均曾退出1，完成后对应测试退出0。
- 首轮集成 tsc 曾退出2（未补齐 openMediaEdit 模式联合、删除图片算法后的无用计时变量），已修复，最终退出0；未认定为基线失败。
- 新 UI 首次严格运行条断言失败，根因为浏览器整体隐藏 SysMonitor；现已单独显示 RunChips，真实运行/跳回/取消通过。窄窗外框断言曾暴露 CSS 优先级导致右溢，已针对新会话提升窄窗规则，最终截图与几何验证通过。
- 首次额外 RunChips 脚本未设置 MOMO_QA_NODE_MODULES，退出1；显式提供现有依赖路径后完整测试退出0。旧的中间失败记录保留，最终汇总与最新日志对应；未发现需保留的本任务基线失败，也不据此推断全仓无失败。
- **未执行**：原生 Tauri/Photoshop/Illustrator 界面回开、真实 GPU/推理/付费模型及 Rust 全构建；任务要求不启动用户软件，本次没有 Rust 改动。浏览器真实组件、样式和 Worker 已验，原生业务边界使用离线替身。
- 自动执行审批拒绝了删除本次矢量测试缓存的清理命令，仅返回“blocked by policy”；没有通过其他工具或命令重试。缓存和所有证据保留在 G 盘本目录，不影响功能与验收。

## 变更文件（A 新增，M 修改，D 删除）

新增工具主要在 blurSharpen*.ts 与 BlurSharpen*.tsx/CSS；现有集成只接节点编辑、会话状态、结果显示和运行条。共享测试替身只同步实际变化的入口/原生显示门槛与临时路径，未降低验收阈值。无需改 SmartCanvas、模型、预算或原生算法。

| 状态 | 项目相对路径 |
| --- | --- |
| M | `AGENTS.md` |
| M | `docs/使用说明/MOMO超清增强-使用说明.md` |
| M | `docs/使用说明/README.md` |
| M | `docs/使用说明/编辑结果与资产库.md` |
| M | `docs/使用说明/背景修复.md` |
| D | `scripts/qa/background-repair.html` |
| D | `scripts/qa/background-repair.tsx` |
| M | `scripts/run-task-coverage.json` |
| M | `scripts/test-agent-capability-coverage.mjs` |
| M | `scripts/test-background-fit.mjs` |
| D | `scripts/test-background-repair-runtime.mjs` |
| D | `scripts/test-background-repair-ui.mjs` |
| D | `scripts/test-background-smooth-real.mjs` |
| D | `scripts/test-background-smooth.mjs` |
| M | `scripts/test-edit-session-layout.mjs` |
| M | `scripts/test-enhance-batch-ui.mjs` |
| M | `scripts/test-enhance-menu-names.mjs` |
| M | `scripts/test-enhance-model.mjs` |
| M | `scripts/test-p18-w4-bundle.mjs` |
| M | `scripts/test-p19-narrow.mjs` |
| M | `scripts/test-run-chips-runtime.mjs` |
| M | `scripts/test-vector-background-ui.mjs` |
| M | `src/core/agentRuntime/capabilityCoverage.ts` |
| M | `src/core/backgroundFit.ts` |
| D | `src/core/backgroundRepair.ts` |
| D | `src/core/backgroundRepairRuntime.ts` |
| D | `src/core/backgroundRepairWorker.ts` |
| D | `src/core/backgroundSmooth.ts` |
| M | `src/core/derivedOutputFields.ts` |
| M | `src/core/runControl.ts` |
| M | `src/core/stores/uiStore.ts` |
| M | `src/core/types.ts` |
| D | `src/modules/canvas/BackgroundRepairCard.tsx` |
| M | `src/modules/canvas/EditSurface.tsx` |
| M | `src/modules/canvas/NodeEditMenu.tsx` |
| M | `src/modules/canvas/SysMonitor.tsx` |
| D | `src/modules/canvas/backgroundRepair.css` |
| M | `src/modules/canvas/canvas.css` |
| M | `src/modules/canvas/nodes/ImageNode.tsx` |
| M | `src/ui/icons.tsx` |
| A | `docs/使用说明/模糊锐化.md` |
| A | `scripts/qa/blur-sharpen.html` |
| A | `scripts/qa/blur-sharpen.tsx` |
| A | `scripts/test-background-repair-retired.mjs` |
| A | `scripts/test-blur-sharpen-runtime.mjs` |
| A | `scripts/test-blur-sharpen-ui.mjs` |
| A | `scripts/test-blur-sharpen.mjs` |
| A | `src/core/backgroundRepairLegacy.ts` |
| A | `src/core/blurSharpen.ts` |
| A | `src/core/blurSharpenClient.ts` |
| A | `src/core/blurSharpenRuntime.ts` |
| A | `src/core/blurSharpenWorker.ts` |
| A | `src/modules/canvas/BlurSharpenBar.tsx` |
| A | `src/modules/canvas/BlurSharpenPreview.tsx` |
| A | `src/modules/canvas/blurSharpen.css` |

交付目录内另有 PLAN.md、构建脚本、AST 生成辅助、日志、机器汇总、截图与构建产物，均不进入版本提交。
