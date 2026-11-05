# P6a 跨源污染修复计划

本轮直接执行用户指定范围；不委派、不提交、不启动或重启 MOMO。临时目录使用项目 G 盘目录。

- [x] 保存白名单源码前像与工作树状态；用 rg 保存全局和拆件/导出链路调用点。
- [x] 新增真实双端口 HTTP 浏览器测试；带 CORS 响应但旧 Image 不设 crossOrigin，保留 tainted red 日志。
- [x] 运行全部旧回归基线，分别保存退出码与通过数。
- [x] 选择 A：共享 loadImg 对非 data/blob 来源复用 fetchBytes，Blob URL 解码后及时回收，错误提供中文和简短来源。
- [x] inspectResult 包装像素读取错误；保留尺寸、Alpha、模型请求与落库行为。
- [x] 迁移审计发现的拆件字体比对及 PSD 默认渲染器直读 Image；不修改其他业务。
- [x] 原跨源用例转绿，运行全部指定回归与海报 PSD 回归；独立检查任务差异和证据。
- [x] AGENTS.md 顶部仅加 P6a 一行，交付审计清单、函数复用说明、前后命令矩阵。

生产文件候选为 maskCanvas.ts、quickElements.ts；审计发现 poster/textLayout.ts 的字体比对会由 partsText.partFontMatches 调用，poster/export.ts 的默认 renderer 会由 PSD 导出调用，属于用户允许的拆件/导出链路补全范围。其他白名单文件优先通过共享入口修复，避免无关修改。
