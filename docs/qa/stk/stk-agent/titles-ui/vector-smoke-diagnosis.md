# 矢量视觉链路冒烟：缺失真实海报夹具

结论：本工作区缺少测试依赖的未跟踪海报图片，启动阶段把Vite的HTML后备页当作图片解码；并非本次生图参数改动或合成PNG损坏。原120秒超时是初始化失败后等不到React控件的后续表现，不算业务通过。

`test-vector-parts-vision-runtime.mjs` 第34行在挂载 `VectorRebuildEditor` 前执行 `createImageBitmap(await fetch(...).then(r => r.blob()))`，缺省图片为 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`。实际失败运行保存的 `vision-runtime/harness.tsx` 也指向此路径。本工作区文件不存在。

使用 `git show ca72a625:scripts/test-vector-parts-vision-runtime.mjs` 与当前原文件逐字比较（只统一CRLF/LF）一致，基线测试文本SHA256为 `1166d161b9c41bec61fbaf8a03c9dfde8b8645ddad84309bbd49c00715dedaea`。测试使用真实海报裁片；没有该文件时没有任何合成PNG字节可检查。既有项目指令也已注明worktree不携带这类真实矢量夹具，需主仓验收。

在端口2860启动最小Vite（同工作区root、忽略work/docs/src-tauri），用无界面Chrome请求失败harness中的同一URL并立即解码，4.1秒内独立复现：

| 事实 | 实测 |
|---|---|
| URL | `/work/build-cache/parts-fixtures/autumn-poster-screenshot.png` |
| 文件存在 | 否 |
| HTTP | 200（Vite SPA后备页） |
| Content-Type / Blob.type | `text/html` / `text/html` |
| 响应字节数 | 394 |
| 响应开头 | `<!doctype html>`，随后为工作区首页HTML |
| 响应SHA256 | `3a94702a508f05b29fab835ca5876027341e4fd6db611ef0e84f2e5cdc5f03a1` |
| `createImageBitmap(blob)` | `InvalidStateError: The source image could not be decoded.`，与回归日志首错一致 |
| 诊断进程退出码 | 0（根因断言通过；未等待120秒） |

完整机器证据见 `vector-smoke-diagnosis.json`。原失败日志是 `work/build-cache/stk-agent/regression/test-vector-parts-vision-runtime/run-2026-11-13T02-07-59-930Z.log`。最小诊断脚本位于本工作区临时目录 `work/build-cache/stk-agent/vector-diagnosis/diagnose.mjs`，未修改产品或测试原文件，没有调用模型、读取其他项目/AppData或开启桌面MOMO。服务关闭时Vite打印了一条后台构建取消消息，诊断主断言已完成且退出0。

后续在拥有原海报夹具的主仓补跑 `test-vector-parts-vision-runtime.mjs`；保持原断言。此处不创建替代海报、不降低3–8个部件及名称断言，也不把缺夹具当成功或预期失败。
