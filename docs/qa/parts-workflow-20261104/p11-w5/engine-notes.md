# P11-W5 拆件 Comfy 引擎证据

后端变更为 `src/core/partsComfyEngine.ts`（新增）、`src/core/quickElements.ts`，以及最终审查授权的 `quickElementRules.ts` 中尺寸推断局部。`engine-quickElements.diff` 相对于接手时的快照，排除本工作树此前的 W1/W2 改动；未改动指纹/就绪规则、`types.ts` 或既有测试。

- 键采用 `comfy-template:<完整模板ID>`，兼容模板 ID 含 `::`。只有独立、默认或唯一可执行分支同时具备图片、正向可编辑文本入口及输出的模板可选；分支裁剪、参数与能力识别复用现有服务函数。暴露的自定义文本入口兼容，组合枚举与负面入口排除。
- 模板预览卡不依赖在线状态，统一不透明请求。提交严格核验模板、地址、加载及连接状态；失败不回落默认模型或其它服务。
- 本地模板跳过云端解析、报价、预算和使用量记录；混合批次仍保留云端费用与 Codex 订阅语义。确认结构与 revision 契约不变。
- 图序为总稿、原像素裁片、可选原效果图，传完整拆件提示词。图片/种子参数留空交由原提交器顺序上传、逐次随机。仅写有效暴露的宽/高/百万像素参数，不传会修改隐藏节点的通用 resolution 参数。未暴露的正向文本只补在提交副本。Comfy 模板显示名称不参与 family/尺寸判断；gpt-image-2.5、banana、gemini image 等重命名保持 original/2K/4K 的横竖超宽请求 size/aspect/prompt 一致。报价显示直接使用 ComfyUI · 模板名，避免重复前缀。
- 取消沿用 `runComfyTemplate` 的任务级 `cancelOnAbort:true`；不清空队列、不使用全局中断。拆件此前没有 `freeAfter` 设置，因此未增加自动清显存或任何全局行为。
- 第一张返回图保存为 rawSrc，沿用原有本地自动/形状/不抠底蒙版、像素检查与结果历史；失败/取消保留旧结果。就绪和指纹函数保持原样，既有 config.modelId 已使引擎切换失效。

本轮命令均显式设 TEMP/TMP/TMPDIR=`G:/Project/momo-wt/p11-w5/work/build-cache/p11-w5`，无外部 Agent、真实 Comfy/模型调用、AppData 写入或应用启动。

| 验证 | 结果 | 证据 |
| --- | --- | --- |
| `node scripts/test-parts-comfy-engine.mjs` | 19 组通过，实际纯函数+拆件队列，模型/存储/像素边界隔离 | engine-green.log |
| `node scripts/test-parts-redraw-background.mjs` | 52 项通过，旧脚本未改 | engine-w2-regression.log |
| `node scripts/test-comfy-job-lifecycle.mjs` | 24 项通过，实际服务+隔离 HTTP；原子定向取消、旧服务仅删同ID排队项、foreign任务保留、禁止 interrupt/clear | engine-service-cancel.log |
| 测试先行 | 初始缺模块失败；负面拓扑回归失败后修正通过 | engine-red.log、engine-negative-red.log、engine-rename-red.log |

类型检查、构建、浏览器与 UI 验收由根协调统一执行，未在此重复。

最终 SHA256：

- partsComfyEngine.ts: C2D35368C206146737ED84D5D72CFC80FF1CF864B90CBE61348B6AE376573296
- quickElements.ts: 6BF851CEE4A1316A068FF88AB1529864428F39AF4B69D7AD712ACA750C22BAD7
- test-parts-comfy-engine.mjs: E32E10BA8D7E92EEA88E89EF1E9FB2207D3BC0C54494C1659C9AC45B3728FFCC

- quickElementRules.ts: 6014D7AAEF62CDA33B3B325691E9B7DAC9B256DD130D530F3EB96BD1D4B7B3F1
