# P12x-W2 最新修正验收

已完成用户保留文字保护及组装判定回退修正，保留第一轮改动。指定 11 个脚本、tsc、build 最终均退出 0；合并文字回归脚本共 32 项。组装缓存首次性能门槛失败和原样复跑通过证据均保留。

本轮改动、逐项退出码、验证命令、文件清单与限制见 [r3/README.md](r3/README.md)，机器可读汇总见 [r3/results.json](r3/results.json)。未派发 Agent、未启动 MOMO、未写 AppData、未请求真实模型、未提交推送。

---

以下为首轮历史记录，保持原样：

# P12x-W2 拆件文字状态与去字

本轮本人实施；未派发 Agent、未调用真实付费模型、未启动或重启 MOMO、未提交。

## 已落盘
- 合并件统一总稿文字空间，保留人工校对、字体、颜色、忽略行；同步提交后运行一次受 revision/source/board/停止守卫保护的本地 OCR，只补 IoU 未覆盖行。
- 未知结果文字以 0.8 置信度为界进入残字提示和一次 LaMa 蒙版；复检清零才自动采用。
- 去字提示加入用户完整要求；实际上传副本预处理结果控制图2文案。
- 单行文字先重试本机兜底字体，再只裁该行原稿位图；字体清单整体不可用仍整件降级。
- 一致的画布拆件组复用⑤导出数据；成员数量、图像、位置不一致时提示并按画布位图导出。

## 测试更新理由
- assembly-cache：P11 移除了④文字控件；旧故障复现改从当前③构件设置切文字模式，再回④观察。原有断言保留。
- assembly-cache：缺字体夹具原为不完整 PosterText 且本机仍有 Arial；单条允许兜底后已不能模拟字体清单整体不可用。现明确将隔离字体响应设为空，原有 warning/无原生字层/PSD成功断言保留。
- ocr-auto：T3已将文字放入PSD构件组，原顶层计数改为读取构件组子层，仍要求两条文字。
- redraw-background/comfy-engine：隔离桩适配 partTextReference 的显式 src/preprocessed 返回值，并声明本轮合并补OCR入口；原断言保留。
- ocr-auto：硬编码1432改为MOMO_QA_PORT，使用本任务1442。
- quick-elements-runtime：原脚本依赖已启动的外部Vite服务；现自建隔离Vite，限定入口、显式预构建依赖以免下载过程中重载，子回归前关闭服务。端口仍为1442，业务断言未改。

## 验收状态
指定17个脚本、tsc、npm run build 均退出0，未通过项：无。新增 test-parts-merge-text.mjs 通过19项断言。完整退出码、历史尝试、日志位置见 results.json；新增断言见 parts-merge-text/merge-results.json。

复用同补丁已验证的脚本结果；快速拆件脚本还串行执行了文字/矢量、总稿文字、分层TIF与识别子回归，全部退出0。真实Rust TIFF/PDF测试及无文字输出字节对照通过。构建命令：

`npm run build -- --configLoader runner --outDir work/build-cache/p12x-textstate/dist`

本轮本地OCR/LaMa/绘画请求均为隔离桩，未新增真实付费请求；未验证真实用户海报模型输出或Photoshop GUI。提供的Python启动器指向缺失解释器，编辑改用Node，所需验收均无需该Python。

## 修改文件

核心：
- src/core/quickElementRules.ts
- src/core/partsText.ts
- src/core/partsTextSheet.ts
- src/core/partsPrompt.ts
- src/core/partsAssembly.ts
- src/core/elementSplit.ts
- src/core/quickElements.ts
- src/core/types.ts（仅增可选字段）

测试：
- scripts/test-parts-merge-text.mjs（新增）
- scripts/test-parts-ocr-auto-runtime.mjs
- scripts/test-parts-assembly-cache-runtime.mjs
- scripts/test-parts-redraw-background.mjs
- scripts/test-parts-comfy-engine.mjs
- scripts/test-quick-elements-runtime.mjs

证据均在本目录；task.diff 是相对 a42e4cb2 的本任务差异。source-verification.json 核验重绘指纹函数逐字不变，W1/W3 占用文件及 AGENTS.md 与基线一致。SmartCanvas 保留原调用，经 elementSplit 取得含组与原生文字的共享导出数据。
