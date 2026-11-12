# 字形编辑器测试边界修复

只修改 `scripts/test-vector-glyph-editor.mjs`，没有修改矢量产品代码或原断言。

只读比较确认是本轮新增依赖引起：同一入口用 Git HEAD 的已改源码覆盖后构建退出 0，当前源码加原旧桩构建退出 1，错误为 `partsAssembly.ts` 导入 `productionPrefs` 时旧原生桩没有该导出。当前源码只补抛错导出后构建退出 0。比较全程在内存进行，没有改工作树源码，见 `dependency-proof.json`。

实际新增依赖链：

`PrecisionCutout → boardStore → directorStore → directorMigration → directorEngine → skillEngine → runner → multiStepRunner → multiStepParts → partsAssembly → productionTools`。

原测试仅为 `productionTools.productionRun` 提供拒绝执行的桩。现在在同一边界补上 `productionPrefs`，一旦被调用也会增加原计数并抛错，保留所有“原生调用为 0”的断言。没有返回伪造配置，也没有放开原生计算。

另外，测试 HTTP 服务优先读取 `MOMO_QA_PORT`，本次明确使用 2096；未传环境时维持原随机端口默认行为。此项只适配本任务允许的 QA 端口范围。

验证结果：

| 检查 | 实际退出码 | 结果 |
|---|---:|---|
| 同入口 HEAD 内存覆盖构建 | 0 | 原桩可链接 |
| 修前当前源码构建 | 1 | 缺少 `productionPrefs` 导出 |
| 当前源码加拒绝执行的导出 | 0 | 可链接 |
| 指定脚本 bundle 预检 | 0 | 1 passed / 0 failed / 0 partial |
| `node scripts/test-vector-glyph-editor.mjs` | 0 | 原 4 项全部通过；原生调用 0 |
| 指定文件 `git diff --check` | 0 | 格式通过 |

真实浏览器仅运行手绘蒙版组件、指针描画、Alpha 与 PNG 保存，使用无界面 Chrome 并禁用 GPU；没有真实 Rust、GPU 推理、模型或下载调用，没有启动 MOMO。完整 stdout/stderr、实际退出码、源码 SHA、像素数据及截图均在本目录。
