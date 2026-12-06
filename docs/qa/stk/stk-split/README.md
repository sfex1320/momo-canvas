# stk-split：保留表情旁的小装饰

已修复按对象拆分时丢掉独立闪光、汗滴等小装饰的问题。真实整图仍按对象拆出 9 张，恢复 10 个小块、14,433 个像素；所有保留块没有遗漏、改色或重复。未改 Rust、Agent 调用/费用上限，未发模型请求、未提交或推送。

## 规则与依据

- 使用原有 8 连通规则，Alpha < 16 仍视为背景。按对象拆分时只去除面积不足 16 像素的连通块；16 是像素总面积而非宽高限制，4×4、1×16 等小细节都能保留。该固定门槛用于排除几个像素的零星噪点，避免旧门槛随整图尺寸增长，在 2048² 下吞掉不足约 2097 像素的装饰。
- 主体门槛保留原整图面积 0.05%（下限为上述 16 像素）。空格、越格 25% 的判断只用主体外框；一滴汗不能填补缺失的主体，小闪光扩大裁切框也不能导致整套退回。
- 小块默认按质心所在格归属。仅比较本格及横、纵、对角相邻格的主体外框；与主体外框重叠时，优先归到重叠面积最大的主体，相同面积优先保留质心格。
- 非重叠时用矩形最近边界间的欧氏距离。只有相邻主体距离不超过本格主体距离的一半，且不超过一格短边 1/4 时，才转归最近的相邻主体；等距保留质心格。实现比较距离平方，半距条件为 `相邻距离平方 × 4 <= 本格距离平方`。
- 归属只参考固定的主体外框，避免先处理的小块影响后续归属。所有保留块参与最终外框，每块只进入一张输出；原有约 6% 留边、正方形居中、不缩放像素规则不变。异常时仍按原规则等分切开，保留格内内容。
- `inspectStickerPixels` 继续从原图重算，自动包含新增装饰。未调整核心阈值、预乘往返容差、边缘差异 224 或比例 0.35；新增缺装饰核心像素、软边改色及改 Alpha 的拒绝用例。
- 键色模式继续把透明区域视作背景，支持模型实际返回 Alpha=0 背景、近不透明主体的 PNG，无需重新生成纯色底。合成图覆盖 Alpha=254，真实 PNG 另经过浏览器/Worker/PNG 编解码检查。

## 改动与计划落实

- [x] `src/core/stickerSplit.ts`：分离主体判断与小块保留，固定噪点门槛、相邻归属、最终外框。
- [x] `scripts/test-sticker-split.mjs`：补 5 类合成用例及真实整图回归；真实期望独立遍历源图所有面积 ≥16 的连通块，逐像素检查所属格、颜色和重复，避免只验证 split/inspect 自洽。
- [x] `docs/使用说明/表情包.md`：补保留小装饰、格间归属、主体退回及透明 PNG 兼容说明。
- [x] 本目录：README、汇总 JSON、像素报告、前后对比、三主题与窄窗截图及相关日志。
- [x] 全量打包预检、独立 tsc、指定路径构建：退出码均为 0，见下表和 summary.json。

界面控件无变化：本次只修复像素缺失，用户可直接在结果图看到恢复的装饰。沿用「编辑 → 宫格切分 → 拆出表情」入口，以及现有「按对象拆分／按等分切开：原因」「已配字」、悬停去底说明。不超出本任务文件白名单新增界面状态字段或挪动控件。`ui/` 保留 24 张截图，覆盖云白、深空蓝、深邃黑及 1280/760 宽度的模板、设置、拆分入口和结果组；现有 UI 测试验证布局与配字、导出流程。

## 真实图前后对比

[并排白底对比](comparison-white.png)（左旧右新）、[旧版](before-tiles-white.png)、[新版](after-tiles-white.png)。按同一源图、同一画布规则绘制，旧版由修改前保存的本地纯算法快照生成，不依赖当前实现。

| 格 | 恢复小块数 | 恢复像素 | 其中黄色闪光像素 |
| --- | ---: | ---: | ---: |
| 开心 | 2 | 3074 | 1119 |
| 点赞 | 2 | 2316 | 470 |
| 哭泣 | 2 | 1997 | 0 |
| 震惊 | 4 | 7046 | 1453 |

全部 9 格共 19 个面积 ≥16 的块均保留，缺失/改色/重复均为 0。其余 5 格也执行同等逐块断言。黄色统计使用通用颜色阈值，不写死闪光的像素坐标；开心、点赞、震惊三格分别断言源图确有小黄色装饰，防止空样本通过。详情见 `red-real-sheet.json` 与 `real-sheet.json`。

## 验收结果

全部进程临时目录为本工作区 `work/build-cache/stk-split`，驱动为各测试分配其子目录；端口设置 `MOMO_QA_PORT=3000 MOMO_QA_PORT_END=3019`，已核对不在 Windows TCP 保留段。新用例只校验端口合法性，不写死端口段。Vite 忽略 work/docs/src-tauri。各驱动顺序执行，未同时运行两个驱动。

| 命令／检查 | 退出码 | 结果 |
| --- | ---: | --- |
| 修改前 `node scripts/test-sticker-split.mjs --pure` | 1 | 9 通过、5 失败，均为新增小装饰断言 |
| 修改前完整 `test-sticker-split.mjs` | 1 | 10 通过、6 失败，含真实第 1 格丢 3074 像素 |
| 修改后 `node scripts/test-sticker-split.mjs --pure` | 0 | 14 通过 |
| `node scripts/run-p13-integ.mjs test-sticker-split.mjs test-agent-sticker-preset.mjs test-sticker-ui.mjs` | 1 | 指定 3 项均退出 0；驱动附带测试中有 2 项缺夹具失败，总计 10 通过、2 失败（含 tsc/build） |
| `test-sticker-split.mjs` | 0 | 16 通过，含真实 Worker、真实整图及装饰篡改拒绝 |
| `test-agent-sticker-preset.mjs` | 0 | 既有助手模板与配字检查通过 |
| `test-sticker-ui.mjs` | 0 | 既有入口、拆分、配字、ZIP、三主题/窄窗检查通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 586 项通过、0 失败；188 项无法静态检查，通过项中 94 项仅部分覆盖；实测约 31.5 分钟 |
| `npx tsc --noEmit` | 0 | 独立类型检查通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/stk-split/dist` | 0 | 独立前端构建通过；日志保留 Vite 大分包及动态/静态导入提示 |
| `git diff --check` | 0 | 原有 3 个文本文件保持 CRLF，无裸 LF |

驱动附带失败均保留原日志，未改断言、未改策略文件、未把失败记为通过：

1. `test-p13-integration-runtime.mjs` 退出 1：缺少 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json`，ENOENT。
2. `test-vector-parts-vision-runtime.mjs` 退出 1：缺少 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`，页面图片解码失败后等待 `[data-vr-run]` 超时。已核对该文件不存在。

没有修改产品异步入口，不需新增 `scripts/run-task-coverage.json` 登记。没有增删测试排除/预期失败项，`scripts/qa/p18-integ-outside.json` 与 `scripts/qa/p13-integ-policy.mjs` 保持原样。

## 断言调整说明

已有测试仅将「同格多块合并外框，小于整图千分之零点五的噪点不进入对象」改名为「同格多块合并外框，零星噪点不进入对象」：旧标题的整图面积门槛已不再用于噪点过滤。该测试的原外框、1280 像素等断言全部保留。其余原断言未修改，新增更严格的 16/15 像素边界、小块唯一归属、主体缺失/越格、核心/软边篡改和真实全部连通块检查。

## 主仓后续

主仓补跑前，保留本地夹具 `work/build-cache/stk-split/real/sticker-sheet-2.6-real.png` 到主仓同一路径；本测试缺图会失败，不会跳过。原图和用户提供的 `current-tiles-white.png` 均不入库。旧算法快照留在本工作区 `work/build-cache/stk-split/baseline-stickerSplit.cjs`，只用于本轮对比；不设置 `MOMO_QA_STICKER_BASELINE` 时仍完整执行真实像素断言。

Claude 在主仓补跑上述相关测试和两项缺夹具测试，并查看 `comparison-white.png`；整套运行时回归、真实付费模型、显卡、ComfyUI、OCR/Python、原生桌面全流程按本轮分工未执行。证据汇总见 `summary.json`，不将打包预检当作运行时通过。

打包逐项摘要见 `bundle-check-summary.json`：保留全部入口状态、检查数、限制及错误；仅省略重复输入路径列表，完整报告保留在本工作区 `work/build-cache/stk-split/integ-evidence/bundle-check/summary.json`。无法静态检查和部分覆盖的项目不冒充运行时通过。修改的三个原有文本文件 SHA-256 已与本轮通过检查时的版本核对一致。

## 构建清理限制

验收后计划清理本轮两个构建输出目录 `work/build-cache/stk-split/dist` 和 `work/build-cache/stk-split/integ/dist`，但 exec_command 创建进程审查拒绝了清理命令，原因是 `blocked by policy`。命令未执行，释放空间为 0，两个目录保留；没有改换工具、命令或权限模式重试。真实夹具、旧版对比快照、node_modules 和证据均未清理。
