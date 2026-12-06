# 生产构建与 P18-W4 专项验证

- 原配置：根目录 `vite.config.ts`。验收配置 `qa-vite.config.mjs` 导入并展开原配置，保留 React 插件、PostCSS 指针处理、手工分包及原 Rollup 设置。
- 仅增加验收产物目录、G 盘缓存及既有 `scripts/p18-w4-bundle-report.mjs` 插件。
- 端口：1726；TEMP/TMP/TMPDIR 与构建、测试缓存均在本目录下。
- 没有修改产品源码或项目根构建配置，没有运行完整回归。

## 首次运行

`node node_modules/vite/bin/vite.js build --config work/build-cache/ux-b/production/qa-vite.config.mjs --configLoader runner`

退出码 0，耗时 58.60 秒；主包 1,893,067 字节，小于 2,000,000 门槛。

`node scripts/test-p18-w4-bundle.mjs` 首次退出码 1：既有报告器的 sourceBytes 只统计 source map mappings 覆盖的行，`sourcemap:true` 输出的末尾 sourceMappingURL 注释 43 字节没有映射，导致 attributionBytes=1,893,024 与 mainBytes=1,893,067 不等。原始日志保存在 `bundle-test-visible-sourcemap.log`，原报告为 `production-bundle-visible-sourcemap.json`。

`node scripts/test-p18-w4-panels.mjs` 首次退出码 0，15 项面板按需加载与初始化检查通过。

## 验收配置修正

将 QA 配置改为 `sourcemap:'hidden'`：仍输出完整 source map 文件，只去掉产物末尾没有映射的 URL 注释。保留原产品分包，不更改报告器、测试断言或产品逻辑。最终源代码稳定后重新构建，并对最终产物复跑两项测试。结果待下方补充。

## 最终结果

- 最终构建：退出码 0，40.01 秒。`build.log`。
- `node scripts/test-p18-w4-bundle.mjs`：退出码 0，主包 **1,893,001 字节**，静态启动依赖 2,268,519 字节；映射归属与最终 JS 文件逐字节大小一致，按需入口检查通过。`bundle-test.log`、`production-bundle.json`。
- `node scripts/test-p18-w4-panels.mjs`：退出码 0，15/15 通过；覆盖生图/视频/音频/角色卡/电商图/ComfyUI/放大/矢量/视频放大参数面板首次加载、三主题智能合成、画布/资产库批量放大及首屏不提前加载面板。`panels-test.log`、`panels-final-evidence/`。
- 初次 `sourcemap:true` 的失败属于 QA 报告器与未映射 URL 注释格式不匹配，修正验收构建配置后已复验通过；未修改产品代码、报告器或降低测试门槛。

最终构建、报告与缓存暂保留，供主代理最终核对和统一清理。

## 源码冻结后最终复验

海螺已保存画幅的底注修正后，再次完整构建并复跑：构建退出码 0（36.00 秒），bundle 退出码 0（主包 1,893,001 字节），panels 退出码 0（15/15）。日志覆盖为最终冻结源码结果；`final-identity.json` 保存相关源码哈希与主包哈希/大小。

聚焦海螺回归已加入 `scripts/test-ux-b-video-audio.mjs`，读取实际 hiddenVideo 公式并对照真实请求 size；14/14 通过，退出码 0。

清理命令包含解析路径边界与 reparse point 检查，但自动策略在执行前拒绝整个命令，原因仅返回「blocked by policy」。未删除目录，也未通过其他命令或工具重试。以下本次生成目录仍保留：`G:/Project/momo-wt/ux-b/work/build-cache/ux-b/production/dist`、`test-cache`、`final-test-cache`、`tmp`；`vite-cache` 未生成。日志、报告和 PNG 证据均保留。

## 最新需求修正后的最终结果（以本节为准）

未知自定义协议质量控件保持显示、模板 header 参数消费及 Grsai GPT 路由修正后，产品源码冻结，再次构建并复跑两项专项：

- 构建：退出码 0，40.65 秒。
- `node scripts/test-p18-w4-bundle.mjs`：退出码 0；主包 **1,892,936 字节**、静态启动依赖 2,268,454 字节；映射归属、按需入口及实际产物字节检查通过。
- `node scripts/test-p18-w4-panels.mjs`：退出码 0，15/15 通过。

`build.log`、`bundle-test.log`、`panels-test.log`、`production-bundle.json`、`panels-final-evidence/` 和 `final-identity.json` 现均对应本次最新源码/产物。前文各轮数值仅作过程记录。

本轮未再次尝试清理；此前自动策略拒绝仍如实保留。生成的 dist/缓存/TEMP 目录仍在生产验收目录，未声称清理完成。
