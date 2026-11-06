# P12x-W2 文字状态修正 · 本轮续跑验收

本轮本人实施，保留开始时全部第一轮改动；无子智能体或外部 coding service。

## 修正

- 两处“删除误识别”仅将 OCR 行移入 ignored，保留原文、来源坐标与恢复入口。手动行沿用现有 manual- ID，直接删除。控件仅修改删除处理和相应导入。
- 未知结果文字先排除 ignored：NFKC/去空白/大小写归一化后同文，或至少两字的互相包含，或包围框 IoU ≥ MERGED_TEXT_OVERLAP_IOU（0.3）。总稿 ignored 按件框和结果尺寸换算到结果像素；结果来源保持其结果坐标。已知待回填文字仍按原流程去字。
- 检测、LaMa 蒙版和修补后复检共用忽略规则；最终蒙版并集再次保护 ignored 多边形，避免已知字框外扩误擦。恢复后该行回到已知文字，继续去字/回填。
- 去字提示追加“以下内容属于图形的一部分，保留原样：……”；去重后最多 8 条，使用 MAX_PART_PRESERVED_COPY。无 ignored 时提示逐字不变。图2预处理只去 texts，并保护 ignored；LaMa 和本地取色两路均验证原像素不变。
- partsAssemblyCurrent 恢复原有位置/背景宽松判定，保留首轮单行位图降级语义；新增 partsAssemblyExportable，仅由 elementSplit 画布组导出调用。组装与导出共用 assemblyMemberPosition，位置公式只维护一份。
- 移动成员或替换背景仍为已组装；导出拒绝复用过时拆件数据，沿用画布位图路径并显示原提示。

## 测试

指定 11 个脚本、tsc、build 最终均退出 0。test-parts-merge-text.mjs 共 32 项，其中新增删除/恢复、手动删除、低置信度、异位同文、同位错字（sheet/result）、IoU 边界、真新字、提示上限、图2像素保护、画布移动及背景导出回退。

| 检查 | 退出码 | 耗时 |
|---|---:|---:|
| test-parts-merge-text.mjs | 0 | 7.79s |
| test-parts-ocr-auto-runtime.mjs | 0 | 13.91s |
| test-parts-text-sheet-runtime.mjs | 0 | 30.58s |
| test-parts-text-vector-runtime.mjs | 0 | 69.58s |
| test-parts-text-groups.mjs | 0 | 55.32s |
| test-parts-assembly-cache-runtime.mjs | 0 | 21.98s |
| test-parts-export.mjs | 0 | 20.14s |
| test-parts-export-nocanvas.mjs | 0 | 13.38s |
| test-parts-assemble.mjs | 0 | 0.24s |
| test-quick-elements.mjs | 0 | 0.52s |
| test-parts-redraw-background.mjs | 0 | 0.83s |
| tsc | 0 | 37.44s |
| build | 0 | 17.61s |

组装缓存脚本首轮功能断言通过，但交互 P95 为 17.6ms，超过原 16ms 门槛而退出 1。未修改门槛或界面代码；整轮构建结束后原样复跑，P95 为 13.4ms，退出 0。失败日志/数据保留在 parts-assembly-cache-runtime.attempt1.log/.json，所有运行记录保留在 run-*.json 与 results.json。

新增回归在修改产品代码前分别复现“移动后未组装”和“删除后 ignored 丢失”，失败记录为 red-assembly/merge-results.json 和 red-ignored/merge-results.json。最后补充的恢复后重新算已知文字和 IoU=0.3边界断言已再次完整跑过 merge 脚本。

独立执行命令：

- node node_modules/typescript/bin/tsc --noEmit
- node node_modules/vite/bin/vite.js build --configLoader runner --outDir work/build-cache/p12x-textstate/dist
- 其余命令为 node scripts/<上表脚本>

TEMP/TMP/TMPDIR、编译缓存、浏览器临时目录及构建产物位于 G 盘本工作区 work/build-cache/p12x-textstate；MOMO_QA_PORT=1442。任务内 r3-cache-hook.mjs 仅将旧测试缓存重定向到该目录，不改变业务输入或断言；直接重放完整验收可使用 node work/build-cache/p12x-textstate/r3-run.cjs <上表脚本列表>。测试使用既有本地浏览器和画布依赖，不安装新依赖。

构建保留现有模块分包及 chunk 大小提示，未产生编译错误。OCR/LaMa/绘画请求均为离线隔离桩，未请求真实模型、未启动 MOMO、未写 AppData、未做原生 Photoshop GUI 验收；未提交、未推送。

## 本轮修改文件

- src/core/partsText.ts
- src/core/partsTextSheet.ts
- src/core/partsPrompt.ts
- src/core/partsAssembly.ts
- src/core/elementSplit.ts
- src/modules/canvas/parts/PartSheetTextControls.tsx
- src/modules/canvas/parts/PartTextControls.tsx
- scripts/test-parts-merge-text.mjs

证据：本 README、results.json、source-verification.json、revision.diff，以及本目录各测试日志/产物。before/ 保存本轮开始时相关文件供差异对照。quickElementRules.ts 整文件与本轮起点逐字节一致；quickElementFingerprint 函数与 a42e4cb2 对照一致（只统一 CRLF/LF 比较），输入未改变。
