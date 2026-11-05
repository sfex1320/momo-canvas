# T6 结构化部件调节可用性验收（2026-11-02）

## T7b 取消与完成竞态补修（2026-11-03）

本节覆盖下文 T6 对取消和应用的旧描述。仅修复调节事务与测试时序，不改 T7 的 `geometry.ts`、`strokes.ts`、`candidateBounds.ts`。直接在主仓完成，无委派、无提交/推送、无桌面启动/重启；保留已有 `http://[::1]:1430` QA 服务。

### 复现证据与根因

Claude 的原始复现：`work/build-cache/review/T7/evidence/sa-2.log` 在旧脚本第 22 行发现取消后 SVG 改变（518 → 453 锚点、撤销可用）；`sa-1.log` 在第 19 行发现计算已经完成，title 为“调节预览尚未应用…”。后者是脚本依赖 192px 计算持续时间造成，不能用延长 sleep 或放宽断言解决。

本轮先加入 QA 专用 Worker 结果闸门，再在修复前执行测试：

- [red-ui.log](t7b-red-ui.log)：退出 1，`计算中的取消节点不得变成应用预览按钮`，实际 `true !== false`。真实 Worker 计算完后暂存消息，记录底栏取消 DOM 节点，释放结果；该节点确实变成了应用按钮。
- [red-client.log](t7b-red-client.log)：退出 1，`Missing expected rejection (AbortError): 同一 tick 应丢弃取消的结果`。真实客户端接受完成后、调用方消费前取消的结果。

具体写入路径是旧 `VectorRebuildPanel.tsx:1632` 两个无 key 的条件分支都有 `div > span + button`。`pump()` 完成后先设置预览，`run()` 的 finally 退出 busy，`onActivity` effect 再把底栏切到未应用预览。React 复用原按钮 DOM，把 `onClick={cancel}` 换成 `onClick={apply}`；已定位/按下取消的点击可能命中新应用回调。该回调进入旧 `VectorStructuredAdjustment.tsx:47` 的 `apply('part')`，使用预览（无预览时还会重算），随后直接调用 `onApply`。父面板执行 `commitPartRefit` 先修改撤销栈，再经 `persistStructured` 写候选/草稿。因此只有 `pump()` 的 revision 检查不够：误入应用分支的点击绕过了它；旧 scope 应用路径在 await 计算后也没有取消版本检查。

### 行为变化与取消守卫

- `VectorRebuildPanel.tsx:1635`：计算与预览状态使用不同 key，取消按钮不会变成应用按钮。完成前仅“取消”；完成后仅“应用预览 / 放弃预览”。按下取消跨越完成时刻不会触发新按钮。
- `VectorStructuredAdjustment.tsx:31` 起：计算返回检查 AbortSignal；自动调节及范围预览均检查 revision；取消同步使 revision、控制器、待算参数、预览引用和覆盖确认失效。迟到结果不能再发布预览。
- `:51` 起：此部件/同类/全部按钮只计算预览，文案相应为“预览此部件 / 预览同类部件 / 预览全部部件”。只有 `applyPreview()`（`:62`）可调用 `onApply`；它只消费当前预览，不会回退到重算，检查实时 disabled、alive、active、revision 和 signal。已取消的旧应用回调无法复活预览；手动编辑覆盖仍在显式应用时确认，范围按本次选择的部件保存。
- `structured/client.ts:48` 起：结果交付前留出同轮微任务取消检查；AbortSignal 和显式 cancel 均可拒绝已经收到但尚未交付的结果。已终止请求的迟到消息仍由 settled 守卫丢弃。若结果早已交付，组件 revision/signal 负责最终取消。已完成检查点保留与恢复策略不变。
- `VectorRebuildPanel.tsx:698` 起：保存接受调节 signal，在异步生成/保存预览图之后、候选 patch 之前复核取消；取消时删除本轮预览文件。`onApply` 使用独立历史副本，直到实际同步提交点才发布撤销历史，不会在未保存时先污染历史。原候选身份/源图一致性检查保持。

### 确定化测试

`scripts/qa/structured-adjust.tsx` 在 QA 页面内包装原生 Worker，只暂存真实 `refitResult` 消息；不替换模型结果、不改计算，也没有生产开关或生产入口。正式源码不导入该 QA 模块，构建仍走原 Worker 路径。

`structured-adjust.mjs` 在断言计算状态、按钮原因和截图期间保持闸门关闭，明确等真实结果被截获后再测试，不再依赖机器速度。保持 T6 的全部业务断言，并增加：

1. 记录取消节点并在其按下后释放结果，验证它与应用节点身份不同；抬起鼠标、向旧节点点击均不能写候选。结果已经显示为未应用预览时，再明确放弃。
2. 结果先到与取消同 tick、结果先一个微任务、取消先一个微任务三种顺序，逐次深比较整个草稿、部件撤销/重做状态、画布撤销/重做状态；等待后续动画帧仍无迟到预览。
3. 同类/全部范围计算只生成预览，放弃后草稿和历史不变；显式应用后 SVG 确实改变，实际导出仍与候选逐字节一致。
4. `test-vector-structured-client.mjs` 使用真实客户端与隔离 Worker 协议，在三种顺序下分别检查 signal 和显式 cancel，共六组；保留在途多候选与检查点淘汰回归。

连续十次完整验收由 `node scripts/qa/structured-adjust-repeat.mjs` 执行，每次都实际启动 `node scripts/qa/structured-adjust.mjs`。逐次退出码、耗时及日志索引见 [ten-runs.json](ten-runs.json)，截图、下载和浏览器结果各自保存在 `runs/01` 至 `runs/10`，不会互相覆盖。

### 本轮文件与边界

源码仅 `VectorRebuildPanel.tsx`、`VectorStructuredAdjustment.tsx`、`structured/client.ts`；测试仅 `scripts/qa/structured-adjust.{tsx,mjs}`、新增 `structured-adjust-repeat.mjs`、`scripts/test-vector-structured-client.mjs`；文档为本文件与 `../structured-perf-20261102/README.md`。G 盘 `work/build-cache/structured-adjust-t7b/` 保存修改前快照、失败日志、检查日志和汇总；既有回归脚本产生的截图/缓存按其原路径输出，没有修改范围外源码。T7 报告复用 Claude 已完成的 after 测量，并独立重查 8 组前后摘要与指标，不重跑长性能基准。

**未验证**：原生 Tauri GUI、Windows 原生保存对话框/DPI、发行版桌面运行。浏览器/隔离协议检查不等于原生 GUI 验收；未调用付费生成、未启动桌面软件。本轮功能验收结果和命令汇总补充见下方独立的 T7b 结果节，历史 T6 结果继续保留。

### T7b 最终结果

全部通过，无未解决的本任务失败项。[完整命令/退出码/源码摘要](t7b-verification.json)、[回归执行日志](t7b-regression-run.log)、[连续十次记录](ten-runs.json)。逐项原始 stdout/stderr 留在 `work/build-cache/structured-adjust-t7b/`；失败基线与通过记录分别保存，没有把初次失败覆盖成通过。

| 命令 | 本轮结果 |
| --- | --- |
| `npx tsc --noEmit` | exit 0，0 类型错误；仅 npm 既有 `store-dir` 提示，见 `types-final.log` |
| `node work/build-cache/structured-adjust/pnpm/bin/pnpm.cjs build`（已有 G 盘 pnpm 的 `pnpm build` 入口） | exit 0，`tsc && vite build`，`✓ built in 18.05s`；仅既有 chunk 体积和动静态导入警告 |
| 逐个 `node scripts/test-vector-structured-*.mjs` | 15 个全部 exit 0；含新增客户端六组取消顺序、检查点、手动编辑、45 组调节、共用撤销、真实正式并行 Worker、parity、性能合同 |
| 逐个 `node scripts/test-vector-parts*.mjs` | 3 个全部 exit 0 |
| 逐个 `node scripts/test-vector-rebuild-ui*.mjs` | 2 个全部 exit 0；actions 为 `36/36项通过`，UI 为 `静态合同 + 真实 DOM 行为测试全部通过` |
| `node scripts/qa/structured-adjust-repeat.mjs` | exit 0，完整 `structured-adjust.mjs` 连续 **10/10** 次 exit 0；每次 10 组检查、0 pageerror，未放宽原业务断言 |
| `node scripts/qa/vector-alpha.mjs` | exit 0，`PASS 9 真实浏览器透明和原图安全检查` |
| `node scripts/qa/canvas-hotkeys.mjs` | exit 0，包含导演台作用域及固定键的全部原检查完成 |
| 性能报告复核 | `PASS 8/8 前后摘要、锚点、首次/调节核心及部件质量一致（仅排除 totalMs）`；三份 T7 几何文件 SHA-256 与本轮开始时完全相同 |

20 个相关脚本、构建和两份浏览器回归共 23 项，退出码均为 0。最终确认现有 `http://[::1]:1430/scripts/qa/structured-adjust.html` 返回 HTTP 200；没有关闭该服务。目视检查本轮 1024px 未应用预览截图，并保留三种宽度的布局包围框断言。T7 的前后性能表及约 31.33% → 41.31% 全机 CPU 负载已补入对应 README，状态改为完成；原生 GUI 仍未验证。

范围：当前主仓直接修改；无委派、无提交/推送、无桌面启动/重启。测试、缓存与临时文件均在 G 盘。保留既有 T2–T5 行为。所有界面证据均为浏览器或隔离宿主验证。

## 复现与根因

- `node scripts/qa/canvas-hotkeys.mjs` 修复前退出 1：`AssertionError: addVectorize 缺少设置分组`，位置为 `scripts/qa/canvas-hotkeys-scopes.mjs:93`。T5 保留兼容动作名但移除了设置入口，旧全量清单检查未豁免退役动作，后续检查因此未执行。修复前日志：`work/build-cache/structured-adjust/baseline-hotkeys.log`。
- `VectorRebuildPanel.tsx:465` 的 `frozen` 同时包含计算和未应用预览；此前底栏按钮和开始重建没有对应原因，也没有底栏应用/放弃入口。现在 `:466` 汇总原因，`:1632` 显示状态、计时、取消或应用/放弃操作，`:1640` 起各按钮复用原因。
- `VectorStructuredAdjustment.tsx` 原滑块/数值框只检查外部 disabled，计算期间仍更新 pending。当前 `:68`、`:70`、`:71` 同时检查 busy。选择计算中锁定，因为它保留已有 200ms 合并输入方式，避免用户拖动时不断排队分钟级重算。
- `structured/client.ts` 原 `finish(error)` 对取消也调用 `releaseStructuredSession`，同步停止虽立即生效，却同时丢弃主色、分块、轮廓和初拟合缓存。现在 `:6` 保留内存检查点，取消仍 terminate Worker；`:44` 在新 Worker 首次请求恢复检查点。`structured/refit.ts:46` 导出可克隆会话，`:47` 重建不可克隆的距离函数缓存。
- `structured/drawing.ts:115` 为串行路径增加逐轮廓回调；`parallelFit.ts:42` 接收轮廓子线程进度；`refitGeometryWorker.ts` 每完成一条原轮廓即上报。拟合公式、阈值、输出路径顺序不变。
- 无鞋类/鞋带证据的图隐藏鞋带指标和缺失提示；鞋类及已有鞋带保留。`VectorStructuredControls.tsx:24` 标注部件来源，`vectorRebuild.css:97` 允许说明任意位置折行。

初轮巡检另发现 T5 旧预期：`test-vector-structured-i3b.mjs:11` 期待旧 `vtracer-baseline` 保持原值，实际 T5 已迁移到 `smart-vector`；现按已合并行为断言，其他引擎保留规则不变。细粒度进度加入后，unit 的阶段检查改为压缩相邻重复阶段，同时新增逐轮廓进度检查，阶段顺序要求不变。测试记录中 `baseline-*` 为最初串行巡检日志；该巡检后半段与实施有时间重叠，不能把所有 `baseline-*` 文件都当成未修改源码基线。

## 取消与会话恢复方案

1. 主线程保留最近两份候选的已完成会话检查点：原始轮廓、主色标签/掩码、初拟合结果、已完成的调节拟合和候选校验记录。
2. 取消立即终止当前 Worker 及其拟合子线程，拒绝当前请求，丢弃本轮迟到结果；不再删除主线程检查点。
3. 下一次调节新建 Worker，从检查点恢复。距离函数 WeakMap 按需重建，原图主色、分块和初拟合不用重跑。
4. 检查点仅在内存保存，不进入草稿或磁盘。关闭面板、明确释放会话或超出两份保留窗口后仍可能缓存缺失，此时界面说明“耗时可能接近首次重建”，按原图及原快照恢复并保留逐字节核验。

代价：主线程额外保留至多两份内存检查点，成功结果及恢复时需要结构化克隆；这不是 T7 拟合算法提速，也不承诺每次调节耗时短。

192² 真实小黄鸭浏览器 Worker 实测（[原始数据](cancel-benchmark.json)）：初次 1134.3ms；在轮廓进度到达后取消，Promise 拒绝 0.4ms；下一次调节约 722.8ms；原图恢复回调 **0 次**，恢复进度仅含几何与输出，未重跑主色/分块。`test-vector-structured-checkpoint.mjs` 另验证串行检查点结构化克隆、恢复前后 SVG/候选逐字节一致，以及已应用参数检查点的恢复。

2880² 原尺寸透明小黄鸭浏览器实测（[原始数据](duck-2880-benchmark.json)）：初次 702.71s，取消 Promise 拒绝 0.4ms；下一次调节 449.64s，原图恢复回调 **0 次**，87 次进度，仅包含几何与输出。当前代码下为 1 个部件、84 条路径，锚点 1432 → 1086。这证明取消后避免了前置冷启动，**不证明拟合性能已达标**。该次全尺寸实测后只修正了检查点淘汰及“并行失败转串行”的进度计数，正常几何计算和成功路径不变。计时环境可能同时有其他回归进程，不作为独占机器的性能比较。

## 界面与导出

底栏保留撤销、放弃草稿，导出统一到 `PopLayer` 菜单，各项带图标；替换按钮为“替换原图”，完整说明在 title；主按钮保持“输出为新节点”。结构化候选显示 SVG、PNG、绘制说明 Markdown；有转曲副本时显示该项；智能矢量显示 SVG/PDF/AI/CDR/EPS/PNG，并保留桌面能力及外部应用检测门槛。智能结果区保留尺寸与 PNG 倍率、“收入资产库”，移除重复格式按钮。透明两色降级提示复用 `.vr-hint`，无内联样式。

浏览器 QA 的真实操作结果见 [browser-results.json](browser-results.json)。覆盖计算中底栏与原因、全部参数控件锁定、取消后继续、预览不写候选、放弃/应用预览、应用后实际 SVG/PNG/Markdown 下载、智能矢量额外格式与独立资产入口。SVG 下载与保存候选逐字节一致。

| 宽度 | 计算中 | 未应用预览 | 导出菜单 |
|---|---|---|---|
| 1024 | [截图](calculating-1024.png) | [截图](pending-1024.png) | [截图](export-1024.png) |
| 1280 | [截图](calculating-1280.png) | [截图](pending-1280.png) | [截图](export-1280.png) |
| 1440 | [截图](calculating-1440.png) | [截图](pending-1440.png) | [截图](export-1440.png) |

已目视检查截图并检查底栏滚动宽度、按钮包围框：无横向溢出，按钮均在视口内。智能菜单另见 [截图](smart-export.png)。产物：[SVG](applied.svg)、[PNG](applied.png)、[绘制说明](applied.md)。

## 本轮改动文件

生产代码：

- `src/core/hotkeys.ts`：只新增退役动作常量，现有归一化流程不变。
- `src/core/vectorRebuild/structured/client.ts`、`refit.ts`、`structuredWorker.ts`、`types.ts`：内存检查点恢复与进度协议。
- 同目录 `drawing.ts`、`parallelFit.ts`、`refitGeometryWorker.ts`、`pipeline.ts`：串行/并行逐轮廓进度。
- `src/modules/canvas/VectorRebuildPanel.tsx`、`VectorStructuredAdjustment.tsx`、`VectorStructuredControls.tsx`、`vectorRebuild.css`：底栏状态、原因、预览操作、锁定、文案、导出菜单与换行。
- **最小范围外改动** `src/modules/canvas/VectorSmartResult.tsx`：该文件承载 T5 的重复导出按钮，必须在此移除它们才能只保留统一导出菜单；尺寸、倍率、资产收录保持。

测试与证据：

- `scripts/test-hotkeys.mjs`、`scripts/qa/canvas-hotkeys-scopes.mjs`：退役清单、生产 normalize 清除旧 Alt+9、Alt+9 不建节点、全量接线继续执行。
- `scripts/test-vector-structured-checkpoint.mjs`、`test-vector-structured-client.mjs`：新增检查点克隆/恢复/逐轮廓进度与多候选在途请求测试。
- `scripts/test-vector-structured-parallel-fit.mjs`、`test-vector-structured-parallel-chrome.mjs`：并行与串行、正式打包 Worker 的逐轮廓进度。
- `scripts/test-vector-structured-i3b.mjs`、`test-vector-structured-unit.mjs`：T5 引擎迁移预期与新增细粒度进度合同。
- `scripts/test-vector-parts-ui.mjs`：页面导航等待 DOM，随后仍等待实际卡片就绪，保留全部业务断言；增加失败诊断。
- `scripts/test-vector-rebuild-ui.mjs`、`test-vector-rebuild-ui-actions.mjs`：沿用原断言语义，定位新按钮名称。
- `scripts/qa/structured-adjust.html`、`.tsx`、`.mjs`、`structured-adjust-duck.mjs`：真实组件/Worker 调节与原图取消恢复。
- `scripts/qa/vector-alpha.mjs`、`quick-vectorize.mjs`：适配统一导出菜单与提示类。后者补充资产库隔离边界，误调用仍报错，不模拟资产收录成功。
- 本目录截图、下载产物、原始结果和本说明；命令日志位于 `work/build-cache/structured-adjust/`。

## 已确认命令结果

- `node scripts/qa/canvas-hotkeys.mjs`：退出 0，完整运行到导演台作用域及固定键检查；结果位于 `docs/qa/canvas-hotkeys-20261102/results.json`。
- `node scripts/test-hotkeys.mjs`：退出 0，默认绑定、迁移、Alt+9、真实事件路由均通过。
- `node scripts/test-vector-rebuild-ui-actions.mjs`：退出 0，`36/36项通过`。
- `node scripts/test-vector-rebuild-ui.mjs`：退出 0，`静态合同 + 真实 DOM 行为测试全部通过`。
- `node scripts/qa/structured-adjust.mjs`：退出 0，上述 6 组浏览器检查通过。
- `node scripts/qa/vector-alpha.mjs`：退出 0，`PASS 9 真实浏览器透明和原图安全检查`。
- `npx tsc --noEmit`：退出 0，0 个类型错误；仅 npm 现有 `store-dir` 环境配置提示。
- `pnpm build`：终端无 pnpm 命令，使用现有缓存中的 pnpm 10.33.2 复制到本项目 G 盘任务目录后执行：`node work/build-cache/structured-adjust/pnpm/bin/pnpm.cjs build`；退出 0，执行项目 `tsc && vite build`，`✓ built in 14.66s`，仅既有大 chunk 提示。

完整结构化与部件回归 **16 个脚本最终通过**，包括新增检查点测试；逐项结果见 [final-verification.json](final-verification.json)。部件设置 UI 首轮及原样重跑均在整页 load 等待超时；改为 DOM + 实际卡片就绪后，原有业务断言全部通过，未跳过或缩减。原失败及最终日志均保留。

| 脚本（scripts/） | 最终退出码 |
|---|---|
| test-vector-structured-automatic.mjs | 0 |
| test-vector-structured-checkpoint.mjs | 0 |
| test-vector-structured-client.mjs | 0 |
| test-vector-structured-corrections.mjs | 0 |
| test-vector-structured-i3b.mjs | 0 |
| test-vector-structured-joints.mjs | 0 |
| test-vector-structured-manual.mjs | 0 |
| test-vector-structured-panel.mjs | 0 |
| test-vector-structured-parallel-chrome.mjs | 0 |
| test-vector-structured-parallel-fit.mjs | 0 |
| test-vector-structured-parity.mjs | 0 |
| test-vector-structured-refit.mjs | 0 |
| test-vector-structured-unit.mjs | 0 |
| test-vector-parts-status.mjs | 0 |
| test-vector-parts-ui.mjs | 0 |
| test-vector-parts.mjs | 0 |

`node scripts/qa/quick-vectorize.mjs`：退出 0，`PASS 22 个真实原生产物→runner→面板→SVG导出，透明与白底，0 pageerror`；仅隔离回放既有 Rust 产物，未在本轮重跑原生引擎。

最后审查另实测复现并修复两个边界：第三个检查点淘汰曾会终止另一个在途 Worker（新增 client 协议测试先失败、修复后通过）；并行部分完成后失败转串行曾重复累计轮廓数（23/17，新增断言先失败、修复后 17/17）。检查点淘汰现在只删除主线程内存，Worker 空闲淘汰仍独立执行；失败补跑只推进未计入的进度。正常拟合输出无变化，针对性测试与正式打包 Worker 检查通过。

## 未验证与限制

- **未验证**：Tauri 原生 GUI、原生保存对话框、Windows 原生 DPI 切换。
- **未验证**：智能矢量的 PDF/EPS 原生转换及 Illustrator/CorelDRAW 的 AI/CDR 转换、真实资产库磁盘收录；浏览器只核验入口唯一性和能力门槛。
- 本轮不宣称自动语义识别/图形质量通过；小黄鸭仍可能只有一个几何部件。T7 的拟合性能不在本轮处理。
- 面板关闭及缓存淘汰仍走原图恢复；取消保留最近成功检查点，不保留尚未完成的本轮轮廓任务。
