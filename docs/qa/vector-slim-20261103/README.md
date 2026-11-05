# V1 矢量重建瘦身验收（2026-11-03）

## 结果与范围

- 普通模式只保留「结构化重绘」「智能矢量」，默认结构化重绘。专业模式「照片精准重绘」及准备独立高清参考继续保留。
- 两类旧草稿的新运行映射为结构化重绘、标准细节；历史候选的引擎标识、SVG、PNG、版本、选择、参数和冻结参考不改写。单候选也显示「旧引擎候选（已下线）」。局部重算、共边移动禁用并说明原因，不调用旧桥、不换计费服务。
- 部件调节完成后直接保存到当前候选，写入一步部件撤销历史；底栏撤销、Ctrl+Z、重做共用该历史。此部件/同类/全部均自动应用。计算中允许继续改参数，旧计算取消，只有最新值能提交；计算与保存期间输出按钮仍禁用并解释原因。
- 五项指标统一标签在上、数值在下，说明图标紧贴标签；同面板的非结构化候选指标与质量标题一并统一。三主题 × 1024/1280/1440 已截图及布局断言核对。
- 未提交、未推送、未派发其他 Agent，未运行真实 Tauri dev/build、未主动启动/重启/终止 MOMO 或用户 Vite。浏览器使用已有 `[::1]:1430`。

## 复现与根因

基线核心测试通过，旧 `structured-adjust.mjs` 也通过，但它明确断言「只生成预览，应用前禁用导出」，证实这是原有行为。新兼容断言在实现前先出现 1 项失败（`red-core.log`），实现后通过。

| 问题 | 修改前证据（保存在本次快照中） | 根因及修复位置 |
|---|---|---|
| 完成调节仍不能输出 | `work/build-cache/vector-slim/before/src/modules/canvas/VectorStructuredAdjustment.tsx:36`；原面板 `VectorRebuildPanel.tsx:465`、`:1635` | 原流程仅发布预览，`frozen` 包含预览存在条件。现 `VectorStructuredAdjustment.tsx:27` 计算、同 tick 取消缓冲、守卫后自动调用 `onApply`；面板 `:457` 不再以调节预览锁输出。手动锚点编辑的既有预览确认保留。 |
| 指标错位、提示图标游离 | 原 `vectorRebuild.css:344`、原面板 `:1576` | 卡片内标签是裸文本，数值和 InfoTip 都成为额外网格项；三列跨行又附加左边框。现 `vectorRebuild.css:344` 使用等宽自适应卡片，标签与 InfoTip 同一行，数值统一下一行；面板 `:1405`、`:1411`。 |
| 旧引擎候选丢标签/还可执行旧操作 | 原模式列表、草稿与 runner 中的旧模式分支，见 `inventory-before.txt` | `draft.ts:357`/`:384` 只迁移运行配置，候选规范化保留旧类型；面板 `:1404` 给单个历史候选显式标签；局部入口直接拒绝。 |

取消保护继续贯穿结果返回、覆盖手动几何确认、PNG 保存及候选提交。计算结果返回后让当前事件轮的取消先执行；取消同 tick、结果先一个微任务、取消先一个微任务三种时序均验证草稿、候选和两类撤销历史不变。已有手动几何冲突仍要求明确确认覆盖。

## A：依赖盘点与退役处置

完整修改前引用在 [inventory-before.txt](inventory-before.txt)。文件级变更相对本轮开始快照记录在 [changed-files.json](changed-files.json)，代码差异在 [task.patch](task.patch)。这两者不把主仓已有未提交修改当作本轮成果。

| 范围 | 盘点结论与处置 |
|---|---|
| 前端模式/草稿/runner | 删除活动菜单、旧参数控件、自动 Quality 降级、原生 trace/refit、原生文字合成、preparedReference 提交、旧引擎取消等执行路径；新稿不再注入旧平面分区和细节保护默认值。保留旧枚举与候选字段用于读档；保留 `vtracer-baseline` → 智能矢量固定预设映射。 |
| Rust 注册与引擎 | 从 `lib.rs` 移除 `vector_rebuild_image`/`vector_rebuild_cancel` 和模块注册。移出 `vector_rebuild.rs`、`vector_worker_process.rs`、band/ridge 测试和 profile；其独占的 continuity/continuous/corner/ridge profile、reference_command、vector_text 也移出。 |
| 随程序资源 | 整个 `src-tauri/resources/vector/`（两 exe、runtime 元数据、patches、provenance、NOTICE/LICENSE）移入退役目录，取消整个资源映射和专用 vector-local DLL 映射。未跟踪资源没有直接删除。 |
| worker 源码/构建工具 | `tools/vector/worker/**` 连同已有生成产物完整移入退役目录。独占的 Inkvec patches、prepare/prepare-inkvec、stage 测试、dependency-notices 也移出，避免残留可重新安装退役引擎的入口。 |
| 专用测试脚本 | 移出 native rebuild、quick-vectorize、全部 trace-quality、Inkvec alpha、旧源码许可验证、旧 engine-menu-running，以及依赖 T4 二进制审计的 vector-merge-audit。列表见 `retired-scripts.json`、`retired-extra.json`；最后一项旧菜单脚本也在退役目录，替代覆盖是现有 UI 动作回归与新旧候选 QA。 |
| Alpha 回归 | `test-vector-alpha-native.mjs` 移除两类退役引擎调用，保留真实结构化核心 Alpha 验证，产物改到本轮目录。名字含 native 不代表本轮验收了原生 GUI。 |
| 结构化重绘（保留） | TS Worker、部件/轮廓拟合、局部参数重拟合、撤销与手动锚点路线均不依赖这两个 exe。未修改其几何算法。 |
| 智能矢量（保留） | `vectorize_image`/`vectorize_cancel`、Rust `vec.rs`、VTracer、多候选评分、原生格式导出继续保留。`prepareSmartVectorInput` 的增强来源引导和源图回评也保留，它不是删除的 preparedReference/来源带桥。`vec.rs` 内旧兼容取消辅助函数保留，未扩大修改此共享 VTracer 模块。 |
| 专业照片/参考校准（保留） | `referenceRedraw.ts`、`projectiveRedraw.ts` 由 TS 生成路径；高清参考准备走 `enhance_upscale`/`enhance_cancel`。它们不需要退役引擎，未删除任何专业路线，亦无待 Claude 决策的必需原生依赖。 |
| 高清参考/来源带原生引导 | 原来的 `inkvec-quality + referenceRebuild.enabled → preparedReference → vector_rebuild_image` 只能经退役模式到达，删除该执行链。历史 `referenceInput`、收据验证、资源打包与对照读取保留。旧参考测试中两项要求该桥继续执行的断言与其可选串联/UI harness 移除；高清参考准备的取消、文件归属、CAS、模型缺失和字节核对仍验证。 |
| 部件识别与设置（保留） | `vector_parts*`、`tools/vector-parts` 是另一套独立识别工具链；设置页与状态/安装/识别入口不依赖退役 worker，不改动。没有其他设置页使用两种下线模式。 |
| 共享基础能力（保留） | SVG 审计、预览/媒体打包、导出守卫、旧文字计划规范化、CPU OCR/字体与 PNG 蒙版工具保留；独占旧文字面板 `VectorTextControls.tsx` 移出。蒙版单测使用的 PNG 夹具搬到 `scripts/fixtures/vector-rebuild-primitives.png`，不再引用 worker 源码。 |
| 共享运行库（保留） | `tools/vector/prepare-runtime-extras.ps1`、runtime lock 与 app-local DLL 同时服务主应用/ORT，不按目录名称删除。已有 `tools/vector/tmp` 等缓存、joint-evidence 和历史 README 不作为活动引擎保留，也未清理其历史素材。 |

退役根目录：`work/build-cache/retired/20261103/`，保持原相对路径。详见 [retired-files.json](retired-files.json)、[retired-scripts.json](retired-scripts.json)、[retired-extra.json](retired-extra.json)。

必要的范围外最小删除：Rust 的 `vector_continuity_profile.rs`、`vector_continuous_profile.rs`、`vector_corner_profile.rs`、`vector_ridge_profile.rs`、`vector_reference_command.rs`、`vector_text.rs`，以及上述 `tools/vector` 独占准备脚本/patches；它们全部只被删除的引擎引用，保留会留下无调用方的实现或恢复安装入口。未扩大到共享 VTracer、部件识别或运行库配置。

## B/C：断言变化与验证

有意变化，未按旧业务含义放宽断言：

1. 调节的「计算中锁所有参数」改为「输出仍锁，参数可继续改，最终只提交最新值」。
2. 「此部件/同类/全部只发布预览，放弃不写入」改为「计算后直接写入，一步撤销可还原」，不再有应用/放弃预览状态。
3. 「未应用预览时导出/替换/新节点禁用」改为「保存完成立即可用」；真实 SVG 下载逐字节对比保存候选，PNG 和 Markdown 下载保留。
4. 旧测试「按下取消跨越完成后旧节点不能变成应用按钮」由三种同 tick 取消时序替代，继续核对草稿及撤销历史完全不变；完成后不存在应用预览按钮。
5. 旧 engine 运行/容差/锁色/保护框/OCR 文字合成/平面 Logo 控件断言随模式移除。逐项旧 UI 名称在 [removed-ui-assertions.json](removed-ui-assertions.json)。CAS、运行取消、预览读取/解码/迟到/blob 回收、FAIL、对象命中、缩放、焦点、智能参数冻结继续验证。
6. 生命周期中的原生提交换为保留的 VTracer 隔离协议，仍验证真实 runner/store/runControl 的源图哈希、取消、迟到、CAS、防重与文件归属；补充两类旧候选真实核心替换原图与单步撤销收据。未把浏览器放宽为原生能力。
7. 打包脚本的受控夹具由 15 个 PE 改为 13 个 PE：两类退役 exe 不再预期打包。这里只执行夹具子命令，未执行真实 Tauri 打包。

主要命令及最终结果：

| 命令 | 结果/证据 |
|---|---|
| `npx tsc --noEmit` | 0 错误，`tsc-final.log` |
| `npm run build` | 通过，`build-final.log`；沿用既有大 chunk 提示 |
| `cargo check --manifest-path src-tauri/Cargo.toml --offline --locked` | 通过，`cargo-check.log` |
| `cargo test --manifest-path src-tauri/Cargo.toml vector --offline --locked` | 22 通过、0 失败、9 ignored；`cargo-test-vector.log` |
| `node scripts/test-vector-rebuild-core.mjs` | 23 项通过，含两个旧引擎新运行迁移、历史保留和拒绝旧局部操作 |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | 44 项通过，`review-core-assets-final-results.json`/`lifecycle-final.log` |
| `node scripts/test-vector-rebuild-ui.mjs` | 静态合同与实际 DOM 行为通过，`ui-final.log` |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | 22/22，通过 `ui-actions-final.log` |
| 全部 `test-vector-structured-*.mjs`、`test-vector-parts*.mjs` | 共 18 个脚本，退出码全部 0，命令/日志见 `unit-results.json`；结构化细节默认值清理后另复验 i3b/panel |
| `node scripts/qa/structured-adjust.mjs` 连续 5 次 | 全部退出 0，`structured-adjust/five-runs.json`、各 `runs/01..05/run.log`；`structured-adjust-repeat.mjs` 只是串行调用同一脚本 |
| `node scripts/qa/vector-slim.mjs` | 两类旧候选实际 SVG/PNG 导出、新节点输出、撤销、专业入口、局部禁用验证；18 张截图，`legacy/results.json` |
| `node scripts/qa/vector-alpha.mjs` | 9 项实际浏览器 Alpha/源图安全检查通过，`vector-alpha.log` |
| `node scripts/qa/vector-merge.mjs` | 浏览器整合回归通过，`vector-merge.log` |
| `node scripts/qa/vector-merge-protocol.mjs` | 25 项协议检查通过，`vector-merge-protocol.log` |
| `node scripts/qa/canvas-hotkeys.mjs`、`node scripts/test-hotkeys.mjs` | 通过，见同名日志 |
| `node scripts/test-vector-reference-redraw.mjs`、`test-vector-reference-projective-redraw.mjs`、`test-vector-reference-redraw-lifecycle.mjs`、`test-vector-text-mask.mjs` | 全部通过，同名日志；专业校准、投影重绘、生命周期与共享蒙版保留 |
| `node scripts/test-vector-reference.mjs` | 独立高清参考准备、取消/CAS、旧参考读档与媒体保全通过；Node 测试只隔离浏览器图片解码，不替换实际 store/runner |
| `node scripts/test-build-app-dist.mjs` | 10/10 受控子命令回归通过，`dist-regression.log` |

最终视觉证据：

- [云白 1024](structured-adjust/runs/05/quality-light-1024.png)、[深空蓝 1280](structured-adjust/runs/05/quality-dark-1280.png)、[深邃黑 1440](structured-adjust/runs/05/quality-black-1440.png)；同目录有全部九种主题/宽度组合。
- [各轮布局坐标与检查](structured-adjust/runs/05/browser-results.json)：卡片等宽、同一行数值基线、标签/数值上下顺序，以及底栏不溢出均有断言。

## 未验证与偏差

- **未验证**：原生 MOMO GUI、真实桌面文件保存对话框、真实收费生成、Illustrator/CorelDRAW 格式转换与发行版安装运行。浏览器的新节点和下载是真实组件/画布事务；替换原图属于桌面专属，浏览器验证拒绝门禁，成功替换由真实核心的隔离协议验证。
- **未验证**：Cargo 原有 9 个 ignored 用例，涉及显式 Windows helper、真实安装/下载或指定真实素材；未把 ignored 当通过，也未为此下载模型、修改账户或启动应用。
- 原有安全门保留：FAIL 不允许应用，SVG 必须通过审计，候选预览需通过哈希/尺寸检查。兼容旧引擎不意味着接受损坏候选或伪造质量达标。
- **证据目录偏差**：首轮基线调用在重定向脚本输出目录前沿用了旧 `structured-adjust.mjs` 的默认目录，刷新了 `docs/qa/structured-adjust-20261102/` 根部的可再生截图/测量 JSON；随后所有改后 QA 均已转到本目录，历史报告正文与子目录未改写。旧根部计时 JSON 的原值未备份，无法声称该历史目录逐字节不变。基线日志在本目录保留，本轮结果只以本目录最终日志和 `runs/05` 为准。
