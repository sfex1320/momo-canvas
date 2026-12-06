# stk-caption 验收记录

工作区：`G:/Project/momo-wt/stk-caption`；基线：`ca72a625`。仅实现本地配字；未调用外部编码服务、真实模型、ComfyUI、OCR、GPU 或桌面应用，未读 AppData，未改 Rust、依赖和禁止文件，未提交或推送。所有运行目录、浏览器缓存和产物均在本工作区 G 盘。

## 实现

- 共享 `CaptionSpec`、字段 schema 与校验；保留原文，最多 40 字、两行；自动折行和缩字，三种位置、颜色、描边和粗体。字号与描边均按原图计算，外框包含实际字形溢出、描边及抗锯齿留量，距边至少短边 4%。
- 用两个兜底字体和中英文探针实测宽度检测字体，不使用 `document.fonts.check` 证明安装；不可用时依序回退，记录实际字体。
- 图片经 P6a 字节与像素入口加载；GIF 先按原始文件头拒绝（包括伪装 MIME 和 blob）；SVG 使用现有安全栅格化，禁止静默缩尺寸；PNG 保持原尺寸和框外 RGBA，不铺底。
- 菜单「整理」组末尾增加「配字」，原有裁剪、切图、扩图、标记顺序及位置不变。会话条、实时预览、实际字体/字号、新图片与溯源线、结果悬停说明齐全。取消、换图或切画布使在途结果失效。
- Agent 增加免费本地 `imageEdit/caption`；登记表自动提供字段与 schema，无需改 plan/runtime/models。检查从原图重新渲染并重读真实输出，核对数量、尺寸、框外逐像素保护、框内改动和实际字体像素，不能用存储的通过值冒认结果。
- Codex 会员传输类型检查新增回归：两个文字 `anyOf` 分支补显式 `type: string`，防止整个规划输出合同被退回。先复现失败，再修正；未请求真实会员模型。

## 文件清单

新增：

1. `src/core/imageCaption.ts`
2. `src/core/nodeCaption.ts`
3. `src/core/agentRuntime/derivedCapabilities/caption.ts`
4. `src/core/agentRuntime/derivedImageCaption.ts`
5. `src/modules/canvas/CaptionBar.tsx`
6. `src/modules/canvas/CaptionPreview.tsx`
7. `src/modules/canvas/caption.css`
8. `scripts/test-image-caption.mjs`
9. `scripts/test-image-caption-ui.mjs`
10. `scripts/test-agent-derived-caption.mjs`
11. `scripts/qa/image-caption.html`
12. `docs/使用说明/本地配字.md`

修改：

1. `src/core/agentRuntime/derivedCapabilities/imageEdit.ts`：登记操作、字段、规划说明、检查、分区识别及菜单动作。
2. `src/core/agentRuntime/derivedNodeHost.ts`：两处 caption 执行/复核路由。
3. `src/core/stores/uiStore.ts`：caption 会话及临时预览。
4. `src/core/runControl.ts`：媒体编辑模式类型。
5. `src/core/types.ts`：图片配字元数据与悬停说明。
6. `src/modules/canvas/EditSurface.tsx`：配字预览；配字下拉优先处理 Esc。
7. `src/modules/canvas/NodeEditMenu.tsx`：仅增加入口和会话条接线。
8. `src/modules/canvas/nodes/ImageNode.tsx`：溯源端口和实际字体悬停说明。
9. `src/ui/icons.tsx`：手绘配字图标。
10. `scripts/run-task-coverage.json`：登记 1 个任务标记与 5 个异步计数，说明父任务、取消与来源归属。
11. `scripts/test-agent-derived-geometry.mjs`：增加 caption 分支断言。
12. `scripts/test-agent-derived-runner.mjs`：补新增渲染依赖的拒绝执行边界。

## 验证

测试端口均在 2920–2939；预先检查 Windows 保留段，无冲突。新测试只读取并校验合法的 `MOMO_QA_PORT`，不把任务端口段写入测试；Vite 忽略 work/docs/src-tauri。

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `test-image-caption.mjs` | 0 | 147 条核心/校验/字体/传输 schema/GIF/取消断言 |
| `test-image-caption-ui.mjs` | 0 | 14 项真实组件检查；三主题 × 宽/窄窗，6 张最终截图 |
| `test-agent-derived-caption.mjs` | 0 | 52 条；真实 PNG、Host、新结果入库、拒绝伪证据和取消 |
| `test-agent-derived-geometry.mjs` | 0 | 99 条；原裁剪/改尺寸/切图合同保留 |
| `test-agent-derived-runner.mjs` | 0 | 30 条；没有原生、模型或网络调用 |
| `test-agent-capability-coverage.mjs` | 0 | 16 类可运行节点、18 个菜单动作；无多余「加字」菜单别名 |
| `test-run-task-coverage.mjs` | 0 | 2071 异步入口、268 标记/集合、35 beginTask、8 类重开映射 |
| `test-scene-runner.mjs` | 0 | 相关驱动实跑通过 |
| `test-canvas-task-runner.mjs` | 0 | 相关驱动实跑通过 |
| 其他相关菜单/图片编辑回归 | 0 | 详见 regression/summary.json |
| `npx tsc --noEmit` | 0 | 最终源码独立复跑 |
| `npm run build -- --configLoader runner --outDir work/build-cache/stk-caption/dist` | 0 | 最终源码构建；只有已有大 chunk 提示 |
| 全项目 `--bundle-check` | 1（首轮） | 唯一已发现失败为旧 runner 测试桩缺少新增渲染分支的字节边界；统计见 bundle/bundle-check/summary.json |
| 修复项 `--bundle-check --family=agent test-agent-derived-runner.mjs` | 0 | 1 项通过、0 失败；与全量未改项的证据合并审阅，不把首轮记录改成通过 |

相关驱动以全速 12/6 执行：初轮 23 项通过、4 项失败（包含 tsc/build；未跑整套回归）。其中菜单别名问题已修复并独立复跑为 0；其余三项缺历史夹具，保持真实失败，见下节。完整驱动输出已压缩为包含命令、退出码、日志路径与耗时的汇总，避免重复存储全部依赖图。

最终 UI 像素事实见 `ui-final/results.json`：不透明图、透明图和 SVG 栅格图均输出 420×420，框外 RGBA 差异为 0，框内确有文字改动；透明样本框外 Alpha 差异为 0。10 个字体逐项与真实测宽结果比对，不可用字体确实禁用。冻结一次图片读取且故意忽略取消后迟到返回，退出/换原图两种路径均没有新增图片或连线，任务正常清空。所有 UI 与 Agent 浏览器测试无未处理页面错误、无外部请求。

已实际核看云白、深空蓝、深邃黑及 640px 窄窗截图；截图是隔离真实组件验收，不代表 Tauri 桌面整机验收。

## 断言与测试桩调整理由

- **已有几何测试**：总 schema 分支数从 16 改为 17，是有意新增 caption；新增一项并明确必需字段为 `operation/text`，旧 16 分支逐类检查和所有几何/像素断言保留。
- **已有 runner 测试**：新增 `./services/assetFiles` 的拒绝执行桩，解决 `imageCaption` 动态渲染依赖被链接后误穿过原生文件边界的问题。配字字段等只读代码仍使用真实实现；不补假像素或放行任何执行，不改旧断言。
- **新 UI 测试**：原图比较完整 data 和位置，选择状态允许遵循既有 `addNode` 的新节点选中行为；另独立比较输出尺寸及框内/框外像素，保护强度不降低。字体灰显由文案正则改为逐个真实字体结果核对。新增 SVG、下拉 Esc 和两种迟到取消检查。
- **UI 启动等待**：独立复跑一次在任何产品断言之前、页面无异常/外部请求的情况下，入口加载等待 5 秒超时；仅将 Vite 入口准备等待对齐页面原有 120 秒加载期限，控件默认 5 秒和所有像素/功能断言不变。复跑 14/14 通过。
- **新核心测试**：测宽替身同时识别字体检测用 CSS 字体栈和排版用纯字体名；这是修正测试替身语义，不在产品中加入样本特判。新增会员 schema 检查先失败（缺 type），修复后全部 147 条通过。

## 主仓补跑与接线

以下三项退出码仍为 **1**，未放宽或改成预期失败：

| 测试 | 工作区缺少的只读夹具 |
| --- | --- |
| `test-node-edit-chroma-runtime.mjs` | `docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts` |
| `test-p13-integration-runtime.mjs` | `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` 等拆件素材 |
| `test-vector-parts-vision-runtime.mjs` | `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`；加载失败导致等待面板超时 |

没有读取其他工作区来补夹具，也未改 `scripts/qa/p18-integ-outside.json` 或 `scripts/qa/p13-integ-policy.mjs`；无需增删策略登记。请 Claude 在主仓补跑上述三项，以及合并后的整套回归和用户要求的 OpenAI 真实测试。

`agentRuntime/models.ts` 在本任务禁止修改范围内，其免费图片操作 CPU 分类目前只写死 crop/resize/gridSplit。caption 的 `costClass` 已为 `free-local`、费用为 0，实际执行不使用 GPU；但资源标签仍会被旧逻辑标为 local-gpu。请合并后的接线任务把 caption 加入同一 CPU 列表，同时完成批量表情包配字接线。未修改该文件，也未把这项未完成接线写成已通过。

未做：真实 OpenAI/其他付费请求、真实远程资产/Tauri 文件读写、原生桌面整机、真实 OCR/ComfyUI/GPU、整套产品回归、发布、提交和推送。
