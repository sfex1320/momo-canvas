# P1b 拆件重绘统一面板 · 2026-11-04

P1b 已实现。指定的 11 条命令最终均退出 0。所有模型协议为隔离响应；未调用真实模型、未提交或推送、未启动/重启 MOMO。验证是无头浏览器真实 React 组件与执行器、Worker、协议桩，未做原生桌面 GUI 验收。④ 原位组装与 PSD/TIF 交付仍待 P2，⑤ 暂接现有送到画布与 PNG 素材包。

## 改动位置与边界

本次变更对照任务开始时的文件副本核对，不将仓内其他人的未提交改动算作本轮成果。完整补丁：[task-review.diff](task-review.diff)；文件清单：[changed-files.json](changed-files.json)；源文件哈希：[source-sha256.json](source-sha256.json)；原始副本：[before](before/)。

- `src/modules/canvas/QuickElementsPanel.tsx`、`quickElements.css`：统一 5 步、前置条件、框选/命名/逐件编辑、重绘与质量检查、临时导出出口。
- 新增 `src/modules/canvas/parts/PlanarStep.tsx`：复用总稿生成、预算/确认、取消、计时、最新结果查找与后台会话；原效果图/总稿对照、继续、局部修正、重新生成、更多中的 SVG 动作。
- `NodeEditMenu.tsx`、`VectorSmartControls.tsx`：入口和预设文案收敛。
- 删除 `PlanarSheetPanel.tsx`，移除 `App.tsx` 的 lazy 导入、订阅和挂载；清除 `designTools.css` 的独立平面面板专用样式。
- `uiStore.ts`：新增一次性步骤路由；旧 `setPlanarSheetNodeId(id)` 兼容路由到统一面板①，不再存独立面板 ID。`SmartCanvas.tsx` 只调整运行任务回跳附近路由。`boardStore.ts` 只把总稿任务推断改为 quick；原有清空旧字段的兼容代码保留。
- `planarSheet.ts` 仅修改 `editor: 'planar' → 'quick'`；`quickElements.ts` 仅修改 `describeQuickElements` 的默认名称/描述判断。未修改 P1a 的检测、请求、裁片、预算或执行逻辑。
- `skillStore.ts` 只改两条内置 Skill 的 description；`AGENTS.md` 顶部增加本次流程说明。
- 更新 `scripts/qa/{planar-ui.mjs,quick-elements.tsx,background-run.tsx,background-run.mjs,run-window.mjs,followup.tsx,ux-audit.tsx}`、`scripts/test-quick-elements-runtime.mjs`、`scripts/run-task-coverage.json`。原业务断言保留；适配步骤/选择器/挂载，并补充要求的断言。
- `LayerEditor.tsx`、`posterRebuild.css` 和 `editPrompts.ts` 无需修改；原 quick/poster 模式切换和海报精修保持原实现。未修改海报/矢量引擎或白名单外的生产代码。

## 面板结构与进入条件

顶部恰有一个 `aria-current="step"`；左侧大图与 `PosterPlanOverlay`，右侧当前步骤内容和逐件清单。未满足条件的步骤禁用并带 title 原因。字号/间距/动效沿用令牌；下拉采用 ModelPicker/PopSelect，数值采用 NumberInput。

| 步骤 | 进入条件与行为 |
|---|---|
| ① 平面总稿 | 普通图片默认进入；有总稿可回看原图/总稿对照。生成另存完整总稿节点，沿用原预算与确认规则，Codex 不弹计费确认。可局部修正、重新生成，更多中保留色块清理/SVG。|
| ② 识别框选 | 带 planarSheet 元数据的节点默认进入；也可点“用此总稿继续”切换主体节点，或“已是平面图，直接拆件”。本地框选免费，不纯背景明确失败并提供 AI 入口；已有框可 AI 命名/描述，手动增删合并与像素框调整。只保存清单，不新增裁片节点。|
| ③ 高清重绘 | 至少已有框选部件。统一与逐件参数、原效果图开关、只读实际提示词、报价确认、失败重试、历史、真实 Alpha、外缘抠除、精细蒙版、接受低像素和人工检查沿用。|
| ④ 原位组装 | 禁用，显示“下一期提供”；title 解释当前可直接导出 PNG。|
| ⑤ 导出 | 至少选一件，且全部已选件 `quickElementReady`。提供送到画布/下载 PNG 素材包；原位组装及 PSD/TIF 待 P2。|

关闭不取消任务。完成通知复用原机制：总稿打开①、识别打开②、高清重绘打开③；正在查看对应步骤时不重复通知。运行窗口/最近完成沿用相同路由，重开不重复提交。

## 入口删除与引用核验

以下命令的实际输出见 [reference-checks.txt](reference-checks.txt)：

```powershell
rg -n 'PlanarSheetPanel' src scripts
rg -n 'label="平面稿"|label="元素"|平面拆件' src/modules/canvas/NodeEditMenu.tsx src/modules/canvas/VectorSmartControls.tsx
rg -n 'planar-dialog|planar-steps|planar-actions|planar-secondary' src
rg -n 'enhanceInstruct|focus: "detail".*flat|focus===' src/core/nodeEdit.ts src/core/types.ts src/core/editPrompts.ts
```

前两项均无匹配，退出 1（rg 表示无结果）。独立平面稿组件无引用；编辑菜单已无“元素/平面稿”，增强已无“平面拆件”。`canvas.css:5634` 的共享字号选择器尚含 `.planar-dialog`，属于白名单外的无害选择器，本次未改。独立平面面板专用 CSS 已删除。

`editPrompts.ts` 的 flat 分支保留：`nodeEdit.ts:665` 仍从 `params.focus` 调用 `enhanceInstruct`，而 `types.ts:1393` 的持久化 EnhanceParams 仍允许 flat，旧节点可以传入。新 EnhanceCard 只提供 detail/face/none，默认 detail。不能据 UI 删除就判定旧数据分支无调用。

## 指定命令：改动前后

运行环境 TEMP/TMP/TMPDIR 均为 G 盘项目缓存目录；运行时显式设置：

```powershell
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
```

类型检查、构建及无头浏览器服务均在 G 盘项目内。使用已有隔离 QA 端口 1430，并为运行时新建隔离 Vite 1493；没有启动 Tauri/MOMO。

| 命令 | 改动前退出码 / 通过数 | 改动后退出码 / 通过数 |
|---|---|---|
| `node scripts/qa/planar-ui.mjs` | 0 / 162 | 0 / 163 |
| `node scripts/qa/background-run.mjs` | 0 / 11 组 | 0 / 11 组 |
| `node scripts/qa/run-window.mjs` | 0 / 16 组 | 0 / 17 组 |
| `node scripts/qa/codex-confirm.mjs` | 首次 1，补目录重跑 0 / 4 路径 | 0 / 4 路径 |
| `node scripts/qa/ux-audit.mjs` | 0 / 78 状态、702 截图 | 0 / 78 状态、702 截图 |
| `node scripts/test-quick-elements.mjs` | 0 / 19 | 0 / 19 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 46 | 0 / 53 |
| `node scripts/test-parts-detect.mjs` | 0 / 13 | 0 / 13 |
| `node scripts/test-background-run.mjs` | 0 / 1 组（脚本不单独计项） | 0 / 1 组 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 无诊断 | 0 / 无诊断 |
| `npm run build` | 0 / 构建通过 | 0 / 构建通过 |

原始退出码：[baseline-exits.tsv](baseline-exits.tsv)、[after-exits.tsv](after-exits.tsv)；日志为本目录 `baseline-*.log` / `after-*.log`。Vite 原有大包/动态导入提示仍在，非构建失败。

首次 codex-confirm 在所有业务断言完成后，因我指定的证据目录尚未创建而写文件失败（ENOENT）；补齐目录后重跑退出 0。新增后台重绘测试首次用旧夹具 GPT Image 2 请求透明背景，被生产能力守卫正确拒绝；给新测试配置支持透明的 GPT Image 2.5 桩模型后退出 0，未放宽断言。

新增步骤测试在旧 UI 上真实失败（0 个步骤，期望 5 个），见 [red.log](red.log)。最终覆盖：5 步单一当前态、普通图①/总稿②/直接拆件②、本地框选零新增节点、删除与合并后 AI 命名、不覆盖手改、原参考开关真实 3/2 图协议、实际提示词逐字一致且只读、ready 后开放⑤、旧菜单消失、后台完成跳①/③。

额外做了长任务清单核验：本次涉及的总稿/拆件执行器与统一面板清单完全匹配，见 [coverage/targeted.log](coverage/targeted.log)。全仓 `test-run-task-coverage.mjs` 额外检查仍退出 1，见 [coverage-final.log](coverage-final.log)：白名单外的 `goalLifecycleHost.ts#prepare`（5→7）、`goalSupervisorHost.ts#reconcileAgentGoalToolValidationPreflight`（新增 2）、`AgentRunFeed.tsx#RunMessage`（2→3）与原清单存在差异。本次没有修改这些文件，未用更新其基准来掩盖失败。P1a 检测/命名入口和本次面板的清单已补齐。

`git diff --check` 最终退出 0，见 [diff-check.log](diff-check.log)。

## 截图清单

新面板①②③ × 云白/light、深空蓝/dark、深邃黑/black × 1280/1440，共 **18 张**；实图检查确认预览、步骤、当前参数和逐件清单可见，几何断言无横向滚动。来源为隔离合成图和协议桩，不能视为真实模型生成质量证明。

| 步骤 | 云白 1280 / 1440 | 深空蓝 1280 / 1440 | 深邃黑 1280 / 1440 |
|---|---|---|---|
| ① | [1280](after/runtime/step-1-light-1280.png) / [1440](after/runtime/step-1-light-1440.png) | [1280](after/runtime/step-1-dark-1280.png) / [1440](after/runtime/step-1-dark-1440.png) | [1280](after/runtime/step-1-black-1280.png) / [1440](after/runtime/step-1-black-1440.png) |
| ② | [1280](after/runtime/step-2-light-1280.png) / [1440](after/runtime/step-2-light-1440.png) | [1280](after/runtime/step-2-dark-1280.png) / [1440](after/runtime/step-2-dark-1440.png) | [1280](after/runtime/step-2-black-1280.png) / [1440](after/runtime/step-2-black-1440.png) |
| ③ | [1280](after/runtime/step-3-light-1280.png) / [1440](after/runtime/step-3-light-1440.png) | [1280](after/runtime/step-3-dark-1280.png) / [1440](after/runtime/step-3-dark-1440.png) | [1280](after/runtime/step-3-black-1280.png) / [1440](after/runtime/step-3-black-1440.png) |

机器可读清单：[screenshots.json](screenshots.json)。另保留 planar 的菜单/下拉/布局、background 的运行与跨板、run-window 的通知与最近完成，以及 ux 的 702 张全量截图及 JSON。

注意：改动前首次运行 ux-audit 使用了脚本默认输出目录 `docs/qa/ux-audit-20261103/after/`，更新了那里的既有验收图片与 JSON；未删除或试图还原原文件。基线结果 JSON 已复制到 [baseline/ux-results.json](baseline/ux-results.json)。后续本次验收的截图与日志均指定在 P1b 证据目录。这是测试产物落点偏离白名单的记录，不涉及白名单外生产源码修改。
