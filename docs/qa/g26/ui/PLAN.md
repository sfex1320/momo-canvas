# GPT Image 2.6 界面实施计划

目标：按本轮 brief 接入节点参数、GIF/SVG 展示、标注通道与型号维护说明，仅修改界面、文档及界面测试。

约束：基线 591dd019；不改核心层、Rust、依赖、全局设置和排除登记；不提交推送；无真实模型请求；临时文件固定本工作区 G 盘，QA 使用 2820–2839。

- [x] 参数：在 GenConfigPanel 附近复用现有 PopSelect、NumberInput、InfoTip；独立组件负责输出/帧数/时长/复杂度，按现有能力函数决定显示。SVG 限制单路单张；用户选择 GIF/SVG 时关闭透明并说明原因；换不支持型号保留所有新字段并提示不发送。
- [x] 媒体：Thumb 保留缓存和静态缩略图规则，GIF 仅悬停实例播放，MIME 决定标识；图片节点、结果条、灯箱和资产卡片提供 GIF/SVG 角标及说明，SVG 仅 img 展示。检查保存与打开路径，核心保存缺口交接主仓。
- [x] 编辑与设置：InpaintBar 按 gptMarkupSupport 提供标注引导，切到不支持型号时提示后改自动；型号维护说明同时覆盖 2.5/2.6；模型选择沿用 gptImageVariant 位置。
- [x] 文档：普通用户说明写到 docs/使用说明/GPT Image 2.6.md，证据写本目录。
- [x] 验证：新界面 25/25，相关现有测试通过；bundle-check 退出 0（571 通过、184 不支持、92 部分覆盖），tsc 与一次构建退出 0。完整 planar 因缺历史基线退出 1，下拉专项 9/9；均如实记录。已核对实际 diff、截图、最终 Thumb 哈希和原始日志，输出 README 与汇总 JSON；缓存清理被执行策略拒绝，未绕过。

文件归属：主任务负责 GenConfigPanel、AspectSelector（如适用）、图标、参数样式、新参数组件、最终文档与集成验证；媒体子任务负责 Thumb、媒体节点/结果条、灯箱、资产 UI 及对应测试；编辑子任务负责 NodeEditMenu、ModelCatalogTools、ModelPicker 及对应测试；测试子任务仅写 g26 参数浏览器测试与 fixture。
