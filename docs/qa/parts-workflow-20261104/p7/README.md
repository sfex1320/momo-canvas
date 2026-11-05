# P7 生图尺寸与平面总稿验收（2026-11-04）

P7 已完成。最终 11 条验收命令退出码均为 0；类型检查与前端构建通过。隔离浏览器/协议桩验证，不发真实模型请求，不改 Rust，不打开、强杀或重启 MOMO；没有提交或推送。

## 改动范围与审查

- [src/core/modelMeta.ts](../../../../src/core/modelMeta.ts)
- [src/core/services/imageGen.ts](../../../../src/core/services/imageGen.ts)
- [src/core/quickElements.ts](../../../../src/core/quickElements.ts)
- [src/core/planarSheet.ts](../../../../src/core/planarSheet.ts)
- [src/modules/canvas/parts/PlanarStep.tsx](../../../../src/modules/canvas/parts/PlanarStep.tsx)
- [src/modules/canvas/quickElements.css](../../../../src/modules/canvas/quickElements.css)
- [AGENTS.md](../../../../AGENTS.md)

测试与证据工具：`scripts/test-image-size.mjs`、`scripts/test-image-request-compat.mjs`、`scripts/test-codex-generation-confirm.mjs`、`scripts/test-quick-elements-runtime.mjs`、`scripts/test-planar-step-runtime.mjs`、`scripts/qa/planar-ui.mjs`、`scripts/qa/run-parts-p7.mjs`、`scripts/qa/report-parts-p7.mjs`。仅原有拆件运行时中的两处重绘/蒙版断言由 60 改为明确的 256，并增加实际发送规格断言；原像素裁切 60×60、边缘 3×2、降档 32 像素断言均保留。原生成面板下拉测试明确定位 model-picker，继续验证所有控件 30px 高度和层级。

[逐文件差异](review/) 与 [最终文件哈希/命令记录](results.json) 以本轮改动前快照为基准，保留他人未提交修改。imageAutoSize.ts 和 QuickElementsPanel.tsx 与本轮快照逐字节相同。AGENTS.md 仅顶部增加一行。

## 合法化与结果核验

新增 normalizeGptImageSize：正数宽高；先拒绝比例超出 1:3–3:1，再按原比例缩放至短边≥256、长边≤3840、面积≤8,294,400。各边就近取 16 的倍数，面积超限时沿用 gptSize 的长边每次减 16；边界比例取整越界也会修正。合法输入不动，重复合法化无变化。

| 输入 | 实际尺寸/结果 |
|---|---|
| 3000×2160 | 3008×2160 |
| 5000×3000 | 3712×2224 |
| 287×193 | 384×256 |
| 3008×2160 | 3008×2160 |
| 4000×1000 | 拒绝：GPT 图片比例须在 1:3–3:1 之间，请调整宽高 |

genOpenAI 只对 GPT 家族显式 WxH 统一合法化，multipart 与 JSON 同路；onRequestSpec 在修正之后报告。其他家族（包括 FLUX）请求尺寸不变。quickElements 使用 sent.requestedSize 核验并落存，原尺寸请求只做后备；287×193 回包在实际请求384×256时判未达标，5000×3000 缩到合法规格后正常达标，均不插值或补跑。

OpenAI JSON 错误提取 message、param、code，再经 compactError 限长。例：图生图请求失败（400 尺寸无效）：[param=size · code=invalid_value] Invalid size '3000x2160'. Width and height must both be divisible by 16.

## 模型预设、等比锁与记忆

- GPT：modelMeta.gptSize，同 GenConfigPanel 的换算；8个比例×2K/4K，首项跟随原效果图比例。
- Banana：modelMeta.BANANA_ASPECTS / BANANA_SIZES，同 GenConfigPanel。原生 Gemini 按 aspectRatio/imageSize 发送，报价显示比例及档位，不承诺某一精确像素；OpenAI 兼容通道使用同一 gptSize 换算并显示实际发送像素。原生档位按长边、兼容通道按面积从已存宽高恢复，避免 2736×1536 的 2K 横图重开变成4K。
- Seedream、FLUX、Qwen、Kolors、generic：直接调用 modelMeta.familyPresets；分别复用 SEEDREAM_PRESETS、FLUX_PRESETS、QWEN_PRESETS、GENERIC_PRESETS，没有复制尺寸表。

PopSelect 选项均带图标，数值沿用 NumberInput。等比锁有 aria-pressed，开启时固定当前比例，改任一边同步另一边；关闭后独立编辑。GPT 失焦就地对齐，显示小字；非法比例显示中文并禁用生成。重开读取最新总稿 width/height。

## 面板确认与预算

quotePlanarSheet 校验参数、解析有效模型、计算实际请求规格与费用，并调用 budgetGate；没有生成提交、任务占位或系统对话框。付费路由显示 .qe-confirm 同骨架、同令牌的面板条：将生成1张平面总稿 · 模型 · 尺寸 · 预估费用，按钮为确认生成/取消。Codex 自动将当前报价交给生成入口，跳过付费确认。

generatePlanarSheet 只接受本会话产生、与原图/画布/提示词/模型（含服务地址及凭据）/原始宽高/档位/费用完全一致的报价；执行前再次检查预算，报价消费后不能重用，复制或伪造也无效。UI 输入或模型配置变化在绘制前清除旧报价。原取消、槽位、迟到保护与资产收录保留；任务名及预算标签统一为“生成平面总稿”。

## 命令前后对照

数值为退出码 / 通过项数。— 为类型检查或构建无断言计数；尺寸脚本改动前尚不存在，退出1/0项。原确认测试仅报告1组PASS（覆盖4种路由/宿主组合），本轮明确报告9项。额外两条新增测试的“前”取红阶段；请求兼容原有16项通过、新增3项失败，UI 新入口缺失0项。

| 命令 | 改动前/红阶段 | 最终 | 证据 |
|---|---:|---:|---|
| `node scripts/test-image-size.mjs` | 1 / 0 | 0 / 7 | [日志](after/test-image-size.log) |
| `node scripts/test-quick-elements.mjs` | 0 / 24 | 0 / 24 | [日志](after/test-quick-elements.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 136 | 0 / 136 | [日志](after/test-quick-elements-runtime.log) |
| `node scripts/test-parts-popover-runtime.mjs` | 0 / 26 | 0 / 26 | [日志](after/test-parts-popover-runtime.log) |
| `node scripts/test-parts-cross-origin.mjs` | 0 / 17 | 0 / 17 | [日志](after/test-parts-cross-origin.log) |
| `node scripts/test-codex-generation-confirm.mjs` | 0 / 1 | 0 / 9 | [日志](after/test-codex-generation-confirm.log) |
| `node scripts/qa/planar-ui.mjs` | 0 / 163 | 0 / 163 | [日志](after/planar-ui.log) |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / — | 0 / — | [日志](after-fix/tsc.log) |
| `npm run build` | 0 / — | 0 / — | [日志](after-fix/run.log) |
| `node scripts/test-image-request-compat.mjs` | 1 / 16（新增3项失败） | 0 / 19 | [日志](after/test-image-request-compat.log) |
| `node scripts/test-planar-step-runtime.mjs` | 1 / 0（新增入口缺失） | 0 / 13 | [日志](after-fix/test-planar-step-runtime.log) |

完整历史：[before/commands.json](before/commands.json)、[after/commands.json](after/commands.json)、[after-fix/commands.json](after-fix/commands.json)。首轮 after 中仅新补的 Banana 重开档位回归失败（8项通过）；[失败证据](tier-memory-red-2.log) 显示 2736×1536 被误估4K。已修生产代码，保留全部历史；随后只重跑受影响的真实组件、类型与构建，其余已通过命令复用同一未变路径的结果。

## 三主题截图

①宽高区、GPT预设展开、确认条，各含 light/dark/black × 1280/1440，共18张，均在 [最终截图目录](after-fix/test-planar-step-runtime/)；[运行时结果](after-fix/test-planar-step-runtime/results.json) 包含13项断言、零浏览器异常，plugin-dialog.ask 和 window.confirm 调用均为0。

- [宽高区（浅色1280）](after-fix/test-planar-step-runtime/size-light-1280.png)
- [预设展开（黑色1440）](after-fix/test-planar-step-runtime/presets-black-1440.png)
- [确认条（深色1280）](after-fix/test-planar-step-runtime/confirm-dark-1280.png)

## 其余 window.confirm 清单

只读检索：`rg -n 'window\.confirm\s*\(' src`。以下13处未修改，注释和样式中的提及不计调用；原始清单：[window-confirm.txt](window-confirm.txt)。

```text
src\modules\canvas\EditPanels.tsx:289:    if (d.productionReady === false && !window.confirm("这份 SVG 未通过生产质量门禁，仍要收入资产库吗？请先对比原图核对。")) return;
src\modules\settings\EnhanceModelsTab.tsx:63:    if (!window.confirm("删除该模型文件？节点下次运行时会自动重新下载。")) return;
src\modules\canvas\nodes\EnhanceLocalNode.tsx:29:    if (d.productionReady === false && !window.confirm(`${d.qualityMessage ?? "这张图片未通过生产质量门禁"}\n\n仍要保存到本地吗？`)) return;
src\modules\canvas\SmartCanvas.tsx:654:                : window.confirm(message);
src\modules\canvas\VectorRebuildPanel.tsx:829:    if (selected.smartReport?.productionReady === false && !window.confirm("该候选未通过旧质量门槛，仍要收入资产库吗？")) return;
src\core\runner.ts:822:    if (gate.confirm && !policy?.strict && !window.confirm(gate.confirm)) {
src\core\runner.ts:1466:    if (gate.confirm && !policy?.strict && !window.confirm(gate.confirm)) {
src\core\runner.ts:1662:    go = window.confirm(msg);
src\core\runner.ts:1712:    stitch = window.confirm(smsg);
src\core\runner.ts:2851:    if (gate.confirm && !window.confirm(gate.confirm)) {
src\core\runner.ts:3290:      go = window.confirm(msg);
src\core\sceneComposite\fusion.ts:70:      if (budget.confirm && !window.confirm(budget.confirm)) throw new DOMException('已取消背景融合', 'AbortError');
src\core\sceneComposite\runtime.ts:151:  if (budget.confirm && !window.confirm(budget.confirm)) throw new Error('已取消场景识别');
```

## 复现与边界

PowerShell 显式使用 G:/Project/momo智能画布/docs/qa/parts-workflow-20261104/p7/tmp 作为 TEMP/TMP/TMPDIR；既有 planar-ui 脚本内部沿用 G 盘 work/build-cache/tmp。MOMO_QA_NODE_MODULES 使用现有 C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules 只读依赖，不安装依赖；生成的临时文件、日志、构建产物都在 G 盘。隔离 Vite 监听 ::1:1497，仅测试页面，测试浏览器拦截外部请求。

`node scripts/qa/run-parts-p7.mjs <新的证据目录名>` 运行完整验收；`MOMO_QA_P7_ONLY` 可按脚本尾名、tsc、npm 限定受影响检查。证据目录使用新名字以保留历史。构建保留既有大 chunk 警告，退出码0；没有新增收费生成或原生桌面 GUI 验收。
