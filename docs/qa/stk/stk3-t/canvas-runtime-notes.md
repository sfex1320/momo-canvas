# test-canvas-task-runtime 静态修复交接

只修改 `scripts/test-canvas-task-runtime.mjs`；本次未运行现有测试、测试驱动、预检或构建，未改产品代码或原行为断言。root 保留唯一针对性行为复验。

## 已有错误与真实链路

- 全目录 bundle-check 首次报 modelMeta 宿主缺 `normalizeGptImageSize`。root 已补从真实 `modelMeta.ts` 重导出该纯函数；第一次单项日志 `after/test-canvas-task-runtime/run-2026-11-14T02-37-43-222Z.log` 缺 namespace resolveDir，root 已修。
- 第二次日志 `run-2026-11-14T02-38-24-133Z.log` 的四项缺导出为：`proxyCore → settingsStore.useSettings / utils.errMsg`、`assetFiles → utils.dataUrlToBytes`、`http → settingsStore.useSettings`。
- 真实链路是 `canvasTask/runtime → aiWire → agentRuntime/taskDisplayTitle → derivedCapabilities/index`。登记表的 `caption` 和 `creativePreset` 读取真实配字元数据，后者还经 `gridPresets → modelMeta.normalizeGptImageSize`；元数据模块 `imageCaption` 的延迟执行 import 也要在 esbuild 链接时解析。
- 执行分支链为 `imageCaption → services/assetFiles → services/http → proxyCore`，以及 `imageCaption → partsFontMatch → poster/textLayout → maskCanvas → imagePixels`；`imageCaptionPixels` 还直接读取 `imagePixels`。`posterLocal` 字体执行分支也导入 `assetFiles.fetchBytes`。
- `normalizeGptImageSize` 自身没有上述网络链，不需要补出可工作的网络配置。

## 最窄边界

保留 root 已有 modelMeta 重导出和 namespace resolveDir；新增两个明确宿主模块，无万能补导出或通用放行：

1. `assetFiles` 只提供本依赖图请求的 `fetchBytes`，调用即抛错，拒绝实际文件、图片字节和网络读取。该边界切断 `http/proxyCore` 引入，因此没有新增 `useSettings`、`errMsg` 或 `dataUrlToBytes` 的伪实现。
2. `imagePixels` 准确提供 5 个本依赖图请求的导出：
   - `checkImageSize`：从真实 `imagePixels.ts` AST 中单独抽取函数声明并转成模块源码，保留真实纯校验。
   - `rasterizeImageBytes`：拒绝执行。
   - `imageCanvas`：拒绝执行。
   - `canvasPng`：拒绝执行。
   - `loadImage`：拒绝执行（`maskCanvas.loadImg` 的真实来源）。

## 纯函数与依赖

- `normalizeGptImageSize` 继续来自真实 `modelMeta.ts`，依赖该模块的 `TIER_AREA['4K']` 常量，以及标准 `Number.isFinite`、`Math`、`Error`；该模块唯一 import 是 type-only 的 `types`，无 Store/网络/像素执行依赖。
- `checkImageSize(width,height,error)` 的真实声明只依赖参数、标准 `Math.max` 和 `Error`；不依赖模块 import、其他声明或状态。本次不通过导入可执行的完整 `imagePixels` 模块来获取它。
- 原标题、文字用途判断、能力登记及配字字段/normalizer 仍读取真实模块；原受控 `chatCaps/imageFamily`、图片尺寸端口、规划回包和画布宿主保持原样。未复制尺寸算法或修改原业务断言。
- 新增 AST 声明存在性断言只用于缺少真实纯函数时明确失败，不放宽任何验收结果。

## 已核对与未验证

- `node --check scripts/test-canvas-task-runtime.mjs` 退出 0（仅语法解析，未执行测试）。
- `git diff --check -- scripts/test-canvas-task-runtime.mjs` 退出 0。
- 按原文件换行风格插入；未引入额外 lone LF，未批量格式化。
- 未进行行为复验、bundle-check 或构建，不声称单项已通过；由 root 普通档单项验收。
- 所有本次命令的 TEMP/TMP/TMPDIR 显式为 `G:/Project/momo-wt/stk3-t/work/build-cache/stk3-t`。无外部服务、递归派发、提交或推送。
