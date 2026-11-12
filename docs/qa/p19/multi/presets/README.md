# 创意模板离线适配证据

本子任务只新增 `src/core/agentRuntime/derivedCapabilities/creativePreset.ts`、`src/core/agentRuntime/multiStepPreset.ts`、`scripts/test-agent-multi-preset.mjs`。登记表、计划到原生节点映射、执行预算和结果界面由主任务接线。本记录不能替代主任务整条执行验收。

模板参数只接受现有 `AI_PRESETS` 中的真实 id，提示词直接使用模板函数；宫格复用 `buildGridPrompt`、`gridSizePatch` 和现有 `runAgentImageGeometry` 的 gridSplit。绘画模型保持主层冻结的 modelId；本模块无网络、预算或重试权限。单图只生成一次；宫格只付费生成一张整图，随后免费切为 4、9 或 25 张。执行失败、费用未知拒绝或提交后未知均停止，不调用切图或再次生成。

运行接口：`runAgentCreativePreset(data, ports)`，主层注入 `generate(imageData, childNodeId?)`（通过原生严格生图执行与图片请求记录），生成端返回真实下游 `nodeId`。`prepareImageGen` 可选。结果 facts 保存 `presetId/gridPresetId/expectedCount/actualCount/childNodeId/prompt/generatedSource`；主层应将 generatedSource 保存为可回读资产路径。`inspectAgentCreativePreset(outputs, data, savedFacts)` 从整图与所有产物重新读取像素，检查模板、数量、尺寸和阅读顺序，并拒绝伪造模板、缺片或逆序切片。

## 测试记录

- 先执行缺模块红例：`node scripts/test-agent-multi-preset.mjs`，退出 1（两个待实现模块尚不存在）。
- 实现后首次运行退出 1：测试的坏尺寸桩漏返回真实 childNodeId；独立浏览器测试因 Vite 首次依赖优化自动重载中断。修正桩以到达原定尺寸检查，沿项目 QA Vite helper 开启固定依赖预打包。没有修改已有产品断言、降低阈值或跳过用例。
- 最终同命令退出 0：9 组全部通过，详见 `summary.json`。
- 真实浏览器像素测试（端口 2088）对四类宫格模板得到 4/9/9/25 张，对每张尺寸和对应区域 RGBA 逐像素验证。移除首片、逆序全部切片、伪造模板 id 都被原检查拒绝，详见 `real-pixels.json`。
- 未发送模型、网络、OCR、Python、GPU、ComfyUI 或会员额度请求；没有启动或重启 MOMO。浏览器外部请求拦截列表为空。
- 本子任务没有单独重复执行完整 tsc/build/bundle-check，由主任务统一执行并记录。

## 桌面补验建议

用户目标示例：“用这张参考图，套用多机位九宫格模板，生成后拆出九张图片。”预期在源图下游保留一个真实 imageGen 整图节点，另一个结果节点展示九张切片；模板 id 为 `ai-shot9`、gridPresetId 为 `shot9`，按从左到右、从上到下的顺序。费用仅计算整图一次，整图和九张切片均可回读。

单图示例：“用这张人像套用人像质感调节模板，保留衣服纹理。”预期 id 为 `ai-portrait`，原模板提示词包含补充场景文字，仅一张产物。补验时检查与助手选定的绘画模型相同；未知费用沿原任务卡授权，远端提交后断连时保留待核对状态，再次继续不应重投。