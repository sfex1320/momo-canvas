# P12x-W12 四处收尾修复

指定验证 **15/16 项退出 0**；唯一未通过项为 `test-parts-mask.mjs`，原因是本工作区缺少原有真实夹具 `work/build-cache/real-run/t6/notext-p02.png`。五项旧矢量回归均已越过 partVision 导入错误；保留四项退出 1、一项 90 秒超时，未标绿。

## 改动

- `src/modules/canvas/QuickElementsPanel.tsx`：仅改历史校验。撤销合并且历史“合并后”快照带 `mergeOcrPending` 时，在字段比较和结果守卫中豁免该件的 `textConversion`；状态、结果及其余字段继续校验，重做仍使用原合并快照触发自动补行。
- `src/core/vectorRebuild/runner.ts`：仅改导入方式，在 vision 分支按需 import 视觉模块。真实 Vite 视觉模块回归退出 0，构建产生独立 `partVision-B6Ib-2-G.js`。
- `scripts/test-parts-mask.mjs`：只补 `partTextReference`、`autoCleanPartText`、`supplementMergedPartText` 三个桩导出；原 35 个断言全部保留。补桩后完成前六组检查及 redraws 夹具，随后因缺 T6 文件失败（解码库把缺失 G 盘路径误识别为 URL，报 `ERR_INVALID_PROTOCOL`）。
- 七个指定夹具脚本统一读取 `work/build-cache/parts-fixtures/`，原字体图片/字体表/缓存等环境变量覆盖保留，增加或沿用 `MOMO_QA_OUT` 和 `MOMO_QA_PORT`；运行地址随缓存相对路径生成。渐变运行时直接使用 `ensureBaseline()` 返回的真实路径，去除旧任务路径。完整检索见 [path-search.txt](path-search.txt)，夹具 SHA256 见 [fixtures.json](fixtures.json)。
- `scripts/test-parts-selection-runtime.mjs`：原合并测试在撤销、重做前等待自动 OCR 完成；新增忙碌不消费历史、补行完成后撤销/重做、状态/结果分别变化仍拒绝撤销、迟到 OCR 不覆盖原件、普通文字状态更新仍拒绝撤销。共 **34 项**通过；交互工作量 P95 **6.30ms**（门限 16ms），页面错误 0。迟到用例在测试边界提前结束任务登记，随后真实撤销并释放不遵守取消的 OCR 桩，检查真实 revision/source 守卫。
- `scripts/test-vector-reference.mjs`、`scripts/test-vector-structure-analysis.mjs`：esbuild 即使遇到普通动态 import 也会解析依赖，因此隔离打包器仅对该动态 partVision 导入标 external，实际视觉能力由 Vite 运行时测试验证；没有补齐旧用例的其余桩或修改断言。structure-analysis 默认项目根改为当前脚本工作区。

本轮共改 **2 个产品文件、11 个测试脚本**，另写本证据目录。逐文件 SHA、换行符见 [changed-files.json](changed-files.json)；只含本轮差量的 [task.diff](task.diff) 从启动时副本生成，未混入原有未提交基线。所有文件维持原换行符；[scope-audit.json](scope-audit.json) 确认原断言表达式全部保留、重绘指纹规则与 32259a94 基线一致。

## 指定验证

环境：分支 `codex/p12x-final`；工作区 HEAD `0e45d1dd148cd229e46f64b85ac98194358b9bdd`，请求基线树 `32259a940a5d5e36a7cdf23885cc6bfeca9863c7`；未暂存、提交或推送。Node v24.14.0，`MOMO_QA_PORT=1451`，本次传入 TEMP/TMP/TMPDIR 和 QA 缓存为 `work/build-cache/p12x-final`；依赖 junction 只读，未安装依赖。

| 验证 | 退出码 | 证据 |
| --- | --- | --- |
| `test-parts-selection-runtime.mjs` | 0 | [日志](final/test-parts-selection-runtime.log) |
| `test-parts-mask.mjs` | 1 | [日志](after-undo/test-parts-mask.log) |
| `test-parts-popover-runtime.mjs` | 0 | [日志](required/test-parts-popover-runtime.log) |
| `test-parts-merge-text.mjs` | 0 | [日志](required/test-parts-merge-text.log) |
| `test-vector-parts.mjs` | 0 | [日志](required/test-vector-parts.log) |
| `test-vector-parts-status.mjs` | 0 | [日志](required/test-vector-parts-status.log) |
| `test-vector-parts-vision.mjs` | 0 | [日志](required/test-vector-parts-vision.log) |
| `test-vector-parts-vision-runtime.mjs` | 0 | [日志](required/test-vector-parts-vision-runtime.log) |
| `test-vector-structured-gradient.mjs` | 0 | [日志](required/test-vector-structured-gradient.log) |
| `test-vector-structured-gradient-real.mjs` | 0 | [日志](required/test-vector-structured-gradient-real.log) |
| `test-vector-structured-gradient-runtime.mjs` | 0 | [日志](required/test-vector-structured-gradient-runtime.log) |
| `test-vector-color-merge-runtime.mjs` | 0 | [日志](required/test-vector-color-merge-runtime.log) |
| `test-parts-font-match-runtime.mjs` | 0 | [日志](required/test-parts-font-match-runtime.log) |
| `p12-text-real-e2e.mjs --dry-run` | 0 | [日志](required/p12-text-real-e2e.log) |
| `tsc` | 0 | [日志](required/tsc.log) |
| `build` | 0 | [日志](required/build.log) |

构建命令：`npm run build -- --configLoader runner --outDir work/build-cache/p12x-final/dist`。构建有现有大 chunk/混合静态动态导入警告，退出 0。

文字端到端仅执行 dry-run：single、merged、mixed 三场景的 harness 通过；真实 OCR/LaMa、Rust PDF/pdftotext 均为模拟，`acceptancePassed=false`，不作为真实成品验收。未启动、强杀或重启 MOMO，未发送真实付费模型请求。

## 五项旧矢量回归前后原因

| 脚本 | 修改前 | 修改后 | 结果 |
| --- | --- | --- | --- |
| `test-vector-reference.mjs` | [静态导入缺桩](before/test-vector-reference.log) | 已执行协议断言；模型准备 failed≠done，缺模型错误变为 undefined.some，后续 while(!q.submitted) 无界等待，90 秒受控终止。 | 超时（90 秒；SIGTERM，无自然退出码） · [日志](legacy-core/test-vector-reference.log) |
| `test-vector-structure-analysis.mjs` | [静态导入缺桩](before-scoped/test-vector-structure-analysis.log) | 已执行 HTTP/runner 断言；show 非 ok、failed≠done、合成宿主等待未达成等 8 项失败。 | 1 · [日志](legacy-core/test-vector-structure-analysis.log) |
| `test-vector-reference-redraw-lifecycle.mjs` | [静态导入缺桩](before/test-vector-reference-redraw-lifecycle.log) | 已执行浏览器回归；候选缺 reference，随后三项 bounded lifecycle wait failed。 | 1 · [日志](final/test-vector-reference-redraw-lifecycle.log) |
| `test-vector-reference-projective-integration.mjs` | [静态导入缺桩](before/test-vector-reference-projective-integration.log) | 已执行投影接线断言；undefined.some、failed≠done，缺 calibration 等既有边界问题。 | 1 · [日志](final/test-vector-reference-projective-integration.log) |
| `test-vector-reference-projective-integration-ui.mjs` | [静态导入缺桩](before-scoped/test-vector-reference-projective-integration-ui.log) | 仍在打包阶段失败；原有 ModelPicker 桩缺 describeModelSelection，assetStore 另缺 10 个桩导出（hashDataUrl、assetToBlobUrl、makeImageThumb 等），共 11 项；错误位置均非 partVision。 | 1 · [日志](final/test-vector-reference-projective-integration-ui.log) |

这些旧用例未要求转绿；本轮只恢复到它们原有的后续失败阶段。`reference` 已打印原有断言失败，随后等待提交循环不结束；日志与 JSON 明确记为超时，不作为正常退出。UI 投影用例仍有其它桩打包错误，明确保留，不误称已跑完 UI。

## 过程与剩余限制

- [before/](before/) 与 [before-scoped/](before-scoped/) 保存修改前原因；[lazy-import/](lazy-import/) 证明单改普通动态 import 后 esbuild 仍会展开模块。[undo-red/](undo-red/) 保存产品修复前合并撤销失败。早期 after-undo/required 的选择断言取到了 OCR 瞬态，补同步等待后 [final/](final/) 原断言及新增边界全部通过。
- 首次 structure-analysis 运行未提前识别旧脚本的主仓默认值，发生了一次工作区外只读访问；该首轮日志不作为本工作区验收。之后固定项目环境变量并修改默认根，采用 before-scoped 和 legacy-core 的工作区重跑证据。
- T6 文件已检索本工作区 work/docs（包括忽略目录）及基线树，未找到；已询问其工作区内原始路径，尚未取得。没有制造替代图、删除用例或放宽断言。补齐原件后只需重跑蒙版用例。
- 原辅助测试工具仍复用本工作区现有 G 盘共享基线/像素缓存（如 work/build-cache/p12-vgrad、vector-structured、tmp）；未修改白名单外工具文件。

原始逐项命令、退出码、耗时、日志路径、前后原因汇总见 [results.json](results.json)。
