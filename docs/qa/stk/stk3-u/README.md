# stk3-u 表情包直达链路四项修正

基线 `d5050182`，仅在 `G:/Project/momo-wt/stk3-u` 工作。使用内置 Codex 子代理协助像素任务迁移，没有调用外部编码服务；未提交、未推送、未操作正在运行的 MOMO。所有测试和缓存位于本工作区 G 盘，端口 3260–3279；驱动使用 `--normal`，并将 `MOMO_QA_JOBS` / `MOMO_QA_BROWSER_JOBS` 都设为 1。

## 修改范围

- `src/core/dev/mockMedia.ts`：宫格不绘制水印；非宫格单图、视频水印与节点/资产的测试标识保留。
- `src/modules/agent/AgentPanel.tsx`、`agent.css`：同条回复有至少三张图片时使用缩略图网格；320/400 为三列，560 起四列、660 起五列。点图沿原灯箱预览，悬停或聚焦时显示编辑及画布定位/发送按钮，视频保留完整控件；一至两张保持原大图。
- `src/modules/agent/useAgentPanelWidth.ts`、`agent.css`：鼠标拖动不继承输入框的可见焦点，拖动中有独立状态；强调线仅悬停、拖动、键盘聚焦可见。
- `src/core/stickerPixelClient.ts`、`stickerPixelWorker.ts`、`stickerCaption.ts`、新增 `stickerCaptionShared.ts`、`imageCaptionPixels.ts`、`imageCaption.ts`：将本地配字、裁片编码、透明统计和从原整图重算的独立复检放入既有短生命周期 Worker，保留原像素/字框/字体检查。取消即终止当前 Worker；无 Worker 时仍用相同规则兼容处理。
- `scripts/test-agent-panel-layout.mjs`、`test-mock-provider-ui.mjs`：增加本次症状的浏览器断言，原断言不删除、不降低阈值。
- 新增 `scripts/test-sticker-performance.mjs` 与 `scripts/qa/sticker-performance.{html,ts}`：2048×2048 九格、PerformanceObserver longtask、Worker 生命周期、原 Canvas 路径逐像素对照、默认/卡通/254 Alpha、无 Worker 回退、篡改拒绝和取消。
- `scripts/run-task-coverage.json`：登记新增内部异步边界及其父任务/取消归属，没有增加模型调用或独立任务标记。
- 使用说明同步：`表情包.md`、`MOMO创作助手-使用说明.md`、`测试服务商（开发版）.md`。

未修改 `assistantPreset.ts`、`agentEngine.ts`、`imageGen.ts`、`modelMeta.ts`、`agentRuntime/*`、Rust 或回归策略文件。

## 断言与前后实测

1. 水印测试实际生成 3×3 / 4×4、透明 / 品红键色四种宫格，对所有切片及整图统计水印色像素，要求全部为 0；另要求单图水印仍大于 100 像素。检测范围覆盖透明底原色及键色合成色，并避开表情主体描边。旧版透明九格每格检出 1264 像素，整图 11376；见 `mock-before/results.json`。测试只验证开发样图，不给真实模型输出加按样本分支。
2. 网格测试按真实容器计算列数与每张正方形预览尺寸，按钮必须绝对定位、不占下一行；实际点击原灯箱、编辑、键盘按钮与画布定位，再检查一至两张仍为大图。三主题及 320/720 截图见 `ui-final/result-grid-*.png`；400 同样有几何断言。旧版没有网格，新增断言失败。
3. 原 2048 九格拆分已进 Worker，但配字与独立复检仍在主线程。基线总耗时 877ms，主线程读取像素 28 次，记录到 168ms / 160ms 长任务；本机这次没有复现此前调试实例的 638ms，因此不声称原测量违反 200ms。迁移首轮为 893ms、主线程读像素 0 次、三个 Worker 全部结束、无长任务；这是响应性优化，不宣称总耗时加速。最终版本的性能数据见 `summary.json` 与最终性能结果。
4. 从输入框转为鼠标拖动左缘并移开，旧版伪元素仍为强调色；修后要求背景透明，同时通过 Tab/方向键的可见焦点仍有强调线。旧版首次症状失败后，后面两项宽度检查因未恢复宽度也连带失败；最终完整布局测试通过 16 项。

新增检查均保留原 200ms 性能门与完整像素/字框/透明检查；未放宽既有断言。截图已逐张查看三主题及窄/宽助手网格，布局没有横向溢出。

## 相关测试发现方式

用 `rg -l -g 'test-*.mjs' 'stickerPixel|stickerCaption|imageCaption|stickerSplit|AgentPanel|useAgentPanelWidth|mockMedia' scripts` 找到直接引用/抽取相关模块的 20 项；加上全部 `test-sticker-*.mjs`、`test-mock-provider*.mjs` 和任务覆盖测试，共选择 25 项：

```text
test-sticker-split.mjs
test-sticker-ui.mjs
test-sticker-performance.mjs
test-mock-provider.mjs
test-mock-provider-config.mjs
test-mock-provider-billing.mjs
test-mock-provider-ui.mjs
test-agent-panel-layout.mjs
test-agent-conversation-ui.mjs
test-p19-narrow.mjs
test-run-task-coverage.mjs
test-agent-capability-prompt-demand.mjs
test-agent-derived-caption.mjs
test-agent-p19-design-ui.mjs
test-agent-run-preset.mjs
test-agent-schema-regex-support.mjs
test-agent-sticker-preset.mjs
test-agent-user-status.mjs
test-canvas-drag-perf-runtime.mjs
test-capability-meta.mjs
test-image-caption-ui.mjs
test-image-caption.mjs
test-p18-w4-bundle.mjs
test-p18-w4-panels.mjs
test-p18-w4-registration.mjs
```

驱动另自动加入 7 项既有跨模块冒烟：`test-p13-integ-driver.mjs`、`test-p13-integration-runtime.mjs`、`test-parts-vector-runner-runtime.mjs`、`test-run-chips-runtime.mjs`、`test-run-flow-outcome.mjs`、`test-vector-parts-vision-runtime.mjs`、`test-vector-structure-optimize.mjs`。

## 构建与验收边界

第一轮类型检查通过，生产构建发现 Worker 引入主线程资源加载链后触发 IIFE 分包限制；该轮构建失败保留在记录中，依赖产物的两项不能计为通过。修复和最终逐项退出码在 `summary.json` 及下方最终结果中记录。

没有跑整套回归、真实显卡/ComfyUI/OCR/网络/付费模型，没有启动或重启 MOMO。主线程长任务门只覆盖实际支持 Worker / OffscreenCanvas 的本地浏览器路径；兼容回退保证像素和检查一致，不宣称同等响应性。Claude 合入主仓后仍需按项目门禁统一跑整套回归，并在现有桌面实例复核真实照片直达链路。

本任务不需要调整 `scripts/qa/p18-integ-outside.json`。

## 最终结果

32 项叶子测试：28 项退出码 0，4 项退出码 1；另有最终 tsc / npm 构建退出码 0。最后仅运行一次所选范围的 `--bundle-check`：退出码 0，22 项静态预检通过、0 失败、10 unsupported、4 项带 partial 标记；partial 不另计为通过项。静态预检不代替下面失败项的运行验收。

最终性能（2048 九格、同样测拆分＋配字＋独立复检）：开发入口 888.4ms，实际生产 Worker 957.0ms；两者主线程读取像素均为 0、均无 longtask，3 个 Worker 创建并结束。生产 Worker 从本轮构建报告的 JS asset 选取，并核对文件大小与 SHA-256；同名前缀的主线程兼容 chunk 不误作 Worker。生产结果与原 Canvas 路径逐像素和元数据一致。

| 检查 | 最终退出码 | 证据来源 |
| --- | --- | --- |
| build | 0 | [npm run build (tsc && vite)](logs/build-final.log) |
| test-agent-capability-prompt-demand.mjs | 0 | [first-run](logs/test-agent-capability-prompt-demand-first.log) |
| test-agent-conversation-ui.mjs | 0 | [first-run](logs/test-agent-conversation-ui-first.log) |
| test-agent-derived-caption.mjs | 0 | [recheck](logs/test-agent-derived-caption-recheck.log) |
| test-agent-p19-design-ui.mjs | 0 | [first-run](logs/test-agent-p19-design-ui-first.log) |
| test-agent-panel-layout.mjs | 0 | [first-run](logs/test-agent-panel-layout-first.log) |
| test-agent-run-preset.mjs | 0 | [recheck](logs/test-agent-run-preset-recheck.log) |
| test-agent-schema-regex-support.mjs | 0 | [first-run](logs/test-agent-schema-regex-support-first.log) |
| test-agent-sticker-preset.mjs | 0 | [recheck](logs/test-agent-sticker-preset-recheck.log) |
| test-agent-user-status.mjs | 0 | [first-run](logs/test-agent-user-status-first.log) |
| test-canvas-drag-perf-runtime.mjs | 0 | [first-run](logs/test-canvas-drag-perf-runtime-first.log) |
| test-capability-meta.mjs | 0 | [first-run](logs/test-capability-meta-first.log) |
| test-image-caption-ui.mjs | 0 | [retry](logs/test-image-caption-ui-retry.log) |
| test-image-caption.mjs | 0 | [recheck](logs/test-image-caption-recheck.log) |
| test-mock-provider-billing.mjs | 0 | [first-run](logs/test-mock-provider-billing-first.log) |
| test-mock-provider-config.mjs | 0 | [first-run](logs/test-mock-provider-config-first.log) |
| test-mock-provider-ui.mjs | 0 | [recheck](logs/test-mock-provider-ui-recheck.log) |
| test-mock-provider.mjs | 0 | [first-run](logs/test-mock-provider-first.log) |
| test-p13-integ-driver.mjs | 0 | [first-run](logs/test-p13-integ-driver-first.log) |
| test-p13-integration-runtime.mjs | 1 | [first-run](logs/test-p13-integration-runtime-first.log) |
| test-p18-w4-bundle.mjs | 1 | [recheck](logs/test-p18-w4-bundle-recheck.log) |
| test-p18-w4-panels.mjs | 0 | [recheck](logs/test-p18-w4-panels-recheck.log) |
| test-p18-w4-registration.mjs | 0 | [first-run](logs/test-p18-w4-registration-first.log) |
| test-p19-narrow.mjs | 0 | [first-run](logs/test-p19-narrow-first.log) |
| test-parts-vector-runner-runtime.mjs | 0 | [first-run](logs/test-parts-vector-runner-runtime-first.log) |
| test-run-chips-runtime.mjs | 0 | [first-run](logs/test-run-chips-runtime-first.log) |
| test-run-flow-outcome.mjs | 0 | [first-run](logs/test-run-flow-outcome-first.log) |
| test-run-task-coverage.mjs | 0 | [recheck](logs/test-run-task-coverage-recheck.log) |
| test-sticker-performance.mjs | 0 | [retry](logs/test-sticker-performance-retry.log) |
| test-sticker-split.mjs | 1 | [first-run](logs/test-sticker-split-first.log) |
| test-sticker-ui.mjs | 0 | [recheck](logs/test-sticker-ui-recheck.log) |
| test-vector-parts-vision-runtime.mjs | 1 | [first-run](logs/test-vector-parts-vision-runtime-first.log) |
| test-vector-structure-optimize.mjs | 0 | [first-run](logs/test-vector-structure-optimize-first.log) |
| tsc | 0 | [最终 npm run build 内 tsc && vite，原独立 tsc 亦通过](logs/build-final.log) |

失败/主仓补跑：

- `test-sticker-split.mjs`：缺 `work/build-cache/g26-fixtures/g26-transparent.png`。本机 14 项纯像素断言及复制的真实 2.6 整图检查通过，整项仍按退出码 1 记录。
- `test-p13-integration-runtime.mjs`：缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`；须主仓保留整套对应图片与 job 夹具后跑。
- `test-vector-parts-vision-runtime.mjs`：缺 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`，页面图片解码失败并在等面板时超时；不记通过。
- `test-p18-w4-bundle.mjs`：大小门未通过。额外用 `d5050182` 源码覆盖构建验证，基线主包 2,000,017 字节也超过 <2,000,000 硬门；最终为 2,000,073 字节。对比见 [production-size-comparison.json](production-size-comparison.json)，快照构建配置及两份构建日志已保留。此轮没有修改门槛或无关模块来掩盖既有失败，需主仓统一处理启动体积门。

复验过程：Worker 首版引入主线程加载链，生产构建失败后已修复；像素绘字只在需要时加载，Worker 使用安全字节和纯绘制依赖。新增生产 Worker 验收最初把同名前缀 chunk 也计入目录文件数，现改为构建报告 JS asset＋实际 SHA-256 校验，像素、长任务和取消断言保持不变。单独运行一次配字 UI 的冷启动在进入断言前超时，随后使用首轮驱动相同的 `MOMO_P13_INTEG=1` 环境，真实重跑 15/15 通过；前次非零日志保留在 logs 中。

变更文件及 SHA-256 见 [summary.json](summary.json)。用户原有 `real-mock-sticker-result.png` 保留在原处，其副本也随证据保存。每项脚本都在 finally 等待关闭浏览器/服务器，执行进程退出后才启动下一项；系统进程枚举接口拒绝访问，未改权限或换接口绕过。

## 变更文件

- `docs/使用说明/MOMO创作助手-使用说明.md`
- `docs/使用说明/测试服务商（开发版）.md`
- `docs/使用说明/表情包.md`
- `scripts/run-task-coverage.json`
- `scripts/test-agent-panel-layout.mjs`
- `scripts/test-mock-provider-ui.mjs`
- `src/core/dev/mockMedia.ts`
- `src/core/imageCaption.ts`
- `src/core/stickerCaption.ts`
- `src/core/stickerPixelClient.ts`
- `src/core/stickerPixelWorker.ts`
- `src/modules/agent/AgentPanel.tsx`
- `src/modules/agent/agent.css`
- `src/modules/agent/useAgentPanelWidth.ts`
- `src/core/imageCaptionPixels.ts`
- `src/core/stickerCaptionShared.ts`
- `scripts/test-sticker-performance.mjs`
- `scripts/qa/sticker-performance.ts`
- `scripts/qa/sticker-performance.html`

## 临时目录清理

本轮缓存清理命令被执行策略拒绝（工具仅返回 `blocked by policy`），未删除任何目录、释放 0 字节；没有换工具或命令绕过。G 盘 `work/build-cache/stk3-u` 中的构建和测试缓存暂时保留，用户原始截图及夹具未动。详见 [cleanup.json](cleanup.json)。
