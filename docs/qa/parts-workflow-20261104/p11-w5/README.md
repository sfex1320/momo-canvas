# P11-W5：ComfyUI 拆件重绘

已接入本地工作流，沿用拆件现有确认、结果历史、蒙版、就绪和导出链路。所有验证均为隔离桩；没有连接真实 ComfyUI、请求真实模型、启动/重启 MOMO、修改 AppData、安装依赖、提交或推送。

## 引擎行为

- 存储键为 `comfy-template:<模板ID>`，不使用服务商的 `providerId::model` 语法；模板 ID 本身可含 `::`，旧模型键不变。
- 单件与批量绘画模型选择器新增带图标的「ComfyUI 工作流」分组。只列无 `workflowId`、非源托管，且默认/唯一可运行分支具备图片、正向可编辑文本入口及输出的独立模板。筛选为纯函数，复用现有分支裁剪和能力分析；支持暴露的自定义文本入口，排除负面条件、枚举和不可执行分支。
- 按总稿、本件原像素裁片、可选原效果图的顺序传递 `upstreamImages`，完整拆件提示词交给正向入口。工作流按既有图片入口规则消费参考队列，多参考工作流须提供相应入口。图片参数置空，种子参数置空后沿用提交器每轮随机；不修改保存的模板。
- 使用 `partRedrawBackground` 不透明分支：自动/形状模式请求纯键色，不抠底请求保留原背景。第一张图记录为 `rawSrc`，随后复用本地自动抠底、形状蒙版或不抠底处理；原图独立保留。实际尺寸仍按返回像素检查，未达目标只提示，不补跑或插值。
- 只写有效暴露的宽、高、百万像素数值参数；未暴露尺寸保留原值。没有传通用 `resolution`，避免通用服务的兜底修改隐藏尺寸。模板名称只用于显示，不参与模型家族/尺寸判断。
- 结果 `model` 为 `ComfyUI · 模板名`。本地项不进入云端费用、预算或使用量统计；混合批次保留其他项的收费和 Codex 订阅语义。既有确认弹层保持不变。
- 进度直接复用拆件状态栏。未配置地址、连接未知/离线、模板失效时显示中文原因，浮层重绘按钮不可用；执行前再次核验。失败保留原结果，不切模型、不切服务。
- `AbortSignal` 使用现有 `cancelOnAbort:true` 的按任务 ID 取消，不清全局队列或全局中断。沿用严格图片回传。拆件原来没有 `freeAfter` 设置，本次不增加全局清显存行为。
- `quickElementFingerprint` 的输入和就绪函数不变：引擎选择存在既有 `config.modelId`，换引擎自然使结果过期；透明度、低像素继续仅提示，空结果/过期结果不能就绪。

## 五处旧断言与对应流程

1. `test-parts-fingerprint.mjs`：历史算法固定读取 `13ae4fb:src/core/sceneComposite/fingerprint.ts`，避免 HEAD 已重导出后将 TS export 当旧函数执行。原逐字节比较不变。
2. `test-quick-elements.mjs`：仅 OpenAI GPT Image 2.5 请求透明；GPT Image 2、Codex 请求纯键色不透明背景。原生 Gemini 的补边断言相应为指定不透明背景；组合测试显式解锁，仍检查合并几何和旧结果清除。
3. `test-parts-mask-runtime.mjs`：不抠底立即隐藏满屏近底色提示，下一步通过蒙版下拉选择矩形。应用不抠底后 `maskHint` 清空，角标改为「不抠底 · 保留整图」。其余形状、像素、历史、组装/编码检查保留。
4. `test-parts-p9a-runtime.mjs`：重新框选标题改为「重新框选，保留已锁定件」，并实际点击检测，检查已锁定 A/B 完整保留、未锁定旧件被替换。
5. `test-quick-elements-runtime.mjs`：重新检测不再拒绝；核验锁定框与结果完整相等、未锁定件替换、与锁框相交的新框排除。边缘像素测试先显式解锁。P11-W2 已自动抠底，故补验真实 rawSrc 全部 Alpha255、原尺寸不变、结果自动透明；随后用该原图建立合法不透明样本，继续原有发布和手动抠底检查，未放宽尺寸、Alpha 或历史断言。

## 修改文件

生产文件：

- `src/core/partsComfyEngine.ts`（新增）
- `src/core/quickElements.ts`
- `src/core/quickElementRules.ts`（仅本地模板显示名不参与尺寸能力判断）
- `src/modules/canvas/parts/PartItemPopover.tsx`
- `src/modules/canvas/parts/PartsBatchPopover.tsx`

测试文件：上述五个旧脚本；新增 `scripts/test-parts-comfy-engine.mjs`、`scripts/test-parts-comfy-runtime.mjs`、`scripts/test-parts-w5-regression.mjs`。没有改 Rust/Python、通用 ComfyUI 服务、类型定义或其他 worker 的④⑤文件。

## 验证环境与证据

`TEMP/TMP/TMPDIR` 固定当前 worktree 的 `work/build-cache/p11-w5`。只读依赖 junction 没有安装或修改；Vite 使用 `configLoader:runner`、固定 QA 端口 1432，并忽略 `**/work/**`、`**/docs/**`、`**/src-tauri/**`。没有全局注入 `MOMO_QA_URL`。

回归运行器在本 worktree 下建立源码快照，仅适配旧脚本启动/端口/缓存/输出路径，保留断言与 suite 子检查。记录原始和适配文件 SHA256；所有旧截图与大产物留在 `work/build-cache/p11-w5/regression-artifacts`，本证据目录仅三张新 UI 截图。缺失夹具不从主仓补齐；用 `780fb66` 源码运行同一脚本，核对错误原因后单独记录。

- `engine-independent.log`：Codex 独立执行的最终引擎测试。
- `engine-service-cancel.log`：实际服务层 + 隔离 HTTP 的 24 项生命周期/按 ID 取消检查，含其他任务保留及禁止全局 interrupt/clear。
- `comfy-ui-results.json`、`comfy-ui.log`：单件/批量分组、图标、离线/未配置禁用。
- `comfy-light.png`、`comfy-dark.png`、`comfy-black.png`：三主题截图，已人工目视检查。
- `build-final.log`：最终 `npm run build -- --configLoader runner --config work/build-cache/p11-w5/vite.build.ts`，包含 tsc；输出与缓存均在本 worktree 的 G 盘目录。Vite 既有混合导入/大 chunk 提示保留。
- `final-source-hashes.json`：最终生产文件 SHA256。
- `w5-regression.json`、`w5-regression-logs/`：全量回归逐项退出码、日志、基线对照和快照摘要；测试初始失败日志保留，不算通过。

最终测试汇总见 `final-validation.json`。

## 最终结果

| 检查 | 已验证结果 |
| --- | --- |
| 最终类型检查 / 构建 | 退出 0，构建命令包含 tsc；仅既有 Vite 导入和 chunk 大小提示 |
| 新引擎隔离测试 | 19 组通过；模板判定、键解析、参考顺序、提示词、暴露尺寸、随机种子输入、取消、离线、原图/蒙版、就绪与指纹、模板改名 |
| 服务层定向取消 | Codex 独立运行，24 项通过；真实服务逻辑与隔离 HTTP |
| 新界面运行时 | 3 组通过，三主题截图 3 张，page errors 为 0 |
| 最终蒙版运行时 | 8 组通过，包含 none 隐藏提示、形状像素、批量及 PSD/素材包检查 |
| 最终快速拆件主流程 | 67 项通过、errors 为空；其后 P4 子测试因缺失历史 contrast.json 退出 1，基线同因 |
| 全量功能脚本/套件 | 32 个全部执行；最终对应结果 22 个退出 0，10 个非零已定位为历史输入缺失（含 3 个聚合套件） |
| 差异格式检查 | `git diff --check` 退出 0 |

**没有把 10 个非零项记为通过。**直接缺失的历史输入包括：P9b before 源码快照 `partsClean.ts`、`real-sheet-fWN2EE.png`、重绘 `manifest.json`、`core-perf-before.json`、P5b `contrast.json`。聚合套件另外引用旧坞布局对照 `u2-baseline/results.json`。均有当前与 `780fb66` 源码的同因证据。

首轮快照中的 none 提示/自动抠底旧断言错误已修正并定向复测；原始失败日志保留。最后的尺寸能力与报价显示微调由最终 19 组引擎测试及最终构建覆盖。没有再重复全部套件；`final-validation.json` 的 `suiteEvidence` 按子测试列出首轮聚合退出码、基线缺失路径、最终快速拆件子流程复测链接。实际聚合退出码仍为非零。

- 全量原始报告：`w5-regression.json`。
- 最终定向报告：`w5-final-targeted.json`（Comfy UI、蒙版 runtime、快速拆件 runtime）。
- 汇总与文件清单：`final-validation.json`（`unexplained: 0`，`allScriptsExitZero: false`）。
- 原回归调度器另以默认清单模式运行，退出 0，见 `legacy-runner-inventory.log`；未将其清单模式计作功能测试通过。

复现最终定向运行：

```powershell
node scripts/test-parts-w5-regression.mjs --run --only mask-runtime,test-quick-elements-runtime,comfy-runtime --report w5-final-targeted
```
