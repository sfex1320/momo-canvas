| 文件 | 本轮改动 |
|---|---|
| `src/core/partsTextSheet.ts` | 重叠同行合并、低置信度分流、±90° sx 映射 |
| `src/core/partsPrompt.ts` | 中文分隔符剔除原文、标点空串回退 |
| `src/core/partsText.ts` | 两种来源保存 ignored、恢复、LaMa 字高外扩 |
| `src/core/poster/originalSplit.ts` | 导出外扩函数、共用蒙版、邻字 2px 二值保护 |
| `src/core/poster/modelRepair.ts` | 中值边界、Laplace 校正场、内侧羽化与追加诊断 |
| `src/core/types.ts` | 仅新增 `textConversion.ignored?` |
| `src/modules/canvas/parts/PartTextControls.tsx` | 忽略计数与恢复按钮 |
| `scripts/test-parts-text-sheet.mjs` | 真实六行、低置信度、分隔符、方向与反例 |
| `scripts/test-parts-text-sheet-runtime.mjs` | 两种来源恢复、原状态/ID/零新增OCR及截图 |
| `scripts/test-poster-original-split.mjs` | 发光、近邻、AA 边缘、共用蒙版与恒等式 |
| `scripts/test-poster-repair-seam.mjs` | 新增合成、结构、真实、透明、接入与性能回归 |
| `scripts/test-node-feedback-ui.mjs` | 第7节的面板提示、自动消失、报错中心与关闭检查 |
| `scripts/qa/canvas-hotkeys.mjs` | 仅更换三轮共用的精确关闭标签 |
| `scripts/qa/poster-manual-flow.mjs` | 使用夹具暴露的实际 ComfyUI store，断言不变 |
| `scripts/qa/poster-flow.tsx` | 暴露同一个 store，避免 HMR 动态导入分叉 |
| `scripts/qa/poster-products-repair.mjs` | 可选 `MOMO_POSTER_QA_DATA`，旧数据复制到缓存后验收 |
| `scripts/qa/poster-repair-roundtrip.mjs` | 可选 `MOMO_POSTER_QA_OUT`，输出不写旧目录 |
| `AGENTS.md` | 顶部增加一行 P9f 说明 |

另新增 `docs/qa/parts-workflow-20261104/p9f/` 内的报告、结果、日志和关键图。任务临时脚本、改前源码快照、大批截图及导出文件位于 G 盘 `work/build-cache/qa/p9f/`。未修改 `PosterRebuildPanel.tsx`；其修复只有待批准的提议补丁。
